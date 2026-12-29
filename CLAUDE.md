# 360° 실내 사진 기반 3D 가구 합성

360° 방 사진에서 조명을 추정해 3D 가구를 실제 크기와 빛으로 합성하는 웹. Vite, TypeScript, Three.js, GLSL.
원리와 결과는 README.md에 있다.

## 명령어
- `npm run dev` 개발 서버
- `npm test` 계산 테스트 (vitest)
- `npm run build` 타입 검사 + 빌드

## 파일
- `src/lighting.ts` 사진 -> 조명 목록 (중요도 샘플링)
- `src/shaders.ts` 빛 가림 계산과 합성 (GLSL)
- `src/measure.ts` 바닥 거리, 카메라 높이 계산
- `src/furniture.ts` 코드로 만드는 가구. 둥근 상자를 다듬고(taper, lean, bow, puff) 구겨서(wrinkle) 만든다
- `src/scene-data.ts` 샘플 방 크기, 기본 배치
- `src/main.ts` 화면과 입력
- `tools/` Blender로 샘플 방과 정답 이미지를 만드는 스크립트

## 지켜야 할 것
- 좌표는 카메라가 원점, y가 위쪽, 단위는 미터.
- `scene-data.ts`의 방 크기, 노출값은 `tools/render_room.py`, `tools/make_assets.py`와 같아야 한다.
- 가구나 `DEFAULT_LAYOUT`을 바꾸면 `src/assets/truth.jpg`(정답)와 README의 수치는 더 이상 맞지 않는다. 다시 렌더링하고 다시 재야 한다.
- 재지 않은 수치를 README에 쓰지 않는다.
- 주석과 화면 문구는 한국어로 쓴다.

## 작업 방식
- 코드를 바꿀 때는 무엇을 왜 바꾸는지 쉬운 비유로 먼저 설명한다. 작성자가 직접 설명할 수 있는 코드가 목표다.
- 한 번에 하나씩 바꾸고, 바꾼 뒤 `npm test`와 `npm run build`를 돌린다.

## 남은 일
- [x] 노트북에서 끌 때 속도 확인
- [ ] 실제 휴대폰에서 끌 때 속도 확인
- [x] GitHub Pages 배포 (`main`에 push하면 `.github/workflows/deploy.yml`이 자동으로 배포)
- [ ] 실제 360° 사진으로 시험
