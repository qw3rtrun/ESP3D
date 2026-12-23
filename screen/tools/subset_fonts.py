#!/usr/bin/env python
"""
Make the small embedded fonts of the marlin app (apps/marlin/src/fonts/) from
the npm font packages.

The page is served by the ESP without internet access, so the fonts are
inlined into index.html. To keep that small (flash is tight on 1 MB boards),
each font is cut down to:
  - the weights the design uses (variable font, wght axis limited),
  - the characters the UI can show: printable ASCII and the symbols found
    in the apps' sources for Inter; ASCII and a few symbols for JetBrains Mono (numbers,
    units, G-code). Accented letters (a file or network name with "ö") are
    left out: the browser draws those few with a system font,
  - only kerning as OpenType feature: the others (case, mark, ccmp, locl)
    serve accents and forms the UI does not use or turn on,
  - no hinting (browsers on phones do not need it).

Run after changing fonts, weights or adding new symbols to the UI:
    pip install fonttools brotli
    npm install --no-save inter-ui @fontsource-variable/jetbrains-mono
    python tools/subset_fonts.py
The output files are committed, so the normal build needs neither Python nor
fonttools. Fonts are under the SIL Open Font License 1.1 (see apps/marlin/src/fonts/).
"""

import glob
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
NODE = os.path.join(ROOT, "node_modules")
OUT = os.path.join(ROOT, "apps", "marlin", "src", "fonts")
# the marlin app shows its own pages and generic's board pages
SOURCES = [os.path.join(ROOT, "apps", app, "src") for app in ("marlin", "generic")]

ASCII = set(range(0x20, 0x7F))
# The mono font only shows numbers, units and G-code.
MONO_SYMBOLS = {ord(c) for c in "°·×−–—…"}


def ui_symbols():
    """Every non-ASCII character used in the UI sources."""
    chars = set()
    for path in [p for src in SOURCES for p in glob.glob(os.path.join(src, "**", "*.ts*"), recursive=True)]:
        with open(path, encoding="utf-8") as fh:
            chars.update(ord(c) for c in fh.read() if ord(c) > 0x7E)
    return chars


FONTS = [
    {
        "src": os.path.join(NODE, "inter-ui", "variable", "InterVariable.woff2"),
        "out": "inter.woff2",
        "chars": lambda: ASCII | ui_symbols(),
        "features": ["kern"],
        # opsz pinned to the text size (what Google Fonts serves by default)
        "axes": {"wght": (400, 700), "opsz": 14},
    },
    {
        "src": os.path.join(NODE, "@fontsource-variable", "jetbrains-mono", "files", "jetbrains-mono-latin-wght-normal.woff2"),
        "out": "jetbrains-mono.woff2",
        "chars": lambda: ASCII | MONO_SYMBOLS,
        # monospaced: no kerning; no programming ligatures (-> != ...) in a printer UI
        "features": [],
        "axes": {"wght": (500, 700)},
    },
]


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # the symbols, also on a Windows console
    os.makedirs(OUT, exist_ok=True)
    for spec in FONTS:
        wanted = spec["chars"]()
        font = TTFont(spec["src"], lazy=False)

        options = subset.Options()
        options.flavor = "woff2"
        options.hinting = False
        options.desubroutinize = True
        options.name_IDs = ["*"]  # keep copyright and license names
        options.layout_features = spec["features"]
        subsetter = subset.Subsetter(options)
        subsetter.populate(unicodes=wanted)
        subsetter.subset(font)
        # then limit the weight range (and pin other axes) of the variable font
        axes = {tag: value for tag, value in spec["axes"].items() if tag in [a.axisTag for a in font["fvar"].axes]}
        font = instancer.instantiateVariableFont(font, axes)

        missing = sorted(u for u in wanted if u not in font.getBestCmap())
        out = os.path.join(OUT, spec["out"])
        font.flavor = "woff2"
        font.save(out)
        print(f"{spec['out']}: {os.path.getsize(out)} bytes, {len(font.getBestCmap())} characters")
        if missing:
            print("  not in this font (browser falls back): " + " ".join(f"{chr(u)} U+{u:04X}" for u in missing))


if __name__ == "__main__":
    main()
