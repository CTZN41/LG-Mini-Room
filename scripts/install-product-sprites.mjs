import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {ensureSpriteStore} from '../catalog-sprites.mjs';

export function installSprites(dbPath,packPath=new URL('../data/product-sprites.pack.gz',import.meta.url)){
  const pack=JSON.parse(gunzipSync(readFileSync(packPath)));
  if(pack.version!==1)throw Error('Unsupported sprite pack');
  const db=new DatabaseSync(dbPath);
  try{
    db.exec('PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    ensureSpriteStore(db);
    const put=db.prepare('INSERT INTO catalog_sprite_images VALUES(?,?) ON CONFLICT(asset) DO NOTHING');
    for(const [hash,encoded] of Object.entries(pack.images)){
      const png=Buffer.from(encoded,'base64');
      if(createHash('sha256').update(png).digest('hex')!==hash||png.toString('ascii',1,4)!=='PNG')throw Error('Invalid PNG '+hash);
      put.run(hash,png);
    }
    const bind=db.prepare(`INSERT INTO catalog_sprite_views(product_id,view,asset,meta) VALUES(?,?,?,?)
      ON CONFLICT(product_id,view) DO UPDATE SET asset=excluded.asset,meta=excluded.meta
      WHERE catalog_sprite_views.receipt IS NULL AND (asset<>excluded.asset OR meta<>excluded.meta)`);
    const models=new Map(pack.entries.map(([category,model,views])=>[JSON.stringify([category,model]),views]));
    const rows=db.prepare(`SELECT p.product_id,category,model_name FROM products p WHERE NOT EXISTS(
      SELECT 1 FROM catalog_sprite_views v WHERE v.product_id=p.product_id AND v.receipt IS NOT NULL)`).all();
    for(const {product_id,category,model_name} of rows){
      const views=models.get(JSON.stringify([category,model_name]));
      if(!views)throw Error('Missing sprite: '+category+' '+model_name);
      for(const [view,frame] of Object.entries(views)){
        const [asset,meta]=pack.frames[frame];bind.run(product_id,view,asset,JSON.stringify(meta));
      }
    }
    // Rebuilding a pack can retire a pose or palette. Only collect unused generated PNGs.
    db.exec(`DELETE FROM catalog_sprite_images WHERE length(asset)=64
      AND NOT EXISTS(SELECT 1 FROM catalog_sprite_views v WHERE v.asset=catalog_sprite_images.asset)`);
    const counts=db.prepare("SELECT count(*) AS products,count(DISTINCT asset) AS front_images FROM catalog_sprite_views WHERE view='front'").get();
    db.exec('COMMIT');return counts;
  }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e;}finally{db.close();}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const path=process.argv[2]||process.env.MINIROOM_CATALOG_DB||fileURLToPath(new URL('../data/lg_appliances.db',import.meta.url));
  console.log(installSprites(path));
}
