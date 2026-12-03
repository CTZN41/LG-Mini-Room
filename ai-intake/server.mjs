import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {aiService} from './service.mjs';

const port = Number(process.env.MINIROOM_REVIEW_PORT || 5682);
const base = 'http://127.0.0.1:' + port;
const ai = aiService({csrf:randomUUID(), base});
const pages = new Set(['/ai/admin','/ai/asset','/ai/list']);
const actions = new Set(['/intake','/ai/enqueue','/ai/status','/ai/review','/ai/digest','/ai/digest/ack']);

http.createServer(async (req,res) => {
  function send(value,type='application/json; charset=utf-8',status=200) {
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'});
    res.end(type.startsWith('application/json') ? JSON.stringify(value) : value);
  }
  try {
    if(req.headers.host !== '127.0.0.1:'+port || (req.headers.origin && req.headers.origin !== base)) {
      return send({error:'검수 서비스 접속 주소를 확인해 주세요.'},undefined,403);
    }
    const url = new URL(req.url,base);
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
    await ai(url.pathname,req,url,input,send);
  } catch(error) {
    send({error:error.status?error.message:'검수 요청을 처리하지 못했어요.'},undefined,error.status||500);
  }
}).listen(port,'127.0.0.1');
