// 웹의 가구 배치를 Blender가 읽을 수 있는 JSON으로 저장한다. 웹에서 그리는 모양을 그대로 넘긴다.
//   npx tsx tools/export_layout.ts layout.json
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { buildGeometry, createSpec } from '../src/furniture';
import { DEFAULT_LAYOUT, SAMPLE_ROOM } from '../src/scene-data';

const meshes = DEFAULT_LAYOUT.map(({ kind, mattress, x, z, angle }) => {
  const geometry = buildGeometry(createSpec(kind, mattress));
  geometry.rotateY(THREE.MathUtils.degToRad(angle));
  geometry.translate(x, -SAMPLE_ROOM.cameraHeight, z);
  const list = (name: string) => Array.from(geometry.getAttribute(name).array, (v) => +v.toFixed(5));
  return { position: list('position'), normal: list('normal'), color: list('color'), roughness: list('roughness'), index: Array.from(geometry.index!.array) };
});
writeFileSync(process.argv[2], JSON.stringify(meshes));
