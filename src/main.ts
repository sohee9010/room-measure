import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import truthPhoto from './assets/truth.jpg';
import roomLight from './assets/room-light.hdr?inline';
import roomPhoto from './assets/room.jpg';
import { buildGeometry, createSpec, shadowParts, type FurnitureKind, type FurnitureSpec, type MattressSize } from './furniture';
import { DEFAULT_DISTANCE, sampleLights, type LightSample, type Panorama, type RoomBounds } from './lighting';
import { calibrateHeight, distance, errorPercent, floorPoint } from './measure';
import { DEFAULT_LAYOUT, SAMPLE_ROOM, type Placement } from './scene-data';
import { FURNITURE_LIGHTS, FURNITURE_LIGHTS_FAST, furnitureBakeShader, furnitureShader, LIGHTMAP_WIDTH, MAX_BOXES, SURFACE_LIGHTS, SURFACE_LIGHTS_FAST, surfaceBakeShader, surfaceShader } from './shaders';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const view = $('view');
const label = $('label');
const message = $('message');
const heightInput = $<HTMLInputElement>('height');
const actualInput = $<HTMLInputElement>('actual');
const calibrateButton = $<HTMLButtonElement>('calibrate');
const measureButton = $('measure');
const mattressInput = $<HTMLSelectElement>('mattress');

type Stage = 'plain' | 'shadow' | 'full' | 'truth';
const STAGE_NOTE: Record<Stage, string> = {
  plain: '방과 상관없는 기본 조명이에요. 그래서 가구가 떠 보여요.',
  shadow: '가구가 가린 빛만큼 바닥과 벽을 어둡게 했어요.',
  full: '사진에서 찾은 창문과 조명으로 가구도 비춰요.',
  truth: 'Blender로 가구까지 넣어 계산한 이미지예요. 처음 배치와 비교하세요.',
};
const STAGE_NAME: Record<Stage, string> = { plain: '기본 조명', shadow: '그림자', full: '방의 빛', truth: '정답' };
let stage: Stage = 'full';

// ── 1. 장면: 카메라를 큰 구의 한가운데 두고, 구 안쪽에 360° 사진을 붙인다 ──
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(95, 1, 0.05, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0xddd8cf); // 사진이 오기 전에 보이는 배경색
view.prepend(renderer.domElement);
const canvas = renderer.domElement;

const sphere = new THREE.SphereGeometry(50, 64, 32);
sphere.scale(-1, 1, 1); // 뒤집어서 안쪽 면이 보이게 한다
const photoMaterial = new THREE.MeshBasicMaterial({ depthWrite: false });
const photoMesh = new THREE.Mesh(sphere, photoMaterial);
photoMesh.renderOrder = -2;
scene.add(photoMesh);

let photo: THREE.Texture | null = null;
let truth: THREE.Texture | null = null;
/** 내 사진을 열면 방의 벽 위치를 모르므로 null이 된다 */
let isSample = true;
let panorama: Panorama | null = null;

function drawToCanvas(image: HTMLImageElement, width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const context = c.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, width, height);
  return { c, context };
}

async function loadTexture(url: string) {
  const image = await new THREE.ImageLoader().loadAsync(url);
  // 휴대폰 사진은 GPU 한계보다 클 수 있어서 줄여서 올린다
  const scale = Math.min(1, renderer.capabilities.maxTextureSize / image.width, 8192 / image.width);
  const { c } = drawToCanvas(image, Math.round(image.width * scale), Math.round(image.height * scale));
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { image, texture };
}

/** 일반 사진은 창문이 하얗게 날아가 실제 밝기를 모른다. 거의 흰색이면 8배 밝다고 어림한다. */
function panoramaFromPhoto(image: HTMLImageElement): Panorama {
  const width = 256;
  const height = 128;
  const pixels = drawToCanvas(image, width, height).context.getImageData(0, 0, width, height).data;
  const data = new Float32Array(pixels.length);
  const color = new THREE.Color();
  for (let i = 0; i < pixels.length; i += 4) {
    color.setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, THREE.SRGBColorSpace);
    const boost = Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 248 ? 8 : 1;
    data.set([color.r * boost + 1e-4, color.g * boost + 1e-4, color.b * boost + 1e-4, 1], i);
  }
  return { width, height, data };
}

function roomBounds(): RoomBounds | null {
  if (!isSample) return null;
  // 카메라 높이를 바꾸면 사진 속 방 전체가 같은 비율로 커지거나 작아진다
  const k = cameraHeight() / SAMPLE_ROOM.cameraHeight;
  const { x0, x1, z0, z1, ceiling } = SAMPLE_ROOM.bounds;
  return { x0: x0 * k, x1: x1 * k, z0: z0 * k, z1: z1 * k, ceiling: ceiling * k };
}

function cameraHeight() {
  return heightInput.valueAsNumber > 0 ? heightInput.valueAsNumber : SAMPLE_ROOM.cameraHeight;
}

// ── 2. 조명: 사진의 밝은 곳을 전구로 바꿔서 GPU에 넘긴다 ──
function dataTexture(width: number, height: number) {
  const texture = new THREE.DataTexture(
    new Float32Array(width * height * 4), width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}
const boxTexture = dataTexture(MAX_BOXES, 3);
const sharedUniforms = {
  uBoxes: { value: boxTexture },
  uBoxCount: { value: 0 },
  uAverageLight: { value: new THREE.Vector3() },
};
const lightSet = (count: number) => ({ uLights: { value: dataTexture(count, 3) }, uLightCount: { value: count } });
const surfaceLights = lightSet(SURFACE_LIGHTS);
const surfaceLightsFast = lightSet(SURFACE_LIGHTS_FAST);
const furnitureLights = lightSet(FURNITURE_LIGHTS);
const furnitureLightsFast = lightSet(FURNITURE_LIGHTS_FAST);

/** 가구 표면에 비칠 방. 밉맵으로 단계별로 흐린 사진을 미리 만들어 둔다. */
const reflection = {
  uRoom: { value: null as THREE.DataTexture | null },
  uRoomMin: { value: new THREE.Vector3() },
  uRoomMax: { value: new THREE.Vector3() },
};

function updateReflection({ width, height, data }: Panorama) {
  const texture = new THREE.DataTexture(
    Uint16Array.from(data, (value) => THREE.DataUtils.toHalfFloat(Math.min(value, 65000))), width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  reflection.uRoom.value?.dispose();
  reflection.uRoom.value = texture;
  const far = DEFAULT_DISTANCE;
  const { x0, x1, z0, z1, ceiling } = roomBounds() ?? { x0: -far, x1: far, z0: -far, z1: far, ceiling: far };
  reflection.uRoomMin.value.set(x0, -cameraHeight(), z0);
  reflection.uRoomMax.value.set(x1, ceiling, z1);
}

function updateLights() {
  if (!panorama) return;
  updateReflection(panorama);
  for (const set of [surfaceLights, surfaceLightsFast, furnitureLightsFast, furnitureLights]) {
    const samples = sampleLights(panorama, set.uLightCount.value, cameraHeight(), roomBounds());
    writeLights(set.uLights.value, samples);
    // 전구를 모두 더해 구의 넓이(4π)로 나누면 방의 평균 밝기가 된다
    const average = sharedUniforms.uAverageLight.value.set(0, 0, 0);
    for (const { color } of samples) average.add(new THREE.Vector3(...color));
    average.divideScalar(4 * Math.PI);
  }
}

function writeLights(texture: THREE.DataTexture, samples: LightSample[]) {
  const data = texture.image.data as Float32Array;
  const count = samples.length;
  samples.forEach(({ position: p, normal: n, color, solidAngle }, i) => {
    const d2 = p.x * p.x + p.y * p.y + p.z * p.z;
    const facing = -(n.x * p.x + n.y * p.y + n.z * p.z) / Math.sqrt(d2);
    data.set([p.x, p.y, p.z, d2], i * 4);
    data.set([...color, solidAngle], (count + i) * 4);
    data.set([n.x, n.y, n.z, Math.max(facing, 0.05)], (count * 2 + i) * 4);
  });
  texture.needsUpdate = true;
}

// ── 3. 바닥과 벽: 가구가 가린 비율을 작은 그림으로 만들어 사진에 곱한다 ──
interface Surface {
  target: THREE.WebGLRenderTarget;
  /** 가구를 끄는 동안 쓰는 절반 해상도 그림 */
  targetFast: THREE.WebGLRenderTarget;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  origin: THREE.Vector3;
  u: THREE.Vector3;
  v: THREE.Vector3;
  normal: THREE.Vector3;
}
let surfaces: Surface[] = [];
const bakeMaterial = new THREE.ShaderMaterial({
  ...surfaceBakeShader,
  uniforms: { ...sharedUniforms, ...lightSet(1), uOrigin: { value: null }, uAxisU: { value: null }, uAxisV: { value: null }, uNormal: { value: null } },
});
const bakeScene = new THREE.Scene();
const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMaterial);
bakeQuad.frustumCulled = false;
bakeScene.add(bakeQuad);

function buildSurfaces() {
  for (const { target, targetFast, mesh } of surfaces) {
    target.dispose();
    targetFast.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
    scene.remove(mesh);
  }
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const floor = -cameraHeight();
  const room = roomBounds();
  const planes: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  if (room) {
    const { x0, x1, z0, z1, ceiling } = room;
    const closetX = SAMPLE_ROOM.closetX * (cameraHeight() / SAMPLE_ROOM.cameraHeight);
    planes.push(
      [v(x0, floor, z1), v(x1 - x0, 0, 0), v(0, 0, z0 - z1)],
      [v(x0, floor, z1), v(0, 0, z0 - z1), v(0, ceiling - floor, 0)],
      [v(x1, floor, z0), v(0, 0, z1 - z0), v(0, ceiling - floor, 0)],
      [v(x0, floor, z0), v(x1 - x0, 0, 0), v(0, ceiling - floor, 0)],
      [v(closetX, floor, z1), v(x0 - closetX, 0, 0), v(0, ceiling - floor, 0)],
    );
  } else {
    planes.push([v(-4, floor, 4), v(8, 0, 0), v(0, 0, -8)]);
  }
  surfaces = planes.map(([origin, u, w]) => {
    // 1미터를 몇 칸으로 그릴지
    const createTarget = (cells: number) => new THREE.WebGLRenderTarget(
      Math.round(u.length() * cells), Math.round(w.length() * cells), { depthBuffer: false, type: THREE.HalfFloatType });
    const target = createTarget(60);
    const targetFast = createTarget(30);
    const geometry = new THREE.BufferGeometry();
    const corners = [origin, origin.clone().add(u), origin.clone().add(u).add(w), origin.clone().add(w)];
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flatMap((c) => c.toArray()), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const material = new THREE.ShaderMaterial({
      ...surfaceShader,
      uniforms: { uRatio: { value: target.texture }, uPhoto: { value: photo } },
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = -1;
    scene.add(mesh);
    return { target, targetFast, mesh, origin, u, v: w, normal: u.clone().cross(w).normalize() };
  });
}

/** 다음에 그릴 때 그림자를 새로 만들지, 만든다면 어떤 품질로 만들지 */
let bakeNeeded: 'none' | 'fast' | 'fine' = 'none';
let settleTimer = 0;

/** 가구가 움직이는 동안은 가볍게 만들고, 멈추고 0.15초가 지나면 정밀하게 다시 만든다. */
function requestBake() {
  bakeNeeded = 'fast';
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    bakeNeeded = 'fine';
    requestRender();
  }, 150);
  requestRender();
}

function useLights({ uniforms }: THREE.ShaderMaterial, set: ReturnType<typeof lightSet>) {
  uniforms.uLights.value = set.uLights.value;
  uniforms.uLightCount.value = set.uLightCount.value;
}

function bakeSurfaces() {
  const fine = bakeNeeded === 'fine';
  useLights(bakeMaterial, fine ? surfaceLights : surfaceLightsFast);
  useLights(furnitureBakeMaterial, fine ? furnitureLights : furnitureLightsFast);
  bakeNeeded = 'none';
  for (const { target, targetFast, mesh, origin, u, v, normal } of surfaces) {
    const canvas = fine ? target : targetFast;
    mesh.material.uniforms.uRatio.value = canvas.texture;
    const uniforms = bakeMaterial.uniforms;
    uniforms.uOrigin.value = origin;
    uniforms.uAxisU.value = u;
    uniforms.uAxisV.value = v;
    uniforms.uNormal.value = normal;
    renderer.setRenderTarget(canvas);
    renderer.render(bakeScene, camera);
  }
  for (const { mesh, points, target } of items) {
    furnitureBakeMaterial.uniforms.uSize.value.set(target.width, target.height);
    points.matrixWorld.copy(mesh.matrixWorld);
    renderer.setRenderTarget(target);
    renderer.render(points, camera);
  }
  renderer.setRenderTarget(null);
}

// ── 4. 가구 ──
interface Item extends Placement {
  spec: FurnitureSpec;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 꼭짓점마다 받는 빛을 target에 찍는 점들 */
  points: THREE.Points;
  target: THREE.WebGLRenderTarget;
}
const items: Item[] = [];
let selected: Item | null = null;
const useRoomLight = { value: true };
const furnitureBakeMaterial = new THREE.ShaderMaterial({
  ...furnitureBakeShader,
  uniforms: { ...sharedUniforms, ...lightSet(1), uSize: { value: new THREE.Vector2() } },
  depthTest: false,
  depthWrite: false,
});

function createMesh(spec: FurnitureSpec): Pick<Item, 'mesh' | 'points' | 'target'> {
  const geometry = buildGeometry(spec);
  const count = geometry.getAttribute('position').count;
  const target = new THREE.WebGLRenderTarget(LIGHTMAP_WIDTH, Math.ceil(count / LIGHTMAP_WIDTH), {
    depthBuffer: false,
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  const material = new THREE.ShaderMaterial({
    ...furnitureShader,
    vertexColors: true,
    uniforms: { ...reflection, uUseRoomLight: useRoomLight, uStoredLight: { value: target.texture } },
  });
  const dots = new THREE.BufferGeometry();
  dots.setAttribute('position', geometry.getAttribute('position'));
  dots.setAttribute('normal', geometry.getAttribute('normal'));
  const points = new THREE.Points(dots, furnitureBakeMaterial);
  points.frustumCulled = false;
  points.matrixAutoUpdate = false;
  points.matrixWorldAutoUpdate = false;
  return { mesh: new THREE.Mesh(geometry, material), points, target };
}
const outline = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffa62b }));
scene.add(outline);

/** 돌아간 가구가 가로, 세로로 차지하는 폭의 절반 */
function halfExtent({ spec, angle }: Item) {
  const c = Math.abs(Math.cos(THREE.MathUtils.degToRad(angle)));
  const s = Math.abs(Math.sin(THREE.MathUtils.degToRad(angle)));
  const [w, d] = spec.footprint;
  return { x: (w * c + d * s) / 2, z: (w * s + d * c) / 2 };
}

/** 내 사진은 벽을 모른다. 전구를 놓은 거리에 울타리를 친다. 전구 바깥으로 나가면 빛을 못 받아 까맣게 된다. */
const FENCE = { x0: -DEFAULT_DISTANCE, x1: DEFAULT_DISTANCE, z0: -DEFAULT_DISTANCE, z1: DEFAULT_DISTANCE };

/** 가구가 벽이나 울타리를 넘지 않게 한다. 방보다 크면 false */
function keepInRoom(item: Item): boolean {
  const room = roomBounds() ?? FENCE;
  const half = halfExtent(item);
  const gap = 0.012; // 걸레받이 두께
  const fits = 2 * (half.x + gap) <= room.x1 - room.x0 && 2 * (half.z + gap) <= room.z1 - room.z0;
  if (fits) {
    item.x = THREE.MathUtils.clamp(item.x, room.x0 + half.x + gap, room.x1 - half.x - gap);
    item.z = THREE.MathUtils.clamp(item.z, room.z0 + half.z + gap, room.z1 - half.z - gap);
  }
  return fits;
}

function addItem(placement: Placement): Item | null {
  const spec = createSpec(placement.kind, placement.mattress);
  const used = items.reduce((n, item) => n + shadowParts(item.spec).length, 0);
  if (used + shadowParts(spec).length > MAX_BOXES) {
    message.textContent = '더 놓으려면 가구를 하나 빼주세요';
    return null;
  }
  const item: Item = { ...placement, spec, ...createMesh(spec) };
  items.push(item);
  scene.add(item.mesh);
  return item;
}

function removeItem(item: Item) {
  items.splice(items.indexOf(item), 1);
  scene.remove(item.mesh);
  item.mesh.geometry.dispose();
  item.mesh.material.dispose();
  item.points.geometry.dispose();
  item.target.dispose();
  if (selected === item) select(null);
}

function loadDefaultLayout() {
  while (items.length) removeItem(items[0]);
  DEFAULT_LAYOUT.forEach(addItem);
}

function select(item: Item | null) {
  selected = item;
  $('selected').hidden = !item;
  if (!item) return;
  const [w, d] = item.spec.footprint;
  mattressInput.hidden = item.kind !== 'bed';
  mattressInput.value = item.mattress;
  $('selected-name').textContent = `${item.spec.name} ${w.toFixed(2)} × ${d.toFixed(2)} m`;
}

/** 가구가 바뀔 때마다: 위치를 반영하고, 상자 목록을 GPU에 넘기고, 그림자를 다시 만든다. */
function updateFurniture() {
  const floor = -cameraHeight();
  const data = boxTexture.image.data as Float32Array;
  let count = 0;
  let allFit = true;
  for (const item of items) {
    allFit = keepInRoom(item) && allFit;
    const yaw = THREE.MathUtils.degToRad(item.angle);
    item.mesh.position.set(item.x, floor, item.z);
    item.mesh.rotation.y = yaw;
    item.mesh.updateMatrixWorld();
    for (const { center, size, color } of shadowParts(item.spec)) {
      const c = new THREE.Vector3(...center).applyMatrix4(item.mesh.matrixWorld);
      data.set([c.x, c.y, c.z, Math.cos(yaw)], count * 4);
      data.set([size[0] / 2, size[1] / 2, size[2] / 2, Math.sin(yaw)], (MAX_BOXES + count) * 4);
      data.set(new THREE.Color(color).toArray(), (MAX_BOXES * 2 + count) * 4);
      count++;
    }
  }
  boxTexture.needsUpdate = true;
  sharedUniforms.uBoxCount.value = count;
  if (!allFit) message.textContent = '이 방향으로는 방에 들어가지 않아요';

  if (selected) {
    const [w, d] = selected.spec.footprint;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) =>
      new THREE.Vector3((x * w) / 2, 0.004, (z * d) / 2).applyMatrix4(selected!.mesh.matrixWorld));
    outline.geometry.dispose();
    outline.geometry = new THREE.BufferGeometry().setFromPoints(corners);
  }
  requestBake();
}

/** 방 크기나 조명이 바뀌었을 때 전부 다시 계산한다. */
function rebuildRoom() {
  updateLights();
  buildSurfaces();
  updateFurniture();
}

// ── 5. 그리기: 바뀐 게 있을 때만 그려서 배터리를 아낀다 ──
// 처음 시점: 책상, 의자, 침대가 한눈에 들어오는 방향
let yaw = 189;
let pitch = -39;
let zoomed = false;
let frame = 0;

function requestRender() {
  if (!frame) frame = requestAnimationFrame(render);
}

function render() {
  frame = 0;
  if (bakeNeeded !== 'none') bakeSurfaces();
  const y = THREE.MathUtils.degToRad(yaw);
  const p = THREE.MathUtils.degToRad(pitch);
  camera.lookAt(Math.cos(y) * Math.cos(p), Math.sin(p), Math.sin(y) * Math.cos(p));
  camera.updateMatrixWorld();

  if (isSplit()) {
    // 같은 장면을 두 번 그린다. 가위(scissor)로 잘라 왼쪽은 '기본 조명', 오른쪽은 고른 단계만 남긴다
    const { clientWidth: w, clientHeight: h } = view;
    const x = Math.round(w * splitAt);
    renderer.setScissorTest(true);
    renderer.setScissor(0, 0, x, h);
    drawStage('plain');
    renderer.setScissor(x, 0, w - x, h);
    drawStage(stage);
    renderer.setScissorTest(false);
  } else {
    drawStage(stage);
  }
  placeDivider();
  placeLabel();
}

function drawStage(target: Stage) {
  const isTruth = target === 'truth';
  const map = isTruth && truth ? truth : photo;
  if (photoMaterial.map !== map) {
    // 사진이 처음 생길 때만 셰이더를 다시 만든다. 사진끼리 바꿀 때는 필요 없다
    if (!photoMaterial.map || !map) photoMaterial.needsUpdate = true;
    photoMaterial.map = map;
  }
  photoMesh.visible = map !== null;
  for (const { mesh } of surfaces) mesh.visible = target === 'shadow' || target === 'full';
  for (const { mesh } of items) mesh.visible = !isTruth;
  useRoomLight.value = target === 'full';
  outline.visible = selected !== null && !isTruth;
  renderer.render(scene, camera);
}

// 전후 비교: 가운데 손잡이를 밀어 '기본 조명'과 고른 단계를 견준다
let comparing = true;
let splitAt = 0.5;

/** '기본 조명'끼리는 비교할 게 없고, 길이를 잴 때는 손잡이가 클릭을 막아서 나누지 않는다. */
function isSplit() {
  return photo !== null && comparing && stage !== 'plain' && !measuring;
}

function placeDivider() {
  $('divider').hidden = !isSplit();
  $('divider').style.left = `${splitAt * 100}%`;
  $('after-name').textContent = STAGE_NAME[stage];
  $('knob').setAttribute('aria-valuenow', String(Math.round(splitAt * 100)));
}

function moveSplit(next: number) {
  splitAt = THREE.MathUtils.clamp(next, 0.05, 0.95);
  requestRender();
}

function resize() {
  const { clientWidth: w, clientHeight: h } = view;
  camera.aspect = w / h;
  // 넓은 화면에서 양옆이 늘어나 보이지 않게, 처음 시야를 가로 폭에 맞춘다
  if (!zoomed) camera.fov = Math.min(95, THREE.MathUtils.radToDeg(2 * Math.atan(1.65 / camera.aspect)));
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  render();
}

function setStage(next: Stage) {
  stage = next;
  document.querySelector<HTMLInputElement>(`input[value='${next}']`)!.checked = true;
  $('stage-note').textContent = STAGE_NOTE[next];
  if (next === 'truth') select(null);
  requestRender();
}

// ── 6. 거리 재기: 클릭한 '방향'을 저장하고, 바닥 좌표는 높이가 바뀔 때마다 다시 구한다 ──
let measuring = false;
const directions: THREE.Vector3[] = [];
const accent = new THREE.MeshBasicMaterial({ color: 0xff5a1f, depthTest: false });
const markers = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16), accent));
const line = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 8), accent);
scene.add(...markers, line);
for (const mesh of [...markers, line]) mesh.renderOrder = 1;
let measured: number | null = null;

/** 화면의 한 점을 바라보는 방향. 카메라가 원점에 있어서 그대로 방향이 된다. */
function directionAt(clientX: number, clientY: number) {
  const box = canvas.getBoundingClientRect();
  return new THREE.Vector3(
    ((clientX - box.left) / box.width) * 2 - 1,
    -((clientY - box.top) / box.height) * 2 + 1,
    0.5,
  ).unproject(camera).normalize();
}

function addPoint(direction: THREE.Vector3) {
  if (!floorPoint(direction, 1)) {
    message.textContent = '바닥을 클릭해주세요';
    return;
  }
  if (directions.length === 2) directions.length = 0;
  directions.push(direction);
  updateMeasure();
}

function setMeasuring(on: boolean) {
  measuring = on;
  measureButton.setAttribute('aria-pressed', String(on));
  view.classList.toggle('measuring', on);
  $('measure-panel').hidden = !on;
  if (on) select(null);
  directions.length = 0;
  updateMeasure();
}

function updateMeasure() {
  const height = cameraHeight();
  const points = directions.map((d) => {
    const p = floorPoint(d, height)!;
    return new THREE.Vector3(p.x, p.y, p.z);
  });
  markers.forEach((marker, i) => {
    marker.visible = i < points.length;
    if (points[i]) marker.position.copy(points[i]);
  });
  measured = points.length === 2 ? distance(points[0], points[1]) : null;
  line.visible = measured !== null && measured > 0;
  if (line.visible) {
    const [a, b] = points;
    line.position.copy(a).add(b).divideScalar(2);
    line.scale.y = measured!;
    line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  }
  message.textContent = measuring
    ? ['바닥에서 시작점을 클릭하세요', '끝점을 클릭하세요', '다시 클릭하면 새로 재요'][points.length]
    : '';
  updateError();
  requestRender();
}

function updateError() {
  const actual = actualInput.valueAsNumber;
  const ready = measured !== null && measured > 0 && actual > 0;
  $('error').textContent = ready ? `오차 ${errorPercent(measured!, actual).toFixed(1)}%` : '';
  calibrateButton.disabled = !ready;
}

/** 방금 잰 선의 실제 길이를 기준으로 카메라 높이를 고친다. */
function calibrate() {
  const height = calibrateHeight(cameraHeight(), measured!, actualInput.valueAsNumber);
  heightInput.value = height.toFixed(3);
  // 기준으로 쓴 선은 당연히 오차가 0%라서 검증이 안 된다. 지우고 다른 곳을 재게 한다.
  actualInput.value = '';
  directions.length = 0;
  rebuildRoom();
  updateMeasure();
  message.textContent = `카메라 높이를 ${height.toFixed(2)}m로 맞췄어요. 다른 곳을 재서 확인하세요`;
}

function placeLabel() {
  const p = line.position.clone().project(camera);
  const show = line.visible && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
  label.hidden = !show;
  if (!show) return;
  label.textContent = `${measured!.toFixed(2)} m`;
  label.style.left = `${((p.x + 1) / 2) * view.clientWidth}px`;
  label.style.top = `${((1 - p.y) / 2) * view.clientHeight}px`;
}

// ── 7. 입력: 가구를 잡으면 옮기고, 아니면 둘러본다 ──
const raycaster = new THREE.Raycaster();
interface Drag {
  id: number; x: number; y: number; yaw: number; pitch: number; moved: boolean;
  item: Item | null; offsetX: number; offsetZ: number;
}
let drag: Drag | null = null;

canvas.addEventListener('pointerdown', (e) => {
  if (drag || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const direction = directionAt(e.clientX, e.clientY);
  let item: Item | null = null;
  let offsetX = 0;
  let offsetZ = 0;
  if (!measuring && stage !== 'truth') {
    raycaster.set(camera.position, direction);
    const hit = raycaster.intersectObjects(items.map((i) => i.mesh))[0];
    item = items.find((i) => i.mesh === hit?.object) ?? null;
    const p = floorPoint(direction, cameraHeight());
    if (item && p) {
      offsetX = item.x - p.x;
      offsetZ = item.z - p.z;
    }
    select(item);
    message.textContent = '';
    updateFurniture();
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, pitch, moved: false, item, offsetX, offsetZ };
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  if (!drag.moved) return;
  if (drag.item) {
    const p = floorPoint(directionAt(e.clientX, e.clientY), cameraHeight());
    if (!p) return;
    drag.item.x = p.x + drag.offsetX;
    drag.item.z = p.z + drag.offsetZ;
    updateFurniture();
    return;
  }
  const degreesPerPixel = camera.fov / view.clientHeight;
  yaw = drag.yaw - dx * degreesPerPixel;
  pitch = THREE.MathUtils.clamp(drag.pitch + dy * degreesPerPixel, -85, 85);
  requestRender();
});

canvas.addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved && measuring) addPoint(directionAt(e.clientX, e.clientY));
  drag = null;
});
canvas.addEventListener('pointercancel', () => (drag = null));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomed = true;
  camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.03, 30, 95);
  camera.updateProjectionMatrix();
  requestRender();
}, { passive: false });

const knob = $('knob');
knob.addEventListener('pointerdown', (e) => knob.setPointerCapture(e.pointerId));
knob.addEventListener('pointermove', (e) => {
  if (!knob.hasPointerCapture(e.pointerId)) return;
  const box = view.getBoundingClientRect();
  moveSplit((e.clientX - box.left) / box.width);
});
knob.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  moveSplit(splitAt + (e.key === 'ArrowLeft' ? -0.05 : 0.05));
});
$('compare').addEventListener('click', () => {
  comparing = !comparing;
  $('compare').setAttribute('aria-pressed', String(comparing));
  // '기본 조명'을 보던 중에 켜면 견줄 상대가 필요하다
  if (comparing && stage === 'plain') setStage('full');
  requestRender();
});

function turn(degrees: number) {
  if (!selected) return;
  message.textContent = '';
  selected.angle += degrees;
  updateFurniture();
}

$('turn-left').addEventListener('click', () => turn(15));
$('turn-right').addEventListener('click', () => turn(-15));
$('remove').addEventListener('click', () => {
  if (!selected) return;
  removeItem(selected);
  updateFurniture();
});
/** 고른 침대를 같은 자리에서 다른 크기로 바꾼다. */
mattressInput.addEventListener('change', () => {
  if (!selected) return;
  const { kind, x, z, angle } = selected;
  removeItem(selected);
  select(addItem({ kind, x, z, angle, mattress: mattressInput.value as MattressSize }));
  updateFurniture();
});
$('stage').addEventListener('change', (e) => setStage((e.target as HTMLInputElement).value as Stage));
document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((button) =>
  button.addEventListener('click', () => {
    if (measuring) setMeasuring(false);
    if (stage === 'truth') setStage('full');
    message.textContent = '';
    // 지금 보고 있는 쪽 바닥에, 앞면이 이쪽을 보게 놓는다. 벽과 나란하도록 90도 단위로 맞춘다
    const y = THREE.MathUtils.degToRad(yaw);
    const item = addItem({
      kind: button.dataset.add as FurnitureKind,
      mattress: 'superSingle',
      x: Math.cos(y) * 1.3,
      z: Math.sin(y) * 1.3,
      angle: Math.round(THREE.MathUtils.radToDeg(Math.atan2(-Math.cos(y), -Math.sin(y))) / 90) * 90,
    });
    if (item) select(item);
    updateFurniture();
  }));
$('layout-reset').addEventListener('click', () => {
  message.textContent = '';
  loadDefaultLayout();
  updateFurniture();
});
measureButton.addEventListener('click', () => setMeasuring(!measuring));
heightInput.addEventListener('input', () => {
  rebuildRoom();
  updateMeasure();
});
actualInput.addEventListener('input', updateError);
calibrateButton.addEventListener('click', calibrate);

$<HTMLInputElement>('photo').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const { image, texture } = await loadTexture(url);
    photo?.dispose();
    photo = texture;
    isSample = false;
    panorama = panoramaFromPhoto(image);
    $('truth-option').hidden = true;
    if (stage === 'truth') setStage('full');
    setMeasuring(true);
    rebuildRoom();
    message.textContent = Math.abs(image.width / image.height - 2) > 0.02
      ? '가로세로 2:1인 360° 사진이 아니라서 크기가 틀릴 수 있어요'
      : '먼저 실제 길이를 아는 바닥 두 점을 클릭하세요';
  } catch {
    message.textContent = '이 사진은 열 수 없어요. JPG나 PNG로 바꿔서 올려주세요';
  } finally {
    URL.revokeObjectURL(url);
    input.value = '';
  }
});

// ── 8. 시작 ──
/** 조명 데이터는 코드 안에 글자(base64)로 들어 있다. 네트워크 요청 없이 바로 푼다. */
function readRoomLight() {
  const text = atob(roomLight.split(',')[1]);
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  return new HDRLoader().setDataType(THREE.FloatType).parse(bytes.buffer);
}

async function start() {
  const [room, hdr] = await Promise.all([
    loadTexture(roomPhoto),
    readRoomLight(),
  ]);
  photo = room.texture;
  const source = hdr.data as Float32Array;
  panorama = {
    width: hdr.width!,
    height: hdr.height!,
    data: source.map((value) => value * SAMPLE_ROOM.exposure),
  };
  loadDefaultLayout();
  rebuildRoom();
  message.textContent = '';
  truth = (await loadTexture(truthPhoto)).texture;
  requestRender();
}

setStage('full');
setMeasuring(false);
message.textContent = '방을 불러오는 중이에요';
new ResizeObserver(resize).observe(view);
start().catch(() => (message.textContent = '방 이미지를 불러오지 못했어요. 새로고침해주세요'));
