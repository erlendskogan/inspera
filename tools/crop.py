#!/usr/bin/env python3
"""
Klipper ut et område av et bilde (f.eks. en figur fra en PDF-side) og lagrer det.

Bruk:
    python3 tools/crop.py <kilde.png> <x0> <y0> <x1> <y1> <mål.png> [--pad 6] [--trim]

Koordinatene er piksler i kildebildet (øverst til venstre = 0,0).
--pad  legger til marg rundt utsnittet (standard 6 px)
--trim fjerner hvit kant rundt figuren etter utklipp
Bruk også `python3 tools/crop.py --info <bilde>` for å se størrelsen på et bilde.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops


def trim(img: Image.Image, pad: int) -> Image.Image:
    bg = Image.new(img.mode, img.size, (255, 255, 255) if img.mode == "RGB" else 255)
    diff = ImageChops.difference(img, bg)
    if diff.mode != "L":
        diff = diff.convert("L")
    diff = diff.point(lambda p: 255 if p > 18 else 0)
    box = diff.getbbox()
    if not box:
        return img
    x0, y0, x1, y1 = box
    return img.crop((max(0, x0 - pad), max(0, y0 - pad), min(img.width, x1 + pad), min(img.height, y1 + pad)))


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if argv[0] == "--info":
        for p in argv[1:]:
            with Image.open(p) as im:
                print(f"{p}: {im.width}×{im.height} px")
        return 0
    pad = 6
    do_trim = False
    args = []
    i = 0
    while i < len(argv):
        if argv[i] == "--pad":
            pad = int(argv[i + 1])
            i += 2
            continue
        if argv[i] == "--trim":
            do_trim = True
            i += 1
            continue
        args.append(argv[i])
        i += 1
    if len(args) != 6:
        print(__doc__)
        return 1
    src, x0, y0, x1, y1, dst = args[0], *map(int, args[1:5]), args[5]
    with Image.open(src) as im:
        im = im.convert("RGB")
        box = (max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad))
        out = im.crop(box)
        if do_trim:
            out = trim(out, pad)
        Path(dst).parent.mkdir(parents=True, exist_ok=True)
        out.save(dst, optimize=True)
        print(f"Lagret {dst} ({out.width}×{out.height} px)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
