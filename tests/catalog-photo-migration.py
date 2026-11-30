"""Offline rehearsal: python tests/catalog-photo-migration.py <original catalog> <reviewed monitors.db>"""
from contextlib import closing
import os
from pathlib import Path
import runpy
import sqlite3
import sys
import tempfile
from unittest.mock import patch

from moto import mock_aws

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
from catalog_photo_store import PhotoStore

migration = runpy.run_path(str(ROOT/'scripts/catalog-photos.py'))
merge = runpy.run_path(str(ROOT/'scripts/import-monitors.py'))['merge']


def migrate(*args):
    with patch.object(sys,'argv',['catalog-photos.py',*map(str,args)]):
        migration['main']()


@mock_aws
def rehearse(source, monitors, folder):
    os.environ['MINIROOM_PHOTO_BUCKET'] = 'miniroom-local-rehearsal'
    store = PhotoStore()
    store.s3.create_bucket(Bucket=store.bucket, CreateBucketConfiguration={'LocationConstraint':'ap-northeast-2'})
    def object_count():
        pages = store.s3.get_paginator('list_objects_v2').paginate(Bucket=store.bucket)
        return sum(p['KeyCount'] for p in pages)
    full = folder/'backup'/'lg_appliances.db'
    slim = folder/'slim.db'
    migrate('backup', source, full.parent)
    migrate('upload', full)
    before = object_count()
    migrate('upload', full)
    assert object_count() == before
    migrate('bind', full)
    migrate('slim', full, slim)
    with closing(sqlite3.connect(full)) as original, closing(sqlite3.connect(slim)) as reduced:
        assert not any(r[1]=='data' for r in reduced.execute('PRAGMA table_info(images)'))
        for name, in original.execute("SELECT name FROM sqlite_schema WHERE type='table'"):
            columns = 'image_id,sha256,mime_type' if name=='images' else '*'
            sql = f'SELECT {columns} FROM "{name}" ORDER BY rowid'
            assert list(original.execute(sql)) == list(reduced.execute(sql)), name
        original_count, = original.execute('SELECT count(*) FROM products').fetchone()
    ensure = PhotoStore.ensure
    attempts = 0
    def interrupt(self,*args):
        nonlocal attempts
        attempts += 1
        if attempts == 5:
            raise OSError('simulated interrupted upload')
        return ensure(self,*args)
    with patch.object(PhotoStore,'ensure',interrupt):
        try:
            merge(monitors,slim)
        except OSError:
            pass
        else:
            raise AssertionError('Expected an interrupted upload')
    with closing(sqlite3.connect(slim)) as db:
        assert db.execute('SELECT count(*) FROM products').fetchone()[0] == original_count
    merge(monitors,slim)
    total = object_count()
    merge(monitors,slim)
    assert object_count() == total
    with closing(sqlite3.connect(slim)) as db:
        assert db.execute('SELECT count(*) FROM products').fetchone()[0] == original_count + 101
        assert not db.execute('PRAGMA foreign_key_check').fetchone()
    print(f'PASS {before} base objects, {total} after monitor import, sizes {full.stat().st_size} -> {slim.stat().st_size}')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        rehearse(Path(sys.argv[1]), Path(sys.argv[2]), Path(folder))
