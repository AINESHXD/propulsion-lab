"""Turn the stills of preview_stills.cjs into light webp files: app/static/previews/<id>.webp."""

from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "app" / "static" / "previews"

if __name__ == "__main__":
    for f in sorted(OUT.glob("*.png")):
        Image.open(f).convert("RGB").resize((800, 500), Image.LANCZOS).save(f.with_suffix(".webp"), quality=70, method=6)
        f.unlink()
    print(len(list(OUT.glob("*.webp"))), "stills,", sum(f.stat().st_size for f in OUT.glob("*.webp")) // 1024, "KB")
