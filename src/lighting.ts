// 360° 사진에서 방의 조명을 알아낸다.
//
// 360° 사진은 "모든 방향에서 카메라로 들어온 빛의 기록"이다. 그래서 사진의 밝은 곳을
// 전구로 바꾸면 그 방의 조명이 된다. 창문처럼 밝은 곳에는 전구를 많이, 어두운 벽에는 적게 놓는다.

import type { Vec3 } from './measure';

export interface RoomBounds {
  x0: number; x1: number;
  z0: number; z1: number;
  ceiling: number;
}

export interface LightSample {
  position: Vec3;
  /** 전구가 붙어 있는 벽, 바닥, 천장이 바라보는 방향 */
  normal: Vec3;
  /** 이 전구가 내는 빛의 양 (RGB, 선형 값) */
  color: [number, number, number];
  /** 카메라에서 볼 때 이 전구가 대표하는 넓이 */
  solidAngle: number;
}

export interface Panorama {
  width: number;
  height: number;
  /** RGBA 순서의 선형 밝기 */
  data: ArrayLike<number>;
}

/** 방의 크기를 모를 때 빛이 이만큼 떨어져 있다고 본다. */
export const DEFAULT_DISTANCE = 2.5;

/** 사진의 픽셀 위치 -> 바라보는 방향. main.ts의 구와 같은 규칙이다. */
export function pixelDirection(u: number, v: number): Vec3 {
  const phi = u * 2 * Math.PI;
  const theta = v * Math.PI;
  return { x: Math.cos(phi) * Math.sin(theta), y: Math.cos(theta), z: Math.sin(phi) * Math.sin(theta) };
}

/** 카메라에서 d 방향으로 갔을 때 처음 닿는 벽, 바닥, 천장. 방 크기를 모르면 어림한다. */
export function hitRoom(d: Vec3, cameraHeight: number, room: RoomBounds | null): { distance: number; normal: Vec3 } {
  const hits = [{ distance: d.y < 0 ? -cameraHeight / d.y : Infinity, normal: { x: 0, y: 1, z: 0 } }];
  if (room) {
    if (d.y > 0) hits.push({ distance: room.ceiling / d.y, normal: { x: 0, y: -1, z: 0 } });
    if (d.x) hits.push({ distance: (d.x > 0 ? room.x1 : room.x0) / d.x, normal: { x: -Math.sign(d.x), y: 0, z: 0 } });
    if (d.z) hits.push({ distance: (d.z > 0 ? room.z1 : room.z0) / d.z, normal: { x: 0, y: 0, z: -Math.sign(d.z) } });
  } else {
    hits.push({ distance: DEFAULT_DISTANCE, normal: { x: -d.x, y: -d.y, z: -d.z } });
  }
  return hits.reduce((a, b) => (b.distance < a.distance ? b : a));
}

/**
 * 밝기에 비례해서 count개의 전구를 고른다. (중요도 샘플링)
 *
 * 줄 세우기 비유: 모든 가로줄을 밝기만큼 자리를 차지하게 세워두고 일정한 간격으로 멈춰
 * 가로줄을 고른다. 고른 가로줄 안에서도 같은 방법으로 픽셀을 고른다.
 * 밝은 픽셀은 자리가 넓어서 자주 뽑힌다.
 */
export function sampleLights(
  pano: Panorama, count: number, cameraHeight: number, room: RoomBounds | null,
): LightSample[] {
  const { width, height, data } = pano;
  const rows = new Float64Array(height); // 여기까지의 가로줄 밝기 합
  const columns = new Float64Array(width * height); // 가로줄 안에서 여기까지의 밝기 합
  let total = 0;
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += luminance(data, (y * width + x) * 4);
      columns[y * width + x] = row;
    }
    // 사진의 위아래 끝은 실제보다 넓게 늘어나 있어서 그만큼 줄여준다
    total += row * Math.sin(((y + 0.5) / height) * Math.PI) * (Math.PI / height) * ((2 * Math.PI) / width);
    rows[y] = total;
  }

  const lights: LightSample[] = [];
  for (let k = 0; k < count; k++) {
    const y = findIndex(rows, 0, height, ((k + 0.5) / count) * total);
    const start = y * width;
    const pixel = findIndex(columns, start, start + width, scatter(k) * columns[start + width - 1]);
    const d = pixelDirection((pixel - start + 0.5) / width, (y + 0.5) / height);
    const { distance, normal } = hitRoom(d, cameraHeight, room);
    // 모든 전구의 밝기는 같고(total / count), 색만 픽셀을 따른다
    const solidAngle = total / count / luminance(data, pixel * 4);
    lights.push({
      position: { x: d.x * distance, y: d.y * distance, z: d.z * distance },
      normal,
      color: [data[pixel * 4] * solidAngle, data[pixel * 4 + 1] * solidAngle, data[pixel * 4 + 2] * solidAngle],
      solidAngle,
    });
  }
  return lights;
}

/** 커지기만 하는 배열에서 target 이상이 처음 나오는 위치 (이진 탐색) */
function findIndex(sorted: Float64Array, start: number, end: number, target: number): number {
  let low = start;
  let high = end - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** 0~1 사이를 골고루 채우는 수열: 0.5, 0.25, 0.75, 0.125 … (이진수를 뒤집은 값) */
function scatter(k: number): number {
  let result = 0;
  let step = 0.5;
  for (let n = k + 1; n > 0; n >>= 1) {
    if (n & 1) result += step;
    step /= 2;
  }
  return result;
}

function luminance(data: ArrayLike<number>, i: number): number {
  return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
}
