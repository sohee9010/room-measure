"""렌더링한 EXR을 웹에서 쓸 사진(JPG)과 조명 데이터(HDR)로 바꾼다.

  python make_assets.py 빈방.exr 정답.exr ../src/assets
"""
import sys

import cv2
import numpy as np
import OpenEXR

EXPOSURE = 0.5  # src/scene-data.ts와 같은 값


def load(path):
    c = OpenEXR.File(path).channels()
    return np.asarray((c.get("RGB") or c.get("RGBA")).pixels)[..., :3].astype(np.float32)


def photo(linear, path):
    x = np.clip(linear * EXPOSURE, 0, 1)
    s = np.where(x < 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - 0.055)
    cv2.imwrite(path, (s * 255 + 0.5).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 88])


empty, truth, out = sys.argv[1:]
room = load(empty)
photo(room, f"{out}/room.jpg")
photo(load(truth), f"{out}/truth.jpg")
cv2.imwrite(f"{out}/room-light.hdr", cv2.resize(room, (256, 128), interpolation=cv2.INTER_AREA)[..., ::-1])
