// 코드로 만드는 가구. 모든 가구는 모서리가 둥근 상자 여러 개로 이루어진다.
// 상자로만 만들면 그림자 계산(shaders.ts)이 "빛이 상자에 막히는가?" 하나로 끝난다.

import * as THREE from 'three';

export type FurnitureKind = 'bed' | 'desk' | 'chair' | 'shelf';

export interface Part {
  /** 가구 기준 중심 위치(m). y=0이 바닥 */
  center: [number, number, number];
  size: [number, number, number];
  radius: number;
  color: number;
}

export interface FurnitureSpec {
  name: string;
  /** 바닥에서 차지하는 가로, 세로(m) */
  footprint: [number, number];
  parts: Part[];
}

const WOOD = 0xb98a5c;
const WOOD_DARK = 0x8a6242;
const LINEN = 0xe6e0d4;
const SAGE = 0x7f9480;

const part = (
  center: Part['center'], size: Part['size'], color: number, radius = 0.006,
): Part => ({ center, size, color, radius });

/** 네 다리를 만든다. w, d는 다리 바깥쪽 끝까지의 폭이다. */
const legs = (w: number, d: number, h: number, t: number, color: number): Part[] =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) =>
    part([sx * (w - t) / 2, h / 2, sz * (d - t) / 2], [t, h, t], color));

/** 매트리스 크기를 넣으면 프레임까지 포함한 침대를 만든다. 머리 쪽이 -z */
export function bed(width: number, length: number): FurnitureSpec {
  const w = width + 0.06;
  const d = length + 0.08;
  const pillows = width >= 1.4 ? [-width / 4, width / 4] : [0];
  const pillowWidth = width >= 1.4 ? width * 0.42 : Math.min(0.68, width * 0.68);
  return {
    name: '침대',
    footprint: [w, d],
    parts: [
      part([0, 0.45, -d / 2 + 0.025], [w, 0.9, 0.05], WOOD, 0.012),
      part([0, 0.19, 0.025], [w, 0.18, d - 0.05], WOOD, 0.012),
      ...legs(w - 0.1, d - 0.2, 0.1, 0.06, WOOD_DARK),
      part([0, 0.38, 0.02], [width, 0.2, length - 0.02], LINEN, 0.05),
      part([0, 0.455, 0.27], [width + 0.03, 0.12, length - 0.52], SAGE, 0.05),
      ...pillows.map((x) => part([x, 0.53, -length / 2 + 0.27], [pillowWidth, 0.13, 0.42], 0xf1eee7, 0.06)),
    ],
  };
}

const desk: FurnitureSpec = {
  name: '책상',
  footprint: [1.2, 0.6],
  parts: [
    part([0, 0.72, 0], [1.2, 0.03, 0.6], WOOD),
    ...legs(1.14, 0.54, 0.705, 0.045, WOOD_DARK),
    part([0, 0.655, -0.24], [1.05, 0.08, 0.02], WOOD_DARK),
  ],
};

const chair: FurnitureSpec = {
  name: '의자',
  footprint: [0.44, 0.48],
  parts: [
    part([0, 0.45, 0.01], [0.44, 0.045, 0.44], SAGE, 0.018),
    ...legs(0.42, 0.42, 0.43, 0.035, WOOD_DARK),
    part([-0.1925, 0.65, -0.1925], [0.035, 0.42, 0.035], WOOD_DARK),
    part([0.1925, 0.65, -0.1925], [0.035, 0.42, 0.035], WOOD_DARK),
    part([0, 0.76, -0.2], [0.42, 0.2, 0.03], WOOD, 0.012),
  ],
};

const shelf: FurnitureSpec = {
  name: '책장',
  footprint: [0.8, 0.3],
  parts: [
    part([-0.39, 0.6, 0], [0.02, 1.2, 0.3], WOOD),
    part([0.39, 0.6, 0], [0.02, 1.2, 0.3], WOOD),
    part([0, 0.6, -0.142], [0.76, 1.18, 0.012], WOOD, 0.002),
    ...[0.05, 0.43, 0.81, 1.19].map((y) => part([0, y, 0.005], [0.76, 0.02, 0.28], WOOD)),
    part([-0.24, 0.175, 0.01], [0.2, 0.23, 0.2], SAGE, 0.01),
    part([0.2, 0.545, 0.01], [0.26, 0.21, 0.18], LINEN, 0.01),
  ],
};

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
function roundedBox([w, h, d]: Part['size'], radius: number): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  const bevel = 3;
  const cells = (length: number) => Math.max(1, Math.ceil((length - 2 * r) / 0.1)) + 2 * bevel;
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

/** 부품들을 하나의 도형으로 합친다. 색은 꼭짓점에 저장해서 한 번에 그린다. */
export function buildGeometry(spec: FurnitureSpec): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const grain: number[] = [];
  const index: number[] = [];
  for (const { center, size, radius, color: hex } of spec.parts) {
    const box = roundedBox(size, radius);
    // 나무는 긴 쪽으로 길게 늘어난 무늬, 천은 고른 무늬를 넣는다
    const isWood = hex === WOOD || hex === WOOD_DARK;
    const longest = size.indexOf(Math.max(...size));
    const scale = size.map((_, axis) => (isWood ? (axis === longest ? 2.5 : 70) : 260));
    const vertices = box.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      grain.push(
        vertices.getX(i) * scale[0] + center[0] * 97, vertices.getY(i) * scale[1] + center[1] * 97,
        vertices.getZ(i) * scale[2] + center[2] * 97, isWood ? 0.45 : 0.16);
    }
    box.translate(...center);
    const offset = position.length / 3;
    const c = new THREE.Color(hex);
    position.push(...box.getAttribute('position').array);
    normal.push(...box.getAttribute('normal').array);
    for (let i = 0; i < box.getAttribute('position').count; i++) color.push(c.r, c.g, c.b);
    for (const i of box.index!.array) index.push(i + offset);
    box.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('grain', new THREE.Float32BufferAttribute(grain, 4));
  geometry.setIndex(index);
  return geometry;
}
