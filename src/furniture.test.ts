import { describe, expect, it } from 'vitest';
import { buildGeometry, createSpec, shadowParts, type FurnitureKind } from './furniture';
import { DEFAULT_LAYOUT } from './scene-data';
import { MAX_BOXES } from './shaders';

describe('가구', () => {
  it.each<FurnitureKind>(['bed', 'desk', 'chair', 'shelf'])('%s: 적어둔 바닥 크기를 넘지 않고 바닥을 뚫지 않는다', (kind) => {
    const spec = createSpec(kind, 'superSingle');
    const geometry = buildGeometry(spec);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(Math.max(-min.x, max.x)).toBeLessThanOrEqual(spec.footprint[0] / 2 + 0.001);
    expect(Math.max(-min.z, max.z)).toBeLessThanOrEqual(spec.footprint[1] / 2 + 0.001);
    expect(min.y).toBeGreaterThanOrEqual(-0.001);
  });

  it('다듬은 뒤에도 표면 방향의 길이는 1이다', () => {
    const normal = buildGeometry(createSpec('chair', 'single')).getAttribute('normal');
    for (let i = 0; i < normal.count; i++) {
      expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1, 3);
    }
  });

  it('처음 배치에 책장을 더해도 그림자 상자 수가 한도 안이다', () => {
    const kinds = [...DEFAULT_LAYOUT.map((p) => p.kind), 'shelf' as const];
    const count = kinds.reduce((n, kind) => n + shadowParts(createSpec(kind, 'superSingle')).length, 0);
    expect(count).toBeLessThanOrEqual(MAX_BOXES);
  });
});
