function canvas(width,height){
  const c=document.createElement('canvas');
  c.width=width;c.height=height;
  return c;
}

function pixelsOf(image){
  const {naturalWidth:width,naturalHeight:height}=image;
  if(width*height>4_200_000)throw Error('도트 이미지가 너무 커요.');
  const c=canvas(width,height);
  const ctx=c.getContext('2d');
  ctx.drawImage(image,0,0);
  return ctx.getImageData(0,0,c.width,c.height);
}

function opaqueBounds({width,height,data}){
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    if(data[(y*width+x)*4+3]<128)continue;
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  return right<left?null:{left,top,width:right-left+1,height:bottom-top+1};
}

function exteriorColor({data,width},box){
  const colors=[];
  for(let y=box.top;y<box.top+box.height;y++){
    const left=box.left,right=left+box.width-1;
    for(const [edge,step] of [[left,1],[right,-1]]){
      let sampled=0;
      for(let x=edge;x>=left&&x<=right&&sampled<4;x+=step){
        const i=(y*width+x)*4;
        if(data[i+3]<128)continue;
        const rgb=[data[i],data[i+1],data[i+2]];
        colors.push({rgb,light:rgb[0]*.21+rgb[1]*.72+rgb[2]*.07});
        sampled++;
      }
    }
  }
  colors.sort((a,b)=>a.light-b.light);
  const {rgb,light}=colors[Math.floor(colors.length*.72)];
  return rgb.map(channel=>Math.max(90,Math.min(219,Math.round(.48*channel+.35*light+23))));
}

function estimatedRear(front,box,ctx){
  const {width,height,data}=front;
  const output=ctx.createImageData(width,height),base=exteriorColor(front,box);
  function sourceX(x){return 2*box.left+box.width-1-x}
  function solid(x,y){
    return y>=0&&y<height&&x>=box.left&&x<box.left+box.width&&data[(y*width+sourceX(x))*4+3]>=128;
  }
  for(let y=box.top;y<box.top+box.height;y++){
    for(let x=box.left;x<box.left+box.width;x++){
      if(!solid(x,y))continue;
      const edge=!solid(x+1,y)||!solid(x-1,y)||!solid(x,y+1)||!solid(x,y-1);
      const light=!solid(x-2,y)||!solid(x,y-2);
      const shade=!solid(x+3,y)||!solid(x,y+2);
      const adjustment=edge?-51:light?14:shade?-24:0;
      output.data.set([...base.map(channel=>channel+adjustment),255],(y*width+x)*4);
    }
  }
  ctx.putImageData(output,0,0);
}

export function rearSprite(front,savedRear){
  const source=pixelsOf(front),box=opaqueBounds(source);
  if(!box)throw Error('도트에서 제품을 찾지 못했어요.');
  const rear=canvas(source.width,source.height),ctx=rear.getContext('2d');
  const savedBox=savedRear&&opaqueBounds(pixelsOf(savedRear));
  if(savedBox){
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(savedRear,savedBox.left,savedBox.top,savedBox.width,savedBox.height,
      box.left,box.top,box.width,box.height);
  }else estimatedRear(source,box,ctx);
  return {rear,estimated:!savedBox};
}
