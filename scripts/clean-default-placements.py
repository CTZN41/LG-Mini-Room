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
sofa bed desk chair dresser floor_lamp plant_small
tvset standbyme tower_ac wall_ac wash_m wash_s wash_b puri_p puri_m puri_b
styler fridge_bm fridge_pb fridge_sg vacuum robot_vacuum
""".split())


def clean(db, apply):
    removed = collections.Counter()
    changed = 0
    for owner, key, raw in db.execute("SELECT owner,key,value FROM saves WHERE key IN (?,?,?)", ROOM_KEYS).fetchall():
        saved = json.loads(raw)
        touched = False
        for layout, items in saved.get("layouts", {}).items():
            if layout not in ("A", "B", "C") or not isinstance(items, list):
                continue
            keep = []
            for item in items:
                if item.get("k") in RETIRED:
                    removed[item["k"]] += 1
                    touched = True
                else:
                    keep.append(item)
            saved["layouts"][layout] = keep
        if touched:
            changed += 1
            if apply:
                db.execute("UPDATE saves SET value=? WHERE owner=? AND key=?",
                           (json.dumps(saved, ensure_ascii=False, separators=(",", ":")), owner, key))
    return {"saves": changed, "placements": sum(removed.values()), "items": dict(removed)}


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
            if clean(db, False)["placements"]:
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
        if args.apply and clean(db, False)["placements"]:
            raise RuntimeError("Some retired placements remain")
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
