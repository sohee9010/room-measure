# 360° 실내 사진 기반 3D 가구 합성

360° 방 사진에서 조명을 찾아내, 3D 가구를 실제 크기와 빛으로 합성하는 웹입니다. (Three.js, TypeScript, GLSL)

**[웹에서 바로 보기](https://sohee9010.github.io/room-measure/)**
가운데 손잡이를 밀면 가구를 얹기만 한 화면과 빛까지 합성한 화면을 비교할 수 있습니다.

![합성 단계 비교](docs/compare.jpg)

왼쪽 위부터 얹기만, 그림자, 방의 빛, Blender 정답

## 결과

같은 방과 가구를 Blender(Cycles)로 계산한 이미지를 정답으로 두고, 처음 시점의 픽셀 차이 평균을 쟀습니다.

| 단계 | 정답과의 차이 |
|---|---|
| 얹기만 | 7.4% |
| + 바닥·벽 그림자 | 5.7% |
| + 방의 빛으로 가구 비추기 | **2.2%** |

한 시점, 한 배치에서 잰 값입니다. 샘플 방은 실제 사진이 아니라 Blender로 만든 가상의 방입니다.

## 원리

1. **조명 찾기** (`src/lighting.ts`): 사진의 밝은 곳에 전구를 많이, 어두운 곳에 적게 놓습니다. (중요도 샘플링)
2. **빛 가림 계산** (`src/shaders.ts`): 각 지점에서 전구를 하나씩 바라보고 가구 상자에 막히는지 확인합니다.
3. **그림자 합성**: 가구가 있을 때와 없을 때 빛의 비율을 사진에 곱합니다. (차분 렌더링)
4. **실제 크기** (`src/measure.ts`): 거리 = 카메라 높이 ÷ tan(내려다본 각도). 높이를 모르면 실제 길이 하나로 구합니다.
5. **가구** (`src/furniture.ts`): 모델 파일 없이 코드로 만듭니다.

## 최적화

- 화면이 바뀔 때만 그립니다.
- 가구를 끄는 동안은 전구 48개, 멈추면 192개로 그림자를 다시 계산합니다.

## 실행

```bash
npm install
npm run dev
npm test
```

샘플 방을 다시 만들려면 Python에 `bpy`, `OpenEXR`, `opencv-python`을 설치한 뒤 `tools/`의 스크립트를 씁니다.

```bash
npx tsx tools/export_layout.ts layout.json
python tools/render_room.py room.exr
python tools/render_room.py truth.exr layout.json
python tools/make_assets.py room.exr truth.exr src/assets
```

## 한계

- 내 사진을 열면 벽 위치를 몰라서 벽 그림자가 없고, 가구가 벽을 통과할 수 있습니다.
- 일반 사진은 창문의 실제 밝기가 날아가 있어 어림값을 씁니다.
- 가구 재질은 무광만 지원합니다.
