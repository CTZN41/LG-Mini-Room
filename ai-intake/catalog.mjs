import {DatabaseSync} from 'node:sqlite';
import {duplicateCandidates} from './duplicates.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {execFile,execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,statSync} from 'node:fs';
import sharp from 'sharp';
import {screenGlass} from '../public/sprite-screen.mjs';
import {scanModel,canLinkSale} from '../catalog.mjs';
import {ensureSets,saleIndex,resolveUnits} from '../catalog-sets.mjs';
import {ensureSpriteStore} from '../catalog-sprites.mjs';
import {fridgeDoorRegions,validFridgeDoorRegions} from '../fridge-door-regions.mjs';
import {reviewedWasherInteraction,validWasherInteraction} from '../washer-interaction.mjs';
import {PutObjectCommand, HeadObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {checkSubmission, categories, autoCategory, fail, decodePhoto} from '../catalog-submissions.mjs';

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
      categories:row.category===autoCategory?categories:undefined,
      candidateUrl:row.candidateUrl,projection:row.projection,referencePhoto:row.referencePhoto,feedback:row.feedback,view:row.view,sprite:row.sprite}));
  });
}

// All coordinates refer to the normalized, unmirrored front sprite.
function manualRegions(category,input,{pixels,w,h}){
  if(!input||input.w!==w||input.h!==h)fail(409,'도트 크기가 달라졌어요. 영역을 다시 설정해 주세요.');
  const meta={manualInteraction:true};
  const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&
    p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h;
  if(['모니터','TV'].includes(category)){
    const {top,bottom}=input.glass||{};
    if(![top,bottom].every(edge=>Array.isArray(edge)&&edge.length===2&&edge.every(point))||
       top[1][0]-top[0][0]<5||top.some(([x,y],i)=>bottom[i][0]!==x||bottom[i][1]-y<5))
      fail(400,'화면 왼쪽과 오른쪽의 위아래 경계를 확인해 주세요.');
    meta.glass={top,bottom};
  }else if(category==='냉장고'){
    meta.fridgeDoors=validFridgeDoorRegions(input.fridgeDoors,{pixels,w,h});
    if(!meta.fridgeDoors)fail(400,'문이 서로 겹치거나 제품을 벗어났어요. 양쪽 높이도 맞춰 주세요.');
  }else if(category==='세탁기'&&input.washerInteraction){
    meta.washerInteraction=validWasherInteraction({type:'top',lid:input.washerInteraction.washerLid},{pixels,w,h});
    if(!meta.washerInteraction?.washerLid)fail(400,'뚜껑은 상단에 맞추고 조작부는 뚜껑 밖에 놓아 주세요.');
  }else{
    const key=['건조기','세탁기'].includes(category)?'drumCenter':
      category==='가습기'?'mistOutlet':['에어컨','제습기','공기청정기'].includes(category)?'outlet':null;
    if(!key||!point(input[key]))fail(400,'제품에 맞는 동작 위치를 지정해 주세요.');
    meta[key]=input[key];
  }
  return meta;
}
const regionKeys=['glass','fridgeDoors','fridgeDoorsHash','washerInteraction','washerInteractionHash','drumCenter','outlet','mistOutlet'];
function applyRegions(meta,regions){
  for(const key of regionKeys)delete meta[key];
  return Object.assign(meta,regions);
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

export function officialSourceFor(input,owner,code){
  if(owner!=='lg-catalog-refresh'||input.officialSource==null)return null;
  try{
    const url=new URL(input.officialSource);
    const route=/^\/product\/([a-z-]+)\/([a-z0-9-]+)$/.exec(url.pathname);
    if(url.origin==='https://www.lge.co.kr'&&!url.username&&!url.password&&!url.search&&!url.hash&&route){
      const model=route[2].toUpperCase();
      if(model===code||model===code+'-AKOR'||route[1]==='tvs'&&model.replace(/-(WALL|STAND)$/,'')===code)return url.href;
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
  ensureSets(db);
  const q=s=>db.prepare(s),get=code=>q('SELECT * FROM ai_intake WHERE code=?').get(code);
  function tx(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
  function submit(input,owner,manualPhoto=null,manualReview=false){
    const fields=checkSubmission(input,{allowAuto:input.category===autoCategory&&owner!=='lg-catalog-refresh'});
    if(fields.category===autoCategory&&(manualReview||manualPhoto)){
      const previous=get(fields.code);
      if(previous?.status!=='needs_review'||!['category_uncertain','insufficient_candidates','no_single_product','detector_rejected','detector_unavailable','photo_worker_failed'].includes(previous.reason))fail(409,'먼저 모델명으로 제품을 신청해 주세요.');
    }
    const officialSource=officialSourceFor(input,owner,fields.code);
    return tx(()=>insert(fields,owner,officialSource,manualPhoto,manualReview));
  }
  function insert(fields,owner,officialSource,manualPhoto,manualReview){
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
        const updated=get(fields.code);
        return checkDuplicate(updated,{photo:manualPhoto},{manual:true})||updated;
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
      const created=get(fields.code);
      if(manualPhoto||manualReview)return checkDuplicate(created,{photo:manualPhoto},{manual:true})||created;
      return created;
  }
  // All codes and roles come from the verified page, never from the browser.
  function resolveSale(sale,{preview=true,row=null}={}){
    return tx(()=>{
      const {code,units,outdoor,source}=sale;
      const codes=[code,...units.map(unit=>unit.code),...outdoor];
      if(!source||!officialSourceFor({officialSource:source},'lg-catalog-refresh',code)||
         !units.length||units.length>2||outdoor.length>1||new Set(codes).size!==codes.length||
         codes.some(c=>!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9][A-Z0-9-]{2,39}$/.test(c))||
         units.some(u=>!['에어컨','세탁기','건조기'].includes(u.category)))fail(400,'공식 구성품 정보를 확인해 주세요.');
      const latest=row&&get(row.code);
      const correction=row&&row.code!==code;
      if(row&&(!latest||latest.version!==row.version||latest.status!==row.status||
        latest.lease!==row.lease||latest.product_id||!['processing','needs_review'].includes(row.status)))
        fail(409,'다른 검수자가 먼저 변경했어요.');
      const {sets,outdoor:excluded}=saleIndex(db),known=sets.get(code);
      const match=scanModel(code);
      const conflict=known&&JSON.stringify(known)!==JSON.stringify(sale);
      if(conflict||(!match.saleCode&&!canLinkSale(match))||units.some(u=>sets.has(u.code)||excluded.has(u.code))||
         [...sets.values()].some(s=>s.units.some(u=>u.code===code||outdoor.includes(u.code)))||
         outdoor.some(c=>sets.has(c)||scanModel(c).status==='collectible'||get(c)?.product_id))
        fail(409,'기존 모델 또는 구성품 정보와 충돌해요. 단품 모델을 확인해 주세요.');
      let result=resolveUnits(sale,scanModel);
      if(correction){
        // Only a human can confirm one O/0 discrepancy against a single registered unit.
        const observed=row.code,expected=result.code;
        if(row.status!=='needs_review'||result.status!=='collectible'||row.category!==result.category||
           scanModel(observed).status!=='not_found'||observed.replaceAll('O','0')!==expected.replaceAll('O','0')||
           [...observed].filter((char,i)=>char!==expected[i]).length!==1)
          fail(409,'신청 모델과 공식 단품 코드가 일치하지 않아요. 라벨을 확인해 주세요.');
        result={...result,observed};
      }
      if(preview)return result;
      if(!known)q('INSERT INTO catalog_sale_sets VALUES(?,?)').run(code,JSON.stringify(sale));
      // An existing camera request can arrive while the weekly crawl is running.
      // Let its own worker complete the split under the original lease.
      if(row){
        for(const unit of result.components||[]){
          if(unit.status!=='not_found'||get(unit.code))continue;
          const fields=checkSubmission({...unit,name:'LG '+unit.role+' '+unit.code,consent:true});
          insert(fields,row.requester,null);
        }
        q("UPDATE ai_intake SET status='components',version=version+1,lease=NULL,reason=NULL,evidence=? WHERE code=?")
          .run(JSON.stringify({sale,...(correction&&{confirmedUnit:result.code})}),row.code);
        event(row.code,row.version+1,'components',(correction?'관리자 모델명 정정 · ':'공식 구성품 확인 · ')+units.map(u=>u.code).join(', '));
      }
      return result;
    });
  }
  function checkDuplicate(row,info={},details={}){
    const matches=duplicateCandidates(db,row);
    if(!matches.length)return null;
    const evidence={...JSON.parse(row.evidence||'{}'),...details,duplicates:matches};
    if(details.uploaded)delete evidence.verifiedPhoto;
    if(info.photo&&!details.manual){
      q('INSERT OR REPLACE INTO ai_review_candidate(code,photo) VALUES(?,?)').run(row.code,info.photo);
    }
    const update=q(`UPDATE ai_intake SET status='needs_review',reason='possible_duplicate',lease=NULL,
      version=version+1,evidence=? WHERE code=? AND product_id IS NULL AND version=? AND lease IS ?`)
      .run(JSON.stringify(evidence),row.code,row.version,row.lease);
    if(!update.changes)fail(409,'검수 목록을 새로고침해 주세요.');
    event(row.code,row.version+1,'needs_review','기존 제품과 비교해 주세요.');
    return get(row.code);
  }
  function decideDuplicate(row,input){
    return tx(()=>{
      const latest=get(row.code);
      if(!latest||latest.version!==input.version||latest.status!=='needs_review'||latest.product_id||
         latest.reason!=='possible_duplicate')fail(409,'중복 검수 상태가 변경됐어요.');
      const data=JSON.parse(latest.evidence);
      const matches=data.duplicates;
      const v=row.version+1;
      if(input.action==='link-existing'){
        const target=matches.find(m=>m.id===input.targetId);
        if(!target)fail(400,'비교 목록에서 제품을 선택해 주세요.');
        if(!duplicateCandidates(db,latest).some(m=>m.id===target.id&&m.code===target.code))
          fail(409,'모델 코드가 달라 기존 제품에 연결할 수 없어요. 별도 제품으로 검수해 주세요.');
        const now=scanModel(target.code);
        const current=q('SELECT i.sha256 hash FROM products p LEFT JOIN images i USING(image_id) WHERE product_id=?').get(target.id);
        if(now.status!=='collectible'||now.id!==target.id||now.category!==row.category||
           current?.hash!==target.hash||scanModel(row.code).status!=='not_found'||
           q('SELECT 1 FROM camera_label WHERE label=?').get(row.code))
          fail(409,'기존 제품 정보가 변경됐어요. 다시 확인해 주세요.');
        q('INSERT INTO camera_label(label,model_code) VALUES(?,?)').run(row.code,target.code);
        data.confirmedUnit=target.code;
        q("UPDATE ai_intake SET status='components',reason=NULL,evidence=?,version=? WHERE code=?")
          .run(JSON.stringify(data),v,row.code);
        event(row.code,v,'components','기존 제품 연결 · '+target.code+' · ID '+target.id);
      }else{
        data.distinctIds=[...(data.distinctIds||[]),...matches.map(m=>m.id)];
        delete data.duplicates;
        const status=data.manual||data.uploaded?'needs_review':'queued';
        q('UPDATE ai_intake SET status=?,reason=NULL,evidence=?,version=? WHERE code=?')
          .run(status,JSON.stringify(data),v,row.code);
        event(row.code,v,status,'별도 제품 확인 · '+matches.map(m=>m.code).join(', '));
      }
      return get(row.code);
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
  async function publish(row,assets,decision,source,comment,evidence,displayName,interaction){
    const {data:pixels,info:{width:w,height:h}}=await sharp(assets.art).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const isDisplay=row.category==='모니터'||row.category==='TV';
    const meta={w,h,ax:Math.floor(w/2),ay:h-2,generated:true,
      ...(isDisplay?{glass:screenGlass({pixels,w,h})}:{})};
    if(interaction)applyRegions(meta,manualRegions(row.category,interaction,{pixels,w,h}));
    if(!interaction&&row.category==='냉장고'){
      const doors=await checkFridgeArt(row,assets.art,assets.photo,{pixels,w,h});
      if(doors)Object.assign(meta,{fridgeDoors:doors,fridgeDoorsHash:createHash('sha256').update(assets.art).digest('hex')});
    }
    if(!meta.manualInteraction&&row.category==='세탁기'){
      const interaction=await checkWasherArt(row,assets.art,assets.photo,{pixels,w,h});
      if(interaction)Object.assign(meta,{washerInteraction:interaction,
        washerInteractionHash:createHash('sha256').update(assets.art).update(assets.photo).digest('hex')});
    }
    return tx(()=>{
      const latest=get(row.code);
      if(latest.version!==row.version||latest.status!==row.status||latest.lease!==row.lease)fail(409,'다른 검수자가 먼저 변경했어요.');
      if(row.reason==='possible_duplicate')fail(409,'먼저 중복 여부를 확인해 주세요.');
      if(!row.product_id){
        const held=checkDuplicate(row,{photo:assets.photo},{manual:decision==='approved'});
        if(held)return held;
      }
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
    let hold,candidatePhoto,officialSource,candidates;
    try{
      if(row.requester==='lg-catalog-refresh')officialSource=JSON.parse(row.evidence||'{}').officialSource;
      const known=saleIndex(db).sets.get(row.code);
      const previous=JSON.parse(row.evidence||'{}');
      const verified=previous.verifiedPhoto && q('SELECT photo FROM ai_review_candidate WHERE code=?').get(row.code);
      const out=known?{sale:known}:verified?
        {...previous.verifiedPhoto,photo:Buffer.from(verified.photo).toString('base64')}:
        await generate({...row,officialSource,view:'check-duplicate'});
      if(out.sale){
        resolveSale(out.sale,{preview:false,row});
        return get(row.code);
      }
      if(row.category===autoCategory){
        const category=out.category||out.hold?.category;
        if(categories.includes(category)){
          const changed=q("UPDATE ai_intake SET category=? WHERE code=? AND lease=?").run(category,row.code,row.lease);
          if(!changed.changes)return get(row.code);
          row.category=category;
        }else if(!out.hold)throw Error('category_uncertain');
      }
      if(out.hold){
        candidates=out.hold.candidates;
        const {photo,...candidate}=out.hold.candidate||{};
        hold={firstPage:out.hold.firstPage||null,candidate:Object.keys(candidate).length?candidate:null};
        if(photo)candidatePhoto=await decodePhoto(photo).catch(()=>null);
        throw Error(out.hold.reason);
      }
      if(out.verification?.status!=='verified')throw Error('detector_unavailable');
      const photo=verified?Buffer.from(verified.photo):await decodePhoto(out.photo);
      const {name,source,selected,verification,searchProvider,searchModel,photoModel}=out;
      const verifiedPhoto={name,source,selected,verification,searchProvider,searchModel,photoModel};
      candidatePhoto=photo;
      candidates=out.candidates||previous.candidates;
      hold={candidate:{...selected,name,page:source,kind:'selected'}};
      const held=tx(()=>checkDuplicate(row,{photo},
        {verifiedPhoto,candidates,hold}));
      if(held)return held;
      const art=out.art||(await generate({...row,referencePhoto:out.photo,projection:'room'})).art;
      const assets=await storeAssets(null,art,photo);
      return await publish(row,assets,'pending_review',out.source,'',JSON.stringify({model:row.code,officialSource,selected:out.selected,searchProvider:out.searchProvider,searchModel:out.searchModel,photoModel:out.photoModel,candidates,verification:out.verification}),out.name||row.name);
    }catch(e){
      tx(()=>{if(get(row.code).lease!==row.lease)return;
        const photo=candidatePhoto||q('SELECT photo FROM ai_review_candidate WHERE code=?').get(row.code)?.photo;
        if(checkDuplicate(row,{photo},{hold,officialSource,candidates}))return;
        q("UPDATE ai_intake SET status='needs_review',version=version+1,lease=NULL,reason=?,evidence=? WHERE code=?")
          .run(/^[\w]{1,60}$/.test(e.message)?e.message:'generation_failed',JSON.stringify({...JSON.parse(row.evidence||'{}'),hold,officialSource,candidates}),row.code);
        q('DELETE FROM ai_review_candidate WHERE code=?').run(row.code);
        if(candidatePhoto)q('INSERT INTO ai_review_candidate VALUES(?,?)').run(row.code,candidatePhoto);
        event(row.code,row.version+1,'needs_review','')});
      return get(row.code);
    }
  }
  async function review(input){
    const row=get(input.code),comment=String(input.comment||'').trim().slice(0,1000);
    if(!row||row.version!==input.version||!['pending_review','needs_review','approved'].includes(row.status))fail(409,'검수 목록을 새로고침해 주세요.');
    if(['link-existing','keep-separate'].includes(input.action))return decideDuplicate(row,input);
    if(row.reason==='possible_duplicate'&&input.action!=='reject')fail(409,'먼저 중복 여부를 확인해 주세요.');
    if(row.category===autoCategory&&input.action!=='reject'){
      if(input.action!=='assign-category'||!categories.includes(input.category)||row.status!=='needs_review'||row.product_id)
        fail(400,'제품군을 확인해 주세요.');
      return tx(()=>{
        const updated=q("UPDATE ai_intake SET category=?,version=version+1 WHERE code=? AND version=? AND category=?")
          .run(input.category,row.code,row.version,autoCategory);
        if(!updated.changes)fail(409,'검수 목록을 새로고침해 주세요.');
        const assigned=get(row.code),data=JSON.parse(assigned.evidence||'{}');
        const photo=q('SELECT photo FROM ai_manual_photo WHERE code=?').get(row.code)?.photo||
          q('SELECT photo FROM ai_review_candidate WHERE code=?').get(row.code)?.photo;
        event(row.code,assigned.version,'needs_review','제품군 확인 · '+assigned.category);
        return checkDuplicate(assigned,{photo},{manual:true})||assigned;
      });
    }
    const approvingRegions=input.action==='approve'&&input.interaction&&row.status==='pending_review';
    if(approvingRegions||['preview-interaction','save-interaction'].includes(input.action)){
      const save=approvingRegions||input.action==='save-interaction';
      const stored=q("SELECT a.png,v.meta FROM reviewed_product_art a JOIN catalog_sprite_views v USING(product_id,receipt) WHERE a.product_id=? AND a.receipt=? AND v.view='front'").get(row.product_id,'ai:'+row.code);
      if((save&&input.art)||(!stored&&!input.art))fail(400,'새 도트의 영역은 수정본과 함께 적용해 주세요.');
      const art=input.art?await spritePng(input.art):Buffer.from(stored.png);
      const {data:pixels,info:{width:w,height:h}}=await sharp(art).ensureAlpha().raw().toBuffer({resolveWithObject:true});
      const regions=manualRegions(row.category,input.interaction,{pixels,w,h});
      if(!save)return {regions};
      return tx(()=>{
        if(get(row.code)?.version!==row.version)fail(409,'다른 검수자가 먼저 변경했어요.');
        const meta=applyRegions(JSON.parse(stored.meta),regions);
        q("UPDATE catalog_sprite_views SET meta=? WHERE product_id=? AND view='front' AND receipt=?")
          .run(JSON.stringify(meta),row.product_id,'ai:'+row.code);
        if(approvingRegions)q("UPDATE products SET photo_review_status='approved' WHERE product_id=?").run(row.product_id);
        q('UPDATE ai_intake SET version=version+1,status=? WHERE code=?').run(approvingRegions?'approved':row.status,row.code);
        event(row.code,row.version+1,approvingRegions?'approved':'interaction',comment||'상호작용 영역 설정');
        return get(row.code);
      });
    }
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
        return publish(row,assets,'approved',source,comment,JSON.stringify({...evidence,reviewedCandidate:true}),row.name,input.interaction);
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
      let regions=input.interaction;
      if(!input.art&&old&&!regions){
        const previous=JSON.parse(q("SELECT meta FROM catalog_sprite_views WHERE product_id=? AND view='front'").get(row.product_id).meta);
        if(previous.manualInteraction)regions=previous;
      }
      const evidence=JSON.parse(row.evidence||'{}');
      if(input.photo){
        const choice=Number.isInteger(input.candidateIndex)&&evidence.candidates?.[input.candidateIndex];
        evidence.selected=choice||{sourceType:'upload'};
        delete evidence.verification;
      }
      return publish(row,assets,'approved',input.photo?evidence.selected.page||'관리자 제공':row.source||'관리자 제공',
        comment,JSON.stringify(evidence),row.name,regions);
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
  function compareUpload(row,photo){
    if(row.product_id)return null;
    return tx(()=>checkDuplicate(row,{photo},{hold:{candidate:{kind:'selected',name:row.name}},manual:false,uploaded:true}));
  }
  return {db,get,submit,resolveSale,processNext,review,compareUpload,checkFridgeArt,checkWasherArt};
}
