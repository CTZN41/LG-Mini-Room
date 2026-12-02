import sharp from 'sharp';

const edge = 480;

// Only remove a continuous white studio backdrop that reaches the frame.
// Enclosed white pixels (doors, screens, logos) are never flood-filled.
function removeBackdrop(data,width,height){
  const size=width*height;
  if(width<8 || height<8)return;
  const marked=new Uint8Array(size), queue=new Int32Array(size);
  let front=0,count=0,border=0;
  function mark(i){
    const p=i*4;
    if(marked[i] || Math.min(data[p],data[p+1],data[p+2])<250)return;
    marked[i]=1;queue[count++]=i;
  }
  for(let x=0;x<width;x++){mark(x);mark(size-width+x);border+=2}
  for(let y=1;y<height-1;y++){mark(y*width);mark((y+1)*width-1);border+=2}
  if(count<border*.97)return;
  while(front<count){
    const i=queue[front++],x=i%width;
    if(x>0)mark(i-1);
    if(x+1<width)mark(i+1);
    if(i>=width)mark(i-width);
    if(i+width<size)mark(i+width);
  }
  if(count<size*.08 || count>size*.975)return;
  for(let i=0;i<count;i++)data[queue[i]*4+3]=0;
}

export async function makeCardPhoto(bytes){
  const {data,info:{width,height}}=await sharp(bytes,{limitInputPixels:40_000_000})
    .autoOrient().resize(edge,edge,{fit:'inside',withoutEnlargement:true})
    .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  // Preserve transparency and shadows in photos already supplied with an alpha channel.
  let transparent=false;
  for(let i=3;i<data.length;i+=4)if(data[i]<255){transparent=true;break}
  if(!transparent)removeBackdrop(data,width,height);
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(data[(y*width+x)*4+3]<8)continue;
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const pipeline=sharp(data,{raw:{width,height,channels:4}});
  if(right>=left && bottom>=top){
    const margin=Math.ceil(Math.max(right-left+1,bottom-top+1)*.04);
    left=Math.max(0,left-margin);top=Math.max(0,top-margin);
    right=Math.min(width-1,right+margin);bottom=Math.min(height-1,bottom+margin);
    pipeline.extract({left,top,width:right-left+1,height:bottom-top+1});
  }
  return pipeline.webp({quality:82,alphaQuality:100,effort:3}).toBuffer();
}

// Bound memory while sharing the derivative between model aliases and simultaneous scans.
const cache=new Map(),pending=new Map();
let used=0;
export async function getCardPhoto(key,load){
  const cached=cache.get(key);
  if(cached){cache.delete(key);cache.set(key,cached);return cached}
  if(pending.has(key))return pending.get(key);
  const task=(async()=>{
    const original=await load();
    const preview={bytes:await makeCardPhoto(original.bytes),source:original.source,mime:'image/webp'};
    // A transient SQLite fallback must not suppress recovery of the S3 path.
    if(original.source==='s3'||!process.env.MINIROOM_PHOTO_BUCKET){
      cache.set(key,preview);used+=preview.bytes.length;
      while(cache.size>256||used>12*1024*1024){
        const oldest=cache.keys().next().value;
        used-=cache.get(oldest).bytes.length;cache.delete(oldest);
      }
    }
    return preview;
  })();
  pending.set(key,task);
  try{return await task}finally{pending.delete(key)}
}
