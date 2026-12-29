import { describe, expect, it } from 'vitest';
import { calibrateHeight, distance, errorPercent, floorPoint, type Vec3 } from './measure';

const toDirection = (x: number, y: number, z: number): Vec3 => {
  const n = Math.hypot(x, y, z);
  return { x: x / n, y: y / n, z: z / n };
};

describe('floorPoint', () => {
  it('45도 아래를 보면 거리는 카메라 높이와 같다', () => {
    expect(floorPoint(toDirection(1, -1, 0), 1.5)!.x).toBeCloseTo(1.5);
  });

  it('위쪽이나 수평을 보면 바닥이 없다', () => {
    expect(floorPoint(toDirection(1, 1, 0), 1.5)).toBeNull();
    expect(floorPoint(toDirection(1, 0, 0), 1.5)).toBeNull();
  });
});

describe('거리 재기', () => {
  // 샘플 방의 문 쪽 바닥 모서리 두 개. 실제 폭은 3.0m
  const left = toDirection(-1.5, -1.5, 2);
  const right = toDirection(1.5, -1.5, 2);
  const width = (h: number) => distance(floorPoint(left, h)!, floorPoint(right, h)!);

  it('방 폭 3.0m를 맞힌다', () => {
    expect(width(1.5)).toBeCloseTo(3.0);
  });

  it('카메라 높이를 10% 틀리면 결과도 10% 틀린다', () => {
    expect(errorPercent(width(1.65), 3.0)).toBeCloseTo(10);
  });

  it('높이를 몰라도 실제 길이 하나로 진짜 높이 1.5m를 찾는다', () => {
    const guess = 1.2;
    expect(calibrateHeight(guess, width(guess), 3.0)).toBeCloseTo(1.5);
  });
});
