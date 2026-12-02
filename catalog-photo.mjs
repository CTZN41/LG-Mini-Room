import {createHash} from 'node:crypto';
import {GetObjectCommand, S3Client} from '@aws-sdk/client-s3';

let client;
let nextWarning = 0;

export async function readCatalogPhoto(db, image, hasBlob, catalogBucket) {
  const bucket = process.env.MINIROOM_PHOTO_BUCKET;
  if (!hasBlob && (!bucket || bucket !== catalogBucket)) throw Error('Catalog bucket mismatch');
  if (bucket && (!catalogBucket || bucket === catalogBucket)) {
    try {
      client ??= new S3Client({region:'ap-northeast-2', maxAttempts:2});
      const result = await client.send(new GetObjectCommand({
        Bucket:bucket, Key:'catalog/photos/' + image.sha256
      }), {abortSignal:AbortSignal.timeout(3500)});
      const bytes = await result.Body.transformToByteArray();
      if (result.ContentType !== image.mime_type || createHash('sha256').update(bytes).digest('hex') !== image.sha256)
        throw Error('Photo integrity mismatch');
      return {bytes,source:'s3'};
    } catch (error) {
      if (!hasBlob) throw error;
      if (Date.now() >= nextWarning) {
        console.warn('Catalog photo read from SQLite after S3 error:', error.name);
        nextWarning = Date.now() + 60000;
      }
    }
  }
  const row = db.prepare('SELECT data FROM images WHERE image_id=? AND sha256=?').get(image.image_id,image.sha256);
  if (!row) throw Error('Photo missing from backup');
  return {bytes:row.data,source:'sqlite'};
}
