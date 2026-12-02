// Exercise the real HTTP route and S3 SDK against a local object endpoint.
const assert = require('node:assert/strict');
const http = require('node:http');
const {once} = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {DatabaseSync} = require('node:sqlite');
const withServer = require('./member-server.cjs');

async function main() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'miniroom-photo-api-'));
  const file = path.join(dir,'catalog.db');
  let endpoint;
  try {
    await fs.copyFile(process.env.MINIROOM_CATALOG_DB || path.join(__dirname,'../data/lg_appliances.db'),file);
    const db = new DatabaseSync(file);
    db.exec('DROP TABLE IF EXISTS catalog_photo_store'); // Isolate the mock bucket from an existing production binding.
    const row = db.prepare('SELECT product_id,category,model_name,sha256,mime_type,data FROM products JOIN images USING(image_id) ORDER BY product_id LIMIT 1').get();
    const bytes = Buffer.from(row.data);
    let mode = 'normal', hits = 0;
    endpoint = http.createServer((req,res)=>{
      ++hits;
      if (!req.url.split('?')[0].endsWith('/catalog/photos/'+row.sha256) || mode==='offline') {
        res.writeHead(503).end(); return;
      }
      res.writeHead(200,{'Content-Type':row.mime_type}).end(mode==='corrupt'?Buffer.from('corrupt'):bytes);
    });
    endpoint.listen(0,'127.0.0.1');
    await once(endpoint,'listening');
    Object.assign(process.env,{
      MINIROOM_CATALOG_DB:file, MINIROOM_PHOTO_BUCKET:'miniroom-api-test',
      AWS_ENDPOINT_URL_S3:'http://127.0.0.1:'+endpoint.address().port,
      AWS_ACCESS_KEY_ID:'test', AWS_SECRET_ACCESS_KEY:'test', AWS_EC2_METADATA_DISABLED:'true'
    });
    const check = async(base,query) => {
      const res = await fetch(base+'/api/catalog/photo?'+query);
      assert.equal(res.status,200);
      assert.equal(res.headers.get('x-miniroom-photo-source'),mode==='normal'?'s3':'sqlite');
      assert.equal(res.headers.get('content-type'),row.mime_type);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
    };
    const id = new URLSearchParams({id:row.product_id});
    const model = new URLSearchParams({category:row.category,model:row.model_name});
    await withServer(async base=>{
      await check(base,id); await check(base,model);
      assert.ok(hits>=2);
      const before = hits;
      assert.equal((await fetch(base+'/api/catalog/photo?id=-1')).status,404);
      assert.equal(hits,before);
      mode='offline'; await check(base,id);
      mode='corrupt'; await check(base,model);
    });
    db.exec("ALTER TABLE images DROP COLUMN data; CREATE TABLE catalog_photo_store(bucket TEXT); INSERT INTO catalog_photo_store VALUES('miniroom-api-test')");
    db.close();
    mode='normal';
    await withServer(async base=>{
      await check(base,id); await check(base,model);
      mode='offline';
      assert.equal((await fetch(base+'/api/catalog/photo?'+id)).status,503);
    });
    console.log('PASS both photo URLs, 404, verified S3 bytes, SQLite fallback on outage and corruption, slim DB reads');
  } finally {
    if (endpoint) endpoint.close();
    await fs.rm(dir,{recursive:true,force:true});
  }
}
main().catch(err=>{console.error(err);process.exitCode=1});
