"""Back up a product catalog, copy its referenced photos, or prepare a verified slim copy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
from contextlib import closing
from tempfile import TemporaryDirectory


def readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)


def manifest(db):
    if db.execute('PRAGMA integrity_check').fetchone() != ('ok',) or db.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('Catalog integrity check failed')
    products = list(db.execute('SELECT product_id,image_id,sha256 FROM products LEFT JOIN images USING(image_id) ORDER BY product_id'))
    if any(not digest for _, _, digest in products):
        raise ValueError('Product has no image')
    used = {image_id for _, image_id, _ in products}
    images = []
    for iid, digest, mime, data in db.execute('SELECT image_id,sha256,mime_type,data FROM images ORDER BY image_id'):
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Image {iid} checksum mismatch')
        images.append(dict(image_id=iid, sha256=digest, mime_type=mime, size=len(data), referenced=iid in used))
    return dict(products=[dict(product_id=p, image_id=i, sha256=h) for p,i,h in products], images=images)


def snapshot(db, folder):
    folder.mkdir(exist_ok=False, parents=True)
    backup = folder / 'lg_appliances.db'
    with closing(sqlite3.connect(backup)) as copy:
        db.backup(copy)
        report = manifest(copy)
    with backup.open('rb') as stream:
        report['backup_sha256'] = hashlib.file_digest(stream, 'sha256').hexdigest()
    (folder/'manifest.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    return report


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('action', choices=['backup','upload','verify','bind','slim'])
    args.add_argument('source', type=Path)
    args.add_argument('output', nargs='?', type=Path)
    a = args.parse_args()
    if bool(a.output) != (a.action in ('backup','slim')):
        args.error('Specify a new output directory for backup or a new database path for slim')
    with closing(sqlite3.connect(a.source.resolve().as_uri()+'?mode=rw',uri=True) if a.action=='bind' else readonly(a.source)) as db:
        if a.action == 'backup':
            report = snapshot(db, a.output)
            print('Products:',len(report['products']), 'images:',len(report['images']), 'referenced:',sum(i['referenced'] for i in report['images']), 'backup SHA-256:',report['backup_sha256'])
            return
        from catalog_photo_store import PhotoStore
        store = PhotoStore()
        db.execute('BEGIN IMMEDIATE' if a.action=='bind' else 'BEGIN')
        bound = db.execute("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='catalog_photo_store'").fetchone()
        if bound and db.execute('SELECT bucket FROM catalog_photo_store').fetchall() != [(store.bucket,)]:
            raise ValueError('Existing catalog binding refers to a different bucket')
        report = manifest(db)
        count = added = 0
        for row in report['images']:
            if not row['referenced']:
                continue
            if a.action == 'upload':
                data, = db.execute('SELECT data FROM images WHERE image_id=?',(row['image_id'],)).fetchone()
                added += store.ensure(row['sha256'], row['mime_type'], data)
            else:
                store.verify(row['sha256'], row['mime_type'], row['size'])
            count += 1
        print('Verified referenced images:',count,'new uploads:',added)
        if a.action == 'bind' and not bound:
            db.execute('CREATE TABLE catalog_photo_store(bucket TEXT NOT NULL)')
            db.execute('INSERT INTO catalog_photo_store VALUES (?)',(store.bucket,))
            db.commit()
        if a.action == 'slim':
            with TemporaryDirectory(dir=a.output.parent) as tmp:
                staged = Path(tmp)/'slim.db'
                with closing(sqlite3.connect(staged)) as copy:
                    db.backup(copy)
                    copy.execute('ALTER TABLE images DROP COLUMN data')
                    if not bound:
                        copy.execute('CREATE TABLE catalog_photo_store(bucket TEXT NOT NULL)')
                        copy.execute('INSERT INTO catalog_photo_store VALUES (?)',(store.bucket,))
                    copy.commit()
                    copy.execute('VACUUM')
                    if copy.execute('PRAGMA integrity_check').fetchone() != ('ok',) or copy.execute('PRAGMA foreign_key_check').fetchone():
                        raise ValueError('Slim copy failed integrity check')
                os.link(staged,a.output)  # publish only the completed file, never replace an existing DB


if __name__ == '__main__':
    main()
