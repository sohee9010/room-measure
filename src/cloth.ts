// 이불을 매트리스 위에 떨어뜨려 모양을 만든다. (천 시뮬레이션)
//
// 천을 그물이라고 생각한다. 매듭마다 중력으로 떨어뜨리고, 이웃한 매듭끼리는 원래 간격을 지키게 당기고,
// 매트리스 안으로 들어간 매듭은 밖으로 밀어낸다. 이것을 되풀이하면 모서리가 늘어지고 가장자리가 물결친다.

import * as THREE from 'three';

export interface Drape {
  /** 매트리스: 가로 절반, 윗면 높이, 머리 쪽과 발 쪽 끝(z) */
  halfWidth: number; top: number; head: number; foot: number;
  /** 이불이 시작되는 곳(z) */
  start: number;
  /** 옆과 발치로 늘어뜨리는 길이 */
  overhang: number;
  /** 이불이 넘어가면 안 되는 바깥 경계 */
  limitX: number; limitZ: number;
}

export interface ClothLayer { position: number[]; normal: number[]; index: number[] }

const SPACING = 0.03;
const THICKNESS = 0.034;
const CORNER = 0.06;
const STEPS = 60;
/** 누빔 한 칸의 크기와 솜이 부푸는 높이 */
const QUILT = 0.27;
const PUFF = 0.026;

/** 떨어진 천의 매듭 위치. columns × rows 격자다. */
function simulate(box: Drape) {
  const columns = Math.round((box.halfWidth * 2 + box.overhang * 2) / SPACING) + 1;
  const rows = Math.round((box.foot - box.start + box.overhang) / SPACING) + 1;
  const count = columns * rows;
  const now = new Float64Array(count * 3);
  // 옆자락은 처음부터 침대 밖으로 내려뜨려 놓는다. 넓게 펼친 채로 떨어뜨리면 한쪽으로 쏠려 접힌다.
  // 모서리에서는 옆과 발치 사이를 부채꼴로 돌며 내려간다
  const hang = (x: number, z: number): [number, number, number] => {
    const overX = Math.max(0, Math.abs(x) - box.halfWidth);
    const overZ = Math.max(0, z - box.foot);
    const over = Math.hypot(overX, overZ);
    if (!over) return [x, box.top, z];
    const out = (Math.min(over, 0.05) + over * 0.08) / over;
    return [
      Math.sign(x) * (Math.min(Math.abs(x), box.halfWidth) + overX * out),
      box.top - Math.max(0, over - 0.03),
      Math.min(z, box.foot) + overZ * out,
    ];
  };
  // 재단: 발치 양쪽 모서리를 둥글게 자른 천. 네모난 채로 두면 모서리만 길게 처져 바닥에 끌린다
  const cutX = new Float64Array(count);
  const cutZ = new Float64Array(count);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const x = (i - (columns - 1) / 2) * SPACING;
    const along = box.start + j * SPACING;
    const u = Math.max(0, Math.abs(x) - box.halfWidth) / box.overhang;
    const v = Math.max(0, along - box.foot) / box.overhang;
    const round = (a: number, b: number) => a * (1 - Math.sqrt(Math.max(0, 1 - (b * b) / 2.8))) * box.overhang;
    cutX[j * columns + i] = x - Math.sign(x) * round(u, v);
    cutZ[j * columns + i] = along - round(v, u);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const k = (j * columns + i) * 3;
    // 원래 간격보다 조금 좁게 모아 놓으면 남는 천이 주름이 된다
    const x = cutX[k / 3] * 0.96;
    const z = box.start + (cutZ[k / 3] - box.start) * 0.965;
    const p = hang(x, z);
    now[k] = p[0];
    now[k + 2] = p[2];
    now[k + 1] = p[1] + 0.06
      + 0.022 * Math.sin(x * 7 + j * 0.13 + 1) * Math.sin(j * 0.19 - x * 3)
      + 0.010 * Math.sin(x * 15 - j * 0.33 + 2);
    // 늘어진 자락에는 세로 물결을 조금 준다
    if (Math.abs(x) > box.halfWidth && z < box.foot) now[k] += Math.sign(x) * 0.018 * Math.sin(j * 0.42 + Math.sign(x));
    if (z > box.foot && Math.abs(x) < box.halfWidth) now[k + 2] += 0.018 * Math.sin(x * 13 + 0.5);
  }
  const before = now.slice();

  // 이웃한 두 매듭과, 원래 간격, 당기는 세기
  const pairs: number[] = [];
  const rules: number[] = [];
  const link = (i: number, j: number, di: number, dj: number, stiffness: number) => {
    const [a, b] = [i + di, j + dj];
    if (a < 0 || a >= columns || b >= rows) return;
    const [p, q] = [j * columns + i, b * columns + a];
    pairs.push(p * 3, q * 3);
    let rest = Math.hypot(cutX[q] - cutX[p], cutZ[q] - cutZ[p]);
    // 모서리는 남는 천을 줄여 꿰맨다. 그대로 두면 남는 천이 한 점에 몰려 뾰족하게 구겨진다
    if (Math.abs(cutX[q]) > box.halfWidth && cutZ[q] > box.foot) {
      const [from, to] = [hang(cutX[p], cutZ[p]), hang(cutX[q], cutZ[q])];
      rest = Math.min(rest, 1.04 * Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]));
    }
    rules.push(rest, stiffness);
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    link(i, j, 1, 0, 0.5); link(i, j, 0, 1, 0.5); // 가로세로 실
    link(i, j, 1, 1, 0.25); link(i, j, -1, 1, 0.25); // 대각선: 찌그러지지 않게
    link(i, j, 3, 0, 0.12); link(i, j, 0, 3, 0.12); // 건너뛴 매듭: 두툼해서 잘게 접히지 않게
  }

  const pair = Int32Array.from(pairs);
  const rule = Float64Array.from(rules);

  const z = (box.head + box.foot) / 2;
  const inner = { x: box.halfWidth - CORNER, y: box.top - CORNER, z: (box.foot - box.head) / 2 - CORNER };
  const gap = CORNER + THICKNESS;
  for (let step = 0; step < STEPS; step++) {
    for (let k = 0; k < now.length; k++) {
      const move = (now[k] - before[k]) * 0.96;
      before[k] = now[k];
      now[k] += move - (k % 3 === 1 ? 0.0022 : 0);
    }
    for (let round = 0; round < 5; round++) {
      for (let l = 0; l < pair.length; l += 2) {
        const a = pair[l], b = pair[l + 1];
        const dx = now[b] - now[a], dy = now[b + 1] - now[a + 1], dz = now[b + 2] - now[a + 2];
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        const pull = (rule[l + 1] * (length - rule[l])) / length;
        now[a] += dx * pull; now[a + 1] += dy * pull; now[a + 2] += dz * pull;
        now[b] -= dx * pull; now[b + 1] -= dy * pull; now[b + 2] -= dz * pull;
      }
    }
    for (let k = 0; k < now.length; k += 3) {
      // 모서리가 둥근 매트리스 안으로 들어갔으면 가장 가까운 표면으로 밀어낸다
      const cx = THREE.MathUtils.clamp(now[k], -inner.x, inner.x);
      const cy = Math.min(now[k + 1], inner.y);
      const cz = z + THREE.MathUtils.clamp(now[k + 2] - z, -inner.z, inner.z);
      const dx = now[k] - cx, dy = now[k + 1] - cy, dz = now[k + 2] - cz;
      const away = Math.hypot(dx, dy, dz);
      if (away < gap) {
        if (away < 1e-6) now[k + 1] = inner.y + gap;
        else { now[k] = cx + (dx / away) * gap; now[k + 1] = cy + (dy / away) * gap; now[k + 2] = cz + (dz / away) * gap; }
        // 닿은 곳은 마찰 때문에 잘 미끄러지지 않는다
        for (let c = 0; c < 3; c++) before[k + c] += (now[k + c] - before[k + c]) * 0.7;
      }
      now[k] = THREE.MathUtils.clamp(now[k], -box.limitX, box.limitX);
      now[k + 2] = Math.min(now[k + 2], box.limitZ);
    }
  }
  return { columns, rows, at: fill(now, columns, rows, cutX, cutZ) };
}

/** 솜을 채운다. 누빔선은 눌려 있고 칸 가운데는 부풀며, 칸마다 부푼 정도가 조금씩 다르다. */
function fill(at: Float64Array, columns: number, rows: number, cutX: Float64Array, cutZ: Float64Array) {
  const full = at.slice();
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  const pick = (v: THREE.Vector3, i: number, j: number) =>
    v.fromArray(at, (THREE.MathUtils.clamp(j, 0, rows - 1) * columns + THREE.MathUtils.clamp(i, 0, columns - 1)) * 3);
  const spare = new THREE.Vector3();
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const c = j * columns + i;
    pick(p, i, j + 1).sub(pick(spare, i, j - 1));
    pick(q, i + 1, j).sub(pick(spare, i - 1, j));
    p.cross(q).normalize();
    const [x, z] = [cutX[c], cutZ[c]];
    const a = Math.abs(Math.cos((Math.PI * x) / QUILT)), b = Math.abs(Math.sin((Math.PI * (z - cutZ[0])) / QUILT));
    const plump = 0.8 + 0.2 * Math.sin(x * 5.1 + z * 3.7) * Math.sin(z * 4.3 - x * 2.9);
    const crease = 0.004 * Math.sin(x * 21 + 3 * Math.sin(z * 6)) * Math.sin(z * 17 + 2 * Math.sin(x * 7));
    const out = PUFF * plump * Math.pow(a * b, 0.45) + crease;
    for (let k = 0; k < 3; k++) full[c * 3 + k] += p.getComponent(k) * out;
  }
  return full;
}

/**
 * 떨어진 천에서 rows0~rows1 줄을 떼어 두툼한 이불 한 겹으로 만든다.
 * 가장자리는 안쪽으로 둥글게 말아서 종이처럼 얇아 보이지 않게 한다.
 */
function layer({ columns, rows, at }: ReturnType<typeof simulate>, lastRow: number, lift: number): ClothLayer {
  const height = Math.min(lastRow, rows - 1) + 1;
  const point = (i: number, j: number) => {
    const k = (THREE.MathUtils.clamp(j, 0, rows - 1) * columns + THREE.MathUtils.clamp(i, 0, columns - 1)) * 3;
    return new THREE.Vector3(at[k], at[k + 1], at[k + 2]);
  };
  const facing = (i: number, j: number) =>
    point(i, j + 1).sub(point(i, j - 1)).cross(point(i + 1, j).sub(point(i - 1, j))).normalize();
  // 말린 가장자리: [바깥으로, 아래로, 표면이 바깥을 보는 정도]
  const rim = [[0.012, 0.006, 0.6], [0.016, 0.018, 1], [0.008, 0.03, 0.8]];
  const extra = rim.length;
  const wide = columns + extra * 2;
  const tall = height + extra * 2;
  const result: ClothLayer = { position: [], normal: [], index: [] };
  for (let b = 0; b < tall; b++) for (let a = 0; a < wide; a++) {
    const i = THREE.MathUtils.clamp(a - extra, 0, columns - 1);
    const j = THREE.MathUtils.clamp(b - extra, 0, height - 1);
    const n = facing(i, j);
    const p = point(i, j).addScaledVector(n, lift);
    const outX = a - extra - i;
    const outZ = b - extra - j;
    const ring = Math.max(Math.abs(outX), Math.abs(outZ));
    if (ring > 0) {
      const [out, down, turn] = rim[ring - 1];
      const side = point(i + 1, j).sub(point(i - 1, j)).normalize().multiplyScalar(Math.sign(outX))
        .add(point(i, j + 1).sub(point(i, j - 1)).normalize().multiplyScalar(Math.sign(outZ))).normalize();
      p.addScaledVector(side, out).addScaledVector(n, -down);
      n.multiplyScalar(ring === extra ? -0.6 : 1 - turn).addScaledVector(side, turn).normalize();
    }
    result.position.push(p.x, p.y, p.z);
    result.normal.push(n.x, n.y, n.z);
    if (a + 1 < wide && b + 1 < tall) {
      const k = b * wide + a;
      result.index.push(k, k + wide, k + 1, k + 1, k + wide, k + wide + 1);
    }
  }
  return result;
}

const cache = new Map<string, [ClothLayer, ClothLayer]>();

/** [이불, 머리 쪽에서 한 번 접힌 부분]. 같은 크기는 한 번만 계산한다. */
export function dropDuvet(box: Drape): [ClothLayer, ClothLayer] {
  const key = JSON.stringify(box);
  let layers = cache.get(key);
  if (!layers) {
    const cloth = simulate(box);
    layers = [layer(cloth, cloth.rows, 0), layer(cloth, Math.round(0.27 / SPACING), THICKNESS)];
    cache.set(key, layers);
  }
  return layers;
}
