import {createHash} from 'node:crypto';

// Measured against the existing approved drawing's pixel grid.
export function reviewedWasherInteraction(receipt,png){
  if(receipt!=='ai:WT5480CW'||!png||
     createHash('sha256').update(png).digest('hex')!=='bfaba871cbdacd6799470877976e553dd53d649ebc6bedbd53114d38a412974d')return null;
  return {washerTopLoad:true,washerLid:{
    hingeLeft:[21,20],hingeRight:[64,27],frontLeft:[7,35],frontRight:[50,42],display:[54,16]
  }};
}

export function validWasherInteraction(result,{pixels,w,h}){
  if(result?.type!=='top')return null;
  const top={washerTopLoad:true};
  const lid=result.lid;
  if(!lid)return top;
  const {hingeLeft:a,hingeRight:b,frontLeft:c,frontRight:d,display}=lid;
  const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&
    p[0]>=0&&p[0]<w&&p[1]>=0&&p[1]<h*.48;
  if(![a,b,c,d,display].every(point))return top;
  const [u,v]=[b[0]-a[0],b[1]-a[1]], [dx,dy]=[c[0]-a[0],c[1]-a[1]];
  if(u<Math.max(8,.24*w)||u>.96*w||Math.abs(v)>.8*u||dy<3||dy>h*.27||
     Math.abs(dx)>.42*w||u*dy-v*dx<.026*w*h||
     Math.abs(b[0]+dx-d[0])>Math.max(4,u*.13)||Math.abs(b[1]+dy-d[1])>Math.max(4,dy*.28))return top;
  const opaque=([x,y])=>pixels[(Math.round(y)*w+Math.round(x))*4+3]>=200;
  if(!opaque(display))return top;
  const panelU=((display[0]-a[0])*dy-(display[1]-a[1])*dx)/(u*dy-v*dx);
  const panelV=(u*(display[1]-a[1])-v*(display[0]-a[0]))/(u*dy-v*dx);
  if(panelU>.06&&panelU<.94&&panelV>.05&&panelV<.95)return top;
  for(const x of [.15,.5,.85])for(const y of [.15,.5,.85]){
    if(!opaque([a[0]+u*x+dx*y,a[1]+v*x+dy*y]))return top;
  }
  return {...top,washerLid:{hingeLeft:a,hingeRight:b,frontLeft:c,frontRight:d,display}};
}
