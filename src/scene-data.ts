import type { FurnitureKind, MattressSize } from './furniture';
import type { RoomBounds } from './lighting';

/** 샘플 방. tools/render_room.py와 같은 값이다. */
export const SAMPLE_ROOM = {
  cameraHeight: 1.5,
  /** 렌더링한 밝기에 곱해서 사진으로 만든 값 */
  exposure: 0.5,
  // z1은 붙박이장 앞면이다. 붙박이장은 x0에서 closetX까지고, 그 옆은 더 깊은 곳에 문이 있다
  closetX: -0.02,
  bounds: { x0: -1.6, x1: 1.6, z0: -2.2, z1: 1.8, ceiling: 0.9 } satisfies RoomBounds,
};

export interface Placement {
  kind: FurnitureKind;
  mattress: MattressSize;
  x: number;
  z: number;
  /** 회전(도) */
  angle: number;
}

/** 처음 보여주는 배치. Blender 정답 이미지도 이 배치로 만든다. */
export const DEFAULT_LAYOUT: Placement[] = [
  { kind: 'bed', mattress: 'superSingle', x: -0.91, z: -1.07, angle: 0 },
  { kind: 'desk', mattress: 'single', x: -1.28, z: 0.85, angle: 90 },
  { kind: 'chair', mattress: 'single', x: -0.72, z: 0.8, angle: -105 },
];
