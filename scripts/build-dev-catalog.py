"""Build the team catalog from a reviewed product DB. Maintainer only: Python + Pillow."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import sqlite3
import tempfile

from PIL import Image, ImageOps

TABLES = (
    "appearance_groups", "images", "products", "product_components",
    "retired_sale_keys", "ai_home_source", "install_options",
    "camera_import", "camera_label", "camera_held", "monitor_source",
    "catalog_sale_sets", "catalog_sprite_images", "catalog_sprite_views",
)
DEST = Path(__file__).resolve().parents[1] / "data" / "dev-catalog"


def thumbnail(data, source_sha):
    if hashlib.sha256(data).hexdigest() != source_sha:
        raise ValueError(f"Source image checksum mismatch: {source_sha}")
    with Image.open(io.BytesIO(data)) as src:
        image = ImageOps.exif_transpose(src).convert("RGBA")
        image.thumbnail((192, 192), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        # Record provenance and keep visually identical thumbnails individually addressable.
        exif = Image.Exif()
        exif[270] = source_sha
        image.save(out, "WEBP", quality=82, method=4, exif=exif)
        return out.getvalue()


def build(source, version):
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "dev.sqlite"
        db = sqlite3.connect(target.as_uri(), uri=True)
        try:
            db.execute("ATTACH DATABASE ? AS src", (source.resolve().as_uri() + "?mode=ro",))
            db.execute("BEGIN")
            for table in TABLES:
                schema, = db.execute("SELECT sql FROM src.sqlite_schema WHERE type='table' AND name=?", (table,)).fetchone()
                db.execute(schema)
                # Generic sprites are installed from the pack. Preserve reviewed PNGs and
                # their interaction regions together, without importing requests or events.
                if table == "catalog_sprite_images":
                    continue
                if table == "catalog_sprite_views":
                    db.execute("""
                        INSERT INTO main.catalog_sprite_views
                        SELECT v.* FROM src.catalog_sprite_views v JOIN src.products p USING(product_id)
                        JOIN src.catalog_sprite_views front ON front.product_id=p.product_id AND front.view='front'
                        WHERE front.asset='review:' || front.receipt
                          AND ((front.receipt='ai:' || p.model_name AND p.photo_review_status='approved')
                            OR (front.receipt='ai-home-light-' || p.model_name AND p.category='조명'))
                          AND (v.view='front' OR v.receipt IS NULL)
                        ORDER BY v.product_id,v.view
                    """)
                    db.execute("""
                        INSERT INTO main.catalog_sprite_images
                        SELECT * FROM src.catalog_sprite_images
                        WHERE asset IN (SELECT asset FROM main.catalog_sprite_views)
                        ORDER BY asset
                    """)
                    if db.execute("""
                        SELECT 1 FROM src.catalog_sprite_views v
                        WHERE v.receipt IS NOT NULL AND NOT EXISTS (
                            SELECT 1 FROM main.catalog_sprite_views t WHERE t.receipt=v.receipt)
                    """).fetchone():
                        raise ValueError("Unapproved or unknown artwork in source. Review before publishing.")
                    continue
                if table != "images":
                    db.execute(f"INSERT INTO main.{table} SELECT * FROM src.{table} ORDER BY rowid")
                    continue
                # The room uses original photo hashes to choose the cabinet and door geometry.
                db.execute("CREATE TABLE catalog_photo_origins(thumbnail_sha TEXT PRIMARY KEY, original_sha TEXT NOT NULL)")
                for image_id, sha, data in db.execute("""
                    SELECT image_id, sha256, data FROM src.images
                    WHERE image_id IN (SELECT image_id FROM src.products) ORDER BY image_id
                """):
                    photo = thumbnail(data, sha)
                    db.execute("INSERT INTO catalog_photo_origins VALUES (?, ?)",
                               (hashlib.sha256(photo).hexdigest(), sha))
                    db.execute("INSERT INTO main.images VALUES (?, ?, 'image/webp', ?)",
                               (image_id, hashlib.sha256(photo).hexdigest(), photo))
            for table, name, sql in db.execute("SELECT tbl_name,name,sql FROM src.sqlite_schema WHERE type IN ('index','view') AND sql IS NOT NULL ORDER BY name"):
                if table in TABLES or name == "scan_code_matches":
                    db.execute(sql)
            db.execute(Path(__file__).with_name("catalog-product-types.sql").read_text(encoding="utf-8"))
            if db.execute("PRAGMA main.foreign_key_check").fetchone():
                raise ValueError("Development catalog has broken references")
            db.commit()
            counts = {t: db.execute(f"SELECT count(*) FROM main.{t}").fetchone()[0] for t in ("products", "images")}
        finally:
            db.close()
        raw = target.read_bytes()
    archive = gzip.compress(raw, compresslevel=9, mtime=0)
    manifest = dict(version=version, **counts, bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                    archiveSha256=hashlib.sha256(archive).hexdigest())
    DEST.mkdir(exist_ok=True)
    (DEST / "catalog.sqlite.gz").write_bytes(archive)
    (DEST / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(manifest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("version")
    args = parser.parse_args()
    build(args.source, args.version)
