"""Generate the app icons, favicons and logo assets from the real RWA logo.

Usage: python scripts/make-icons.py   (from the repo root)
Reads web/public/brand/rwa-logo.png (640x640 RGBA, circular logo on near-white corners).
Writes web/public/brand/rwa-logo-{circle,96,192}.png, web/public/icons/*.png and
web/public/favicon-{32,48}.png. Needs only Pillow. Deterministic. No resident data involved.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent / "web" / "public"
SRC = ROOT / "brand" / "rwa-logo.png"
BLUE = (0x38, 0xAA, 0xE0, 255)
PALE = (0xEE, 0xF4, 0xFB, 255)
RADIUS = 319  # inscribed circle radius in the 640px source
SS = 4  # supersampling for antialiased circle masks
# Favicon crop: the house and its white glow, centred, as a fraction of the source width.
FAV_CROP = 0.27


def circle_mask(size, radius=None):
    """Antialiased filled-circle mask of `size`, centred, `radius` (default size/2)."""
    radius = size / 2 if radius is None else radius
    big = Image.new("L", (size * SS, size * SS), 0)
    c = size * SS / 2
    r = radius * SS
    ImageDraw.Draw(big).ellipse((c - r, c - r, c + r, c + r), fill=255)
    return big.resize((size, size), Image.LANCZOS)


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    print("wrote", path.relative_to(ROOT.parent.parent), img.size)


def main():
    src = Image.open(SRC).convert("RGBA")
    w = src.size[0]
    assert src.size == (640, 640), src.size

    # Circle logo: transparent outside the inscribed circle.
    circle = src.copy()
    circle.putalpha(circle_mask(w, RADIUS))
    save(circle, ROOT / "brand" / "rwa-logo-circle.png")
    for s in (96, 192):
        save(circle.resize((s, s), Image.LANCZOS), ROOT / "brand" / f"rwa-logo-{s}.png")

    def tile(size, bg, frac):
        img = Image.new("RGBA", (size, size), bg)
        d = round(size * frac)
        logo = circle.resize((d, d), Image.LANCZOS)
        off = (size - d) // 2
        img.alpha_composite(logo, (off, off))
        return img

    save(tile(192, PALE, 0.88), ROOT / "icons" / "icon-192.png")
    save(tile(512, PALE, 0.88), ROOT / "icons" / "icon-512.png")
    save(tile(180, PALE, 0.88), ROOT / "icons" / "apple-touch-icon.png")
    save(tile(512, BLUE, 0.78), ROOT / "icons" / "icon-maskable-512.png")

    # Favicons: house crop on a blue disc with transparent corners.
    cw = round(w * FAV_CROP)
    x0 = (w - cw) // 2
    crop = circle.crop((x0, x0, x0 + cw, x0 + cw))
    for s in (32, 48):
        big = s * SS
        disc = Image.new("RGBA", (big, big), (0, 0, 0, 0))
        disc.paste(Image.new("RGBA", (big, big), BLUE), (0, 0), circle_mask(big))
        inner = round(big * 0.84)
        off = (big - inner) // 2
        crop_s = crop.resize((inner, inner), Image.LANCZOS)
        crop_s.putalpha(circle_mask(inner))
        disc.alpha_composite(crop_s, (off, off))
        save(disc.resize((s, s), Image.LANCZOS), ROOT / f"favicon-{s}.png")


main()
