import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {aiService} from './service.mjs';
import {createReviewAccess} from './review-access.mjs';

const port = Number(process.env.MINIROOM_REVIEW_PORT || 5682);
const base = 'http://127.0.0.1:' + port;
const reviewAccess=createReviewAccess(process.env.MINIROOM_ADMIN_URL,process.env.MINIROOM_REVIEW_LINK_KEY);
const ai = aiService({csrf:randomUUID(),base,reviewAccess});
const pages = new Set(['/ai/admin','/ai/asset','/ai/list']);
const actions = new Set(['/intake','/ai/catalog-resolve','/ai/enqueue','/ai/status','/ai/review','/ai/digest','/ai/digest/ack']);
const publicRoutes=new Set([...pages,'/ai/review']);

http.createServer(async (req,res) => {
  function send(value,type='application/json; charset=utf-8',status=200) {
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});
    res.end(type.startsWith('application/json') ? JSON.stringify(value) : value);
  }
  try {
    const proxied=req.headers['x-miniroom-review-proxy']==='1';
    const origin=proxied?reviewAccess?.origin:base;
    if(!origin||req.headers.host !== '127.0.0.1:'+port || (req.headers.origin && req.headers.origin !== origin)) {
      return send({error:'검수 서비스 접속 주소를 확인해 주세요.'},undefined,403);
    }
    const url = new URL(req.url,base);
    let scope;
    if(proxied){
      if(!publicRoutes.has(url.pathname))return send({error:'검수 경로를 확인해 주세요.'},undefined,404);
      if(url.pathname!=='/ai/admin'){
        scope=reviewAccess.scope(req.headers.authorization);
        if(!scope)return send({error:'Gmail의 검수 링크를 다시 열어 주세요. 링크는 7일 동안 사용할 수 있어요.'},undefined,401);
      }
      if(scope!=='*'&&url.pathname==='/ai/asset'&&url.searchParams.get('code')!==scope)
        return send({error:'이 제품의 검수 링크를 열어 주세요.'},undefined,403);
    }
    let input;
    if(req.method==='POST' && actions.has(url.pathname)) {
      if(!req.headers['content-type']?.startsWith('application/json')) return send({error:'JSON 요청이 필요합니다.'},undefined,415);
      const chunks=[];
      let size=0;
      for await(const part of req) {
        size+=part.length;
        if(size>18_000_000)return send({error:'파일이 너무 큽니다.'},undefined,413);
        chunks.push(part);
      }
      try{input=JSON.parse(Buffer.concat(chunks))}catch{return send({error:'JSON 형식을 확인해 주세요.'},undefined,400)}
      if(!input || typeof input!=='object')return send({error:'입력값을 확인해 주세요.'},undefined,400);
    } else if(req.method!=='GET' || !pages.has(url.pathname)) {
      return send({error:'검수 경로를 확인해 주세요.'},undefined,404);
    }
    if(proxied&&scope!=='*'&&url.pathname==='/ai/review'&&input?.code!==scope)
      return send({error:'이 제품의 검수 링크를 열어 주세요.'},undefined,403);
    await ai(url.pathname,req,url,input,send,scope);
  } catch(error) {
    send({error:error.status?error.message:'검수 요청을 처리하지 못했어요.'},undefined,error.status||500);
  }
}).listen(port,'127.0.0.1');
