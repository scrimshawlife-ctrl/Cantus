"""Optional regeneration. Pass the OFL Bravura.otf file with Pillow installed."""

import sys
from pathlib import Path

from PIL import ImageFont

# One staff space is one quarter em in the SMuFL music font convention.
font = ImageFont.truetype(sys.argv[1], size=48)
glyphs = dict(
    treble=0xE050,
    bass=0xE062,
    alto=0xE05C,
    sharp=0xE262,
    flat=0xE260,
    natural=0xE261,
    whole=0xE0A2,
    half=0xE0A3,
    black=0xE0A4,
    rest=0xE4E5,
)
body = [
    "// Binary symbol measurements at 12 pixels per staff space. See music_masks.py and Bravura-LICENSE.txt.",
    "// First two entries give width and baseline. Remaining integers pack rows, low bit at left.",
    "export const shapes = {",
]
for name, code in glyphs.items():
    char = chr(code)
    left, top, right, bottom = font.getbbox(char, anchor="ls")
    ink = font.getmask(char, mode="L")
    w, h = ink.size
    rows = [sum(1 << x for x in range(w) if ink[y * w + x] > 112) for y in range(h)]
    body.append("    " + name + ": [" + ", ".join(map(str, [w, -top, *rows])) + "],")
body.append("};")
Path(__file__).with_name("symbols.mjs").write_text("\n".join(body) + "\n", encoding="utf-8")
