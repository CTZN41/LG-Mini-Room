"""Build the reviewed LG monitor snapshot for the room catalog from the LG CAMERA products.json.

Steps (the photos are reviewed by eye between 1 and 2):
  1. python scripts/build-monitor-snapshot.py sheet <products.json> <photo-cache-dir> <review.html>
     Downloads each monitor's official LG photo once and writes a contact sheet for review.
  2. python scripts/build-monitor-snapshot.py build <products.json> <photo-cache-dir> data/monitor-photo-review.json <catalog.db> <monitors.db>
     Writes a separate SQLite snapshot with the catalog's own table layout. Only monitors marked
     "ok" in review.json are included. Merge it with scripts/import-monitors.py.

The camera snapshot is the one already indexed by import-camera-catalog.py (camera_import.source_sha256).
"""
import argparse
from contextlib import closing
from hashlib import sha256
import html
import json
from pathlib import Path
import re
import sqlite3
import urllib.request

CAMERA_SNAPSHOT = 'a5845f6bb0ffc072efacabc005b83b6e16ed622b9b9b1b85548b641699ed5a39'
CATEGORY = '모니터'
FIRST_ID = 300001
REVIEWED_ON = '2026-11-30'
TABLES = ('images', 'appearance_groups', 'products', 'product_components')
MIME = {b'\xff\xd8\xff': 'image/jpeg', b'\x89PNG': 'image/png', b'RIFF': 'image/webp'}


def monitors(snapshot):
    data = snapshot.read_bytes()
    if sha256(data).hexdigest() != CAMERA_SNAPSHOT:
        raise ValueError('products.json differs from the camera snapshot indexed in the catalog')
    rows = [r for r in json.loads(data) if r.get('category') == CATEGORY]
    codes = [r['modelCode'].strip().upper() for r in rows]
    if not rows or len(set(codes)) != len(codes):
        raise ValueError('Expected unique monitor model codes')
    for r in rows:
        url = r.get('imageUrl', '')
        if not re.fullmatch(r'https://(?:[a-z0-9-]+\.)*lge\.co\.kr/\S+', url):
            raise ValueError('Not an official LG photo: ' + r['modelCode'])
    return sorted(rows, key=lambda r: r['modelCode'].strip().upper())


def photo(cache, row):
    """Official photo bytes, downloaded once into the cache directory."""
    path = cache / (row['modelCode'].strip().upper() + '.img')
    if not path.exists():
        req = urllib.request.Request(row['imageUrl'], headers={'User-Agent': 'Mozilla/5.0 (catalog review)'})
        with urllib.request.urlopen(req, timeout=30) as res:
            data = res.read()
        if not mime(data):
            raise ValueError('Not an image: ' + row['imageUrl'])
        path.write_bytes(data)
    return path.read_bytes()


def mime(data):
    return next((m for magic, m in MIME.items() if data.startswith(magic)), None)


def official_page(row):
    m = re.search(r'https://www\.lge\.co\.kr/\S+?(?=[\s)]|$)', row.get('source', ''))
    if not m:
        raise ValueError('No official product page: ' + row['modelCode'])
    return m.group(0)


def product_name(row):
    name = re.sub(r'^LG(?:전자)?\s*', '', row['displayName'].strip())
    return f"LG전자 {name} {row['modelCode'].strip().upper()}"


def sheet(args):
    rows = monitors(args.products)
    args.cache.mkdir(parents=True, exist_ok=True)
    cards = []
    for i, r in enumerate(rows, 1):
        photo(args.cache, r)
        code = r['modelCode'].strip().upper()
        cards.append(f'<figure><span>{i}</span><img src="{(args.cache.resolve() / (code + ".img")).as_uri()}" alt="">'
                     f'<figcaption><b>{html.escape(code)}</b><br>{html.escape(product_name(r))}</figcaption></figure>')
    args.out.write_text('<!doctype html><meta charset="utf-8"><title>모니터 사진 검수</title><style>'
                        'body{font:14px sans-serif;margin:16px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}'
                        'figure{margin:0;border:1px solid #ddd;padding:8px;position:relative}img{width:100%;height:130px;object-fit:contain}'
                        'span{position:absolute;top:4px;left:6px;font-weight:bold;color:#c00}figcaption{font-size:12px}</style>'
                        f'<h1>모니터 {len(rows)}개 사진 검수</h1><p>제품과 맞지 않거나 이상한 사진의 번호를 알려 주세요.</p><main>'
                        + ''.join(cards) + '</main>', encoding='utf-8')
    print(f'{len(rows)} monitors · sheet {args.out}')


def load_review(path, rows):
    """data/monitor-photo-review.json: every monitor code → {decision: ok, photo_sha256} or {decision: exclude, reason}."""
    review = json.loads(path.read_text(encoding='utf-8'))
    if set(review) != {r['modelCode'].strip().upper() for r in rows}:
        raise ValueError('The review must list every monitor in the camera snapshot')
    for code, v in review.items():
        if v.get('decision') == 'ok' and re.fullmatch(r'[0-9a-f]{64}', v.get('photo_sha256', '')):
            continue
        if v.get('decision') == 'exclude' and v.get('reason'):
            continue
        raise ValueError('Invalid review entry: ' + code)
    return review


def build(args):
    rows = monitors(args.products)
    review = load_review(args.review, rows)
    if args.out.exists():
        raise ValueError('Output already exists: ' + str(args.out))
    with closing(sqlite3.connect(args.catalog.resolve().as_uri() + '?mode=ro', uri=True)) as cat, \
         closing(sqlite3.connect(args.out)) as db:
        for table in TABLES:
            if table == 'images' and not any(r[1]=='data' for r in cat.execute('PRAGMA table_info(images)')):
                db.execute('CREATE TABLE images(image_id INTEGER PRIMARY KEY, sha256 TEXT UNIQUE NOT NULL, mime_type TEXT NOT NULL, data BLOB NOT NULL)')
                continue
            db.execute(cat.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0])
        db.execute('''CREATE TABLE monitor_source(product_id INTEGER PRIMARY KEY REFERENCES products,
            product_url TEXT NOT NULL, label_evidence TEXT NOT NULL, reviewed_on TEXT NOT NULL)''')
        n = 0
        image_ids = {}  # LG uses one photo for some series sizes (e.g. 27GS60QC, 32GS60QC): store it once
        for r in rows:
            code = r['modelCode'].strip().upper()
            if review[code]['decision'] != 'ok':
                continue
            pid = FIRST_ID + n
            data = photo(args.cache, r)
            # The photo must be the one reviewed by eye. A changed LG photo needs a new review.
            if sha256(data).hexdigest() != review[code]['photo_sha256']:
                raise ValueError('Photo differs from the reviewed one: ' + code)
            name = product_name(r)
            group = 'MON-V-' + code
            digest = sha256(data).hexdigest()
            if digest not in image_ids:
                image_ids[digest] = pid
                db.execute('INSERT INTO images VALUES (?,?,?,?)', (pid, digest, mime(data), data))
            iid = image_ids[digest]
            db.execute('INSERT INTO appearance_groups VALUES (?,?,?,?)',
                       (group, '모니터', f'모니터 · {code}', '모델별 LG 공식 제품 사진'))
            db.execute('''INSERT INTO products (product_id,category,product_name,model_name,title_model,group_id,image_id,
                image_filename,photo_review_status,photo_review_note,photo_source,appearance,appearance_source,
                fridge_display_name,fridge_sales_model,door_color,door_material,panel_code,panel_evidence,panel_source,photo_advice)
                VALUES (?,?,?,?,?,?,?,?,'확인',?,?,'','','','','','','','','',?)''',
                       (pid, CATEGORY, name, code, code, group, iid, f'{name}.jpg',
                        f'LG 공식 제품 사진 · {REVIEWED_ON} 사진 검수', r['imageUrl'], '모니터 · 화면 크기는 모델명으로 확인'))
            db.execute('INSERT INTO product_components VALUES (?,?,?,?,?,?,?)',
                       (pid, group, '판매 상품', code, 'LG전자 공식 상품 표기', official_page(r), ''))
            db.execute('INSERT INTO monitor_source VALUES (?,?,?,?)', (pid, official_page(r), r['source'], REVIEWED_ON))
            n += 1
        db.commit()
        if db.execute('PRAGMA integrity_check').fetchone() != ('ok',):
            raise ValueError('Snapshot integrity check failed')
    print(f'{n} monitors written to {args.out} · sha256 {sha256(args.out.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='step', required=True)
    s = sub.add_parser('sheet')
    for a in ('products', 'cache', 'out'):
        s.add_argument(a, type=Path)
    b = sub.add_parser('build')
    for a in ('products', 'cache', 'review', 'catalog', 'out'):
        b.add_argument(a, type=Path)
    args = parser.parse_args()
    (sheet if args.step == 'sheet' else build)(args)
