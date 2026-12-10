import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {execFile,execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,statSync} from 'node:fs';
import sharp from 'sharp';
import {screenGlass} from '../public/sprite-screen.mjs';
import {ensureSpriteStore} from '../catalog-sprites.mjs';
import {fridgeDoorRegions,validFridgeDoorRegions} from '../fridge-door-regions.mjs';
import {reviewedWasherInteraction,validWasherInteraction} from '../washer-interaction.mjs';
import {PutObjectCommand, HeadObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {checkSubmission, fail, decodePhoto} from '../catalog-submissions.mjs';

const worker = fileURLToPath(new URL('./worker.py',import.meta.url));
const aiFolder=process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'miniroom-ai-intake');
const localPython=aiFolder&&join(aiFolder,'Scripts','python.exe');
let cachedKey, keyMtime;
function imageKey(){
  if(process.env.MINIROOM_OPENAI_IMAGE_KEY)return process.env.MINIROOM_OPENAI_IMAGE_KEY;
  const file=aiFolder&&join(aiFolder,'openai.dpapi');
  if(process.platform!=='win32'||!file||!existsSync(file))return '';
  try{
    const mtime=statSync(file).mtimeMs;
    if(mtime===keyMtime)return cachedKey;
    const command="$s=Get-Content -Raw -LiteralPath $env:MINIROOM_DPAPI_FILE | ConvertTo-SecureString; try { [Console]::Write(([Net.NetworkCredential]::new('', $s)).Password) } finally { $s.Dispose() }";
    cachedKey=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{encoding:'utf8',windowsHide:true,timeout:5000,stdio:['ignore','pipe','ignore'],env:{...process.env,MINIROOM_DPAPI_FILE:file}}).trim();
    keyMtime=mtime;return cachedKey;
  }catch{return ''}
}
export const configured=()=>Boolean(imageKey());
export function runAI(row) {
  return new Promise((resolve,reject)=>{
    const eventPrefix='miniroom-worker-'+randomUUID()+':';
    const env={...process.env,PYTHONUTF8:'1',MINIROOM_OPENAI_IMAGE_KEY:imageKey(),MINIROOM_WORKER_EVENT_PREFIX:eventPrefix};
    for(const key of ['AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_SESSION_TOKEN'])delete env[key];
    const proc=execFile(process.env.MINIROOM_AI_PYTHON || (localPython&&existsSync(localPython)?localPython:'python'),[worker],
      {encoding:'utf8',timeout:360000,maxBuffer:16_000_000,windowsHide:true,env},
      (err,out,stderr)=>{
        if(err){
          const events=(stderr||'').split(/\r?\n/).filter(line=>line.startsWith(eventPrefix)).map(line=>line.slice(eventPrefix.length));
          const reported=events.findLast(event=>/^error:[a-zA-Z_]{1,60}$/.test(event));
          if(reported)return reject(Error(reported.slice('error:'.length)));
          const inGeneration=Boolean(row.referencePhoto)||events.includes('generation');
          return reject(Error(inGeneration?'worker_failed':'photo_worker_failed'));
        }
        try{resolve(JSON.parse(out))}catch{reject(Error('invalid_worker_result'))}
      });
    proc.stdin.on('error',()=>{});
    proc.stdin.end(JSON.stringify({code:row.code,category:row.category,name:row.name,officialSource:row.officialSource,
      referencePhoto:row.referencePhoto,feedback:row.feedback,view:row.view,sprite:row.sprite}));
  });
}

export async function spritePng(encoded){
  if(typeof encoded!=='string'||encoded.length>12_000_000)fail(400,'도트 PNG가 필요합니다.');
  const image=sharp(Buffer.from(encoded,'base64'),{limitInputPixels:4_200_000});
  const meta=await image.metadata();
  if(meta.format!=='png'||!meta.hasAlpha)fail(400,'투명 PNG 도트가 필요합니다.');
  const {data,info}=await image.toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  // The generator can leave nearly transparent noise outside the appliance.
  // Quantize the alpha channel before the palette, so the background stays truly transparent.
  let clear=0,solid=0;
  for(let i=3;i<data.length;i+=4){
    if(data[i]<48){data[i]=0;clear++}
    else if(data[i]>=128){data[i]=255;solid++}
    else data[i]=0;
  }
  if(!clear||!solid)fail(400,'제품과 투명 배경을 함께 확인해 주세요.');
  const clean=await sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).png().toBuffer();
  return sharp(clean).trim({background:'#00000000',threshold:1}).resize({width:94,height:126,fit:'inside',kernel:'nearest',withoutEnlargement:true})
    .extend({top:1,bottom:1,left:1,right:1,background:'#00000000'})
    .png({palette:true,colours:48,dither:0}).toBuffer();
}

function officialSourceFor(input,owner,code){
  if(owner!=='lg-catalog-refresh'||input.officialSource==null)return null;
  try{
    const url=new URL(input.officialSource);
    const route=/^\/product\/([a-z-]+)\/([a-z0-9-]+)$/.exec(url.pathname);
    if(url.origin==='https://www.lge.co.kr'&&!url.username&&!url.password&&!url.search&&!url.hash&&route){
      const model=route[2].toUpperCase();
      if(model===code||route[1]==='tvs'&&model.replace(/-(WALL|STAND)$/,'')===code)return url.href;
    }
  }catch{}
  fail(400,'모델과 일치하는 LG 공식 신제품 주소를 확인해 주세요.');
}

export function openIntake(dbPath=process.env.MINIROOM_CATALOG_DB || fileURLToPath(new URL('../data/lg_appliances.db',import.meta.url)),{analyze=runAI}={}) {
  const db=new DatabaseSync(dbPath,{open:true});
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS ai_intake(code TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL, requester TEXT NOT NULL,
      status TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, product_id INTEGER UNIQUE REFERENCES products(product_id),
      source TEXT, evidence TEXT, reason TEXT, lease TEXT, started INTEGER, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_manual_photo(code TEXT PRIMARY KEY REFERENCES ai_intake(code),photo BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_review_candidate(code TEXT PRIMARY KEY REFERENCES ai_intake(code),photo BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_rotation_preview(code TEXT PRIMARY KEY REFERENCES ai_intake(code), front_hash TEXT NOT NULL, png BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_review_events(id INTEGER PRIMARY KEY, code TEXT NOT NULL, version INTEGER NOT NULL,
      decision TEXT NOT NULL,comment TEXT NOT NULL, created INTEGER NOT NULL, emailed INTEGER, UNIQUE(code,version));
    `);
  ensureSpriteStore(db);
  const q=s=>db.prepare(s),get=code=>q('SELECT * FROM ai_intake WHERE code=?').get(code);
  function tx(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
  function submit(input,owner,manualPhoto=null,manualReview=false){
    const fields=checkSubmission(input);
    const officialSource=officialSourceFor(input,owner,fields.code);
    return tx(()=>{
      const existing=get(fields.code);
      if(existing){
        if(!manualPhoto)return existing;
        if(existing.status!=='needs_review')fail(409,'이 신청에는 지금 사진을 추가할 수 없어요.');
        const saved=q('SELECT photo FROM ai_manual_photo WHERE code=?').get(fields.code);
        if(saved){
          if(Buffer.from(saved.photo).equals(manualPhoto))return existing;
          fail(409,'이미 검수할 사진이 접수됐어요.');
        }
        q('INSERT INTO ai_manual_photo VALUES(?,?)').run(fields.code,manualPhoto);
        q('UPDATE ai_intake SET version=version+1 WHERE code=?').run(fields.code);
        event(fields.code,existing.version+1,'needs_review','본체 사진이 추가됐어요.');
        return get(fields.code);
      }
      const since=Date.now()-86400000;
      if(q('SELECT COUNT(*) n FROM ai_intake WHERE requester=? AND created>?').get(String(owner),since).n>=10||
         q('SELECT COUNT(*) n FROM ai_intake WHERE created>?').get(since).n>=100)fail(429,'오늘의 생성 한도에 도달했어요.');
      q('INSERT INTO ai_intake(code,category,name,requester,status,created,evidence) VALUES(?,?,?,?,?,?,?)')
        .run(fields.code,fields.category,fields.name,String(owner),manualPhoto||manualReview?'needs_review':'queued',Date.now(),
          officialSource?JSON.stringify({officialSource}):null);
      if(manualPhoto){
        q('INSERT INTO ai_manual_photo VALUES(?,?)').run(fields.code,manualPhoto);
        event(fields.code,0,'needs_review','사용자가 본체 사진을 제출했어요.');
      }else if(manualReview)event(fields.code,0,'needs_review','제품 사진 찾기를 요청했어요.');
      return get(fields.code);
    });
  }
  function event(code,version,decision,comment){q('INSERT INTO ai_review_events(code,version,decision,comment,created) VALUES(?,?,?,?,?)').run(code,version,decision,comment,Date.now())}
  async function storeAssets(photo64,art64,existingPhoto){
    const photo=existingPhoto||await decodePhoto(photo64);
    const art=await spritePng(art64);
    const hash=createHash('sha256').update(photo).digest();
    const binding=q("SELECT 1 FROM sqlite_schema WHERE name='catalog_photo_store'").get();
    const bucket=binding?q('SELECT bucket FROM catalog_photo_store').get()?.bucket:process.env.MINIROOM_PHOTO_BUCKET;
    if(bucket){
      if(bucket!==process.env.MINIROOM_PHOTO_BUCKET)fail(503,'제품 사진 버킷 설정을 확인해 주세요.');
      const s3=new S3Client({region:'ap-northeast-2'}),key={Bucket:bucket,Key:'catalog/photos/'+hash.toString('hex')};
      try{
        try{await s3.send(new PutObjectCommand({...key,Body:photo,ContentType:'image/jpeg',ChecksumSHA256:hash.toString('base64'),IfNoneMatch:'*'}))}
        catch(e){if(e.$metadata?.httpStatusCode!==412)throw e}
        const head=await s3.send(new HeadObjectCommand({...key,ChecksumMode:'ENABLED'}));
        if(head.ChecksumSHA256!==hash.toString('base64')||head.ContentLength!==photo.length)throw Error('photo_verification');
      }finally{s3.destroy()}
    }
    return {photo,art,hash:hash.toString('hex')};
  }
  const fridgeChecks=new Map();
  async function checkFridgeArt(row,art,photo,pixelData){
    if(row.category!=='냉장고')return null;
    const known=fridgeDoorRegions('ai:'+row.code,art);
    if(known)return known;
    const hash=createHash('sha256').update(art).digest('hex');
    const recorded=row.product_id&&q("SELECT meta FROM catalog_sprite_views WHERE product_id=? AND view='front'").get(row.product_id);
    const meta=JSON.parse(recorded?.meta||'{}');
    if(meta.fridgeDoorsHash===hash&&meta.fridgeDoors)return meta.fridgeDoors;
    const key=row.code+':'+hash+':'+createHash('sha256').update(photo).digest('hex');
    if(!fridgeChecks.has(key)){
      const verify=async()=>{
        try{
          const result=await analyze({...row,view:'fridge-doors',sprite:art.toString('base64'),referencePhoto:photo.toString('base64')});
          if(result?.confirmed!==true)return null;
          if(!pixelData){
            const {data:pixels,info:{width:w,height:h}}=await sharp(art).ensureAlpha().raw().toBuffer({resolveWithObject:true});
            pixelData={pixels,w,h};
          }
          return validFridgeDoorRegions(result.doors,pixelData);
        }catch{return null}
      };
      if(fridgeChecks.size>=32)fridgeChecks.delete(fridgeChecks.keys().next().value);
      fridgeChecks.set(key,verify().then(doors=>{if(!doors)fridgeChecks.delete(key);return doors}));
    }
    return fridgeChecks.get(key);
  }
  const washerChecks=new Map();
  async function checkWasherArt(row,art,photo,pixelData){
    if(row.category!=='세탁기')return null;
    const known=reviewedWasherInteraction('ai:'+row.code,art);
    if(known)return known;
    const hash=createHash('sha256').update(art).update(photo).digest('hex');
    const recorded=row.product_id&&q("SELECT meta FROM catalog_sprite_views WHERE product_id=? AND view='front'").get(row.product_id);
    const meta=JSON.parse(recorded?.meta||'{}');
    if(meta.washerInteractionHash===hash&&meta.washerInteraction)return meta.washerInteraction;
    const key=row.code+':'+hash;
    if(!washerChecks.has(key)){
      if(washerChecks.size>=32)washerChecks.delete(washerChecks.keys().next().value);
      const verify=async()=>{
        try{
          const result=await analyze({...row,view:'washer-parts',sprite:art.toString('base64'),referencePhoto:photo.toString('base64')});
          if(!pixelData){
            const {data:pixels,info:{width:w,height:h}}=await sharp(art).ensureAlpha().raw().toBuffer({resolveWithObject:true});
            pixelData={pixels,w,h};
          }
          return validWasherInteraction(result,pixelData);
        }catch{return null}
      };
      washerChecks.set(key,verify().then(interaction=>{if(!interaction)washerChecks.delete(key);return interaction}));
    }
    return washerChecks.get(key);
  }
  async function publish(row,assets,decision,source,comment,evidence,displayName){
    const {data:pixels,info:{width:w,height:h}}=await sharp(assets.art).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const isDisplay=row.category==='모니터'||row.category==='TV';
    const meta={w,h,ax:Math.floor(w/2),ay:h-2,generated:true,
      ...(isDisplay?{glass:screenGlass({pixels,w,h})}:{})};
    if(row.category==='냉장고'){
      const doors=await checkFridgeArt(row,assets.art,assets.photo,{pixels,w,h});
      if(doors)Object.assign(meta,{fridgeDoors:doors,fridgeDoorsHash:createHash('sha256').update(assets.art).digest('hex')});
    }
    if(row.category==='세탁기'){
      const interaction=await checkWasherArt(row,assets.art,assets.photo,{pixels,w,h});
      if(interaction)Object.assign(meta,{washerInteraction:interaction,
        washerInteractionHash:createHash('sha256').update(assets.art).update(assets.photo).digest('hex')});
    }
    return tx(()=>{
      const latest=get(row.code);
      if(latest.version!==row.version||latest.status!==row.status||latest.lease!==row.lease)fail(409,'다른 검수자가 먼저 변경했어요.');
      let id=row.product_id;
      const receipt='ai:'+row.code;
      const hasBlob=q('PRAGMA table_info(images)').all().some(r=>r.name==='data');
      if(hasBlob)q('INSERT INTO images(sha256,mime_type,data) VALUES(?,?,?) ON CONFLICT(sha256) DO NOTHING').run(assets.hash,'image/jpeg',assets.photo);
      else q('INSERT INTO images(sha256,mime_type) VALUES(?,?) ON CONFLICT(sha256) DO NOTHING').run(assets.hash,'image/jpeg');
      const img=q('SELECT image_id FROM images WHERE sha256=?').get(assets.hash).image_id;
      if(id==null){
        checkSubmission({...row,consent:true});
        const mobileDisplay=row.category==='TV'&&/스탠바이미|stan\s*by\s*me/i.test(displayName)&&!/\bgo\b|스탠바이미\s*고/i.test(displayName);
        q('INSERT INTO appearance_groups(group_id,photo_subject,title,grouping_reason) VALUES(?,?,?,?)')
          .run(receipt,mobileDisplay?'이동형 화면':'단품',displayName,'AI 제품 접수');
        id=Number(q('INSERT INTO products(category,product_name,model_name,title_model,group_id,image_id,image_filename,photo_review_status,photo_source) VALUES(?,?,?,?,?,?,?,?,?)')
          .run(row.category,displayName,row.code,row.code,receipt,img,row.code+'.jpg',decision,source).lastInsertRowid);
        q('INSERT INTO reviewed_product_art(product_id,receipt,png) VALUES(?,?,?)').run(id,receipt,assets.art);
      }else{
        q('UPDATE products SET image_id=?,photo_source=?,photo_review_status=? WHERE product_id=?').run(img,source,decision,id);
        q('UPDATE reviewed_product_art SET png=? WHERE product_id=? AND receipt=?').run(assets.art,id,receipt);
      }
      q("UPDATE catalog_sprite_views SET meta=? WHERE product_id=? AND view='front' AND receipt=?").run(JSON.stringify(meta),id,receipt);
      q('UPDATE ai_intake SET product_id=?,name=?,status=?,version=version+1,source=?,evidence=?,reason=NULL,lease=NULL WHERE code=?')
        .run(id,displayName,decision,source,evidence,row.code);
      q('DELETE FROM ai_review_candidate WHERE code=?').run(row.code);
      event(row.code,row.version+1,decision,comment);
      return get(row.code);
    });
  }
  async function processNext(generate=runAI){
    const row=tx(()=>{
      const r=q("SELECT * FROM ai_intake WHERE status='queued' OR (status='processing' AND started<?) ORDER BY created LIMIT 1").get(Date.now()-10*60000);
      if(!r)return null;
      q("UPDATE ai_intake SET status='processing',started=?,lease=? WHERE code=?").run(Date.now(),randomUUID(),r.code);
      return get(r.code);
    });
    if(!row)return null;
    let hold,candidatePhoto,officialSource;
    try{
      if(row.requester==='lg-catalog-refresh')officialSource=JSON.parse(row.evidence||'{}').officialSource;
      const out=await generate({...row,officialSource});
      if(out.hold){
        const {photo,...candidate}=out.hold.candidate||{};
        hold={firstPage:out.hold.firstPage||null,candidate:Object.keys(candidate).length?candidate:null};
        if(photo)candidatePhoto=await decodePhoto(photo).catch(()=>null);
        throw Error(out.hold.reason);
      }
      if(out.verification?.status!=='verified')throw Error('detector_unavailable');
      const assets=await storeAssets(out.photo,out.art);
      return await publish(row,assets,'pending_review',out.source,'',JSON.stringify({model:row.code,officialSource,selected:out.selected,searchProvider:out.searchProvider,searchModel:out.searchModel,photoModel:out.photoModel,candidates:out.candidates,verification:out.verification}),out.name||row.name);
    }catch(e){
      tx(()=>{if(get(row.code).lease!==row.lease)return;
        q("UPDATE ai_intake SET status='needs_review',version=version+1,lease=NULL,reason=?,evidence=? WHERE code=?")
          .run(/^[\w]{1,60}$/.test(e.message)?e.message:'generation_failed',hold||officialSource?JSON.stringify({hold,officialSource}):null,row.code);
        q('DELETE FROM ai_review_candidate WHERE code=?').run(row.code);
        if(candidatePhoto)q('INSERT INTO ai_review_candidate VALUES(?,?)').run(row.code,candidatePhoto);
        event(row.code,row.version+1,'needs_review','')});
      return get(row.code);
    }
  }
  async function review(input){
    const row=get(input.code),comment=String(input.comment||'').trim().slice(0,1000);
    if(!row||row.version!==input.version||!['pending_review','needs_review','approved'].includes(row.status))fail(409,'검수 목록을 새로고침해 주세요.');
    if(input.action==='replace'){
      if(!comment)fail(400,'수정 의견을 적어 주세요.');
      if(!input.photo&&!input.art)fail(400,'수정할 사진이나 도트를 선택해 주세요.');
      if(input.photoSource==='candidate'){
        if(row.status!=='needs_review'||row.product_id||input.photo||!input.art)
          fail(400,'현재 보류 중인 후보 사진과 그 사진으로 생성한 도트를 확인해 주세요.');
        const candidate=q('SELECT photo FROM ai_review_candidate WHERE code=?').get(row.code);
        if(!candidate)fail(404,'후보 사진이 없습니다.');
        const assets=await storeAssets(null,input.art,Buffer.from(candidate.photo));
        const evidence=JSON.parse(row.evidence||'{}');
        const source=evidence.hold?.candidate?.page||'관리자 제공';
        return publish(row,assets,'approved',source,comment,JSON.stringify({...evidence,reviewedCandidate:true}),row.name);
      }
      const old=row.product_id&&q('SELECT i.image_id,i.sha256,i.mime_type,a.png FROM products p JOIN images i USING(image_id) JOIN reviewed_product_art a USING(product_id) WHERE p.product_id=?').get(row.product_id);
      let photo;
      if(!input.photo&&old){
        const {readCatalogPhoto}=await import('../catalog-photo.mjs');
        const hasBlob=q('PRAGMA table_info(images)').all().some(c=>c.name==='data');
        const bound=q("SELECT 1 FROM sqlite_schema WHERE name='catalog_photo_store'").get();
        photo=Buffer.from((await readCatalogPhoto(db,old,hasBlob,bound?q('SELECT bucket FROM catalog_photo_store').get()?.bucket:null)).bytes);
      }
      const art=input.art||(old&&Buffer.from(old.png).toString('base64'));
      if(!photo&&!input.photo&&!old){
        const original=q('SELECT photo FROM ai_manual_photo WHERE code=?').get(row.code);
        if(original)photo=Buffer.from(original.photo);
      }
      const assets=await storeAssets(input.photo,art,photo);
      if(!input.art&&old)assets.art=Buffer.from(old.png);
      return publish(row,assets,'approved','관리자 제공',comment,row.evidence,row.name);
    }
    return tx(()=>{
      if(input.action==='approve' && row.status==='pending_review'){
        q("UPDATE products SET photo_review_status='approved' WHERE product_id=?").run(row.product_id);
      }else if(input.action!=='reject'||!comment)fail(400,'승인할 초안 또는 반려 의견을 확인해 주세요.');
      const status=input.action==='approve'?'approved':'rejected';
      q('UPDATE ai_intake SET status=?,version=version+1 WHERE code=? AND version=?').run(status,row.code,row.version);
      event(row.code,row.version+1,status,comment);
      return get(row.code);
    });
  }
  return {db,get,submit,processNext,review,checkFridgeArt,checkWasherArt};
}
