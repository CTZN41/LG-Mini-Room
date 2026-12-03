"""Import a reviewed miniroom-collection into the distributable furniture SQLite catalog."""
import argparse
import io
import json
import os
import sqlite3
import tempfile
from pathlib import Path

from PIL import Image

GROUPS = {
    "01": ("소파", 150), "02": ("TV장", 150), "03": ("책상", 150),
    "04": ("러그", 130), "05": ("침대", 180), "07": ("식탁", 150), "08": ("의자", 100),
}
BEDDING = [
    ("hotel", "호텔 화이트", "아이보리 바탕에 네이비 이중 테두리"),
    ("denim", "데님 스트라이프", "바랜 데님 블루에 굵은 아이보리 세로줄"),
    ("gingham", "버터 깅엄", "버터 옐로와 크림색 체크"),
    ("plum", "플럼 퀼트", "자두색 다이아몬드 누빔과 연분홍 안감"),
    ("star", "한밤의 별", "짙은 남색 바탕에 작은 별과 초승달"),
]


def build(source, output):
    manifest = json.loads((source / "manifest.json").read_text("utf-8-sig"))
    if manifest["directionOrder"] != ["front", "front-flipped", "rear", "rear-flipped"]:
        raise ValueError("Unexpected source direction order")
    products, variants, frames = [], [], []
    for kind in ("items", "finishes"):
        for code, item in manifest[kind].items():
            surface = item.get("surface")
            if surface:
                category, price = ("벽지" if surface == "벽" else "바닥"), 130
            else:
                category, price = ("의자", 100) if code == "03D" else GROUPS[code[:2]]
            sku = "art_" + code.lower()
            products.append((sku, item["name"], category, price, item.get("width", 0), item.get("depth", 0), ""))
            for variant in item["variants"]:
                variants.append((sku, variant["id"], variant["name"]))
                views = [variant] if surface else variant["views"]
                if len(views) != (1 if surface else 4):
                    raise ValueError(sku)
                for direction, view in enumerate(views):
                    with Image.open(source / view["file"]) as original:
                        sprite = original.convert("RGBA")
                    if not sprite.getbbox():
                        raise ValueError(view["file"])
                    frames.append((sku, variant["id"], direction, view.get("ax", 0), view.get("ay", 0), sprite))
    for key, name, detail in BEDDING:
        products.append(("bedding_" + key, name, "침구", 120, 0, 0, detail))

    # Pack losslessly at native scale. Sprite anchors stay relative to each crop.
    coords, x, y, row = [], 0, 0, 0
    for sku, variant, direction, ax, ay, sprite in frames:
        if x + sprite.width > 1024:
            x, y, row = 0, y + row, 0
        coords.append((sku, variant, direction, x, y, sprite.width, sprite.height, ax, ay))
        x += sprite.width
        row = max(row, sprite.height)
    atlas = Image.new("RGBA", (1024, y + row))
    for frame, rect in zip(frames, coords):
        atlas.paste(frame[-1], rect[3:5])
    packed = io.BytesIO()
    atlas.save(packed, "PNG", optimize=True)

    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        path = Path(temp) / "catalog.sqlite"
        with sqlite3.connect(path) as db:
            db.executescript("""
                PRAGMA foreign_keys=ON;
                CREATE TABLE furniture(sku TEXT PRIMARY KEY, name TEXT NOT NULL,
                  category TEXT NOT NULL, price INTEGER NOT NULL CHECK(price>=0), width INTEGER, depth INTEGER, detail TEXT);
                CREATE TABLE variants(sku TEXT REFERENCES furniture, id TEXT, name TEXT NOT NULL, PRIMARY KEY(sku,id));
                CREATE TABLE frames(sku TEXT, variant TEXT, direction INTEGER, x INTEGER, y INTEGER,
                  width INTEGER, height INTEGER, ax INTEGER, ay INTEGER, PRIMARY KEY(sku,variant,direction), FOREIGN KEY(sku,variant) REFERENCES variants(sku,id));
                CREATE TABLE artwork(id INTEGER PRIMARY KEY CHECK(id=1), png BLOB NOT NULL);
            """)
            db.executemany("INSERT INTO furniture VALUES(?,?,?,?,?,?,?)", products)
            db.executemany("INSERT INTO variants VALUES(?,?,?)", variants)
            db.executemany("INSERT INTO frames VALUES(?,?,?,?,?,?,?,?,?)", coords)
            db.execute("INSERT INTO artwork VALUES(1,?)", (packed.getvalue(),))
        db.close()
        os.replace(path, output)
    print(f"{len(products)} SKUs, {len(coords)} sprite frames")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
