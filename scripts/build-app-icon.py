#!/usr/bin/env python3
"""
根据 src-tauri/icons/icon.png 生成 macOS 标准图标源 app-icon-1024.png。

规则:
- 不裁边: 整张 icon.png 等比缩放, 使其内容(alpha 非透明区域)恰好填满
  macOS 图标主体区域 824×824 (缩放后四周透明边距自然溢出 1024 画布被裁掉);
- 四角按 macOS 圆角方规格裁圆角 (824 画布圆角半径 185);
- 居中放在 1024×1024 透明画布上 (四周 100px 标准边距)。

用法（两步，缺一不可）:
  # 1. macOS: 用 100px 边距的 app-icon-1024 生成全套
  python3 scripts/build-app-icon.py && npx tauri icon src-tauri/icons/app-icon-1024.png
  # 2. Windows: 必须重新用全幅源生成 icon.ico！
  #    上一步会把 icon.ico 也缩小一圈（macOS 边距扩散到所有平台），
  #    Windows 图标要满幅，源用全幅 logo:
  npx tauri icon --output /tmp/win-icons public/fontPlayer-logo.png
  cp /tmp/win-icons/icon.ico src-tauri/icons/icon.ico
"""

from PIL import Image, ImageDraw
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'src-tauri', 'icons', 'icon.png')
OUT = os.path.join(ROOT, 'src-tauri', 'icons', 'app-icon-1024.png')

CONTENT_BOX = 824   # macOS 图标主体区域
RADIUS = 185        # 824 画布下的标准圆角半径
CANVAS = 1024

im = Image.open(SRC).convert('RGBA')
bbox = im.getchannel('A').getbbox()
if not bbox:
    raise SystemExit('icon.png 没有非透明内容')

cw, ch = bbox[2] - bbox[0], bbox[3] - bbox[1]
scale = CONTENT_BOX / max(cw, ch)
new_size = max(1, round(max(im.size) * scale))
whole = im.resize((new_size, new_size), Image.LANCZOS)

canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
ox = (CANVAS - new_size) // 2
canvas.paste(whole, (ox, ox), whole)

# 内容区在画布上的精确位置 → 圆角蒙版
bx0 = ox + round(bbox[0] * scale)
by0 = ox + round(bbox[1] * scale)
bx1 = ox + round(bbox[2] * scale) - 1
by1 = ox + round(bbox[3] * scale) - 1

mask = Image.new('L', (CANVAS, CANVAS), 0)
ImageDraw.Draw(mask).rounded_rectangle([bx0, by0, bx1, by1], radius=RADIUS, fill=255)
canvas.putalpha(mask)

canvas.save(OUT)
print(f'saved {OUT}: content box=({bx0},{by0})-({bx1},{by1}) size={bx1-bx0+1} radius={RADIUS}')
