# The animated test picture (Test pictures → Animated): a walking blob, made with Pillow (10+) as a real GIF encoder
# would. Run from the repo root: python3 scripts/import-tests/blob.py public/import-tests/animated
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
# 16×16 art, 6 frames, enlarged 8×, transparent background. Frames differ: pick one in the Frame tab.
blob = []
for k in range(6):
  im = Image.new('RGBA', (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
  dy = [0, 1, 2, 1, 0, -1][k]
  d.ellipse([3, 4 + dy, 12, 12 + dy], fill=(120, 200, 90, 255), outline=(30, 60, 30, 255))
  d.rectangle([5, 7 + dy, 6, 8 + dy], fill=(255, 255, 255, 255)); d.rectangle([9, 7 + dy, 10, 8 + dy], fill=(255, 255, 255, 255))
  d.point([(6, 8 + dy), (10, 8 + dy)], fill=(20, 20, 20, 255))
  lx = [4, 5, 6, 5, 4, 3][k]; d.rectangle([lx, 13, lx + 1, 14], fill=(30, 60, 30, 255)); d.rectangle([15 - lx - 1, 13, 15 - lx, 14], fill=(30, 60, 30, 255))
  d.point([(2 + k * 2 % 12, 1)], fill=(250, 200, 40, 255))
  blob.append(im.resize((128, 128), Image.NEAREST))
blob[0].save(f'{out}/blob.gif', save_all=True, append_images=blob[1:], duration=120, loop=0, disposal=2)
