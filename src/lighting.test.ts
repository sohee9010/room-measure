import { describe, expect, it } from 'vitest';
import { hitRoom, sampleLights, type Panorama } from './lighting';

const room = { x0: -1.6, x1: 1.6, z0: -2.2, z1: 1.8, ceiling: 0.9 };

/** 전체가 밝기 1인 사진에 window 칸만 밝기를 바꾼다 */
function panorama(brightness: number): Panorama {
  const width = 64;
  const height = 32;
  const data = new Float32Array(width * height * 4).fill(1);
  for (let y = 12; y < 18; y++)
    for (let x = 44; x < 52; x++) data.fill(brightness, (y * width + x) * 4, (y * width + x) * 4 + 3);
  return { width, height, data };
}

describe('hitRoom', () => {
  it('정면의 벽까지 거리를 구한다', () => {
    expect(hitRoom({ x: 1, y: 0, z: 0 }, 1.5, room)).toEqual({ distance: 1.6, normal: { x: -1, y: 0, z: 0 } });
  });

  it('똑바로 아래를 보면 바닥까지의 거리는 카메라 높이다', () => {
    expect(hitRoom({ x: 0, y: -1, z: 0 }, 1.5, room).distance).toBe(1.5);
  });
});

describe('sampleLights', () => {
  it('전구의 빛을 모두 더하면 사진 전체의 빛과 같다', () => {
    // 모든 방향이 밝기 1이면 합은 구의 넓이 4π
    const sum = sampleLights(panorama(1), 128, 1.5, room).reduce((n, l) => n + l.color[1], 0);
    expect(sum).toBeCloseTo(4 * Math.PI, 1);
  });

  it('밝은 창문 쪽에 전구를 더 많이 놓는다', () => {
    const atWindow = (brightness: number) =>
      sampleLights(panorama(brightness), 128, 1.5, room).filter((l) => l.position.z < -2.1).length;
    expect(atWindow(50)).toBeGreaterThan(atWindow(1) * 2);
  });
});
