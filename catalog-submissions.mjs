import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scanModel } from './catalog.mjs';
import sharp from 'sharp';
import {ensureSpriteStore} from './catalog-sprites.mjs';

export const categories = ['TV','냉장고','세탁기','건조기','공기청정기','가습기','제습기','로봇청소기','무선청소기','청소기','에어컨','센서','조명 스위치','조명','AI 홈 허브','모니터'];
export function fail(status,message){throw Object.assign(new Error(message),{status})}

async function forwardIntake(path,body,timeout,n8nMode){
  const port=process.env.MINIROOM_N8N_CAMERA_PORT;
  const key=process.env.MINIROOM_N8N_CAMERA_KEY;
  const send=(url,payload,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
    body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(timeout)});
  if(n8nMode&&(port||key)){
    if(!/^\d{1,5}$/.test(port||'')||Number(port)<1||Number(port)>65535||!key)
      fail(503,'카메라 접수 연결 설정을 확인해 주세요.');
    try{
      const routed=await send('http://127.0.0.1:'+Number(port)+'/webhook/miniroom-camera-intake',
        {...body,mode:n8nMode},{'X-Miniroom-Intake-Key':key});
      if(routed.status!==404)return routed;
      const response=await routed.clone().json().catch(()=>null);
      if(response?.code!==404||!response.message?.includes('is not registered'))return routed;
    }catch(error){
      // No connection was made. Never resend after a timeout or an ambiguous response.
      if(error.cause?.code!=='ECONNREFUSED')throw error;
    }
  }
  return send('http://127.0.0.1:'+Number(process.env.MINIROOM_REVIEW_PORT||5682)+path,body);
}

export const autoCategory='자동 분류';
export function checkSubmission(input,{allowAuto=false}={}){
  const code=String(input.code||'').trim().toUpperCase();
  const name=String(input.name||'').trim();
  if(!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9][A-Z0-9-]{2,39}$/.test(code))fail(400,'본체 라벨의 단품 모델명을 확인해 주세요.');
  const auto=allowAuto&&(input.category===autoCategory||input.category===undefined);
  if((!auto&&(!categories.includes(input.category)||!name||name.length>120))||input.consent!==true)fail(400,'제품명, 제품군, 사진 제공 동의를 확인해 주세요.');
  const match=scanModel(code);
  if(match.status!=='not_found')fail(409,match.status==='collectible'?'이미 등록된 모델이에요. 다시 스캔해 주세요.':'단품으로 등록할 수 없는 모델이에요.');
  return auto?{code,name:'LG '+code,category:autoCategory}:{code,name,category:input.category};
}
export async function decodePhoto(encoded){
  if(typeof encoded!=='string'||encoded.length>5_600_000)fail(413,'4MB 이하 사진을 사용해 주세요.');
  try{
    const im=sharp(Buffer.from(encoded,'base64'),{limitInputPixels:40_000_000});
    const meta=await im.metadata();
    if(!['jpeg','png','webp'].includes(meta.format)||Math.min(meta.width,meta.height)<64)throw Error();
    return await im.rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).jpeg({quality:86}).toBuffer();
  }catch{fail(400,'제품 전체가 나온 JPG, PNG 또는 WebP 사진을 선택해 주세요.')}
}
// The receipt makes approval retryable even if the review process stops after the catalog commit.
export function publishProduct(row,photo,png){
  const db=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||fileURLToPath(new URL('./data/lg_appliances.db',import.meta.url)));
  try{
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    ensureSpriteStore(db);
    if(!db.prepare('SELECT 1 FROM reviewed_product_art WHERE receipt=?').get(row.receipt)){
      checkSubmission({...row,consent:true});
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='catalog_photo_store'").get())fail(409,'원격 이미지 저장소 연결을 먼저 설정해 주세요.');
      const hash=createHash('sha256').update(photo).digest('hex'), group='intake-'+row.receipt;
      db.prepare('INSERT INTO images(sha256,mime_type,data) VALUES(?,?,?) ON CONFLICT(sha256) DO NOTHING').run(hash,'image/jpeg',photo);
      const image=db.prepare('SELECT image_id FROM images WHERE sha256=?').get(hash);
      db.prepare('INSERT INTO appearance_groups(group_id,photo_subject,title,grouping_reason) VALUES(?,?,?,?)').run(group,'단품',row.name,'관리자 검수');
      const p=db.prepare('INSERT INTO products(category,product_name,model_name,title_model,group_id,image_id,image_filename,photo_review_status,photo_source) VALUES(?,?,?,?,?,?,?,?,?)').run(row.category,row.name,row.code,row.code,group,image.image_id,row.code+'.jpg','확인','사용자 제공 · 검수 승인');
      db.prepare('INSERT INTO reviewed_product_art VALUES(?,?,?)').run(p.lastInsertRowid,row.receipt,png);
    }
    db.exec('COMMIT');
  }finally{db.close()}
}

export async function serveSubmission(request,response,isMember){
  const send=(status,body)=>response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(body));
  try{
    const origin=request.headers.origin;
    if(origin&&new URL(origin).host!==request.headers.host)fail(403,'미니룸에서 다시 열어 주세요.');
    if(!isMember)fail(401,'로그인 후 이용해 주세요.');
    if(request.method!=='POST'||!request.headers['content-type']?.startsWith('application/json'))fail(415,'JSON POST 요청이 필요해요.');
    const chunks=[];let size=0;
    for await(const chunk of request){size+=chunk.length;if(size>5_650_000)fail(413,'4MB 이하 사진을 사용해 주세요.');chunks.push(chunk)}
    let input;
    try{input=JSON.parse(Buffer.concat(chunks))}catch{fail(400,'입력값을 확인해 주세요.')}
    if(!input||typeof input!=='object')fail(400,'입력값을 확인해 주세요.');
    if(input.mode==='ai'||input.mode==='ai-status'){
      if(!isMember)fail(401,'로그인 후 AI 제품을 신청해 주세요.');
      const code=String(input.code||'').trim().toUpperCase();
      if(!/^[A-Z0-9-]{3,40}$/.test(code))fail(400,'제품 모델명을 확인해 주세요.');
      const match=scanModel(code);
      if(match.saleCode)return send(200,{code,status:'components'});
      if(input.mode==='ai'&&match.status==='collectible')return send(200,{code,status:'approved'});
      const body=input.mode==='ai'?{...checkSubmission(input,{allowAuto:true}),consent:true,owner:String(isMember.id)}:{code};
      const path=input.mode==='ai'?'enqueue':'status';
      const upstream=await forwardIntake('/ai/'+path,body,10000,input.mode==='ai'?'auto':null);
      const result=await upstream.json();
      if(!upstream.ok)fail(upstream.status,result.error);
      return send(200,{code,status:result.status,reviewStep:result.reviewStep,photoIssue:result.photoIssue});
    }
    if(input.mode==='manual'&&!isMember)fail(401,'로그인 후 검수를 요청해 주세요.');
    const fields=checkSubmission(input,{allowAuto:true});
    const upstream=await forwardIntake('/intake',{...fields,consent:true,photo:input.photo,
      manualReview:input.mode==='manual',owner:String(isMember.id)},30000,input.mode==='manual'?'manual':null);
    const result=await upstream.json();
    if(!upstream.ok)fail(upstream.status,result.error);
    send(200,{code:fields.code,status:result.status});
  }catch(e){send(e.status||503,{error:e.status?e.message:'접수 서버 연결을 확인한 뒤 다시 시도해 주세요.'})}
}
