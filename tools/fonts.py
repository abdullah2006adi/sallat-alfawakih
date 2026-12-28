"""يقتطع من خطي القاهرة والأميري ما تحتاجه اللعبة فقط ويحفظهما بصيغة woff2.
التشغيل: python tools/fonts.py <Cairo.ttf> <Amiri-Bold.ttf> <مجلد الإخراج>
"""
import io
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

cairo_path, amiri_path, out = sys.argv[1:4]

# العربية الأساسية والموسعة وأشكالها، والأرقام، وعلامات الترقيم، واللاتينية لأسماء أصحاب الأعمال
arabic = list(range(0x0600, 0x0700)) + list(range(0x0750, 0x0780)) + list(range(0xFB50, 0xFDFF)) + list(range(0xFE70, 0xFF00))
latin = list(range(0x20, 0x7F)) + [0xA0, 0xA9, 0xAB, 0xBB, 0xD7, 0xF7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026]
marks = [0x200C, 0x200D, 0x200E, 0x200F]


def save(font, unicodes, path, features):
    o = subset.Options()
    o.flavor = "woff2"
    o.layout_features = features
    o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    o.notdef_outline = True
    s = subset.Subsetter(o)
    s.populate(unicodes=unicodes)
    s.subset(font)
    font.flavor = "woff2"
    font.save(path)
    print(os.path.basename(path), os.path.getsize(path) // 1024, "KB,", len(font.getGlyphOrder()), "glyphs")


f = TTFont(cairo_path)
f = instancer.instantiateVariableFont(f, {"slnt": 0, "wght": (400, 1000)})
buf = io.BytesIO()
f.save(buf)
buf.seek(0)
f = TTFont(buf)
save(f, arabic[:0x100] + latin + marks, os.path.join(out, "cairo.woff2"),
     ["ccmp", "init", "medi", "fina", "rlig", "liga", "calt", "kern", "mark", "mkmk", "locl", "rvrn"])

a = TTFont(amiri_path)
save(a, list(range(0x0600, 0x0700)) + [0x20, 0xA0, 0xFD3E, 0xFD3F, 0xFDFA, 0xFDFB, 0x2026] + marks, os.path.join(out, "amiri.woff2"),
     ["ccmp", "init", "medi", "fina", "rlig", "calt", "kern", "mark", "mkmk", "curs", "locl"])
