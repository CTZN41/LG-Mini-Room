import {randomUUID} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import sharp from 'sharp';
import {readCatalogPhoto} from '../catalog-photo.mjs';
import {openIntake, configured,runAI,spritePng} from './catalog.mjs';
import {fail,decodePhoto} from '../catalog-submissions.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const photoFailures=new Set(['insufficient_candidates','no_single_product','detector_rejected','detector_unavailable','photo_worker_failed']);
function publicState(row){
  if(!row)return {status:'unknown'};
  const result={code:row.code,status:row.status,version:row.version};
  if(row.status==='needs_review' && row.reason)result.reviewStep=photoFailures.has(row.reason)?'photo':'generation';
  if(result.reviewStep==='photo'){
    if(row.reason==='insufficient_candidates')result.photoIssue='no_candidates';
    else if(['detector_unavailable','photo_worker_failed'].includes(row.reason))result.photoIssue='verification_unavailable';
    else result.photoIssue='not_suitable';
  }
  return result;
}
export function aiService({csrf,base,enabled=configured,generate}){
  let store,busy=false;
  const redraws=new Set();
  const state=()=>store??=openIntake();
  async function work(){
    if(busy||!enabled())return;
    busy=true;
    try{while(await state().processNext(generate)){ /* one model at a time */ }}finally{busy=false}
  }
  const tick=()=>work().catch(e=>console.warn('AI queue:',e.name));
  tick();setInterval(tick,30000).unref();
  async function asset(code,type){
    const {db}=state(),row=db.prepare('SELECT i.image_id,i.sha256,i.mime_type,a.png FROM ai_intake j JOIN products p ON p.product_id=j.product_id JOIN images i USING(image_id) JOIN reviewed_product_art a ON a.product_id=p.product_id WHERE j.code=?').get(code);
    if(!row){
      const manual=type==='photo'&&db.prepare('SELECT photo FROM ai_manual_photo WHERE code=?').get(code);
      if(manual)return {bytes:Buffer.from(manual.photo),mime:'image/jpeg'};
      fail(404,'이미지가 없습니다.');
    }
    if(type==='art')return {bytes:Buffer.from(row.png),mime:'image/png'};
    const blob=db.prepare('PRAGMA table_info(images)').all().some(c=>c.name==='data');
    const bound=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_photo_store'").get();
    const bucket=bound?db.prepare('SELECT bucket FROM catalog_photo_store').get()?.bucket:null;
    const photo=await readCatalogPhoto(db,row,blob,bucket);
    return {bytes:Buffer.from(photo.bytes),mime:row.mime_type};
  }
  const reviewUrl=process.env.MINIROOM_ADMIN_URL||base+'/ai/admin';
  async function digest(){
    const file=process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'miniroom-ai-intake','review-mail.json');
    const email=process.env.MINIROOM_REVIEW_EMAIL||(file&&existsSync(file)?JSON.parse(readFileSync(file,'utf8')).recipient:'');
    if(!/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email))fail(503,'관리자 수신 주소를 설정해 주세요.');
    const {db}=state();
    db.exec('CREATE TABLE IF NOT EXISTS ai_mail_batch(token TEXT PRIMARY KEY, ids TEXT NOT NULL, created INTEGER NOT NULL)');
    // A lease prevents overlapping n8n executions from sending the same batch.
    db.exec('BEGIN IMMEDIATE');
    let rows,token;
    try{
      const last=db.prepare('SELECT * FROM ai_mail_batch LIMIT 1').get();
      if(last&&last.created>Date.now()-10*60000){db.exec('COMMIT');return {send:false}}
      db.exec('DELETE FROM ai_mail_batch');
      rows=db.prepare(`SELECT e.id,e.decision,e.comment,j.code,j.name,j.product_id,EXISTS(SELECT 1 FROM ai_manual_photo m WHERE m.code=j.code) AS manualPhoto FROM ai_review_events e JOIN ai_intake j USING(code)
        WHERE emailed IS NULL AND e.decision IN ('pending_review','needs_review') ORDER BY e.id LIMIT 100`).all();
      if(!rows.length){db.exec('COMMIT');return {send:false}}
      token=randomUUID();
      db.prepare('INSERT INTO ai_mail_batch VALUES(?,?,?)').run(token,JSON.stringify(rows.map(r=>r.id)),Date.now());
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    const boundary='miniroom_'+token,attachments=[];
    const cards=[];
    for(const row of rows){
      let images='';
      for(const type of row.product_id?['photo','art']:row.manualPhoto?['photo']:[]){
        const file=await asset(row.code,type),id=type+row.id;
        const bytes=await sharp(file.bytes).resize({width:144,height:144,fit:'inside',withoutEnlargement:true}).png().toBuffer();
        attachments.push('Content-Type: image/png\r\nContent-ID: <'+id+'>\r\nContent-Disposition: inline\r\nContent-Transfer-Encoding: base64\r\n\r\n'+bytes.toString('base64').match(/.{1,76}/g).join('\r\n'));
        images+='<img alt="'+(type==='art'?'도트':'제품 사진')+'" src="cid:'+id+'"> ';
      }
      cards.push('<h3>'+esc(row.name)+' · '+esc(row.code)+'</h3>'+images+'<p>'+ (row.product_id?'선공개 제품':'자동 검증 보류')+' · <a href="'+esc(reviewUrl+'?code='+encodeURIComponent(row.code))+'">검수 열기</a></p>');
    }
    const mime=['To: '+email,'Subject: =?UTF-8?B?'+Buffer.from('미니룸 신규 제품 검수 '+rows.length+'건').toString('base64')+'?=',
      'MIME-Version: 1.0','Content-Type: multipart/related; boundary="'+boundary+'"','',
      '--'+boundary,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',
      Buffer.from(cards.join('')).toString('base64').match(/.{1,76}/g).join('\r\n'),...attachments.flatMap(a=>['--'+boundary,a]),'--'+boundary+'--'].join('\r\n');
    return {send:true,token,raw:Buffer.from(mime).toString('base64url')};
  }
  return async function handle(path,req,url,input,send){
    if(path==='/intake'){
      if(!input.owner)fail(401,'로그인 후 신청해 주세요.');
      const photo=input.manualReview&&!input.photo?null:await decodePhoto(input.photo);
      return send(publicState(state().submit(input,input.owner,photo,input.manualReview===true)));
    }
    if(path==='/ai/enqueue'){
      if(!enabled())fail(503,'AI 연결을 준비 중이에요. 사진으로 직접 검수를 요청할 수 있어요.');
      if(!input.owner)fail(401,'로그인 후 신청해 주세요.');
      const row=state().submit(input,input.owner);
      send(publicState(row));tick();return;
    }
    if(path==='/ai/status')return send(publicState(state().get(input.code)));
    if(path==='/ai/admin'&&req.method==='GET')return send(readFileSync(new URL('./review.html',import.meta.url)),'text/html; charset=utf-8');
    if(path==='/ai/list'&&req.method==='GET')return send({csrf,jobs:state().db.prepare('SELECT code,category,name,version,status,reason,source,evidence,product_id,EXISTS(SELECT 1 FROM ai_manual_photo m WHERE m.code=ai_intake.code) AS manualPhoto FROM ai_intake ORDER BY created DESC LIMIT 200').all()});
    if(path==='/ai/asset'&&req.method==='GET'){const a=await asset(url.searchParams.get('code'),url.searchParams.get('type'));return send(a.bytes,a.mime)}
    if(path==='/ai/review'){
      if(req.headers['x-review-token']!==csrf)fail(403,'검수 창을 다시 열어 주세요.');
      if(input.action==='preview-redraw'){
        const row=state().get(input.code);
        if(!row||row.version!==input.version||!['needs_review','pending_review','approved'].includes(row.status))fail(409,'검수 목록을 새로고침해 주세요.');
        if(!enabled())fail(503,'AI 연결을 확인해 주세요.');
        if(redraws.has(row.code))fail(409,'이미 도트를 그리고 있어요.');
        redraws.add(row.code);
        try{
          const photo=input.photo?await decodePhoto(input.photo):(await asset(row.code,'photo')).bytes;
          const result=await (generate||runAI)({...row,referencePhoto:photo.toString('base64'),feedback:String(input.comment||'').slice(0,1000)});
          const art=await spritePng(result.art);
          if(state().get(row.code)?.version!==row.version)fail(409,'다른 검수자가 먼저 변경했어요.');
          return send({art:art.toString('base64'),version:row.version});
        }finally{redraws.delete(row.code)}
      }
      return send(publicState(await state().review(input)));
    }
    if(path==='/ai/digest')return send(await digest());
    if(path==='/ai/digest/ack'){
      if(!input.messageId)fail(400,'Gmail 전송 결과가 필요합니다.');
      const {db}=state();db.exec('BEGIN IMMEDIATE');
      try{const batch=db.prepare('SELECT ids FROM ai_mail_batch WHERE token=?').get(input.token);
        if(!batch)fail(409,'요약 발송 상태를 확인해 주세요.');
        db.prepare('UPDATE ai_review_events SET emailed=? WHERE id IN (SELECT value FROM json_each(?))').run(Date.now(),batch.ids);
        db.prepare('DELETE FROM ai_mail_batch WHERE token=?').run(input.token);db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e}
      return send({status:'sent'});
    }
    fail(404,'경로 없음');
  };
}
