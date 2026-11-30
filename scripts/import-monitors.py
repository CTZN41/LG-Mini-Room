"""Merge the reviewed LG monitor snapshot into the room catalog.

  python scripts/import-monitors.py <monitors.db> data/lg_appliances.db

The snapshot comes from scripts/build-monitor-snapshot.py. It is accepted only when its models and
photos are exactly the ones approved in data/monitor-photo-review.json. Running it again adds nothing.
"""
import argparse
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from catalog_photo_store import prepare_snapshot_images

REVIEW = Path(__file__).resolve().parent.parent / 'data' / 'monitor-photo-review.json'
TABLES = ('images', 'appearance_groups', 'products', 'product_components', 'monitor_source')


def approved(db):
    review = json.loads(REVIEW.read_text(encoding='utf-8'))
    ok = {code: v['photo_sha256'] for code, v in review.items() if v['decision'] == 'ok'}
    rows = db.execute('''SELECT p.model_name,p.category,i.sha256,i.data FROM incoming.products p
        LEFT JOIN incoming.images i USING(image_id)''').fetchall()
    if {model for model, *_ in rows} != set(ok) or len(rows) != len(ok):
        raise ValueError('Snapshot models differ from the approved review')
    for model, category, digest, blob in rows:
        if category != '모니터' or digest != ok[model] or sha256(blob).hexdigest() != digest:
            raise ValueError('Snapshot photo differs from the reviewed one: ' + model)
    if {r[0] for r in db.execute('SELECT sha256 FROM incoming.images')} != set(ok.values()):
        raise ValueError('Unexpected image in monitor snapshot')
    return len(rows)


def merge(source, target):
    with closing(sqlite3.connect(target.resolve().as_uri() + '?mode=rw', uri=True)) as db:
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('ATTACH ? AS incoming', (source.resolve().as_uri() + '?mode=ro',))
        with db:
            db.execute('BEGIN IMMEDIATE')
            count = approved(db)
            image_columns = prepare_snapshot_images(db, 'incoming')
            db.execute('''CREATE TABLE IF NOT EXISTS monitor_source(product_id INTEGER PRIMARY KEY REFERENCES products,
                product_url TEXT NOT NULL, label_evidence TEXT NOT NULL, reviewed_on TEXT NOT NULL)''')
            # One model name, one category: a second category would make the scan lookup ambiguous.
            clash = db.execute('''SELECT i.model_name FROM incoming.products i JOIN main.products p
                ON upper(trim(p.model_name))=upper(trim(i.model_name)) WHERE p.product_id<>i.product_id LIMIT 1''').fetchone()
            if clash:
                raise ValueError('Model already in the catalog under another product: ' + clash[0])
            for table in TABLES:
                columns = image_columns if table == 'images' else '*'
                db.execute(f'INSERT INTO main.{table} SELECT {columns} FROM incoming.{table} EXCEPT SELECT {columns} FROM main.{table}')
            n = db.execute("SELECT count(*) FROM main.products p JOIN incoming.products i USING(product_id)").fetchone()[0]
            if n != count:
                raise ValueError('Monitor count mismatch after merge')
            if db.execute('PRAGMA foreign_key_check').fetchone() or db.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                raise ValueError('Catalog integrity check failed')
            print(f'{count} monitors in the catalog · {db.total_changes} rows added')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('source', type=Path)
    parser.add_argument('catalog', type=Path)
    args = parser.parse_args()
    if args.source.resolve() == args.catalog.resolve():
        parser.error('Use the monitor snapshot and the catalog, not the same file twice')
    merge(args.source, args.catalog)
