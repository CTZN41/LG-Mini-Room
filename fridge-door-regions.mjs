import {createHash} from 'node:crypto';

// Coordinates are measured on the exact reviewed PNG. Each entry is
// [leftX, leftTop, leftBottom, rightX, rightTop, rightBottom, hinge].
const reviewed = {
  C052AR:['d8d94176527bd01fc8d2c242028d1dd9dbbde5086bf93043e1841399c9576e3f',[
    [3,22,61,33,37,77,'right'],[3,64,108,33,80,122,'right']
  ]],
  G856GBB021:['1763fdec6993dc24678405404171c48f28b59905d82671c547e0a600027c378f',[
    [3,13,59,22,18,65,'left'],[25,19,66,42,24,71,'right'],
    [3,64,110,22,69,116,'left'],[25,70,117,42,75,122,'right']
  ]],
  Z330MEEF11:['94ab771e5984f788894b9ac05d1096349166ebfe25571922e56208a250d4944f',[
    [3,12,58,31,23,69,'right']
  ]],
  Z386GBB221:['fe4f30a11d9c254f9032f5327379b23fd16b01ec9b55df4106352642c5429618',[
    [3,13,65,29,23,75,'right']
  ]],
  Z386GBB281:['fda9e5d6816425964806f4812a920a9e7801838c97cbc6edbcd71cd6b52c1ae7',[
    [3,15,65,29,26,77,'right']
  ]],
  Z386SLL281:['275bfbc682b0f97919494616f67191eaac598454689d78ce2aef65e8058a9b04',[
    [3,14,61,35,22,69,'right']
  ]],
  Z386SVV281:['03d9f790bc8c9d4d38b2ac7bd6306633c4bfdf19c887029ed60c454de571f65e',[
    [3,14,64,33,22,72,'right']
  ]],
  Z484GAG172S:['351538683d4ab135b5ab65c9c6ed46b3abc477be27e5c28e9d99bfced8933732',[
    [3,13,65,20,18,70,'left'],[23,18,72,42,23,77,'right']
  ]],
};

export function fridgeDoorRegions(receipt,png){
  const model=receipt?.startsWith('ai:')?receipt.slice(3):'';
  if(!png||!Object.hasOwn(reviewed,model))return null;
  const [hash,doors]=reviewed[model];
  return createHash('sha256').update(png).digest('hex')===hash?doors:null;
}


export function validFridgeDoorRegions(doors,{pixels,w,h}){
  if(!Array.isArray(doors)||doors.length<1||doors.length>6)return null;
  for(const door of doors){
    if(!Array.isArray(door)||door.length!==7)return null;
    const [lx,lt,lb,rx,rt,rb,hinge]=door;
    if(!door.slice(0,6).every(Number.isInteger)||lx<0||rx>=w||rx-lx<5||
       Math.min(lt,rt)<0||Math.max(lb,rb)>=h||Math.min(lb-lt,rb-rt)<8||
       Math.abs((lb-lt)-(rb-rt))>Math.max(3,(lb-lt)*.16)||!['left','right'].includes(hinge))return null;
    let opaque=0;
    for(const u of [.08,.28,.5,.72,.92])for(const v of [.06,.28,.5,.72,.94]){
      const x=Math.round(lx+(rx-lx)*u),top=lt+(rt-lt)*u, bottom=lb+(rb-lb)*u;
      const y=Math.round(top+(bottom-top)*v);
      if(pixels[(y*w+x)*4+3]>=200)opaque++;
    }
    if(opaque<24)return null;
  }
  // Different hinges can share an edge, but the door interiors cannot overlap.
  for(const [i,a] of doors.entries())for(const b of doors.slice(i+1)){
    const start=Math.max(a[0],b[0]),end=Math.min(a[3],b[3]);
    if(end-start<2)continue;
    for(const x of [start,(start+end)/2,end]){
      const at=(d,left,right)=>d[left]+(d[right]-d[left])*(x-d[0])/(d[3]-d[0]);
      if(Math.min(at(a,2,5),at(b,2,5))-Math.max(at(a,1,4),at(b,1,4))>=3)return null;
    }
  }
  return doors;
}
