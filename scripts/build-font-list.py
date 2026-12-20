#!/usr/bin/env python3
"""Build src/lib/googleFonts.json, the names shown under "Get more fonts".

Usage:
    git clone --depth 1 --filter=blob:none --sparse https://github.com/google/fonts.git gf
    git -C gf sparse-checkout set --no-cone '/ofl/*/METADATA.pb' '/apache/*/METADATA.pb' '/ufl/*/METADATA.pb'
    python3 scripts/build-font-list.py gf

Each family is one string: its name, a letter for its kind, and "b" when it has Bangla letters.
"""

import json
import re
import sys
from pathlib import Path

KINDS = {"SANS_SERIF": "s", "SERIF": "r", "MONOSPACE": "m", "DISPLAY": "d", "HANDWRITING": "h"}
# Families whose letters are drawings, bars or blanks rather than text.
NOT_TEXT = re.compile(r"Barcode|^Noto Color|^Flow |^Redacted|^Material|^Yarndings|Emoji|^Adobe Blank|Icons|^Wavefont|^Linefont")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    families = {}
    for path in Path(sys.argv[1]).glob("*/*/METADATA.pb"):
        text = path.read_text(encoding="utf-8")
        name = re.search(r'^name: "(.+)"', text, re.M).group(1)
        kind = re.search(r'^category: "(\w+)"', text, re.M)
        subsets = re.findall(r'^subsets: "(.+)"', text, re.M)
        if NOT_TEXT.search(name) or not kind:
            continue
        families[name] = f"{name}|{KINDS[kind.group(1)]}" + ("b" if "bengali" in subsets else "")
    out = Path(__file__).resolve().parent.parent / "src" / "lib" / "googleFonts.json"
    names = [families[name] for name in sorted(families, key=str.lower)]
    out.write_text(json.dumps(names, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(names), "families,", sum(entry.endswith("b") for entry in names), "with Bangla")


if __name__ == "__main__":
    main()
