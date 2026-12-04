"""Remove retired starter sprites from saved room placements. Dry-run by default."""
import argparse
import collections
import datetime
import json
from pathlib import Path
import sqlite3

ROOM_KEYS = ("dotroom", "lg-miniroom.dot.my", "lg-miniroom.dot.my.thinq")
# Explicit sprite IDs. Product catalog SKUs and purchased art_* variants are distinct.
RETIRED = set("""
sofa bed desk chair dresser plant_small wardrobe bookshelf nightstand dining coffee stool bench
island counter vanity shower frame frame2 cushion cushion2 partition plant_big slippers rug rug_round mat upper window
tvset standbyme tower_ac wall_ac wash_m wash_s wash_b puri_p puri_m puri_b
styler fridge_bm fridge_pb fridge_sg vacuum robot_vacuum
""".split())


def clean(db, apply):
    removed = collections.Counter()
    changed = 0
    keys = (*ROOM_KEYS, "lg-miniroom.dot.dream.retro-c",
            *(key + suffix for key in ROOM_KEYS for suffix in (".before-wood", ".before-unit-limit")))
    placeholders = ",".join("?" for _ in keys)
    for owner, key, raw in db.execute(f"SELECT owner,key,value FROM saves WHERE key IN ({placeholders})", keys).fetchall():
        saved = json.loads(raw)
        touched = False
        def filtered(items, field):
            nonlocal touched
            keep = []
            for item in items:
                sku = item.get("k") if isinstance(item, dict) else item
                if sku in RETIRED:
                    removed[field + "/" + sku] += 1
                    touched = True
                else:
                    keep.append(item)
            return keep
        for layout, items in saved.get("layouts", {}).items():
            if layout in ("A", "B", "C") and isinstance(items, list):
                saved["layouts"][layout] = filtered(items, "placed")
        for field in ("stash", "ownedFurniture"):
            if isinstance(saved.get(field), list):
                saved[field] = filtered(saved[field], field)
        if touched:
            changed += 1
            if apply:
                db.execute("UPDATE saves SET value=? WHERE owner=? AND key=?",
                           (json.dumps(saved, ensure_ascii=False, separators=(",", ":")), owner, key))
    for sku, count in db.execute("SELECT sku,COUNT(*) FROM decor_owned GROUP BY sku").fetchall():
        if sku in RETIRED:
            removed["decor_owned/" + sku] = count
            if apply:
                db.execute("DELETE FROM decor_owned WHERE sku=?", (sku,))
    return {"saves": changed, "references": sum(removed.values()), "items": dict(removed)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--backup-dir", type=Path)
    args = parser.parse_args()
    if args.apply and not args.backup_dir:
        parser.error("--apply requires --backup-dir")
    uri = args.database.resolve().as_uri() + ("?mode=rw" if args.apply else "?mode=ro")
    with sqlite3.connect(uri, uri=True, timeout=30) as db:
        if args.apply:
            db.execute("BEGIN IMMEDIATE")
            if clean(db, False)["references"]:
                args.backup_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
                stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
                backup = args.backup_dir / ("before-starter-cleanup-" + stamp + ".sqlite")
                backup.touch(mode=0o600, exist_ok=False)
                with sqlite3.connect(uri, uri=True) as source, sqlite3.connect(backup) as target:
                    source.backup(target)
                    if target.execute("PRAGMA quick_check").fetchone() != ("ok",):
                        raise RuntimeError("Backup integrity check failed")
                print("Backup:", backup)
        result = clean(db, args.apply)
        if args.apply and clean(db, False)["references"]:
            raise RuntimeError("Some retired placements remain")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
