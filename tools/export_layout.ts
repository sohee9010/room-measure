// 웹의 가구 배치를 Blender가 읽을 수 있는 JSON으로 저장한다.
//   npx tsx tools/export_layout.ts layout.json
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { createSpec } from '../src/furniture';
import { DEFAULT_LAYOUT, SAMPLE_ROOM } from '../src/scene-data';

const boxes = DEFAULT_LAYOUT.flatMap(({ kind, mattress, x, z, angle }) => {
  const yaw = THREE.MathUtils.degToRad(angle);
  return createSpec(kind, mattress).parts.map(({ center, size, radius, color }) => {
    const c = new THREE.Vector3(...center).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const rgb = new THREE.Color(color);
    return { center: [c.x + x, c.y - SAMPLE_ROOM.cameraHeight, c.z + z], size, radius, yaw, color: [rgb.r, rgb.g, rgb.b] };
  });
});
writeFileSync(process.argv[2], JSON.stringify(boxes));
