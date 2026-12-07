import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensureSpriteStore} from '../catalog-sprites.mjs';

const assets=new URL('../data/ai-home-lights/',import.meta.url);
const products=JSON.parse(readFileSync(new URL('products.json',assets),'utf8'));
export function installAiHomeLights(path){
  const db=new DatabaseSync(path);
  try{
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
    ensureSpriteStore(db);
    const hasBlob=db.prepare('PRAGMA table_info(images)').all().some(row=>row.name==='data');
    for(const {model,name,url,photo,sha256} of products){
      const bytes=readFileSync(new URL(model+'.webp',assets));
      if(createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error('제품 사진 체크섬 오류 '+model);
      const image=hasBlob?db.prepare('INSERT OR IGNORE INTO images(sha256,mime_type,data) VALUES(?,?,?)'):
        db.prepare('INSERT OR IGNORE INTO images(sha256,mime_type) VALUES(?,?)');
      image.run(sha256,'image/webp',...(hasBlob?[bytes]:[]));
      const group='IOT-V-'+model;
      db.prepare('INSERT OR IGNORE INTO appearance_groups(group_id,photo_subject,title,grouping_reason) VALUES(?,?,?,?)')
        .run(group,'조명 단품',name,'공식 상품 사진과 모델 코드 확인');
      let product=db.prepare('SELECT product_id,category FROM products WHERE model_name=?').get(model);
      if(product&&product.category!=='조명')throw Error('다른 제품군에 등록된 코드 '+model);
      if(!product){
        const imageId=db.prepare('SELECT image_id FROM images WHERE sha256=?').get(sha256).image_id;
        const row=db.prepare(`INSERT INTO products(category,product_name,model_name,title_model,group_id,image_id,image_filename,
          photo_review_status,photo_source,appearance_source) VALUES(?,?,?,?,?,?,?,?,?,?)`)
          .run('조명',name,model,model,group,imageId,model+'.webp','확인',photo,url);
        product={product_id:row.lastInsertRowid};
      }
      db.prepare('INSERT OR IGNORE INTO ai_home_source(product_id,product_url,release_text,collected_on) VALUES(?,?,?,?)')
        .run(product.product_id,url,'','2026-12-05');
      if(!db.prepare('SELECT 1 FROM catalog_sprite_views WHERE product_id=? AND view=?').get(product.product_id,'front')){
        db.prepare('INSERT INTO reviewed_product_art(product_id,receipt,png) VALUES(?,?,?)')
          .run(product.product_id,'ai-home-light-'+model,readFileSync(new URL(model+'.png',assets)));
      }
    }
    db.exec('COMMIT');
  }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error}finally{db.close()}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))installAiHomeLights(process.argv[2]);
