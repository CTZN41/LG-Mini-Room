import {createHmac,timingSafeEqual} from 'node:crypto';

const leaseMs=7*24*60*60*1000;
const modelCode=/^[A-Z0-9][A-Z0-9.-]{2,79}$/;

export function createReviewAccess(adminUrl,key,now=Date.now){
  if(!adminUrl||!key)return null;
  const page=new URL(adminUrl);
  if(page.protocol!=='https:'||page.pathname!=='/ai/admin'||key.length<32)
    throw Error('Invalid public review configuration');

  const sign=payload=>createHmac('sha256',key).update(payload).digest();
  return {
    origin:page.origin,
    link(code,{queue=false}={}){
      const payload=Buffer.from(JSON.stringify([queue?'*':code,now()+leaseMs])).toString('base64url');
      const url=new URL(page);
      if(code)url.searchParams.set('code',code);
      url.hash=new URLSearchParams({review:payload+'.'+sign(payload).toString('base64url')}).toString();
      return url.href;
    },
    scope(authorization){
      const token=/^Bearer ([A-Za-z0-9_-]{10,180})\.([A-Za-z0-9_-]{43})$/.exec(authorization||'');
      if(!token)return null;
      const [,payload,encoded]=token;
      const signature=Buffer.from(encoded,'base64url');
      if(!timingSafeEqual(signature,sign(payload)))return null;
      try{
        const [code,expires]=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
        return typeof code==='string'&&(code==='*'||modelCode.test(code))&&Number.isSafeInteger(expires)&&expires>now()?code:null;
      }catch{return null}
    },
  };
}
