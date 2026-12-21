// Replay P3 on the sprite pack from #335. Preserve product keys, placement and silhouettes.
// node scripts/review-catalog-effects.cjs SOURCE.pack.gz DEST.pack.gz
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const sharp=require('sharp');
const targets=require('./catalog-effects-targets.json');

// Shade the existing solid surfaces only. Without a rear reference, preserve every
// alpha value and the original palette instead of inventing ports or vents.
async function shadeRear(encoded,{w,h},category){
  const {data,info}=await sharp(Buffer.from(encoded,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  if(info.width!==w||info.height!==h||info.channels!==4)throw Error('Rear dimensions');
  const solid=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&data[4*(y*w+x)+3]>127;
  const round=category==='공기청정기'||category==='제습기';
  for(let y=0;y<h;y++){
    for(let x=0;x<w;){
      if(!solid(x,y)){x++;continue}
      const start=x;
      while(solid(x,y))x++;
      const width=x-start;
      for(let j=start+1;j<x-1;j++){
        if(width<5||!solid(j,y-1)||!solid(j,y+1))continue;
        const u=(j-start)/(width-1);
        // Stepped highlights over a rounded shell or the flat side of a cabinet.
        let offset=round?Math.round((17-70*(u-.34)**2)/6)*6:
          u<.17?12:u<.65?5:u<.82?-6:-17;
        if(j===start+1||!solid(j,y-2))offset=22;
        else if(j===x-2||!solid(j,y+2))offset=-24;
        else if(y>h*.77)offset-=6;
        const k=4*(j+y*w);
        for(let c=0;c<3;c++)data[k+c]=Math.max(0,Math.min(255,data[k+c]+offset));
      }
    }
  }
  return sharp(data,{raw:{width:w,height:h,channels:4}}).png({compressionLevel:9}).toBuffer();
}
function adjustAction(category,code,meta){
  switch(category){
    case '세탁기':
    case '건조기':
      meta.cycleLight=true;
      if(code==='T16DT')meta.washerInteraction.washerLid.display=[33,14];
      break;
    case '냉장고':
      // X322 has the handle on the left edge of its single door.
      if(code==='X322GH3SK'){
        meta.fridgeDoors=[[6,17,92,29,28,103,'right']];
        meta.reviewed=true;
      }
      if(meta.fridgeDoors?.[0]?.[6]!=='right')throw Error('Check hinge '+code);
      meta.wideSwing=true;
      break;
    case '공기청정기':
      // Tower groove and small circular tabletop control, in native pixels.
      meta.statusLight=code==='FS064PGJA'?[19,60]:[34,15];
      break;
    case '제습기':
      meta.outlet=[21,14];
      meta.ventStream=true;
      break;
    default:throw Error('Unexpected action '+category);
  }
}
async function update(pack){
  const index=new Map(pack.entries.map(([category,code,views])=>[category+'|'+code,views]));
  const updated=new Set(),shaded=new Map();
  for(const [task,groups] of Object.entries(targets))for(const [category,codes] of Object.entries(groups)){
    for(const code of codes){
      const key=category+'|'+code,views=index.get(key);
      if(!views||updated.has(key))throw Error('Missing or repeated '+key);
      updated.add(key);
      for(const view of task==='motors'?['front','rear']:[task==='rear'?'rear':'front']){
        const [original,old]=pack.frames[views[view]],meta=structuredClone(old);
        let hash=original;
        if(task==='motors')meta.motorMarks=true;
        else if(task==='actions')adjustAction(category,code,meta);
        else{
          const cacheKey=category+'|'+original;
          if(!shaded.has(cacheKey)){
            const png=await shadeRear(pack.images[original],meta,category);
            const asset=createHash('sha256').update(png).digest('hex');
            pack.images[asset]=png.toString('base64');
            shaded.set(cacheKey,asset);
          }
          hash=shaded.get(cacheKey);
        }
        views[view]=pack.frames.push([hash,meta])-1;
      }
    }
  }
  if(updated.size!==158)throw Error('Unexpected coverage');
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
