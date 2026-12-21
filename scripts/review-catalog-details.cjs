// Refresh reviewed details without rebuilding unrelated or administrator-supplied art.
// Usage: node scripts/review-catalog-details.cjs SOURCE.pack.gz DEST.pack.gz [AS101DSS0-rear.png]
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const sharp=require('sharp');

// Coordinates are native sprite pixels, including the transparent placement margins.
function pixels(w,h,source){
  const data=source||Buffer.alloc(w*h*4);
  function dot(x,y,color){
    if(x<0||x>=w||y<0||y>=h)throw Error('Sprite bounds: '+[x,y]);
    data.writeUInt32BE(color*256+255,4*(x+w*y));
  }
  function rect(x,y,width,height,color){
    for(let j=0;j<height;j++)for(let i=0;i<width;i++)dot(x+i,y+j,color);
  }
  function oval(x,y,rx,ry,color){
    for(let j=-ry;j<=ry;j++){
      const n=Math.floor((rx+.25)*Math.sqrt(1-(j/(ry+.25))**2));
      rect(x-n,y+j,2*n+1,1,color);
    }
  }
  return {data,w,h,dot,rect,oval,png:()=>sharp(data,{raw:{width:w,height:h,channels:4}}).png({compressionLevel:9}).toBuffer()};
}
const ink=0x282534,ivory=0xfffdf6;
function shade(color,d){
  return [16,8,0].reduce((r,b)=>r+(Math.min(255,Math.max(0,((color>>b)&255)+d))<<b),0);
}
function column({dot,oval,w},top,end,r,color){
  const x=w>>1;
  oval(x,end,r,3,ink);
  oval(x,end-1,r-1,3,shade(color,-44));
  for(let y=top;y<=end;y++)for(let j=-r;j<=r;j++){
    const t=j/r;
    dot(x+j,y,Math.abs(j)===r?ink:shade(color,Math.round(18-53*t*t-21*t)+(j===-r+3?22:0)));
  }
  oval(x,top,r,3,ink);
  oval(x,top,r-1,2,shade(color,14));
}
function table(p,code){
  const {oval,rect,w,h,dot}=p,x=w>>1,r=x-4;
  const colors=code.includes('PRH')?[0xd67872,0xb34e51]:
    code.includes('PCB')?[0xc2ab92,0x967962]:code.includes('PWH')?[0xf5d270,0xf0eee9]:
    code.includes('PYH')?[code.includes('YHR')?0xcd5c4d:0xf1e8d6,0xe5be69]:[0xefe5d0,0xe7e4dd];
  const b=r-3;
  column(p,16,h-7,b,colors[1]);
  for(let i=2-b;i<b-1;i+=2)rect(x+i,23,1,h-34,shade(colors[1],-27));
  rect(x-2,37,5,2,ink);
  dot(x,37,0x898484);
  column(p,10,14,b-2,0x635958);
  oval(x,10,r,6,ink);
  oval(x,9,r-1,6,shade(colors[0],-35));
  oval(x,8,r-1,5,colors[0]);
  oval(x,7,r-3,3,shade(colors[0],15));
  rect(x+2,10,3,1,shade(colors[0],-60));
}
function tower(p,code){
  const {oval,rect,w,h,dot}=p,x=w>>1,r=x-4,big=h>90;
  const color=({AS201NGFA:0x777c72,AS351NNFA:0x747279,AS101DSS0:0xc5c1bc})[code]||
    (code.includes('DGP')?0xb69c8d:code.includes('DRP')?0xcf9c9b:code.includes('DWF')?0xefede8:0xb2b1b4);
  const top=big?35:19,mid=Math.floor((top+h-7)/2),base=h-7;
  for(const [a,b] of h>=80?[[mid+3,base],[top,mid-2]]:[[top,base]]){
    oval(x,b+1,r-1,3,ink);
    column(p,a,b-1,r,color);
    for(let y=a+6;y<b-4;y+=2)for(let i=2-r;i<r-1;i+=2)
      dot(x+i,y,shade(color,-36));
    rect(x-2,b-4,5,2,shade(color,-64));
    rect(x-1,b-4,3,1,shade(color,8));
    oval(x,a,r,3,ink);
    oval(x,a,r-1,2,0x53505a);
  }
  const y=big?19:12,rad=Math.min(r,big?14:9);
  oval(x,y,rad,rad,ink);
  oval(x,y-1,rad-1,rad-1,shade(color,42));
  oval(x,y,rad-2,rad-2,0x494954);
  oval(x,y,rad-4,rad-4,0x73727a);
  for(let i=3-rad;i<=rad-3;i+=2){
    const a=Math.floor(Math.sqrt((rad-3)**2-i*i));
    rect(x+i,y-a,1,2*a+1,0x33313d);
  }
  oval(x,y,Math.floor(rad*.36),Math.floor(rad*.36),ink);
  oval(x,y-1,Math.floor(rad*.26),Math.floor(rad*.26),shade(color,-10));
}
function robot({w,h,oval,rect,dot},code){
  const small=code==='R560BL',x=w>>1,r=x-4,y=small?11:15,ry=small?7:11;
  const color=({M970P:0xdbb2ad,M970S:0xb7b6b9,M970V:0x8d4052})[code]||0x514e58;
  for(let j=h-5-ry;j>=y;j--)oval(x,j,r,ry,ink);
  oval(x,h-6-ry,r-1,ry,0x514e5b);
  oval(x,y+2,r,ry,ink);
  oval(x,y,r,ry,ink);
  oval(x,y,r-1,ry-1,shade(color,-45));
  oval(x,y-1,r-2,ry-2,color);
  oval(x,y-2,r-4,ry-4,shade(color,13));
  oval(x,y-2,small?4:7,small?3:5,ink);
  oval(x,y-3,small?3:6,small?2:4,0x53515f);
  rect(x-2,y-4,4,1,0xaaa9b6);
  dot(x,y-1,0x79ced8);
  rect(x-4,h-10,9,4,ink);
  rect(x-2,h-9,5,1,0x999499);
  for(const i of [-7,7])rect(x+i,h-10,1,2,0xc2a778);
}
function stand({w,h,data,dot,oval,rect},code){
  const x=w===43?22:24,b=w===43?21:24,y=h-12;
  for(let j=b+2;j<h;j++)for(let i=0;i<w;i++)
    if(j>b+1+Math.floor((i-9)/2))data.writeUInt32BE(0,4*(j*w+i));
  const white=code==='27MN430HW';
  if(white){
    oval(x,y,12,4,ink);oval(x,y-1,11,3,0xd1ccd1);oval(x,y-2,9,2,ivory);
  }else{
    for(let i=-15;i<=15;i++){
      const j=y+Math.round(i*.36+i*i*.018)-2;
      rect(x+i,j,1,3,ink);
      if(Math.abs(i)<15)dot(x+i,j+1,0xd7d7dc);
    }
  }
  const a=b+6;
  rect(x-2,a,5,y-a,ink);rect(x-1,a,3,y-a-1,0x9c98a4);rect(x-1,a,white?2:1,y-a-1,ivory);
}
function roof({dot}){
  for(let i=0;i<15;i++)for(let j=0;j<9;j++){
    const x=15+i-j,y=5+Math.floor((i+j)/2);
    dot(x,y,i===0||i===14||j===0||j===8?0x77727a:j%3===1?0x9b9ca5:ink);
  }
}
function laundry({w,h,data,dot},code){
  const line=(x,y,n,color)=>{for(let i=0;i<n;i++)dot(x+i,y+(i>>1),color)};
  if(code.startsWith('WA')){
    for(let x=4;x<=44;x++)for(let y=54;y<h;y++){
      const k=y-(66-Math.ceil(Math.abs(x-27)/2)),a=(y*w+x)*4;
      if(k<0||!data[a+3]||data[a]<48)continue;
      dot(x,y,k===0?ink:shade(x<27?0xe0d2bf:0xb2a599,Math.min(15,Math.floor((data[a+1]-130)*.65))));
    }
    for(let i=0;i<4;i++)line(8,62+i*2,9,0x857a74);
  }else if(code==='T15DU'){
    for(let j=0;j<4;j++)line(22,5+j,19,j===0?0x807b86:ink);
    line(27,9,6,0xaadae2);line(35,13,3,ivory);
  }else if(code==='FX24GSG'){
    for(let j=0;j<5;j++)line(5,15+j,21,ink);
    line(7,18,3,ivory);line(18,23,5,0x7bc8d6);
    line(13,20,3,0xa8a6a6);line(13,21,3,0x5c6065);
  }else{
    const y=code==='FH25ES'?52:64;
    line(4,y,22,0x5d5762);line(4,y+1,22,0xe6dfd9);
    if(code==='F21VDAPX')line(11,y+6,9,ink);
  }
}

const targets={
  "무선청소기": [
    "A720WC",
    "A527HC",
    "A720HC",
    "A720TC",
    "A727WC",
    "A520HC",
    "A520WC",
    "A527WC",
    "A730WC",
    "AS720WA",
    "AS520HA",
    "AS527HA",
    "AS527WA",
    "AS520WA",
    "AS9000YR",
    "A916BM",
    "AS920CWD",
    "AS927CWD",
    "AS9000HR",
    "AS9000WR",
    "A912PM",
    "AS9202WD",
    "AS9272WD",
    "AS9201IB",
    "AS9200BA",
    "AS9271IB",
    "AS9201WC",
    "A9370IK",
    "A9370VK",
    "A9470SHK",
    "A9370SK",
    "A9570SK",
    "A9570VK",
    "A978VA",
    "A938RA",
    "A9MASTER2X",
    "A9100S",
    "A9200I",
    "A9300IK",
    "A9300SK",
    "A9400SK",
    "A9470IK",
    "A9500IK",
    "A9500SK",
    "A9570IK",
    "A9570PK",
    "A9571IGKT",
    "A9700BPK",
    "A9700IK",
    "A9700SK",
    "A9700VK",
    "A9400IK",
    "A9470IHK"
  ],
  "세탁기": [
    "WA2323EGZNR",
    "WA2323EGZN",
    "FH25ES",
    "F21VDAPX",
    "FX24GSG",
    "T15DU"
  ],
  "에어컨": [
    "PQ08FDBAN",
    "PQ08FDWAN",
    "PQ08FDWBN"
  ],
  "모니터": [
    "27MN430HW",
    "27UP650K",
    "27UP850K",
    "32UN550",
    "32UP830K"
  ],
  "공기청정기": [
    "AS101DSS0",
    "AS062PRHAT",
    "AS064PCBAR",
    "AS201NGFA",
    "AS351NNFA",
    "AS062PWHYR",
    "AS062PYHRR",
    "AS062PYHRT",
    "AS062PYHWR",
    "AS062PYHWT",
    "AS063PWGCT",
    "AS190DGPA",
    "AS191DNPR",
    "AS191DRPA",
    "AS300DGPA",
    "AS301DNPR",
    "AS301DRPA",
    "AS301DWFR"
  ],
  "가습기": [
    "HW300DBL"
  ],
  "냉장고": [
    "Z330MPSF21",
    "Z330MQQF21",
    "Z339MHHF21",
    "Z339MRRF21",
    "B147S",
    "B471W32",
    "B501S52",
    "B501W32",
    "B600S51",
    "D605MPS52",
    "M300S",
    "Z330MPSF11",
    "Z339MEEF11",
    "Z339MPSF11",
    "Z339MPSF21"
  ],
  "로봇청소기": [
    "M970P",
    "M970S",
    "M970V",
    "R560BL"
  ]
};
async function update(pack){
  const byCode=new Map(pack.entries.map(([cat,code,views])=>[cat+'|'+code,views]));
  for(const [cat,codes] of Object.entries(targets))for(const code of codes){
    // Reviewed assets are installed separately in the catalog snapshot.
    if(['AS101DSS0','A9MASTER2X'].includes(code))continue;
    const views=byCode.get(cat+'|'+code);
    for(const v of ['front','rear']){
      const rear=v==='rear';
      const [original,old]=pack.frames[views[v]],meta=structuredClone(old);
      let hash=original;
      const {w,h}=meta;
      async function draw(fn,blank=false){
        const source=blank?null:await sharp(Buffer.from(pack.images[original],'base64')).ensureAlpha().raw().toBuffer();
        if(source&&source.length!==w*h*4)throw Error(code+' dimensions');
        const p=pixels(w,h,source);
        fn(p,code);
        const png=await p.png();
        hash=createHash('sha256').update(png).digest('hex');
        pack.images[hash]=png.toString('base64');
      }
      if(cat==='무선청소기'){
        meta.motorMarks=true;
        if(code==='A9300IK'&&!rear)await draw(({rect})=>{
          rect(13,29,1,31,ink);rect(12,29,1,31,0xcec9cd);
          rect(17,34,2,23,0x585364);rect(18,34,1,23,0x827d8a);
        });
      }else if(cat==='냉장고'&&!rear)meta.wideSwing=true;
      else if(cat==='모니터')await draw(stand);
      else if(cat==='에어컨'){
        meta.outlet=[18,10];meta.upperVent=true;
        await draw(roof);
      }else if(cat==='세탁기'&&rear===code.startsWith('WA'))await draw(laundry);
      else if(cat==='공기청정기'&&rear)await draw(code.startsWith('AS06')?table:tower,true);
      else if(cat==='로봇청소기'&&rear)await draw(robot,true);
      else if(cat==='가습기'&&rear)await draw(p=>{
        const x=p.w>>1;
        column(p,26,41,14,0xeae9e8);column(p,13,25,13,0xfaf9f4);
        p.oval(x,12,13,8,ink);p.oval(x,12,12,7,0xc9cdaf);
        p.oval(x,12,10,6,ivory);p.oval(x,13,4,2,0x7d7b73);
        p.rect(x-3,38,7,3,0x9c9b9e);p.rect(x-2,39,5,1,ink);
      },true);
      else continue;
      views[v]=pack.frames.push([hash,meta])-1;
    }
  }
  const frames=[],images={},indices=new Map();
  for(const [,,views] of pack.entries)for(const [view,id] of Object.entries(views)){
    const frame=pack.frames[id],key=JSON.stringify(frame);
    if(!indices.has(key))indices.set(key,frames.push(frame)-1);
    views[view]=indices.get(key);
    images[frame[0]]=pack.images[frame[0]];
  }
  return {...pack,frames,images};
}
const [source,dest,reviewedRear]=process.argv.slice(2);
if(!source||!dest)throw Error('Supply source and destination sprite packs');
update(JSON.parse(gunzipSync(fs.readFileSync(source)))).then(async pack=>{
  if(reviewedRear){
    const p=pixels(36,128);
    tower(p,'AS101DSS0');
    fs.writeFileSync(reviewedRear,await p.png());
  }
  fs.writeFileSync(dest,gzipSync(JSON.stringify(pack),{level:9}));
});
