// Refresh reviewed poses without rebuilding unrelated or administrator-supplied art.
// Usage: node scripts/review-catalog-poses.cjs SOURCE.pack.gz DEST.pack.gz
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const sharp=require('sharp');

// Coordinates are native sprite pixels, including the transparent placement margins.
function pixels(w,h){
  const data=Buffer.alloc(w*h*4);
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
  return {w,h,dot,rect,oval,png:()=>sharp(data,{raw:{width:w,height:h,channels:4}}).png({compressionLevel:9}).toBuffer()};
}
const ink=0x262133,light=0xfffdf5;
function sensor({oval,rect,dot},climate,rear){
  for(let y=14;y>=11;y--)oval(11,y,7,3,ink);
  oval(11,13,6,3,0xcfcbd1);
  oval(10,13,5,3,0xeeeaea);
  oval(11,11,7,4,ink);
  oval(11,11,6,3,light);
  if(climate){
    rect(10,9,1,3,0x9a93a2);dot(13,11,0x9a93a2);
    if(!rear)rect(9,15,5,1,0x81798a);
  }else{
    for(const dx of [-2,0,2])dot(11+dx,11,0x9992a1);
    dot(11,10,0xbab4be);dot(11,12,0xbab4be);
  }
}
function aeroTable({oval,rect,dot},rear){
  // Both poses keep the same top, outlet, tapered red column and floor anchor.
  oval(16,44,9,2,0x541832);
  for(let y=10;y<=44;y++){
    const r=6+Math.floor((y-10)/13);
    rect(16-r,y,r*2+1,1,0x51112d);
    rect(17-r,y,2*r-1,1,y<19?0xca334e:0x87182f);
    rect(12,y,2,1,y<19?0xf66571:0xb22b3c);
    rect(16+r-2,y,2,1,0x61122b);
    if(y>19&&y<43)for(let x=11;x<=21;x+=2)dot(x,y,0x74152d);
  }
  if(rear)rect(15,39,3,3,0x321932);
  else rect(14,15,5,1,0xe87171);
  oval(16,10,6,2,0x4a1c2a);
  oval(16,8,12,3,0x966935);
  oval(16,7,12,3,0xe5be6d);
  oval(16,6,11,2,0xffe69c);
  rect(10,5,9,1,0xfff4cc);
}
const robotColors={
  R958RA:[0xe04847,0xb82734,0x77192c], R958DA:[0x888c92,0x575960,0x36373f],
  R958SA:[0xf8f8fe,0xc9cbd5,0x9898a7], RO971WA:[0xfffdf6,0xede6de,0xbdb7b4],
  R961IA:[0x778b9b,0x4e606d,0x344553], R969IA:[0x7c90a5,0x47596d,0x304155]
};
function robotBack({w,oval,rect,dot},[shine,body,shadow]){
  const x=Math.floor(w/2),r=x-6;
  // The brush is behind the round motor when the robot faces away.
  for(let j=0;j<w-8;j++){
    const y=5+Math.floor(j/6);
    rect(4+j,y,1,10,ink);rect(4+j,y+1,1,2,0x646473);dot(4+j,y+4,0x45444d);
  }
  for(let y=25;y>=15;y--)oval(x,y,r,7,ink);
  for(let y=24;y>=16;y--)oval(x,y,r-1,7,shadow);
  for(let y=23;y>=16;y--)oval(x-1,y,r-3,7,body);
  rect(x-r+3,17,2,10,shine);
  oval(x,15,r,7,ink);oval(x,15,r-1,6,shine);oval(x,16,r-2,5,body);
  oval(x,14,7,4,ink);oval(x,13,6,3,0x464657);rect(x-3,12,6,1,0x727281);
  for(let j=-4;j<=4;j+=2)rect(x+j,25,1,3,shadow);
}
function display({rect,dot},meta,fabric,rear){
  // Use the same half-pixel slope as drawFilm and keep the original footprint.
  const left=fabric?13:15,width=fabric?32:26,top=fabric?9:24;
  const screenH=fabric?11:14;
  for(let j=0;j<width;j++){
    const x=left+j,y=top+Math.floor(j/2);
    rect(x+1,y-1,3,screenH+3,ink);
    rect(x,y,1,screenH+4,ink);
    if(j>0&&j<width-1){
      rect(x,y+1,1,screenH+2,rear?0xc3bcb3:0x302e40);
      if(!rear&&j<width/2)dot(x,y+2,0x60586d);
    }
  }
  for(let j=0;j<width;j++){
    const x=left+j,y=top+Math.floor(j/2)+screenH+2;
    if(fabric){
      rect(x,y,1,11,ink);
      if(j&&j<width-1){
        rect(x,y+1,1,9,0xd8cbbc);
        for(let k=2+(j%2);k<10;k+=2)dot(x,y+k,0xe7dbcb);
      }
      if(!j||j===width-1)rect(x,y+10,1,9,0x655b5b);
      rect(x,y+18,1,2,0x897870);dot(x,y+18,0xd4bfa8);
    }else{
      rect(x,y,1,3,ink);
      if(j&&j<width-1)rect(x,y,1,2,0xeee3d6);
      if(j===2||j===width-3)rect(x-1,y+3,3,1,0x827883);
    }
  }
  if(!rear)meta.screen=[left+2,top+2,width-4,screenH-1];
}
const paired=['S834S20','S656P003','J816MEE172','J814MEE12','J814MHH12','J814MEE35','S834BP20',
  'S695SI34B','S715SI24B','S834PB35','S834MC35','J816MEE062','S834SS20'];
async function update(pack){
  const byCode=new Map(pack.entries.map(([cat,code,views])=>[cat+'|'+code,views]));
  const get=(cat,code,view)=>pack.frames[byCode.get(cat+'|'+code)[view]];
  async function set(cat,code,view,draw,asset){
    const [original,old]=get(cat,code,view),meta=structuredClone(old);
    let hash=asset||original;
    if(draw){
      const canvas=pixels(meta.w,meta.h);
      draw(canvas,meta,view==='rear');
      const png=await canvas.png();
      hash=createHash('sha256').update(png).digest('hex');
      pack.images[hash]=png.toString('base64');
    }
    if(cat==='냉장고'&&paired.includes(code)){
      if(meta.w!==59||meta.h!==108)throw Error('Unexpected door dimensions: '+code);
      // The horizontal grip is not a second door. Stop above the toe kick.
      meta.reviewed=true;
      meta.fridgeDoors=[[3,15,84,17,22,91,'left'],[19,23,92,33,30,99,'right']];
    }
    byCode.get(cat+'|'+code)[view]=pack.frames.push([hash,meta])-1;
  }
  for(const code of paired)await set('냉장고',code,'front');
  // Same cabinet and dispenser; the 442 has the additional right-hand window.
  for(const [code,reference] of [['J826GBB142','J824MEE112'],['J826MEE142','J824MEE112'],['J826GBB442','W826GBB492']])
    await set('냉장고',code,'front',null,get('냉장고',reference,'front')[0]);
  for(const [code,palette] of Object.entries(robotColors))
    await set('로봇청소기',code,'rear',p=>robotBack(p,palette));
  for(const v of ['front','rear']){
    for(const code of ['AS062PRHYR','AS062PRHYT'])await set('공기청정기',code,v,(p,m,rear)=>aeroTable(p,rear));
    for(const code of ['TMSA2A4W','TMSTAA4W'])await set('센서',code,v,(p,m,rear)=>sensor(p,code==='TMSTAA4W',rear));
    for(const code of ['48LX1TKNB','65ART90EKPA'])await set('TV',code,v,(p,m,rear)=>display(p,m,code==='65ART90EKPA',rear));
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
const [source,dest]=process.argv.slice(2);
if(!source||!dest)throw Error('Supply source and destination sprite packs');
update(JSON.parse(gunzipSync(fs.readFileSync(source)))).then(pack=>{
  fs.writeFileSync(dest,gzipSync(JSON.stringify(pack),{level:9}));
});
