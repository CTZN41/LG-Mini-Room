"""Immutable catalog photos shared by the migration and reviewed imports."""
import base64
import hashlib
import os


class PhotoStore:
    def __init__(self):
        import boto3
        self.bucket = os.environ['MINIROOM_PHOTO_BUCKET']
        self.s3 = boto3.client('s3', region_name='ap-northeast-2')

    def location(self, digest):
        return dict(Bucket=self.bucket, Key='catalog/photos/' + digest)

    def verify(self, digest, mime, size):
        head = self.s3.head_object(**self.location(digest), ChecksumMode='ENABLED')
        checksum = base64.b64encode(bytes.fromhex(digest)).decode()
        if (head['ContentLength'],head['ContentType']) != (size,mime):
            raise ValueError(f'S3 photo size, MIME or SHA-256 mismatch: {digest}')
        if head.get('ChecksumSHA256') is None:
            self.read(digest)
        elif head['ChecksumSHA256'] != checksum:
            raise ValueError(f'S3 photo SHA-256 mismatch: {digest}')

    def ensure(self, digest, mime, data):
        from botocore.exceptions import ClientError
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Photo checksum mismatch: {digest}')
        try:
            self.verify(digest,mime,len(data))
            return False
        except ClientError as error:
            if error.response['ResponseMetadata']['HTTPStatusCode'] != 404:
                raise
        try:
            self.s3.put_object(**self.location(digest), Body=data, ContentType=mime,
                               IfNoneMatch='*', ChecksumSHA256=base64.b64encode(bytes.fromhex(digest)).decode())
        except ClientError as error:
            if error.response['ResponseMetadata']['HTTPStatusCode'] != 412:
                raise
        self.verify(digest,mime,len(data))
        return True

    def read(self, digest):
        body = self.s3.get_object(**self.location(digest))['Body']
        try:
            data = body.read()
        finally:
            body.close()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Unexpected S3 photo content')
        return data


def stores_blobs(db):
    return any(row[1] == 'data' for row in db.execute('PRAGMA main.table_info(images)'))


def import_store(db):
    bucket = os.environ.get('MINIROOM_PHOTO_BUCKET')
    bound = db.execute("SELECT 1 FROM main.sqlite_schema WHERE name='catalog_photo_store' AND type='table'").fetchone()
    if bound or not stores_blobs(db):
        expected, = db.execute('SELECT bucket FROM catalog_photo_store').fetchone()
        if expected != bucket:
            raise ValueError('Set MINIROOM_PHOTO_BUCKET to the bucket recorded in the catalog')
    return PhotoStore() if bucket else None


def insert_image(db, digest, mime, data):
    if stores_blobs(db):
        db.execute('INSERT OR IGNORE INTO images(sha256,mime_type,data) VALUES(?,?,?)',(digest,mime,data))
    else:
        db.execute('INSERT OR IGNORE INTO images(sha256,mime_type) VALUES(?,?)',(digest,mime))


def prepare_snapshot_images(db, schema):
    store = import_store(db)
    if store:
        for digest,mime,data in db.execute(f'SELECT sha256,mime_type,data FROM {schema}.images'):
            store.ensure(digest,mime,data)
    return '*' if stores_blobs(db) else 'image_id,sha256,mime_type'
