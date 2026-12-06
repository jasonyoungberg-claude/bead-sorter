# Upscaled pixel art for the import steps (developer menu → Test imports → Upscales and backgrounds). Pillow 10+.
# Run from the repo root: python3 scripts/import-tests/upscales.py public/import-tests/upscales
# The same 16×16 sprite every time, so each picture should come back as that sprite (16×16, or 18×18 with a margin).
import sys
from PIL import Image
out = sys.argv[1]
ART = [
  '................',
  '......kkkk......',
  '....kkrrrrkk....',
  '...krrwwrrrrk...',
  '..krrwwrrrwwrk..',
  '..krrrrrrrwwrk..',
  '.krwwrrrrrrrrrk.',
  '.krwwrrwwrrrrrk.',
  '.kkrrrrwwrrrkkk.',
  '..kkkkkkkkkkk...',
  '....kssssssk....',
  '....ksbsbbsk....',
  '....kssssssk....',
  '....ksssssssk...',
  '.....kkkkkkk....',
  '................',
]
PAL = {'k': (40, 30, 50), 'r': (214, 60, 60), 'w': (250, 244, 230), 's': (240, 214, 170), 'b': (60, 40, 40)}
def sprite(bg=None):
  im = Image.new('RGBA', (16, 16))
  im.putdata([PAL[c] + (255,) if c in PAL else (bg + (255,) if bg else (0, 0, 0, 0)) for row in ART for c in row])
  return im
SKY = (120, 180, 230)
opaque = sprite(SKY)
opaque.resize((64, 64), Image.NEAREST).convert('RGB').save(f'{out}/exact-4x.png')
# 2.5× nearest: cells alternate 2 and 3 pixels wide (fitted grid)
opaque.resize((40, 40), Image.NEAREST).convert('RGB').save(f'{out}/fractional-2.5x.png')
# 4× wide, 3× tall: not square cells (the Square cells switch)
opaque.resize((64, 48), Image.NEAREST).convert('RGB').save(f'{out}/wide-4x3.png')
# 4×, then cropped 2 pixels at the left and top: the grid doesn't start at the corner
opaque.resize((64, 64), Image.NEAREST).crop((2, 2, 64, 64)).convert('RGB').save(f'{out}/offset-grid.png')
# 6× with smooth scaling: blended colors at every edge (fitted grid, sampled cell colors, fewer colors)
opaque.resize((96, 96), Image.BILINEAR).convert('RGB').save(f'{out}/smooth-6x.png')
# 5× as a JPEG: noisy colors everywhere
opaque.resize((80, 80), Image.NEAREST).convert('RGB').save(f'{out}/jpeg-5x.jpg', quality=70)
# 3× with a transparent background (no background guess needed)
sprite().resize((48, 48), Image.NEAREST).save(f'{out}/transparent-3x.png')
# 4× on a solid green background with a one-cell margin (background guessed from the border)
framed = Image.new('RGBA', (18, 18), (90, 170, 90, 255)); framed.paste(sprite(), (1, 1), sprite())
framed.resize((72, 72), Image.NEAREST).convert('RGB').save(f'{out}/solid-background-4x.png')
