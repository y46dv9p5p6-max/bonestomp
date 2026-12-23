# Builds the "Big kick" skill icon from the game's own skeleton render: tilted back as if flying away,
# with speed streaks and a little impact burst. Usage: python3 tools/kick-icon.py  (then tools/icons3d_pack.py)
from PIL import Image, ImageDraw, ImageFilter
import math, os
root = os.path.join(os.path.dirname(__file__), '..', 'assets', 'icons3d')
S = 256
sk = Image.open(os.path.join(root, 'e_skeleton.png')).convert('RGBA').resize((190, 190), Image.LANCZOS).rotate(28, resample=Image.BICUBIC, expand=True)
out = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(out)
# speed streaks trailing to the lower left (behind the flight)
for i, (y, L, w) in enumerate([(120, 78, 11), (150, 96, 13), (182, 70, 10), (96, 52, 8)]):
    x0 = 18 + i * 6
    d.rounded_rectangle((x0, y - w // 2, x0 + L, y + w // 2), radius=w // 2, fill=(255, 255, 255, 235), outline=(60, 70, 90, 255), width=3)
# an impact burst at the lower left where the foot hit
cx, cy, R, r = 62, 196, 40, 20
pts = [(cx + (R if k % 2 == 0 else r) * math.cos(math.pi * k / 7 + 0.2), cy + (R if k % 2 == 0 else r) * math.sin(math.pi * k / 7 + 0.2)) for k in range(14)]
d.polygon(pts, fill=(255, 205, 40, 255), outline=(60, 50, 30, 255), width=3)
d.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=(255, 250, 220, 255))
out.alpha_composite(sk, (S - sk.width + 4, -8))
out.save(os.path.join(root, 'kick.png'))
print('kick.png', out.size)
