"""Generate placeholder PWA icons: solid #1f5f8b square with white "RWA".

Usage: python scripts/make-icons.py
Writes PNGs to web/public/icons/. Needs Pillow. No resident data involved.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

BG = (0x1F, 0x5F, 0x8B)
FG = (255, 255, 255)
OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "icons"
FONTS = ["arialbd.ttf", "Arial Bold.ttf", "DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf"]


def load_font(size):
    for name in FONTS:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def make(size, text_frac, name):
    """text_frac: fraction of the canvas the text width may fill."""
    img = Image.new("RGB", (size, size), BG)
    draw = ImageDraw.Draw(img)
    target = size * text_frac
    fsize = size
    font = load_font(fsize)
    while fsize > 4:
        l, t, r, b = draw.textbbox((0, 0), "RWA", font=font)
        if r - l <= target:
            break
        fsize -= 2
        font = load_font(fsize)
    l, t, r, b = draw.textbbox((0, 0), "RWA", font=font)
    draw.text(((size - (r - l)) / 2 - l, (size - (b - t)) / 2 - t), "RWA", font=font, fill=FG)
    img.save(OUT / name, "PNG")
    print("wrote", name, size)


OUT.mkdir(parents=True, exist_ok=True)
make(192, 0.70, "icon-192.png")
make(512, 0.70, "icon-512.png")
# maskable: all content inside the central 60% (20% padding each side)
make(512, 0.60 * 0.90, "icon-maskable-512.png")
make(180, 0.70, "apple-touch-icon.png")
