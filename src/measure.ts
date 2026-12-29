// 이 프로젝트의 핵심 계산. three.js 없이 순수한 수학만 둔다. (그래서 테스트하기 쉽다)

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 이보다 수평에 가까우면 거리가 너무 멀어져 오차가 커지므로 재지 않는다. */
const MIN_DOWN_ANGLE_DEG = 5;

/**
 * 바라본 방향이 바닥과 만나는 점을 미터 단위로 구한다.
 *
 * 손전등 비유: 카메라가 손전등이고, direction이 빛이 나가는 방향이다.
 * 빛은 1만큼 갈 때마다 -direction.y만큼 내려간다.
 * 카메라 높이만큼 내려가면 바닥에 닿으므로, 가야 할 길이는 높이 / -direction.y 이다.
 *
 * @param direction 길이가 1인 방향 벡터 (y가 위쪽)
 * @param cameraHeight 바닥에서 카메라 렌즈까지의 높이(m)
 * @returns 카메라를 원점으로 한 바닥 좌표. 바닥을 보고 있지 않으면 null
 */
export function floorPoint(direction: Vec3, cameraHeight: number): Vec3 | null {
  const down = -direction.y;
  if (down < Math.sin((MIN_DOWN_ANGLE_DEG * Math.PI) / 180)) return null;

  const length = cameraHeight / down;
  return { x: direction.x * length, y: -cameraHeight, z: direction.z * length };
}

/** 두 점 사이의 거리(m). 피타고라스 정리를 3차원으로 쓴 것이다. */
export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * 실제 길이를 아는 곳 하나로 카메라 높이를 거꾸로 구한다.
 *
 * 지도 축척 비유: 높이가 2배면 바닥의 모든 길이도 똑같이 2배로 나온다.
 * 그래서 2.4m로 나온 곳이 실제로 3.0m라면, 높이도 3.0 / 2.4배로 고치면 된다.
 */
export function calibrateHeight(currentHeight: number, measured: number, actual: number): number {
  return currentHeight * (actual / measured);
}

/** 실측값과 비교한 오차(%) */
export function errorPercent(measured: number, actual: number): number {
  return (Math.abs(measured - actual) / actual) * 100;
}
