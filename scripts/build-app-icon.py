#!/usr/bin/env python3
"""
从 src-tauri/icons/icon.png（唯一的新设计源）生成各平台图标源。

两种模式（两步都做，缺一不可）:
  # 1. macOS: 内容填满 824×824 主体区域 + 圆角 185 + 四周 100px 标准边距 → 全套图标
  python3 scripts/build-app-icon.py && npx tauri icon src-tauri/icons/app-icon-1024.png
  # 2. Windows: 上一步会把 icon.ico 也缩小一圈（macOS 边距扩散到所有平台），
  #    Windows 要满幅，必须再从同一新设计源裁切满幅重新生成:
  python3 scripts/build-app-icon.py --full-bleed
  npx tauri icon --output /tmp/win-icons src-tauri/icons/app-icon-full-1024.png
  cp /tmp/win-icons/icon.ico src-tauri/icons/icon.ico

警告: 不要用 public/fontPlayer-logo.png 等任意 png 当源，它可能不是新设计。
唯一可信源是 src-tauri/icons/icon.png（macOS 步骤的输入）。
"""

from PIL import Image, ImageDraw
import argparse
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_SRC = os.path.join(ROOT, 'src-tauri', 'icons', 'icon.png')

CONTENT_BOX = 824   # macOS 图标主体区域
RADIUS = 185        # 824 画布下的标准圆角半径
CANVAS = 1024


def load_content(src: str) -> Image.Image:
    im = Image.open(src).convert('RGBA')
    if im.getchannel('A').getbbox() is None:
        raise SystemExit(f'{src} 没有非透明内容')
    return im


def macos_mode(src: str, out: str) -> None:
    im = load_content(src)
    bbox = im.getchannel('A').getbbox()
    cw, ch = bbox[2] - bbox[0], bbox[3] - bbox[1]
    scale = CONTENT_BOX / max(cw, ch)
    new_size = max(1, round(max(im.size) * scale))
    whole = im.resize((new_size, new_size), Image.LANCZOS)

    canvas = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
    ox = (CANVAS - new_size) // 2
    canvas.paste(whole, (ox, ox), whole)

    bx0 = ox + round(bbox[0] * scale)
    by0 = ox + round(bbox[1] * scale)
    bx1 = ox + round(bbox[2] * scale) - 1
    by1 = ox + round(bbox[3] * scale) - 1

    mask = Image.new('L', (CANVAS, CANVAS), 0)
    ImageDraw.Draw(mask).rounded_rectangle([bx0, by0, bx1, by1], radius=RADIUS, fill=255)
    canvas.putalpha(mask)

    canvas.save(out)
    print(f'saved {out}: content box=({bx0},{by0})-({bx1},{by1}) size={bx1-bx0+1} radius={RADIUS}')


def full_bleed_mode(src: str, out: str) -> None:
    """满幅模式：裁掉透明边，内容等比填满整张画布（Windows 用）。"""
    im = load_content(src)
    bbox = im.getchannel('A').getbbox()
    content = im.crop(bbox)
    content.resize((CANVAS, CANVAS), Image.LANCZOS).save(out)
    print(f'saved {out}: full-bleed {CANVAS}x{CANVAS} (content bbox={bbox})')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='生成平台图标源（macOS 标准 / Windows 满幅）')
    parser.add_argument('--full-bleed', action='store_true', help='满幅模式（Windows），默认 macOS 模式')
    parser.add_argument('src', nargs='?', default=DEFAULT_SRC, help=f'源图标 (默认 {DEFAULT_SRC})')
    args = parser.parse_args()

    if args.full_bleed:
        out = os.path.join(ROOT, 'src-tauri', 'icons', 'app-icon-full-1024.png')
        full_bleed_mode(args.src, out)
    else:
        out = os.path.join(ROOT, 'src-tauri', 'icons', 'app-icon-1024.png')
        macos_mode(args.src, out)
