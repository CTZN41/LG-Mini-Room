import {saleIndex,resolveUnits} from './catalog-sets.mjs';
import {sendSharedText} from './shared-text.mjs';
import {fridgeDoorRegions} from './fridge-door-regions.mjs';
import {reviewedWasherInteraction} from './washer-interaction.mjs';
import { catalogBodies } from './catalog-bodies.mjs';
import { getCardPhoto } from './catalog-preview.mjs';
import { readCatalogPhoto } from './catalog-photo.mjs';
import {readFileSync} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const defaultDB = fileURLToPath(new URL('./data/lg_appliances.db', import.meta.url));
let sales,blockedModels, cameraFeed, hasCameraIndex;
let hasSpriteStore,hasSpriteSchema;
let hasPhotoBlob, catalogBucket, hasAIIntake;
let db,bodyIndex,legacyIndex,modelIndex,labelIndex,version;
// Checked against the refrigerator compartment specs on LG's model pages:
// https://www.lge.co.kr/refrigerators/h875gga011 and https://www.lge.co.kr/refrigerators/h875gga031
const interiorFeatures=new Map([['H875GGA011','신선플러스 트레이'],['H875GGA031','1단 접이식 선반']]);
function catalogLabels(db, held){
  const arts=new Map();
  if(hasSpriteSchema){
    for(const r of db.prepare(`SELECT front.product_id,reviewed_product_art.png,front.receipt,front.meta,rearImage.png rearPng
      FROM reviewed_product_art JOIN catalog_sprite_views front USING(product_id,receipt)
      LEFT JOIN catalog_sprite_views rear ON rear.product_id=front.product_id AND rear.view='rear'
      LEFT JOIN catalog_sprite_images rearImage ON rearImage.asset=rear.asset
      WHERE front.view='front'`).iterate()){
      const meta=JSON.parse(r.meta);
      const doors=fridgeDoorRegions(r.receipt,r.png);
      if(doors&&!meta.manualInteraction)meta.fridgeDoors=doors;
      const washer=reviewedWasherInteraction(r.receipt,r.png);
      if(washer&&!meta.manualInteraction)meta.washerInteraction=washer;
      if(r.rearPng)meta.rearPng=Buffer.from(r.rearPng).toString('base64');
      arts.set(r.product_id,{png:Buffer.from(r.png).toString('base64'),meta});
    }
  }else if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='reviewed_product_art'").get()){
    for(const r of db.prepare("SELECT product_id,png FROM reviewed_product_art").iterate())arts.set(r.product_id,{png:Buffer.from(r.png).toString('base64')});
  }
  const rows=db.prepare(`SELECT product_id,category,product_type,model_name,product_name,fridge_display_name,door_color,door_material,appearance
    FROM catalog_product_types WHERE product_id IN (SELECT MIN(product_id) FROM products GROUP BY category,model_name)
    ORDER BY category,model_name`).all();
  return rows.map(r=>{
    const color=r.category==='에어컨' ? r.appearance||'' : r.door_color||r.appearance?.match(/(?:본체|세탁기) 색상 ([^·]+)/)?.[1]?.trim()||'';
    const art=arts.get(r.product_id);
    return [r.category,r.model_name,r.fridge_display_name||r.product_name,color,
      r.door_material||'',interiorFeatures.get(r.model_name)||'',held.has(r.model_name.toUpperCase()),
      ...(art?[art.png,r.product_type,art.meta||null]:r.product_type!==r.category?[null,r.product_type]:[])];
  });
}

// Keep one search result per existing collection key (category, model). The lowest
// product_id is also the canonical photo when opening an older saved placement.
const matchesFor = filtered => `FROM ${filtered?'catalog_product_types':'products'} p WHERE p.category=? ${filtered?'AND p.product_type=?':''} AND ${eligibleProduct()} AND (
  instr(lower(p.model_name),lower(?)) OR instr(lower(p.product_name),lower(?)) OR
  EXISTS (SELECT 1 FROM product_components c WHERE c.product_id=p.product_id
          AND instr(lower(c.component_model),lower(?))))`;

// Compatibility data is separate from the searchable products and photo index.
function legacySales(db){
  return db.prepare('SELECT old_id,category,sale_code,unit_category,unit_code,old_choices FROM retired_sale_keys ORDER BY old_id').all()
    .map(r=>[r.old_id,r.category,r.sale_code,r.unit_category,r.unit_code,JSON.parse(r.old_choices)]);
}

// Explicit exclusions recorded in the commercial-photo review and retire-sales.py.
const excludedScanCodes=new Set(['LZ-H154GB','Z-E0250U2SC','65EP5G','55CT5WN','A948BWE','RD22WSQ','K83IGY','K83WGY']);
// Availability applies to both new collection and camera recognition. Historical
// placements still resolve through the complete product index.
function blockedCodes(){
  return `SELECT upper(trim(sale_code)) AS code FROM retired_sale_keys
    ${hasAIIntake ? "UNION ALL SELECT code FROM ai_intake WHERE status='rejected'" : ''}
    UNION ALL SELECT column1 FROM (VALUES ${Array.from(excludedScanCodes, code => `('${code}')`).join(',')})
    ${hasCameraIndex ? 'UNION ALL SELECT model_code FROM camera_held' : ''}`;
}
function eligibleProduct(){
  return `upper(trim(p.model_name)) NOT IN (SELECT code FROM (${blockedCodes()}) WHERE code IS NOT NULL)`;
}
function cameraProducts(db){
  const rows=db.prepare(`SELECT p.product_id,p.category,p.product_type,p.model_name,p.product_name,p.fridge_display_name
    FROM catalog_product_types p JOIN (SELECT MIN(p.product_id) AS id FROM products p WHERE ${eligibleProduct()}
      GROUP BY upper(trim(p.model_name)) HAVING count(DISTINCT p.category)=1) canon ON canon.id=p.product_id
    ORDER BY p.category,p.model_name`).all();
  const labels=new Map();
  if(hasCameraIndex){
    for(const {label,model_code} of db.prepare('SELECT label,model_code FROM camera_label ORDER BY model_code,label').iterate()){
      if(!labels.has(model_code))labels.set(model_code,[]);
      labels.get(model_code).push(label);
    }
  }
  // A single verified indoor model can receive the package barcode as an alias.
  const taken=new Set([...rows.map(p=>p.model_name),...[...labels.values()].flat()]);
  for(const set of sales.sets.values()){
    if(taken.has(set.code)||set.units.length!==1)continue;
    const match=scanLookup(db,set.code);
    if(match.status!=='collectible')continue;
    if(!labels.has(match.modelCode))labels.set(match.modelCode,[]);
    labels.get(match.modelCode).push(set.code);
  }
  return rows.map(p=>({
    id:String(p.product_id), brand:p.category==='조명'&&p.product_name.startsWith('헤이홈 ')?'헤이홈':'LG', modelCode:p.model_name, category:p.category, productType:p.product_type,
    displayName:p.fridge_display_name||p.product_name, source:'LG 미니룸 제품 DB',
    labelCodes:labels.get(p.model_name.trim().toUpperCase())||[]
  }));
}
// A retired package is never itself collectible. Only verified constituent codes are resolved.
export function canLinkSale(match){
  return match.status==='not_found'||match.status==='review_required'&&
    match.reasons.every(reason=>['sale_package','retired_sale'].includes(reason));
}
function scanLookup(db,code){
  const set=sales.sets.get(code);
  if(sales.outdoor.has(code))return {status:'review_required',reasons:['outdoor_unit']};
  if(set){
    const current=scanUnit(db,code);
    if(canLinkSale(current))return resolveUnits(set,unit=>scanUnit(db,unit));
    return current;
  }
  const unit=scanUnit(db,code);
  if(hasAIIntake&&unit.status==='not_found'){
    const review=db.prepare("SELECT evidence FROM ai_intake WHERE code=? AND status='components'").get(code);
    const corrected=review&&JSON.parse(review.evidence||'{}').confirmedUnit;
    if(corrected&&!sales.outdoor.has(corrected)){
      const existing=scanUnit(db,corrected);
      if(existing.status==='collectible')return {...existing,correctedFrom:code};
    }
  }
  return unit;
}
function scanUnit(db,code){
  if(hasAIIntake && db.prepare("SELECT 1 FROM ai_intake WHERE code=? AND status='rejected'").get(code))return {status:'review_required',reasons:['rejected']};
  if(excludedScanCodes.has(code))return {status:'review_required',reasons:['excluded']};
  if(db.prepare('SELECT 1 FROM retired_sale_keys WHERE upper(trim(sale_code))=? LIMIT 1').get(code))
    return {status:'review_required',reasons:['retired_sale']};
  if(hasCameraIndex && db.prepare('SELECT 1 FROM camera_held WHERE model_code=?').get(code))
    return {status:'review_required',reasons:['sale_package']};
  const lookup=db.prepare(`SELECT p.category,p.product_type AS productType,p.model_name AS model,p.product_id AS id,
      coalesce(nullif(p.fridge_display_name,''),p.product_name) AS displayName
    FROM catalog_product_types p JOIN (SELECT min(product_id) AS id FROM products
      WHERE upper(trim(model_name))=? GROUP BY category) canon ON canon.id=p.product_id
    ORDER BY p.category`);
  let matches=lookup.all(code);
  if(!matches.length && hasCameraIndex){
    const alias=db.prepare('SELECT model_code FROM camera_label WHERE label=?').get(code);
    if(alias && !blockedModels.has(alias.model_code))matches=lookup.all(alias.model_code);
  }
  if(matches.length===1)return {status:'collectible',...matches[0],modelCode:matches[0].model};
  if(matches.length>1)return {status:'ambiguous',candidates:matches};
  const component=db.prepare('SELECT DISTINCT component_role FROM product_components WHERE upper(trim(component_model))=?').all(code);
  if(component.length)return {status:'review_required',reasons:component.map(r=>r.component_role==='미니워시'?'mini_wash':'component_only')};
  return {status:'not_found'};
}

function openCatalog(){
  if(!db){
    const catalog=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||defaultDB,{readOnly:true});
    catalog.exec('PRAGMA busy_timeout=5000');
    try{
      // Older or read-only deployments can use the same view without modifying their DB.
      if(!catalog.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_product_types'").get()){
        const sql=readFileSync(new URL('./scripts/catalog-product-types.sql',import.meta.url),'utf8');
        catalog.exec(sql.replace('CREATE VIEW','CREATE TEMP VIEW'));
      }
      db=catalog;
    }catch(error){catalog.close();throw error}
  }
  const current=db.prepare('PRAGMA data_version').get().data_version;
  if(current!==version){
    version=current;modelIndex=bodyIndex=legacyIndex=labelIndex=cameraFeed=undefined;
    hasSpriteSchema=!!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_sprite_views'").get();
    hasSpriteStore=hasSpriteSchema && !!db.prepare('SELECT 1 FROM catalog_sprite_views WHERE receipt IS NULL LIMIT 1').get();
    hasPhotoBlob=db.prepare('PRAGMA table_info(images)').all().some(c=>c.name==='data');
    const bound=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='catalog_photo_store'").get();
    catalogBucket=bound?db.prepare('SELECT bucket FROM catalog_photo_store').get()?.bucket:null;
    hasCameraIndex=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='camera_held'").get();
    hasAIIntake=!!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='ai_intake'").get();
    sales=saleIndex(db);
    blockedModels=new Set(db.prepare(blockedCodes()).all().map(row=>row.code));
  }
}
// Exact catalog match for a registered device; never substitute a similar model.
export function deviceModel(code,category){
  if(typeof code!=='string'||!code.trim())return null;
  openCatalog();
  const rows=db.prepare('SELECT min(product_id) AS id,category FROM products WHERE model_name=? COLLATE NOCASE GROUP BY category').all(code.trim());
  return category?rows.find(row=>row.category===category):rows.length===1?rows[0]:null;
}
export function scanModel(code){
  openCatalog();
  return scanLookup(db,code);
}

export async function serveCatalog(url, response, request) {
  function json(status, body) {
    const reusable=status===200&&['/api/catalog/models','/api/catalog/bodies','/api/catalog/retired-sales'].includes(url.pathname);
    if(reusable){
      const labels=url.pathname==='/api/catalog/models'&&url.searchParams.get('labels')==='1';
      const version=labels?[response.getHeader('X-Catalog-Sprites'),response.getHeader('X-Catalog-Art-Version')].join(':'):'';
      return sendSharedText(request,response,url.pathname+(labels?'?labels=1':''),body,'application/json; charset=utf-8','private, max-age=60',version);
    }
    response.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(body));
  }
  const q=url.searchParams;
  const requested=q.get('category')||'';
  const washerType=requested==='워시타워'||requested==='워시콤보'?requested:'';
  const category=washerType?'세탁기':requested;
  try {
    openCatalog();
    if(url.pathname==='/api/catalog/ai-version'||(url.pathname==='/api/catalog/models'&&q.get('labels')==='1')){
      const rev=hasAIIntake?db.prepare('SELECT coalesce(max(id),0) AS rev FROM ai_review_events').get().rev:0;
      response.setHeader('X-Catalog-Sprites',hasSpriteStore?'1':'0');
      response.setHeader('X-Catalog-Art-Version',String(rev));
      if(url.pathname==='/api/catalog/ai-version')return json(200,{rev});
    }
    if(url.pathname==='/api/catalog/camera-products')return json(200,cameraFeed??=cameraProducts(db));
    if(url.pathname==='/api/catalog/scan'){
      const code=(q.get('code')||'').trim().toUpperCase();
      if(!code||code.length>200||/[\x00-\x1f\x7f]/.test(code))return json(400,{error:'invalid_code'});
      return json(200,scanLookup(db,code));
    }
    if(url.pathname==='/api/catalog/retired-sales')return json(200,legacyIndex??=legacySales(db));
    if(url.pathname==='/api/catalog/models'&&q.get('labels')==='1')return json(200,labelIndex??=catalogLabels(db,blockedModels));
    if(url.pathname==='/api/catalog/models')return json(200,modelIndex??=db.prepare('SELECT DISTINCT category,model_name FROM products ORDER BY category,model_name').all().map(row=>[row.category,row.model_name]));
    if(url.pathname==='/api/catalog/bundles')return json(200,[]);
    if(url.pathname==='/api/catalog/bodies')return json(200,bodyIndex??=catalogBodies(db));
    if(url.pathname==='/api/catalog/sprite'){
      if(!hasSpriteSchema)return json(404,{error:'sprite_missing'});
      const view=q.get('view')||'front',id=q.get('id');
      const sprite=db.prepare(`SELECT i.png,v.meta,v.asset,v.receipt FROM catalog_sprite_views v JOIN catalog_sprite_images i USING(asset)
        WHERE v.view=? AND v.product_id=${id?'?':'(SELECT min(product_id) FROM products WHERE category=? AND model_name=?)'}`)
        .get(view,...(id?[id]:[category,q.get('model')||'']));
      if(!sprite)return json(404,{error:'sprite_missing'});
      const doors=view==='front'&&fridgeDoorRegions(sprite.receipt,sprite.png);
      const washer=view==='front'&&reviewedWasherInteraction(sprite.receipt,sprite.png);
      const meta=(doors||washer)&&!JSON.parse(sprite.meta).manualInteraction?JSON.stringify({...JSON.parse(sprite.meta),...(doors&&{fridgeDoors:doors}),
        ...(washer&&{washerInteraction:washer})}):sprite.meta;
      const headers={'Content-Type':'image/png','Cache-Control':'private, no-cache','X-Sprite-Meta':meta};
      if(!sprite.receipt){
        headers.ETag='"'+sprite.asset+'"';
        if(request?.headers['if-none-match']===headers.ETag){response.writeHead(304,headers).end();return;}
      }
      response.writeHead(200,headers).end(sprite.png);return;
    }
    if(url.pathname==='/api/catalog/photo'){
      const byId=q.has('id');
      const photo=db.prepare(`SELECT i.image_id,i.sha256,i.mime_type FROM products p JOIN images i USING(image_id)
        WHERE ${byId?'p.product_id=?':'p.category=? AND p.model_name=?'} ORDER BY p.product_id LIMIT 1`)
        .get(...(byId?[q.get('id')]:[category,q.get('model')||'']));
      if(!photo)return json(404,{error:'photo_missing'});
      const load=()=>readCatalogPhoto(db,photo,hasPhotoBlob,catalogBucket);
      if(q.get('size')==='card'){
        const etag='"card-v1-'+photo.sha256+'"';
        const cacheHeaders={'ETag':etag,'Cache-Control':hasAIIntake&&db.prepare('SELECT 1 FROM ai_intake j JOIN products p USING(product_id) WHERE p.image_id=?').get(photo.image_id)?'private, no-cache':'private, max-age=300'};
        if(request?.headers['if-none-match']===etag){
          response.writeHead(304,cacheHeaders).end();return;
        }
        const preview=await getCardPhoto(photo.sha256,load);
        response.writeHead(200,{...cacheHeaders,'Content-Type':preview.mime,'X-Miniroom-Photo-Source':preview.source}).end(preview.bytes);
        return;
      }
      const {bytes,source}=await load();
      response.writeHead(200,{'Content-Type':photo.mime_type,'Cache-Control':'private, no-cache','X-Miniroom-Photo-Source':source}).end(bytes);
      return;
    }
    if(url.pathname==='/api/catalog/product'){
      const id=Number(q.get('id'));
      if(!Number.isSafeInteger(id)||id<1)return json(400,{error:'invalid_product'});
      const product=db.prepare(`SELECT p.product_id AS id,p.category,p.product_type AS productType,p.model_name AS model,p.title_model AS titleModel,
        p.group_id AS appearanceGroup,g.photo_subject AS subject,p.photo_review_status AS photoStatus
        FROM catalog_product_types p JOIN appearance_groups g USING(group_id) WHERE p.product_id=?`).get(id);
      if(!product)return json(404,{error:'product_missing'});
      const components=db.prepare(`SELECT c.component_group_id AS componentGroup,c.component_role AS role,
        c.component_model AS model,c.evidence,c.specification,unit.category AS category,g.photo_subject AS subject
        FROM product_components c LEFT JOIN products unit ON unit.product_id=(
          SELECT MIN(p.product_id) FROM products p WHERE p.model_name=c.component_model
          AND p.category=CASE WHEN c.component_role IN ('워시타워','워시콤보','트윈워시','미니워시')
                              THEN '세탁기' WHEN c.component_role='판매 상품' AND c.component_model=?
                              THEN ? ELSE c.component_role END)
        LEFT JOIN appearance_groups g ON g.group_id=unit.group_id
        WHERE c.product_id=? ORDER BY (c.component_model=?) DESC,c.rowid`).all(product.model,product.category,id,product.titleModel);
      return json(200,{...product,components});
    }
    const query=(q.get('q')||'').trim().slice(0,100);
    const offset=Number(q.get('offset')||0);
    if(!Number.isSafeInteger(offset)||offset<0)return json(400,{error:'invalid_offset'});
    const type=q.get('productType')||washerType;
    const matches=matchesFor(Boolean(type));
    const args=type?[category,type,query,query,query]:[category,query,query,query];
    const total=db.prepare('SELECT COUNT(DISTINCT p.model_name) AS n '+matches).get(...args).n;
    const rows=db.prepare(`WITH page AS (SELECT (SELECT MIN(canon.product_id) FROM products canon WHERE canon.category=p.category AND canon.model_name=p.model_name) AS id ${matches}
      GROUP BY p.model_name ORDER BY (p.model_name=?) DESC,p.model_name LIMIT 16 OFFSET ?)
      SELECT p.product_id AS id,p.model_name AS model,p.product_name AS name FROM page
      JOIN products p ON p.product_id=page.id
      ORDER BY (p.model_name=?) DESC,p.model_name`).all(...args,q.get('featured')||'',offset,q.get('featured')||'');
    json(200,{total,rows});
  }catch{
    json(503,{error:'catalog_unavailable'});
  }
}
