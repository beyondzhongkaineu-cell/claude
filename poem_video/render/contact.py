# 把若干截图拼成联系表：python3 contact.py <dir> <out.png> [cols]
import sys, glob, os
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]; cols = int(sys.argv[3]) if len(sys.argv) > 3 else 4
fs = sorted(glob.glob(os.path.join(d, 'f_*.png')), key=lambda p: float(os.path.basename(p)[2:-4]))
tw, th = 270, 480
rows = (len(fs) + cols - 1) // cols
im = Image.new('RGB', (cols * (tw + 6), rows * (th + 26)), (255, 255, 255))
dr = ImageDraw.Draw(im)
for i, p in enumerate(fs):
    x, y = (i % cols) * (tw + 6), (i // cols) * (th + 26)
    im.paste(Image.open(p).convert('RGB').resize((tw, th), Image.LANCZOS), (x, y + 22))
    dr.text((x + 4, y + 4), os.path.basename(p)[2:-4] + ' s', fill=(0, 0, 0))
im.save(out)
