import {randomUUID} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import sharp from 'sharp';
import {readCatalogPhoto} from '../catalog-photo.mjs';
import {catalogBodies} from '../catalog-bodies.mjs';
import {fridgeDoorRegions} from '../fridge-door-regions.mjs';
import {scanModel,canLinkSale} from '../catalog.mjs';
import {openIntake, officialSourceFor, configured,runAI,spritePng} from './catalog.mjs';
import {reviewedWasherInteraction} from '../washer-interaction.mjs';
import {fail,decodePhoto,categories,autoCategory} from '../catalog-submissions.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const photoFailures=new Set(['category_uncertain','insufficient_candidates','no_single_product','detector_rejected','detector_unavailable','photo_worker_failed']);
const reviewScripts=new Set(['dot-assets.js','purifier-profiles.js','catalog-art.js','product-catalog.js',
  'dot-scene.js','appliance-controls.mjs','sprite-screen.mjs','review-sprite.mjs','review-regions.mjs']);
const holdReasons={
  possible_duplicate:'기존 제품과 비슷해요. 같은 제품인지 확인한 뒤 도트를 만들어요.',
  unverified_set:'세트 구성품을 확인하지 못했어요. 공식 상품 주소를 확인해 주세요.',
  insufficient_candidates:'자동검증에 사용할 단품 사진을 확보하지 못했어요.',
  no_single_product:'Luna가 단품 사진을 확정하지 못했어요.',
  category_uncertain:'제품군을 확인해 주세요.',
  detector_rejected:'단품 사진인지 확인이 필요해요.',
  detector_unavailable:'YOLO 검증을 완료하지 못했어요.',
  photo_worker_failed:'제품 사진 확인 중 오류가 발생했어요.',
  generation_failed:'도트 생성을 완료하지 못했어요.',
};
const candidateLabels={selected:'Luna가 처음 선택한 사진',found:'Luna 검색 후 확보한 첫 후보 사진',representative:'공식 페이지 대표 사진'};
function sourceLink(raw,label){
  try{
    const url=new URL(raw);
    if(url.protocol==='https:'&&['lg.com','lge.com','lge.co.kr'].some(host=>url.hostname===host||url.hostname.endsWith('.'+host)))
      return '<a href="'+esc(url.href)+'">'+esc(label)+'</a>';
  }catch{}
  return '';
}
function publicState(row){
  if(!row)return {status:'unknown'};
  const result={code:row.code,status:row.status,version:row.version};
  if(row.status==='components'&&JSON.parse(row.evidence||'{}').duplicates)return {...result,status:'approved'};
  if(row.reason==='possible_duplicate')return {...result,reviewStep:'duplicate'};
  if(row.status==='needs_review' && row.reason)result.reviewStep=photoFailures.has(row.reason)?'photo':'generation';
  if(result.reviewStep==='photo'){
    if(row.reason==='insufficient_candidates')result.photoIssue='no_candidates';
    else if(['detector_unavailable','photo_worker_failed'].includes(row.reason))result.photoIssue='verification_unavailable';
    else result.photoIssue='not_suitable';
  }
  return result;
}
export function aiService({csrf,base,enabled=configured,generate,analyze=runAI,reviewAccess}){
  let store,busy=false;
  const redraws=new Set();
  const state=()=>store??=openIntake(undefined,{analyze});
  async function work(){
    if(busy||!enabled())return;
    busy=true;
    try{while(await state().processNext(generate)){ /* one model at a time */ }}finally{busy=false}
  }
  const tick=()=>work().catch(e=>console.warn('AI queue:',e.name));
  tick();setInterval(tick,30000).unref();
  async function asset(code,type){
    if(type==='candidate'){
      const candidate=state().db.prepare('SELECT photo FROM ai_review_candidate WHERE code=?').get(code);
      if(!candidate)fail(404,'후보 사진이 없습니다.');
      return {bytes:Buffer.from(candidate.photo),mime:'image/jpeg'};
    }
    if(!['art','photo'].includes(type))fail(404,'이미지가 없습니다.');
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
  function interactionGeometry(code){
    const {db}=state(),job=state().get(code);
    if(!job)fail(404,'제품을 찾을 수 없어요.');
    if(!job.product_id)return {};
    const row=db.prepare(`SELECT p.appearance,front.meta,front.receipt,frontImage.png frontPng,rearImage.png rearPng
      FROM products p LEFT JOIN catalog_sprite_views front ON front.product_id=p.product_id AND front.view='front'
      LEFT JOIN catalog_sprite_images frontImage ON frontImage.asset=front.asset
      LEFT JOIN catalog_sprite_views rear ON rear.product_id=p.product_id AND rear.view='rear'
      LEFT JOIN catalog_sprite_images rearImage ON rearImage.asset=rear.asset WHERE p.product_id=?`).get(job.product_id);
    const meta=JSON.parse(row?.meta||'{}');
    const doors=fridgeDoorRegions(row?.receipt,row?.frontPng);
    if(doors&&!meta.manualInteraction)meta.fridgeDoors=doors;
    const washer=reviewedWasherInteraction(row?.receipt,row?.frontPng);
    if(washer&&!meta.manualInteraction)meta.washerInteraction=washer;
    return {
      appearance:row?.appearance,
      meta,
      rearPng:row?.rearPng?Buffer.from(row.rearPng).toString('base64'):null,
      body:catalogBodies(db).find(([category,model])=>category===job.category&&model===job.code),
    };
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
      rows=db.prepare(`SELECT e.id,e.decision,e.comment,j.code,j.name,j.product_id,j.reason,j.evidence,j.requester,
        EXISTS(SELECT 1 FROM ai_manual_photo m WHERE m.code=j.code) AS manualPhoto,
        (SELECT photo FROM ai_review_candidate c WHERE c.code=j.code) AS candidatePhoto
        FROM ai_intake j JOIN ai_review_events e USING(code)
        WHERE j.status IN ('pending_review','needs_review') AND e.decision=j.status AND e.emailed IS NULL
          AND (j.requester='lg-catalog-refresh' OR (
            j.status='needs_review' AND j.requester<>'' AND j.requester NOT GLOB '*[^0-9]*'
            AND j.reason IN ('possible_duplicate',${[...photoFailures].map(()=>'?').join(',')})))
          AND e.id=(SELECT MAX(recent.id) FROM ai_review_events recent WHERE recent.code=j.code AND recent.decision=j.status)
        ORDER BY e.id LIMIT 100`).all(...photoFailures);
      if(!rows.length){db.exec('COMMIT');return {send:false}}
      token=randomUUID();
      db.prepare('INSERT INTO ai_mail_batch VALUES(?,?,?)').run(token,JSON.stringify(rows.map(r=>r.id)),Date.now());
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    const boundary='miniroom_'+token,attachments=[];
    const cards=[];
    for(const row of rows){
      let images='';
      const hold=!row.product_id&&row.evidence?JSON.parse(row.evidence).hold:null;
      const candidate=hold?.candidate;
      const candidateLabel=candidateLabels[candidate?.kind]||'검증 보류 후보 사진';
      if(row.candidatePhoto){
        const id='candidate'+row.id;
        const bytes=await sharp(Buffer.from(row.candidatePhoto)).resize({width:480,height:480,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();
        attachments.push('Content-Type: image/jpeg\r\nContent-ID: <'+id+'>\r\nContent-Disposition: inline; filename="'+id+'.jpg"\r\nContent-Transfer-Encoding: base64\r\n\r\n'+bytes.toString('base64').match(/.{1,76}/g).join('\r\n'));
        images+='<p>'+esc(candidateLabel)+' · 검수용</p><img alt="'+esc(candidateLabel)+'" src="cid:'+id+'" style="max-width:100%;height:auto">';
      }
      for(const type of row.product_id?['photo','art']:row.manualPhoto?['photo']:[]){
        const file=await asset(row.code,type),id=type+row.id;
        const bytes=await sharp(file.bytes).resize({width:144,height:144,fit:'inside',withoutEnlargement:true}).png().toBuffer();
        attachments.push('Content-Type: image/png\r\nContent-ID: <'+id+'>\r\nContent-Disposition: inline\r\nContent-Transfer-Encoding: base64\r\n\r\n'+bytes.toString('base64').match(/.{1,76}/g).join('\r\n'));
        images+='<img alt="'+(type==='art'?'도트':row.product_id?'제품 사진':'사용자 첨부 사진')+'" src="cid:'+id+'"> ';
      }
      const first=sourceLink(hold?.firstPage?.page,hold?.firstPage?.title||'Luna가 처음 확인한 페이지');
      const source=sourceLink(candidate?.page,'후보 상품 페이지');
      const original=sourceLink(candidate?.downloadedImage||candidate?.image,'원본 사진');
      const notes=!row.product_id?[
        hold?.rechecked&&'기존 보류 건을 다시 검색한 결과예요.',
        holdReasons[row.reason],
        candidate?.name&&('후보 제품 · '+candidate.name),
        hold&&!row.candidatePhoto&&!row.manualPhoto&&'첨부할 본체 사진을 확보하지 못했어요.',
      ].filter(Boolean).map(line=>'<p>'+esc(line)+'</p>').join(''):'';
      const links=[first,source,original].filter(Boolean).join(' · ');
      const href=reviewAccess?reviewAccess.link(row.code,{queue:true}):reviewUrl+'?code='+encodeURIComponent(row.code);
      const label=row.requester==='lg-catalog-refresh'?'공식 신제품':'카메라 · 자동 검증 보류';
      cards.push('<h3>'+esc(row.name)+' · '+esc(row.code)+'</h3>'+images+notes+(links?'<p>'+links+'</p>':'')+
        '<p>'+label+' · <a href="'+esc(href)+'">검수 열기</a></p>');
    }
    const mime=['To: '+email,'Subject: =?UTF-8?B?'+Buffer.from('미니룸 제품 검수 '+rows.length+'건').toString('base64')+'?=',
      'MIME-Version: 1.0','Content-Type: multipart/related; boundary="'+boundary+'"','',
      '--'+boundary,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',
      Buffer.from(cards.join('')).toString('base64').match(/.{1,76}/g).join('\r\n'),...attachments.flatMap(a=>['--'+boundary,a]),'--'+boundary+'--'].join('\r\n');
    return {send:true,token,raw:Buffer.from(mime).toString('base64url')};
  }
  async function readSale(code,source){
    const officialSource=officialSourceFor({officialSource:source},'lg-catalog-refresh',code);
    if(!officialSource)fail(400,'LG 공식 제품 주소를 입력해 주세요.');
    const out=await (generate||runAI)({code,view:'review-set',officialSource});
    if(!out.sale||out.sale.code!==code)fail(422,'공식 구성품에서 단품 모델을 확인하지 못했어요.');
    return out.sale;
  }
  return async function handle(path,req,url,input,send,scope){
    if(path==='/ai/catalog-resolve'){
      const code=String(input.code||'').toUpperCase();
      if(!/^[A-Z0-9-]{3,40}$/.test(code))fail(400,'모델명을 확인해 주세요.');
      const match=scanModel(code);
      if(!input.officialSource||match.saleCode||!canLinkSale(match))return send(match);
      try{
        const sale=await readSale(code,input.officialSource);
        return send(state().resolveSale(sale,{preview:input.preview!==false}));
      }catch(error){
        if(error.status===400)throw error;
        return send({status:'review_required',reasons:['unverified_set']});
      }
    }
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
    if(path==='/ai/admin'&&req.method==='GET'){
      const script=url.searchParams.get('script');
      if(script!==null){
        if(!reviewScripts.has(script))fail(404,'미리보기 파일을 찾을 수 없어요.');
        return send(readFileSync(new URL('../public/'+script,import.meta.url)),'text/javascript; charset=utf-8');
      }
      return send(readFileSync(new URL('./review.html',import.meta.url)),'text/html; charset=utf-8');
    }
    if(path==='/ai/list'&&req.method==='GET'){
      const query=`SELECT code,category,name,version,status,reason,source,evidence,product_id,
        EXISTS(SELECT 1 FROM ai_manual_photo m WHERE m.code=ai_intake.code) AS manualPhoto,
        EXISTS(SELECT 1 FROM ai_review_candidate c WHERE c.code=ai_intake.code) AS candidatePhoto FROM ai_intake
        WHERE status IN ('pending_review','needs_review')`;
      const db=state().db;
      const jobs=scope&&scope!=='*'?db.prepare(query+' AND code=?').all(scope):db.prepare(query+' ORDER BY created DESC, code').all();
      return send({csrf,categories,jobs:jobs.map(job=>({...job,photoHold:photoFailures.has(job.reason),reasonText:holdReasons[job.reason]||null}))});
    }
    if(path==='/ai/asset'&&req.method==='GET'){
      const {searchParams:q}=url,code=q.get('code'),type=q.get('type');
      if(type==='existing'){
        const job=state().get(code),db=state().db,id=Number(q.get('target'));
        if(job?.reason!=='possible_duplicate'||!JSON.parse(job.evidence).duplicates.some(m=>m.id===id))
          fail(404,'비교할 제품을 확인해 주세요.');
        const image=db.prepare('SELECT i.image_id,i.sha256,i.mime_type FROM products p JOIN images i USING(image_id) WHERE product_id=?').get(id);
        if(!image)fail(404,'제품 사진이 없습니다.');
        const blob=db.prepare('PRAGMA table_info(images)').all().some(c=>c.name==='data');
        const bound=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_photo_store'").get();
        const photo=await readCatalogPhoto(db,image,blob,bound?db.prepare('SELECT bucket FROM catalog_photo_store').get()?.bucket:null);
        return send(Buffer.from(photo.bytes),image.mime_type);
      }
      if(type==='interaction')return send(interactionGeometry(code));
      const a=await asset(code,type);return send(a.bytes,a.mime);
    }
    if(path==='/ai/review'){
      if(req.headers['x-review-token']!==csrf)fail(403,'검수 창을 다시 열어 주세요.');
      if(state().get(input.code)?.reason==='possible_duplicate'&&
        !['link-existing','keep-separate','reject','preview-set','apply-set'].includes(input.action))
        fail(409,'먼저 중복 여부를 확인해 주세요.');
      if(['preview-set','apply-set'].includes(input.action)){
        const row=state().get(input.code);
        if(!row||row.version!==input.version||row.product_id||row.status!=='needs_review')
          fail(409,'검수 목록을 새로고침해 주세요.');
        // A camera request may contain the indoor label instead of the LG sales code.
        let url;
        try{url=new URL(input.officialSource)}catch{fail(400,'LG 공식 상품 주소를 입력해 주세요.')}
        const listed=url.pathname.split('/').at(-1).toUpperCase();
        const saleCode=listed===row.code?row.code:listed.replace(/-AKOR$/,'');
        // Search citations often add tracking parameters. Only fetch the canonical LG path.
        url.search='';url.hash='';
        const sale=await readSale(saleCode,url.href);
        const preview=input.action==='preview-set';
        if(!preview&&JSON.stringify(sale)!==input.confirmed)fail(409,'구성품이 변경됐어요. 다시 확인해 주세요.');
        const result=state().resolveSale(sale,{row,preview});
        if(!preview)tick();
        return send({sale,result});
      }
      if(['preview-redraw','preview-candidate','candidate-photo','prepare-art'].includes(input.action)){
        const row=state().get(input.code);
        const candidate=input.action==='preview-candidate';
        if(!row||row.version!==input.version||!['needs_review','pending_review','approved'].includes(row.status))fail(409,'검수 목록을 새로고침해 주세요.');
        if(row.category===autoCategory&&input.action!=='candidate-photo')fail(409,'제품군을 먼저 확인해 주세요.');
        if(input.action==='prepare-art')return send({art:(await spritePng(input.art)).toString('base64')});
        if(input.action==='candidate-photo'){
          // Trust only the candidate list attached to this revision, never a URL from the browser.
          const options=JSON.parse(row.evidence||'{}').candidates;
          const choice=Number.isInteger(input.index)&&options?.[input.index];
          const candidateUrl=choice?.downloadedImage||choice?.image;
          if(!candidateUrl)fail(400,'목록에 있는 사진을 골라 주세요.');
          try{
            const result=await (generate||runAI)({code:row.code,view:'review-photo',candidateUrl});
            if(state().get(row.code)?.version!==row.version)fail(409,'검수 목록을 새로고침해 주세요.');
            return send({photo:result.photo});
          }catch(error){
            if(error.status)throw error;
            fail(502,'후보 사진을 가져오지 못했어요. 원본 사진을 직접 첨부해 주세요.');
          }
        }
        if(candidate&&(row.status!=='needs_review'||row.product_id||input.photo))
          fail(400,'현재 보류 중인 후보 사진을 선택해 주세요.');
        if(redraws.has(row.code))fail(409,'이미 도트를 그리고 있어요.');
        redraws.add(row.code);
        try{
          const reference=input.photo?await decodePhoto(input.photo):(await asset(row.code,candidate?'candidate':'photo')).bytes;
          if(input.photo&&state().compareUpload(row,reference))return send({duplicate:true});
          if(!enabled())fail(503,'AI 연결을 확인해 주세요.');
          const projection=input.projection??'photo';
          if(!['photo','front','room'].includes(projection))fail(400,'도트 구도를 확인해 주세요.');
          const result=await (generate||runAI)({...row,projection,referencePhoto:reference.toString('base64'),
            feedback:String(input.comment||'').slice(0,1000)});
          const art=await spritePng(result.art);
          const fridgeDoors=await state().checkFridgeArt(row,art,reference);
          const washerInteraction=await state().checkWasherArt(row,art,reference);
          if(state().get(row.code)?.version!==row.version)fail(409,'다른 검수자가 먼저 변경했어요.');
          return send({art:art.toString('base64'),photo:reference.toString('base64'),projection,version:row.version,fridgeDoors,washerInteraction});
        }finally{redraws.delete(row.code)}
      }
      const result=await state().review(input);
      if(input.action==='keep-separate' && result.status==='queued')tick();
      return send(input.action==='preview-interaction'?result:publicState(result));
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
