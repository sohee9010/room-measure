// GPU에서 도는 코드(GLSL). 하는 일은 하나다.
// "이 점에서 전구들을 하나씩 바라볼 때, 가구에 가려지지 않고 들어오는 빛은 얼마인가?"

/** 전구 수가 많을수록 그림자가 부드럽지만 느리다. 끄는 동안에는 적게, 놓으면 많이 쓴다. */
export const SURFACE_LIGHTS = 192;
export const SURFACE_LIGHTS_FAST = 48;
export const FURNITURE_LIGHTS = 80;
export const FURNITURE_LIGHTS_FAST = 32;
export const MAX_BOXES = 64;

const lightingChunk = /* glsl */ `
  precision highp sampler2D;
  uniform sampler2D uLights;   // 전구: 0행 위치+거리², 1행 색+넓이, 2행 벽 방향+기울기
  uniform sampler2D uBoxes;    // 가구 상자: 0행 중심+cos, 1행 크기 절반+sin, 2행 색
  uniform int uBoxCount;
  uniform int uLightCount;
  uniform vec3 uAverageLight;  // 방 전체의 평균 밝기

  // p에서 dir 방향으로 maxDistance까지 가는 동안 처음 부딪히는 상자의 번호. 없으면 -1
  int blockedBy(vec3 p, vec3 dir, float maxDistance) {
    int nearest = -1;
    for (int i = 0; i < uBoxCount; i++) {
      vec4 a = texelFetch(uBoxes, ivec2(i, 0), 0);
      vec4 b = texelFetch(uBoxes, ivec2(i, 1), 0);
      // 상자가 돌아가 있으면, 상자 대신 광선을 반대로 돌린다
      vec3 o = p - a.xyz;
      o.xz = vec2(a.w * o.x - b.w * o.z, b.w * o.x + a.w * o.z);
      vec3 d = vec3(a.w * dir.x - b.w * dir.z, dir.y, b.w * dir.x + a.w * dir.z);
      d = mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));
      // 상자를 세 쌍의 벽으로 보고, 셋 모두의 안쪽에 있는 구간을 찾는다
      vec3 t0 = (-b.xyz - o) / d;
      vec3 t1 = ( b.xyz - o) / d;
      vec3 lo = min(t0, t1);
      vec3 hi = max(t0, t1);
      float enter = max(lo.x, max(lo.y, lo.z));
      float leave = min(hi.x, min(hi.y, hi.z));
      if (enter > 0.0 && enter < leave && enter < maxDistance) {
        nearest = i;
        maxDistance = enter; // 이제 이것보다 가까운 상자만 찾는다
      }
    }
    return nearest;
  }

  // 전구 하나는 사실 벽이나 창문의 한 조각이다. 그 조각 안에서 위치를 무작위로 옮긴다.
  // 한 점에 고정하면 전구마다 그림자 경계가 따로 보여서 벽에 계단이 생긴다
  vec3 insidePatch(vec4 a, vec4 c, float solidAngle, vec3 seed) {
    float radius = min(sqrt(solidAngle * a.w / c.w / 3.14159265), 0.6);
    float angle = 6.2831853 * fract(sin(dot(seed, vec3(127.1, 311.7, 74.7))) * 43758.5453);
    float away = radius * sqrt(fract(sin(dot(seed, vec3(269.5, 183.3, 246.1))) * 43758.5453));
    vec3 side = normalize(cross(c.xyz, abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    return a.xyz + away * (cos(angle) * side + sin(angle) * cross(c.xyz, side));
  }

  // open: 가구가 없을 때 들어오는 빛, 반환값: 가구에 가린 뒤 남는 빛
  vec3 gatherLight(vec3 p, vec3 n, out vec3 open) {
    vec3 sum = vec3(0.0);
    open = vec3(0.0);
    for (int i = 0; i < uLightCount; i++) {
      vec4 a = texelFetch(uLights, ivec2(i, 0), 0);
      vec4 c = texelFetch(uLights, ivec2(i, 2), 0);
      vec4 light = texelFetch(uLights, ivec2(i, 1), 0);
      #ifdef SOFT_LIGHTS
        a.xyz = insidePatch(a, c, light.a, vec3(gl_FragCoord.xy, float(i)));
      #endif
      vec3 toLight = a.xyz - p;
      float d2 = dot(toLight, toLight);
      float d = sqrt(d2);
      vec3 dir = toLight / d;
      float facing = dot(n, dir);          // 빛을 정면으로 받을수록 밝다
      float lightFacing = -dot(c.xyz, dir); // 전구 쪽 벽이 이쪽을 볼수록 밝다
      if (facing <= 0.0 || lightFacing <= 0.0) continue;
      // 사진은 카메라 위치의 기록이라서, 이 점에서 본 밝기로 바꿔준다
      float weight = facing * min((a.w / d2) * (lightFacing / c.w), 6.0);
      open += light.rgb * weight;
      int box = blockedBy(p, dir, d - 0.02);
      // 막히면 전구 대신 가구가 보인다. 가구도 방의 빛을 받아 자기 색으로 조금 빛난다
      sum += weight * (box < 0 ? light.rgb : light.a * uAverageLight * texelFetch(uBoxes, ivec2(box, 2), 0).rgb);
    }
    return sum;
  }
`;

const toDisplay = /* glsl */ `
  vec3 toDisplay(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
`;

/** 바닥과 벽: 가구 때문에 빛이 몇 %로 줄었는지를 그림으로 저장한다. */
export const surfaceBakeShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    #define SOFT_LIGHTS
    ${lightingChunk}
    uniform vec3 uOrigin, uAxisU, uAxisV, uNormal;
    varying vec2 vUv;
    void main() {
      vec3 p = uOrigin + uAxisU * vUv.x + uAxisV * vUv.y + uNormal * 0.002;
      vec3 open;
      vec3 light = gatherLight(p, uNormal, open);
      gl_FragColor = vec4(light / max(open, vec3(1e-6)), 1.0);
    }
  `,
};

/** 저장해둔 비율을 사진 위에 곱한다. 0.4면 사진이 40% 밝기로 어두워진다. */
export const surfaceShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = uv;
      vWorld = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uRatio;
    uniform sampler2D uPhoto;
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      // 전구 위치를 흔들어 생긴 자잘한 얼룩을 주변과 평균 내서 없앤다. 가까운 점일수록 크게 반영한다
      vec2 texel = 1.0 / vec2(textureSize(uRatio, 0));
      vec3 ratio = vec3(0.0);
      float total = 0.0;
      for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
        float weight = exp(-float(x * x + y * y) / 3.0);
        ratio += weight * texture2D(uRatio, vUv + vec2(x, y) * texel).rgb;
        total += weight;
      }
      ratio /= total;
      // 창문처럼 스스로 빛나는 곳(사진에서 새하얀 곳)에는 그림자가 지지 않는다
      vec3 d = normalize(vWorld);
      vec2 uvPhoto = vec2(fract(atan(d.z, d.x) / 6.2831853), 1.0 - acos(d.y) / 3.14159265);
      vec3 photo = textureLod(uPhoto, uvPhoto, 0.0).rgb;
      ratio = mix(ratio, vec3(1.0), smoothstep(0.97, 1.0, min(photo.r, min(photo.g, photo.b))));
      gl_FragColor = vec4(pow(ratio, vec3(1.0 / 2.2)), 1.0);
    }
  `,
};

/** 가구의 빛을 저장하는 그림의 가로 칸 수 */
export const LIGHTMAP_WIDTH = 128;

/** 가구: 꼭짓점마다 받는 빛을 그림의 한 칸에 저장한다. 가구가 움직일 때만 새로 만든다. */
export const furnitureBakeShader = {
  vertexShader: /* glsl */ `
    ${lightingChunk}
    uniform vec2 uSize;
    varying vec4 vStored; // 빛 + 가구에 가리지 않은 비율
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vec3 n = normalize(mat3(modelMatrix) * normal);
      vec3 open;
      vec3 light = gatherLight(world.xyz + n * 0.003, n, open);
      vStored = vec4(light / 3.14159265, clamp(light.g / max(open.g, 1e-6), 0.0, 1.0));
      // i번째 꼭짓점을 그림의 i번째 칸에 점 하나로 찍는다
      vec2 cell = vec2(gl_VertexID % ${LIGHTMAP_WIDTH}, gl_VertexID / ${LIGHTMAP_WIDTH});
      gl_Position = vec4((cell + 0.5) / uSize * 2.0 - 1.0, 0.0, 1.0);
      gl_PointSize = 1.0;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec4 vStored;
    void main() { gl_FragColor = vStored; }
  `,
};

export const furnitureShader = {
  vertexShader: /* glsl */ `
    uniform sampler2D uStoredLight;
    uniform bool uUseRoomLight;
    attribute vec4 grain;
    centroid varying vec4 vGrain;
    centroid varying vec3 vLight;
    centroid varying vec3 vAlbedo;
    attribute float roughness;
    centroid varying float vRoughness;
    centroid varying float vOpenness; // 가구에 가리지 않고 들어온 빛의 비율
    centroid varying vec3 vNormal;
    centroid varying vec3 vWorld;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vec3 n = normalize(mat3(modelMatrix) * normal);
      vOpenness = 1.0;
      if (uUseRoomLight) {
        vec4 stored = texelFetch(uStoredLight, ivec2(gl_VertexID % ${LIGHTMAP_WIDTH}, gl_VertexID / ${LIGHTMAP_WIDTH}), 0);
        vLight = stored.rgb;
        vOpenness = stored.a;
      } else {
        // 방과 상관없는 고정 조명. 흔히 쓰는 기본 설정과 비슷하다
        vLight = vec3(0.45 + 0.75 * max(dot(n, normalize(vec3(0.5, 1.0, 0.4))), 0.0));
      }
      vAlbedo = color;
      vRoughness = roughness;
      vNormal = n;
      vWorld = world.xyz;
      vGrain = grain;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: /* glsl */ `
    ${toDisplay}
    centroid varying vec3 vLight;
    centroid varying vec3 vAlbedo;
    centroid varying vec4 vGrain;   // 무늬 좌표 + 무늬의 진하기
    centroid varying float vRoughness;
    centroid varying float vOpenness;
    centroid varying vec3 vNormal;
    centroid varying vec3 vWorld;
    uniform bool uUseRoomLight;
    uniform sampler2D uRoom;        // 방의 밝기 사진. 밉맵 단계가 높을수록 흐리다
    uniform vec3 uRoomMin, uRoomMax;

    // 표면에 비친 방. 시선이 튕겨 나가 벽에 닿는 곳을 찾아, 그 방향의 사진을 읽는다
    vec3 reflectedRoom(vec3 p, vec3 eye, vec3 n, float rough) {
      vec3 dir = reflect(eye, n);
      dir = mix(dir, vec3(1e-5), lessThan(abs(dir), vec3(1e-5)));
      vec3 far = max((uRoomMin - p) / dir, (uRoomMax - p) / dir);
      vec3 d = normalize(p + dir * max(min(far.x, min(far.y, far.z)), 0.0));
      vec2 uvRoom = vec2(atan(d.z, d.x) / 6.2831853, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265);
      return textureLod(uRoom, uvRoom, rough * 7.0).rgb;
    }

    float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float noise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = smoothstep(0.0, 1.0, fract(p));
      vec2 e = vec2(0.0, 1.0);
      return mix(
        mix(mix(hash(i), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
        mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y), f.z);
    }
    void main() {
      // 나뭇결과 천의 결. 멀리 있어 한 칸이 픽셀보다 작아지면 지글거리지 않게 없앤다
      float detail = 1.0 - smoothstep(0.4, 1.0, length(fwidth(vGrain.xyz)));
      float pattern = (noise(vGrain.xyz) + 0.5 * noise(vGrain.xyz * vec3(2.3))) / 1.5 - 0.5;
      vec3 albedo = vAlbedo * (1.0 + pattern * vGrain.w * detail);
      vec3 result = albedo * vLight;
      if (uUseRoomLight && vRoughness < 0.99) {
        vec3 eye = normalize(vWorld); // 카메라가 원점이다
        vec3 n = normalize(vNormal);
        // 프레넬: 정면에서는 4%만 비치고, 비스듬히 볼수록 많이 비친다
        float grazing = pow(1.0 - clamp(-dot(eye, n), 0.0, 1.0), 5.0);
        float mirror = 0.04 + (max(1.0 - vRoughness, 0.04) - 0.04) * grazing;
        result = result * (1.0 - mirror) + reflectedRoom(vWorld, eye, n, vRoughness) * mirror * vOpenness;
      }
      gl_FragColor = vec4(toDisplay(result), 1.0);
    }
  `,
};
