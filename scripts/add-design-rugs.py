"""Add the eight design rugs (assets/design-rugs) to data/furniture.sqlite as 러그 products.

The pictures were redrawn on the room's 2:1 floor grid by scripts/convert-design-rugs.py. Each rug gets the four
direction views the room uses (front, front mirrored, rear = front turned 180 degrees, rear mirrored) and a single
'기본' colour. Running it again replaces these rugs; every other frame keeps its place in the atlas.
"""
import io
import json
import sqlite3
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "assets" / "design-rugs"
DB = ROOT / "data" / "furniture.sqlite"
PRICE = 130  # the same as the shop's other rugs
RUGS = [
    ("art_04c", "rug_01_mint_oval", "민트 타원 러그"),
    ("art_04d", "rug_02_cream_shag", "크림 털 러그"),
    ("art_04e", "rug_03_pink_floral", "핑크 꽃무늬 러그"),
    ("art_04f", "rug_04_mint_stripe", "민트 줄무늬 러그"),
    ("art_04g", "rug_05_pink_flower", "핑크 꽃 러그"),
    ("art_04h", "rug_06_lavender_checker", "라벤더 체크 러그"),
    ("art_04i", "rug_07_fringe_kilim", "술 장식 킬림 러그"),
    ("art_04j", "rug_08_blue_wave", "파란 물결 러그"),
]


def main():
    measure = json.loads((SOURCE / "_measure.json").read_text("utf-8"))
    ours = {sku for sku, _, _ in RUGS}
    db = sqlite3.connect(DB)
    atlas = Image.open(io.BytesIO(db.execute("SELECT png FROM artwork WHERE id=1").fetchone()[0])).convert("RGBA")
    keep = [row for row in db.execute("SELECT * FROM frames ORDER BY rowid") if row[0] not in ours]
    # The rows already packed stay where they are; the rugs go in new rows below the last one in use.
    bottom = max((y + h for _, _, _, _, y, _, h, _, _ in keep), default=0)
    frames = []
    for sku, name, _ in RUGS:
        front = Image.open(SOURCE / f"{name}.png").convert("RGBA")
        ax, ay = measure[name]["anchor"]
        rear = front.rotate(180)
        width = front.width
        for direction, (picture, anchor_x) in enumerate(
            [(front, ax), (ImageOps.mirror(front), width - 1 - ax), (rear, ax), (ImageOps.mirror(rear), width - 1 - ax)]
        ):
            frames.append((sku, direction, picture, anchor_x, ay))
    x, y, row, coords = 0, bottom, 0, []
    for sku, direction, picture, ax, ay in frames:
        if x + picture.width > atlas.width:
            x, y, row = 0, y + row, 0
        coords.append((sku, "base", direction, x, y, picture.width, picture.height, ax, ay))
        x += picture.width
        row = max(row, picture.height)
    grown = Image.new("RGBA", (atlas.width, max(bottom, y + row)))
    grown.paste(atlas.crop((0, 0, atlas.width, min(atlas.height, bottom))), (0, 0))
    for (_, _, picture, _, _), rect in zip(frames, coords):
        grown.paste(picture, rect[3:5])
    packed = io.BytesIO()
    grown.save(packed, "PNG", optimize=True)
    with db:
        db.executemany("DELETE FROM frames WHERE sku=?", [(sku,) for sku in ours])
        db.executemany("DELETE FROM variants WHERE sku=?", [(sku,) for sku in ours])
        db.executemany("DELETE FROM furniture WHERE sku=?", [(sku,) for sku in ours])
        for sku, name, title in RUGS:
            size = measure[name]
            db.execute("INSERT INTO furniture VALUES(?,?,?,?,?,?,?)", (sku, title, "러그", PRICE, size["w"], size["d"], ""))
            db.execute("INSERT INTO variants VALUES(?,?,?)", (sku, "base", "기본"))
        db.executemany("INSERT INTO frames VALUES(?,?,?,?,?,?,?,?,?)", coords)
        db.execute("UPDATE artwork SET png=? WHERE id=1", (packed.getvalue(),))
    db.execute("VACUUM")
    db.close()
    print(f"{len(RUGS)} rugs, {len(coords)} frames, atlas {grown.width}x{grown.height}")


if __name__ == "__main__":
    main()
