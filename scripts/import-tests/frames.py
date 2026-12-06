# Animated test pictures for the frame picker (developer menu → Test imports → Animated). Pillow 10+.
# Run from the repo root: python3 scripts/import-tests/frames.py public/import-tests/animated
# Made with Pillow on purpose: a real encoder's choices (optimized diff frames, disposal, interlace, hidden default
# image, palette/gray/RGB APNG) rather than our own writers. Every animated file matched Chromium's ImageDecoder.
import sys, random
from PIL import Image, ImageDraw
out = sys.argv[1]

random.seed(3)
def frames(n, w, h, trans=True):
  fs = []
  for k in range(n):
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0) if trans else (30, 40, 50, 255))
    d = ImageDraw.Draw(im)
    for j in range(6):
      x = random.randrange(w); y = random.randrange(h)
      d.rectangle([x, y, x + random.randrange(1, w // 2), y + random.randrange(1, h // 2)],
                  fill=(random.randrange(256), random.randrange(256), random.randrange(256), 255))
    d.rectangle([k, k, k + 3, k + 3], fill=(255, 255, 0, 255))
    fs.append(im)
  return fs
f = frames(8, 40, 30)
f[0].save(f'{out}/a.gif', save_all=True, append_images=f[1:], duration=100, loop=0, disposal=2)
f[0].save(f'{out}/b.gif', save_all=True, append_images=f[1:], duration=100, loop=0, optimize=True)
g = frames(6, 64, 48, trans=False)
g[0].save(f'{out}/c.gif', save_all=True, append_images=g[1:], duration=80, interlace=True)
g[0].save(f'{out}/d.gif', save_all=True, append_images=g[1:], duration=80, disposal=1)
f[0].save(f'{out}/a.png', save_all=True, append_images=f[1:], duration=100, loop=0)
f[0].save(f'{out}/b.png', save_all=True, append_images=f[1:], duration=100, loop=0, disposal=1, blend=1)
f[0].save(f'{out}/c.png', save_all=True, append_images=f[1:], duration=100, loop=0, disposal=2, blend=1, default_image=False)
gp = [x.convert('RGB').quantize(16) for x in g]
gp[0].save(f'{out}/d.png', save_all=True, append_images=gp[1:], duration=80)
gl = [x.convert('L') for x in g]
gl[0].save(f'{out}/e.png', save_all=True, append_images=gl[1:], duration=80)
gr = [x.convert('RGB') for x in g]
gr[0].save(f'{out}/f.png', save_all=True, append_images=gr[1:], duration=80, disposal=2, blend=1)

# Noisy frames: long LZW streams that fill the 4096-entry code table and force clear codes.
random.seed(5)
W, H = 96, 64
big = []
for k in range(4):
  im = Image.new('RGB', (W, H))
  im.putdata([(random.randrange(256), (i * 7 + k * 30) % 256, (i // W * 3) % 256) for i in range(W * H)])
  big.append(im)
big[0].save(f'{out}/big.gif', save_all=True, append_images=big[1:], duration=50)
# Half-transparent pixels blended over the previous frame (smooth colors so the file stays small).
al = []
for k in range(4):
  im = Image.new('RGBA', (W, H))
  im.putdata([((x * 2 + k * 40) % 256, (y * 2) % 256, 160, 255 if (x % 5 or y % 3) else random.randrange(256))
              for y in range(H) for x in range(W)])
  al.append(im)
al[0].save(f'{out}/alpha.png', save_all=True, append_images=al[1:], duration=50, blend=1)

# A little walking blob: 16×16 art, 6 frames, enlarged 8×, transparent background (the Frame tab demo).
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

# One frame only, 16×16 enlarged 4×: no Frame tab.
one = blob[2].resize((64, 64), Image.NEAREST).convert('RGB')
one.save(f'{out}/single-frame.gif')
one.save(f'{out}/single-frame.png')
