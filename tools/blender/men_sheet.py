"""يجمع صور pose_test.py في لوحة واحدة معنونة. (بايثون عادي فيه pillow)
python tools/blender/men_sheet.py <الناتج.jpg> <الأعمدة> <عرض الخانة> <بادئة الصور> <وقفات مفصولة بفواصل> [زوايا]
كل خانة صورة <البادئة>-<الوقفة>-<الزاوية>.png، ويُقص عرضها حول الوسط.
"""
import sys

from PIL import Image, ImageDraw

out, cols, w, prefix, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5].split(",")
yaws = sys.argv[6].split(",") if len(sys.argv) > 6 else ["0", "45"]
cells = [(n, y, Image.open(f"{prefix}-{n}-{y}.png").convert("RGB")) for n in names for y in yaws]
h = max(round(w * im.height / im.width) for _, _, im in cells)
rows = (len(cells) + cols - 1) // cols
S = Image.new("RGB", (cols * w, rows * h), (30, 30, 30))
d = ImageDraw.Draw(S)
for i, (n, y, im) in enumerate(cells):
    x0, y0 = (i % cols) * w, (i // cols) * h
    S.paste(im.resize((w, round(w * im.height / im.width)), Image.LANCZOS), (x0, y0))
    d.text((x0 + 6, y0 + 4), f"{n} {y}", fill=(20, 20, 20))
S.save(out, quality=90)
print(out, S.size)
