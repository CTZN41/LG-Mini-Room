// AI display sprites use a dark blank panel. Find a wide band with opaque,
// contiguous columns, then inset from the bezel so the animation stays inside it.
export function screenGlass(sprite){
  return darkPanel(sprite,40)||darkPanel(sprite,58);
}

export function resolveScreenGlass(sprite,stored){
  const fresh=screenGlass(sprite);
  if(!stored?.top?.length||!stored.bottom?.length)return fresh;
  if(!fresh)return stored;
  const start=stored.top[0][0],end=stored.top.at(-1)[0];
  const first=fresh.top[0][0],last=fresh.top.at(-1)[0];
  // Older sprites could drop columns that reached the bottom of the scan.
  // Keep an existing aperture unless the current pixels recover its missing width.
  const clipped=stored.bottom.some(([x,y])=>fresh.bottom.some(([u,v])=>u===x&&v-y>=3));
  return first<=start+2&&last>=end-2&&(last-first>end-start+2||clipped)?fresh:stored;
}

function darkPanel({pixels,w,h},limit){
  const minimum=Math.max(6,Math.round(h*.20));
  const limitY=Math.ceil(h*.85);
  let longest=[],run=[];
  for(let x=1;x<w-1;x++){
    let start=-1,upper=-1,lower=-1;
    for(let y=0;y<=limitY;y++){
      const i=(y*w+x)*4;
      const dark=y<limitY&&pixels[i+3]>=230&&Math.max(pixels[i],pixels[i+1],pixels[i+2])<=limit;
      if(dark){if(start<0)start=y;continue;}
      if(start>=0&&y-start>lower-upper){upper=start;lower=y;}
      start=-1;
    }
    if(lower-upper<minimum||upper>h*.5){run=[];continue;}
    const previous=run.at(-1),step=Math.max(2,Math.ceil(h*.045));
    if(previous&&(Math.abs(upper-previous[1])>step||Math.abs(lower-previous[2])>step))run=[];
    run.push([x,upper,lower]);
    if(run.length>longest.length)longest=run;
  }
  if(longest.length<Math.max(8,w*.45))return null;
  const inset=Math.max(1,Math.round(w*.026)),vertical=Math.max(1,Math.round(h*.025));
  // A stand-less display can reach the bottom of the sprite on one side.
  // Extend only wide dark runs so the central stand stays outside the panel.
  const support=Math.max(4,Math.ceil(w*.12));
  const full=longest.map(([x,,end])=>{
    if(end!==limitY)return end;
    while(end<h){
      const i=(end*w+x)*4;
      if(pixels[i+3]<230||Math.max(pixels[i],pixels[i+1],pixels[i+2])>limit)break;
      end++;
    }
    return end;
  });
  for(let i=0;i<longest.length;i++){
    if(full[i]<=limitY)continue;
    let count=1;
    for(const dir of [-1,1]){
      for(let j=i+dir;full[j]>limitY&&Math.abs(full[j]-full[j-dir])<=2;j+=dir)count++;
    }
    if(count>=support)longest[i][2]=full[i];
  }
  const screen=longest.slice(inset,-inset);
  return {top:screen.map(([x,y])=>[x,y+vertical]),bottom:screen.map(([x,,y])=>[x,y-1-vertical])};
}
