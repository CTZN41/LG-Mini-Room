// Apply the reviewed doors and 86BH5F panel to the #336 pack without repainting shared poses.
// node scripts/review-catalog-door-screen.cjs SOURCE.pack.gz DEST.pack.gz
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const sharp=require('sharp');
const {paired,drawers,display}=require('./catalog-door-screen-targets.json');

async function repaint(png,meta,view,signage){
  const {w,h}=meta;
  const {data,info}=await sharp(Buffer.from(png,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  if(info.width!==w||info.height!==h||info.channels!==4)throw Error('Unexpected sprite dimensions');
  if(signage){
    // Keep the lower edge and floor anchor fixed. 39 × 6 is the nearest whole-pixel 58:9 panel.
    data.fill(0);
    const front=view==='front',left=9,top=23,width=39,height=6;
    meta.heightPx=height+2;
    if(front)meta.screen=[left,top,width,height];
    for(let j=-1;j<=width;j++){
      const x=left+j,y=top+Math.floor(j/2);
      for(let k=-1;k<=height+1;k++){
        const edge=k===-1||k>=height||j===-1||j===width;
        const color=edge?0x231e30:front?(k===0&&j<17?0x5a5369:0x363343):
          (k===2&&j>13&&j<25?0x292435:0x484352);
        data.writeUInt32BE(color*256+255,4*((y+k)*w+x));
      }
    }
  }else{
    // Replace the centre seam with the same material at the same projected height.
    // Preserve the two drawer fronts, the recessed pulls, side and toe kick.
    for(let x=16;x<=20;x++)for(let t=-2;t<42;t++){
      const y=15+Math.floor((x-3)/2)+t;
      const src=4*((y-3)*w+x-6);
      data.copy(data,4*(y*w+x),src,src+4);
    }
  }
  return sharp(data,{raw:{width:w,height:h,channels:4}}).png({compressionLevel:9}).toBuffer();
}

async function update(pack){
  const lookup=new Map(pack.entries.map(([family,code,views])=>[family+'|'+code,views]));
  for(const code of [...paired,...drawers,...display]){
    const signage=display.includes(code);
    const views=lookup.get((signage?'TV':'냉장고')+'|'+code);
    for(const view of signage?['front','rear']:['front']){
      const [original,old]=pack.frames[views[view]],meta=structuredClone(old);
      if(signage?meta.w!==63||meta.h!==58:meta.w!==59||meta.h!==108)throw Error('Unexpected pose '+code);
      let hash=original;
      if(!signage){
        meta.reviewed=true;
        meta.wideSwing=true;
        if(paired.includes(code)){
          meta.fridgeDoors=[[3,15,84,17,22,91,'left'],[19,23,92,33,30,99,'right']];
        }else{
          meta.fridgeDoors=[[3,15,57,33,30,72,'right']];
        }
      }
      if(signage||drawers.includes(code)){
        const png=await repaint(pack.images[original],meta,view,signage);
        hash=createHash('sha256').update(png).digest('hex');
        pack.images[hash]=png.toString('base64');
      }
      views[view]=pack.frames.push([hash,meta])-1;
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
const [source,dest]=process.argv.slice(2);
if(!source||!dest)throw Error('Supply source and destination sprite packs');
update(JSON.parse(gunzipSync(fs.readFileSync(source)))).then(pack=>{
  fs.writeFileSync(dest,gzipSync(JSON.stringify(pack),{level:9}));
});
