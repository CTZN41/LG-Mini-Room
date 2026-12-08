import {createHash} from 'node:crypto';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';

const compress=promisify(gzip);
const entries=new Map();

// Keys are fixed asset paths or catalog index names. Only public text belongs here.
export async function sendSharedText(req,res,key,source,type,cacheControl,version=''){
  let entry=entries.get(key);
  const unchanged=entry&&entry.version===version&&(source===entry.source||
    Buffer.isBuffer(source)&&source.equals(entry.body));
  if(!unchanged){
    const body=Buffer.isBuffer(source)?source:Buffer.from(JSON.stringify(source));
    const hash=createHash('sha256').update(version).update(body).digest('base64url');
    entry={source,body,version,etag:'W/"'+hash+'"'};entries.set(key,entry);
  }
  res.setHeader('Cache-Control',cacheControl);
  res.setHeader('Vary','Accept-Encoding');
  res.setHeader('ETag',entry.etag);
  const tags=String(req?.headers['if-none-match']||'').split(',').map(s=>s.trim().replace(/^W\//,''));
  if(tags.includes('*')||tags.includes(entry.etag.slice(2)))return res.writeHead(304).end();
  let body=entry.body;
  const encodings=String(req?.headers['accept-encoding']||'').toLowerCase().split(',').map(s=>s.trim().split(/\s*;\s*q=/));
  const accepted=encodings.find(([name])=>name==='gzip')||encodings.find(([name])=>name==='*');
  if(body.length>=1024&&accepted&&Number(accepted[1]??1)>0){
    entry.gzip??=compress(body,{level:5});
    try{body=await entry.gzip;res.setHeader('Content-Encoding','gzip')}catch{delete entry.gzip}
  }
  res.writeHead(200,{'Content-Type':type,'Content-Length':body.length}).end(req?.method==='HEAD'?undefined:body);
}
