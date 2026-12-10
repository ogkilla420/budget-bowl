"""Downscale ingredient thumbnails (displayed at 44px) to max 240px wide.

Recipe photos stay at ~900px (shown large on cards). Run: python scripts/optimize_images.py
"""
import os
from PIL import Image

TARGET_DIR = os.path.join(os.path.dirname(__file__), "..", "images", "ingredients")
MAX_WIDTH = 240
QUALITY = 82


def main():
    before = after = 0
    count = 0
    for name in sorted(os.listdir(TARGET_DIR)):
        if not name.lower().endswith((".jpg", ".jpeg")):
            continue
        path = os.path.join(TARGET_DIR, name)
        before += os.path.getsize(path)
        with Image.open(path) as im:
            im = im.convert("RGB")
            if im.width > MAX_WIDTH:
                h = round(im.height * MAX_WIDTH / im.width)
                im = im.resize((MAX_WIDTH, h), Image.LANCZOS)
            im.save(path, "JPEG", quality=QUALITY, optimize=True, progressive=True)
        after += os.path.getsize(path)
        count += 1
    print(f"optimized {count} ingredient photos: {before/1e6:.2f} MB -> {after/1e6:.2f} MB")


if __name__ == "__main__":
    main()
