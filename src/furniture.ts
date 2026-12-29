// 코드로 만드는 가구. 모든 가구는 모서리가 둥근 상자 여러 개로 이루어진다.
// 상자를 가늘게, 기울게, 휘게 다듬어서 다리와 등받이를 만든다.
// 상자로만 만들면 그림자 계산(shaders.ts)이 "빛이 상자에 막히는가?" 하나로 끝난다.

import * as THREE from 'three';
import { dropDuvet, type Drape } from './cloth';

export type FurnitureKind = 'bed' | 'desk' | 'chair' | 'shelf';

export interface Part {
  /** 가구 기준 중심 위치(m). y=0이 바닥 */
  center: [number, number, number];
  size: [number, number, number];
  radius: number;
  color: number;
  /** 아래쪽 끝의 굵기 비율. 0.6이면 아래로 갈수록 60%까지 가늘어진다 */
  taper?: number;
  /** 아래 끝에서 위 끝까지 x, z로 기울어진 거리(m) */
  lean?: [number, number];
  /** 양옆 끝이 앞(+z)으로 휘어 나온 거리(m) */
  bow?: number;
  /** 천의 구김 세기. 1이면 이불, 작을수록 빳빳하다 */
  wrinkle?: number;
  /** 베개처럼 가운데는 통통하고 가장자리는 납작하게 */
  puff?: boolean;
  /** 'look'은 보이기만 하고, 'shadow'는 그림자만 만든다. 책 여러 권의 그림자를 상자 하나로 대신할 때 쓴다 */
  only?: 'look' | 'shadow';
}

export interface FurnitureSpec {
  name: string;
  /** 바닥에서 차지하는 가로, 세로(m) */
  footprint: [number, number];
  parts: Part[];
  /** 매트리스 위에 떨어뜨릴 이불 */
  duvet?: Drape;
}

const WOOD = 0xb5906a;
const WOOD_DARK = 0x94714f;
const LINEN = 0xe6e0d4;
const SAGE = 0x7f9480;
const BRASS = 0xa98b56;
const GRAPHITE = 0x3b3d40;
const PAPER = 0xe9e4d8;
const COTTON = 0xf1eee7;
const OATMEAL = 0xcbbfae;

/** 표면의 거칠기. 낮을수록 방이 또렷하게 비친다. 천(1)은 비치지 않는다 */
const ROUGHNESS: Record<number, number> = {
  [WOOD]: 0.45, [WOOD_DARK]: 0.45, [GRAPHITE]: 0.35, [BRASS]: 0.3,
  [SAGE]: 1, [LINEN]: 1, [COTTON]: 1, [OATMEAL]: 1,
};
const PRINT_ROUGHNESS = 0.6; // 책 표지, 바구니 등 나머지

const part = (
  center: Part['center'], size: Part['size'], color: number, radius = 0.006,
): Part => ({ center, size, color, radius });

/** 아래로 가늘어지면서 바깥으로 벌어지는 네 다리. w, d는 바닥에서 바깥쪽 끝까지의 폭이다. */
const taperedLegs = (w: number, d: number, h: number, t: number, splay: number, color: number): Part[] =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({
    ...part([sx * (w - t - splay) / 2, h / 2, sz * (d - t - splay) / 2], [t, h, t], color, 0.007),
    taper: 0.6,
    lean: [-sx * splay, -sz * splay],
  }));

const look = (p: Part): Part => ({ ...p, only: 'look' });

/** 매트리스 크기를 넣으면 프레임까지 포함한 침대를 만든다. 머리 쪽이 -z */
export function bed(width: number, length: number): FurnitureSpec {
  // 이불이 옆과 발치로 늘어지는 만큼 바닥 크기에 여유를 둔다
  const w = width + 0.24;
  const d = length + 0.22;
  const frame = width + 0.03;
  const head = -d / 2 + 0.06;
  const foot = head + length;
  const middle = (head + foot) / 2;
  const pillows = width >= 1.4 ? [-width / 4, width / 4] : [0];
  const pillowWidth = width >= 1.4 ? width * 0.45 : Math.min(0.72, width * 0.7);
  const start = head + 0.5;
  return {
    name: '침대',
    footprint: [w, d],
    duvet: { halfWidth: width / 2 + 0.01, top: 0.465, head, foot, start, overhang: 0.27, limitX: w / 2 - 0.055, limitZ: d / 2 - 0.055 },
    parts: [
      { ...part([0, 0.5, -d / 2 + 0.03], [frame + 0.04, 0.84, 0.034], WOOD, 0.014), lean: [0, -0.02] },
      part([0, 0.215, middle], [frame, 0.12, length], WOOD, 0.014),
      ...taperedLegs(frame - 0.06, length - 0.1, 0.16, 0.055, 0.01, WOOD_DARK).map((p): Part => ({ ...p, center: [p.center[0], p.center[1], p.center[2] + middle] })),
      { ...part([0, 0.37, middle], [width, 0.21, length - 0.02], COTTON, 0.05), wrinkle: 0.15 },
      { ...part([0, 0.37, (start + foot) / 2 + 0.02], [width + 0.08, 0.26, foot - start + 0.04], OATMEAL), only: 'shadow' },
      // 베개는 두 개를 살짝 어긋나게 겹친다
      ...pillows.flatMap((x): Part[] => [
        { ...part([x + 0.015, 0.54, head + 0.235], [pillowWidth, 0.16, 0.44], OATMEAL, 0.07), puff: true, wrinkle: 0.5 },
        { ...part([x - 0.02, 0.655, head + 0.25], [pillowWidth * 0.96, 0.17, 0.43], COTTON, 0.075), puff: true, wrinkle: 0.5 },
      ]),
    ],
  };
}

// 앞쪽(서랍이 열리고 사람이 앉는 쪽)이 +z
const desk: FurnitureSpec = {
  name: '책상',
  footprint: [1.2, 0.6],
  parts: [
    part([0, 0.728, 0], [1.2, 0.024, 0.6], WOOD, 0.009),
    ...taperedLegs(1.16, 0.56, 0.716, 0.05, 0.03, WOOD),
    // 상판을 받치는 테두리
    part([0, 0.681, -0.235], [1.02, 0.07, 0.018], WOOD),
    part([-0.525, 0.681, 0], [0.018, 0.07, 0.44], WOOD),
    part([0.525, 0.681, 0], [0.018, 0.07, 0.44], WOOD),
    // 서랍 두 개: 몸통 앞에 앞판을 조금 띄워 붙여서 틈이 보이게 한다
    part([0, 0.671, -0.005], [1.02, 0.09, 0.44], WOOD_DARK, 0.004),
    ...[-0.255, 0.255].flatMap((x) => [
      look(part([x, 0.671, 0.224], [0.5, 0.084, 0.018], WOOD, 0.004)),
      look(part([x, 0.671, 0.24], [0.11, 0.01, 0.014], BRASS, 0.005)),
    ]),
    // 책상 위 소품: 노트북과 책 두 권
    part([0.02, 0.748, -0.02], [0.31, 0.015, 0.215], GRAPHITE, 0.007),
    look(part([-0.4, 0.755, -0.12], [0.16, 0.028, 0.23], 0x6f7f88, 0.003)),
    look(part([-0.395, 0.78, -0.115], [0.14, 0.021, 0.2], 0xc9a48a, 0.003)),
    { ...part([-0.4, 0.765, -0.12], [0.16, 0.05, 0.23], PAPER), only: 'shadow' },
  ],
};

// 앞쪽이 +z, 등받이가 -z
const chair: FurnitureSpec = {
  name: '의자',
  footprint: [0.46, 0.52],
  parts: [
    ...[-1, 1].flatMap((side): Part[] => [
      { ...part([side * 0.193, 0.21, 0.2], [0.036, 0.42, 0.036], WOOD, 0.008), taper: 0.6, lean: [-side * 0.03, -0.03] },
      // 뒷다리는 아래로는 뒤로 벌어지고, 앉는 판 위로는 등받이 기둥이 되어 뒤로 눕는다
      { ...part([side * 0.193, 0.21, -0.2], [0.036, 0.42, 0.036], WOOD, 0.008), taper: 0.6, lean: [-side * 0.03, 0.03] },
      { ...part([side * 0.178, 0.605, -0.208], [0.032, 0.41, 0.03], WOOD, 0.008), lean: [0, -0.05] },
    ]),
    part([0, 0.418, 0], [0.42, 0.036, 0.41], WOOD, 0.012),
    part([0, 0.455, 0.008], [0.41, 0.052, 0.4], SAGE, 0.025),
    // 몸을 감싸도록 휜 등받이 두 장
    { ...part([0, 0.75, -0.245], [0.42, 0.11, 0.018], WOOD, 0.008), lean: [0, -0.013], bow: 0.03 },
    { ...part([0, 0.61, -0.228], [0.37, 0.05, 0.016], WOOD, 0.007), lean: [0, -0.006], bow: 0.024 },
  ],
};

const BOOK_COLORS = [0x6f7f88, 0xc9a48a, 0xe9e4d8, 0x7f9480, 0x9a5f4c, 0x4a5560, 0xd9c7a0];

/** x0에서 시작해 책을 한 권씩 세운다. 두께와 키는 번호로 정해서 언제나 같은 모양이 나온다. */
function books(x0: number, y: number, count: number, seed: number): Part[] {
  const parts: Part[] = [];
  let x = x0;
  let tallest = 0;
  for (let i = 0; i < count; i++) {
    const k = i * 5 + seed * 3;
    const thick = 0.018 + (k % 4) * 0.006;
    const tall = 0.19 + ((k * 3) % 5) * 0.016;
    const deep = 0.15 + ((k * 2) % 3) * 0.015;
    parts.push(look(part([x + thick / 2, y + tall / 2, 0.12 - deep / 2], [thick - 0.001, tall, deep], BOOK_COLORS[k % 7], 0.003)));
    x += thick;
    tallest = Math.max(tallest, tall);
  }
  // 그림자는 책 한 줄을 상자 하나로 계산한다
  parts.push({ ...part([(x0 + x) / 2, y + tallest * 0.46, 0.04], [x - x0, tallest * 0.92, 0.15], PAPER), only: 'shadow' });
  return parts;
}

const shelf: FurnitureSpec = {
  name: '책장',
  footprint: [0.8, 0.3],
  parts: [
    part([-0.389, 0.64, 0], [0.022, 1.12, 0.3], WOOD),
    part([0.389, 0.64, 0], [0.022, 1.12, 0.3], WOOD),
    part([0, 0.64, -0.142], [0.756, 1.1, 0.01], WOOD_DARK, 0.002),
    ...[0.091, 0.449, 0.807, 1.189].map((y) => part([0, y, 0.004], [0.756, 0.022, 0.284], WOOD)),
    ...taperedLegs(0.76, 0.27, 0.08, 0.036, 0.008, WOOD_DARK),
    ...books(-0.36, 0.46, 9, 1),
    ...books(0.02, 0.818, 8, 2),
    // 수납 바구니, 눕힌 책, 작은 상자
    part([-0.19, 0.2, 0.01], [0.32, 0.19, 0.24], 0xb9a88c, 0.018),
    look(part([-0.19, 0.265, 0.133], [0.09, 0.018, 0.006], WOOD_DARK, 0.003)),
    part([0.19, 0.2, 0.01], [0.32, 0.19, 0.24], 0xb9a88c, 0.018),
    look(part([0.19, 0.265, 0.133], [0.09, 0.018, 0.006], WOOD_DARK, 0.003)),
    part([0.22, 0.515, 0.02], [0.2, 0.11, 0.17], LINEN, 0.012),
    part([-0.22, 0.832, 0.02], [0.22, 0.028, 0.16], 0x4a5560, 0.003),
    part([-0.21, 0.857, 0.02], [0.19, 0.022, 0.14], 0xd9c7a0, 0.003),
  ],
};

/** 그림자 계산에 쓰는 상자들 */
export const shadowParts = (spec: FurnitureSpec) => spec.parts.filter((p) => p.only !== 'look');

export const MATTRESS = {
  single: { label: '싱글', width: 1.0, length: 2.0 },
  superSingle: { label: '슈퍼싱글', width: 1.1, length: 2.0 },
  queen: { label: '퀸', width: 1.5, length: 2.0 },
} as const;
export type MattressSize = keyof typeof MATTRESS;

export function createSpec(kind: FurnitureKind, mattress: MattressSize): FurnitureSpec {
  if (kind === 'bed') return bed(MATTRESS[mattress].width, MATTRESS[mattress].length);
  return { desk, chair, shelf }[kind];
}

/**
 * 모서리가 둥근 상자. 빛을 꼭짓점마다 계산하므로 넓은 면도 잘게 나눈다.
 * 방법: 상자 안쪽으로 radius만큼 줄인 상자를 상상하고, 표면의 점을 그 상자에서
 * radius만큼 떨어진 곳으로 옮긴다.
 */
function roundedBox([w, h, d]: Part['size'], radius: number, cell = 0.1): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  const bevel = r > 0.01 ? 3 : 2; // 작은 모서리는 잘게 나눠도 티가 안 난다
  const cells = (length: number) => Math.max(1, Math.ceil((length - 2 * r) / cell)) + 2 * bevel;
  const n = [cells(w), cells(h), cells(d)];
  const geometry = new THREE.BoxGeometry(1, 1, 1, n[0], n[1], n[2]);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');

  // 0~1로 균일한 칸을 "둥근 끝 3칸 + 평평한 가운데 + 둥근 끝 3칸"으로 다시 나눈다
  const place = (t: number, count: number, length: number) => {
    const i = Math.round((t + 0.5) * count);
    const flat = count - 2 * bevel;
    if (i <= bevel) return -length / 2 + r * (1 - Math.cos((i / bevel) * Math.PI / 2));
    if (i >= count - bevel) return length / 2 - r * (1 - Math.cos(((count - i) / bevel) * Math.PI / 2));
    return -length / 2 + r + ((i - bevel) / flat) * (length - 2 * r);
  };
  const p = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const limit = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
  for (let i = 0; i < position.count; i++) {
    p.set(place(position.getX(i), n[0], w), place(position.getY(i), n[1], h), place(position.getZ(i), n[2], d));
    inner.copy(p).clamp(limit.clone().negate(), limit);
    p.sub(inner).normalize();
    normal.setXYZ(i, p.x, p.y, p.z);
    p.multiplyScalar(r).add(inner);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  return geometry;
}

/** 위치마다 정해진 0~1 값. 가까운 곳끼리는 부드럽게 이어진다. (value noise) */
function noise(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [u, v, t] = [smooth(x - i), smooth(y - j), smooth(z - k)];
  const at = (a: number, b: number, c: number) => {
    const n = Math.sin((i + a) * 127.1 + (j + b) * 311.7 + (k + c) * 74.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const mix = THREE.MathUtils.lerp;
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), t);
}

/** 노이즈가 0.5를 지나는 곳마다 솟은 줄이 생겨 접힌 주름처럼 보인다. 꼭대기가 뾰족하면 톱니처럼 깨져서 둥글게 한다. */
const crease = (n: number) => (1 - (2 * n - 1) ** 2) ** 6;

/** 천 표면을 얼마나 밀어낼지(m). 윗면은 여러 방향의 구김, 옆면은 아래로 흐르는 주름이다. */
function wrinkleHeight(x: number, y: number, z: number, up: number): number {
  const bend = noise(x * 2.1, 3.7, z * 2.1); // 주름이 곧게 뻗지 않고 휘게 한다
  const top = 0.024 * (noise(x * 3.1, 0.5, z * 2.7) - 0.6)
    + 0.016 * crease(noise(x * 1.9 + z * 1.3 + bend * 1.6, 7.3, z * 3.2 - x * 1.7))
    + 0.007 * crease(noise(x * 4.2 - z * 1.8 + bend * 2, 1.9, z * 3.8 + x * 1.4));
  const side = -0.02 * noise(x * 8 + bend * 2, y * 1.6, z * 8);
  return THREE.MathUtils.lerp(side, top, up);
}

/** 천을 구긴다. 표면을 밀어낸 만큼 표면 방향도 기울인다. 가구 기준 위치를 써서 겹친 천끼리 구김이 맞는다. */
function wrinkle(box: THREE.BufferGeometry, [cx, cy, cz]: Part['center'], amount: number) {
  const position = box.getAttribute('position');
  const normal = box.getAttribute('normal');
  const e = 0.008;
  for (let i = 0; i < position.count; i++) {
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    const p = new THREE.Vector3().fromBufferAttribute(position, i);
    const up = THREE.MathUtils.smoothstep(n.y, 0.2, 0.95);
    const height = (dx: number, dy: number, dz: number) =>
      amount * wrinkleHeight(p.x + cx + dx, p.y + cy + dy, p.z + cz + dz, up);
    const h = height(0, 0, 0);
    const slope = new THREE.Vector3(height(e, 0, 0) - h, height(0, e, 0) - h, height(0, 0, e) - h).divideScalar(e);
    slope.addScaledVector(n, -slope.dot(n)); // 표면을 따라 기운 만큼만 남긴다
    p.addScaledVector(n, h);
    n.sub(slope).normalize();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

/** 상자를 가늘게, 기울게, 휘게 다듬는다. 표면이 바라보는 방향(normal)도 함께 고쳐야 빛이 맞는다. */
function shape(box: THREE.BufferGeometry, { size: [w, h, d], taper = 1, lean = [0, 0], bow = 0, puff }: Part) {
  if (taper === 1 && !lean[0] && !lean[1] && !bow && !puff) return;
  const position = box.getAttribute('position');
  const normal = box.getAttribute('normal');
  const move = (x: number, y: number, z: number) => {
    const t = y / h + 0.5; // 아래 0, 위 1
    const thick = taper + (1 - taper) * t;
    const side = x / (w / 2);
    const plump = puff ? 0.3 + 0.7 * Math.sqrt(Math.max(0, (1 - Math.abs(side) ** 3) * (1 - Math.abs(z / (d / 2)) ** 3))) : 1;
    return new THREE.Vector3(x * thick + lean[0] * (t - 0.5), y * plump, z * thick + lean[1] * (t - 0.5) + bow * side * side);
  };
  const e = 1e-4;
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const p = move(x, y, z);
    // 이 점의 x, y, z 방향이 각각 어디로 옮겨갔는지 재서, 표면 방향을 같은 규칙으로 돌린다
    const change = new THREE.Matrix4().makeBasis(
      move(x + e, y, z).sub(p).divideScalar(e), move(x, y + e, z).sub(p).divideScalar(e), move(x, y, z + e).sub(p).divideScalar(e));
    n.fromBufferAttribute(normal, i).applyMatrix3(new THREE.Matrix3().getNormalMatrix(change)).normalize();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

/** 부품들을 하나의 도형으로 합친다. 색은 꼭짓점에 저장해서 한 번에 그린다. */
export function buildGeometry(spec: FurnitureSpec): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const grain: number[] = [];
  const roughness: number[] = [];
  const index: number[] = [];
  for (const p of spec.parts) {
    if (p.only === 'shadow') continue;
    const { center, size, radius, color: hex } = p;
    const box = roundedBox(size, radius, p.wrinkle ? (p.wrinkle < 1 ? 0.04 : 0.02) : 0.1);
    // 나무는 긴 쪽으로 길게 늘어난 무늬, 천은 고른 무늬를 넣는다
    const isWood = hex === WOOD || hex === WOOD_DARK;
    const isFabric = [SAGE, LINEN, COTTON, OATMEAL].includes(hex);
    const longest = size.indexOf(Math.max(...size));
    const scale = size.map((_, axis) => (isWood ? (axis === longest ? 2.5 : 70) : 260));
    // 천의 밑면은 보이지 않는다. 점이 많은 도형이라 빼면 계산이 많이 줄어든다
    const facing = box.getAttribute('normal');
    const hidden = Array.from({ length: facing.count }, (_, i) => !!p.wrinkle && !p.puff && facing.getY(i) < -0.9);
    const vertices = box.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      grain.push(
        vertices.getX(i) * scale[0] + center[0] * 97, vertices.getY(i) * scale[1] + center[1] * 97,
        vertices.getZ(i) * scale[2] + center[2] * 97, isWood ? 0.45 : isFabric ? 0.16 : 0.05);
    }
    shape(box, p);
    if (p.wrinkle) wrinkle(box, center, p.wrinkle);
    box.translate(...center);
    const offset = position.length / 3;
    const c = new THREE.Color(hex);
    position.push(...box.getAttribute('position').array);
    normal.push(...box.getAttribute('normal').array);
    for (let i = 0; i < box.getAttribute('position').count; i++) {
      color.push(c.r, c.g, c.b);
      roughness.push(ROUGHNESS[hex] ?? PRINT_ROUGHNESS);
    }
    const corners = box.index!.array;
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
      if (!(hidden[a] && hidden[b] && hidden[c])) index.push(a + offset, b + offset, c + offset);
    }
    box.dispose();
  }
  if (spec.duvet) {
    dropDuvet(spec.duvet).forEach((cloth, i) => {
      const c = new THREE.Color(i === 0 ? OATMEAL : COTTON);
      const offset = position.length / 3;
      for (let k = 0; k < cloth.position.length; k += 3) {
        const [x, y, z] = cloth.position.slice(k, k + 3);
        position.push(x, y, z);
        grain.push(x * 260, y * 260, z * 260, 0.16);
        color.push(c.r, c.g, c.b);
        roughness.push(1);
      }
      for (const n of cloth.normal) normal.push(n);
      for (const k of cloth.index) index.push(k + offset);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('grain', new THREE.Float32BufferAttribute(grain, 4));
  geometry.setAttribute('roughness', new THREE.Float32BufferAttribute(roughness, 1));
  geometry.setIndex(index);
  return geometry;
}
