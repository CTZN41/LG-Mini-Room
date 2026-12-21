// Original MY DOT ROOM atlas, sprite anchors, 2:1 projection and footprint ordering.
const DotScene = (() => {
  const data = DOT_ASSETS;
  const products = Object.fromEntries(data.items.map(item => [item.k, item]));
  const decor=typeof RoomShop==='undefined'?{}:RoomShop.goods;
  for(const [k,g] of Object.entries(decor)){
    if(RoomShop.isLight(k))continue; // Keep the original wall anchors and lamp sprites.
    if(g.base)products[k]={...products[g.base],k,n:g.name};
    else if(g.w)products[k]={k,n:g.name,c:'가구',w:g.w,d:g.d,wall:g.wall||0,elev:g.elev||0,layer:g.category==='러그'?0:1};
  }
  const bulbModels=new Set(['LKW-LB032-W','LKW-LB032-R']);
  const isBulb=o=>bulbModels.has(products[o?.k]?.modelCode);
  const isWall=o=>Boolean(products[o?.k]?.wall||o?.mount==='wall'&&isBulb(o));
  const isWallLight=o=>isWall(o)&&(o.k==='wall_light'||isBulb(o));
  const wallDraggable=o=>isWallLight(o)||decor[o?.k]?.category==='시계';
  let furnitureAtlas;
  const furnitureSprites=new Map(),surfaceTextures=new Map(),roomFinishes=new Map();
  function cropFurniture(rect,mirror=false){
    const tile=canvas(rect.width,rect.height),brush=tile.getContext('2d');
    if(mirror){brush.translate(tile.width,0);brush.scale(-1,1)}
    brush.drawImage(furnitureAtlas,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height);
    return tile;
  }
  function colourBody(source,rgb){
    const brush=canvas(source.width,source.height).getContext('2d');
    brush.drawImage(source,0,0);
    const image=brush.getImageData(0,0,source.width,source.height),pixels=image.data;
    for(let i=0;i<pixels.length;i+=4){
      if(!pixels[i+3])continue;
      const light=(pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114)/255;
      for(let c=0;c<3;c++){
        // Use the original luminance for wood grain, textile patterns and the outline.
        pixels[i+c]=light<.65 ? rgb[c]*(.14+.86*light/.65)
          : rgb[c]+(255-rgb[c])*(light-.65)/.35*.72;
      }
    }
    brush.putImageData(image,0,0);
    return brush.canvas;
  }
  // Paint a fixed 10:10 dial in wall coordinates, then project it onto the 2:1 grid.
  function clockSprite(o,info,rgb){
    const w=info.w*2-1,c=w>>1,house=o.k==='clock_chalet',sun=o.k==='clock_sun',station=o.k==='clock_station';
    const h=house?37:w,cy=house?18:c,r=house?7:sun?6:9;
    const face=canvas(w,h),pen=face.getContext('2d');
    const tint=t=>'rgb('+rgb.map(v=>Math.round(v+(t<0?v:255-v)*t)).join(',')+')';
    const custom=rgb!==info.variants.base.rgb;
    const ink=custom?tint(-.66):'#372b3b',rim=tint(0),shade=tint(-.34),shine=tint(.46),gold='#ffd361';
    const ivory=custom?tint(.75):station?'#f5faf9':'#fff6dc';
    function rect(x,y,width,height,color){
      pen.fillStyle=color;pen.fillRect(x,y,width,height);
    }
    function disk(x,y,radius,color){
      for(let dy=-radius;dy<=radius;dy++){
        const dx=Math.floor(Math.sqrt((radius+.35)**2-dy*dy));
        rect(x-dx,y+dy,2*dx+1,1,color);
      }
    }
    const point=(i,len)=>[c+Math.round(Math.sin(i*Math.PI/6)*len),cy-Math.round(Math.cos(i*Math.PI/6)*len)];
    if(house){
      rect(c-1,26,3,8,ink);rect(c,26,1,7,gold);
      disk(c,33,3,ink);disk(c,33,2,'#d78932');disk(c,32,1,gold);
      rect(2,10,19,18,ink);rect(3,10,17,16,rim);rect(3,25,17,1,shade);
      for(let i=0;i<=11;i++){
        const x=c-i;
        rect(x,i,i*2+1,3,ink);
        if(i>0)rect(x+1,i,i*2-1,1,shine);
        if(i>2)rect(x+2,i,i*2-3,1,rim);
      }
      disk(c,8,3,ink);rect(c-1,7,3,3,'#87d5dd');rect(c,7,1,1,ink);rect(c+2,8,2,1,gold);
      rect(1,27,21,2,ink);rect(2,27,19,1,shine);
    }else if(sun){
      for(let i=0;i<12;i++){
        for(let len=7;len<=13;len++)disk(...point(i,len),len===13?1:2,ink);
        for(let len=7;len<=12;len++)disk(...point(i,len),1,i%2?rim:shine);
        disk(...point(i,13),0,gold);
      }
      disk(c,cy,8,ink);disk(c,cy,7,rim);
    }else if(station){
      rect(2,0,w-4,h,ink);rect(0,2,w,h-4,ink);
      rect(2,1,w-4,h-2,shine);rect(1,2,w-2,h-4,shade);rect(2,2,w-4,h-5,rim);
      for(const x of [2,w-3])for(const y of [2,h-3])rect(x,y,1,1,shine);
    }else{
      disk(c,cy,c,ink);disk(c,cy,c-1,shade);disk(c,cy-1,c-2,shine);
    }
    disk(c,cy,r,house?ink:shade);disk(c,cy,r-1,ivory);
    for(let i=0;i<12;i++){
      disk(...point(i,r-2),0,ink);
      if(i%3===0&&r>=7)disk(...point(i,r-3),0,ink);
    }
    for(let len=0;len<=r-3;len++){
      if(len<r-4)disk(...point(10,len),0,ink);
      disk(...point(2,len),0,ink);
    }
    if(station)for(let len=1;len<=6;len++)disk(...point(6,len),0,'#e7433c');
    disk(c,cy,1,ink);rect(c,cy,1,1,station?'#e7433c':gold);
    // Keep the dial upright on both walls. Offset the face one pixel from the back edge.
    const art=canvas(w+1,h+c+2),ctx=art.getContext('2d');
    for(let x=0;x<w;x++){
      const col=o.f?w-1-x:x;
      ctx.drawImage(face,col,0,1,h,x+1,x>>1,1,h);
    }
    ctx.globalCompositeOperation='source-in';ctx.fillStyle=shade;ctx.fillRect(0,0,art.width,art.height);
    ctx.globalCompositeOperation='source-over';
    for(let x=0;x<w;x++)ctx.drawImage(face,o.f?w-1-x:x,0,1,h,x,(x>>1)+1,1,h);
    return prepareSprite(art,{ax:1,ay:h+1,heightPx:h+1},false);
  }
  // Project the two shelf planes onto the same pixel grid as the floor.
  // The top surface also anchors small items placed on the table.
  function bedsideSprite(o,info,rgb){
    const wood=o.k==='bedside_bamboo',w=info.w,d=info.d,height=wood?25:20;
    const ax=2*d,ay=height,span=2*(w+d);
    const im=canvas(span,height+w+d+1),g=im.getContext('2d');
    const tint=t=>'rgb('+rgb.map(v=>Math.round(v+(t<0?v:255-v)*t)).join(',')+')';
    const ink=tint(-.62),shadow=tint(-.38),side=tint(-.21),base=tint(0);
    const edge=tint(.26),glint=tint(.51),glass=rgb===info.variants.base.rgb?'#a7c4be':tint(.37);
    function leg(x,y){
      const width=wood?4:3;
      rect(g,x,y,width,height,ink);
      rect(g,x+1,y,width-2,height-1,side);
      rect(g,x+1,y,1,height-2,base);
      rect(g,x+1,y+2,1,3,edge);
    }
    function shelf(drop){
      for(let x=0;x<span;x++){
        const from=Math.floor(Math.abs(x+.5-ax)/2);
        const to=w+d-1-Math.floor(Math.abs(x+.5-2*w)/2);
        const left=x<2*w;
        rect(g,x,drop+from,1,to-from+4,ink);
        rect(g,x,drop+to+1,1,2,left?side:shadow);
        for(let y=from+1;y<=to;y++){
          const u=y+.5+(x+.5-ax)/2,v=y+.5-(x+.5-ax)/2;
          const border=Math.min(u,v,2*w-u,2*d-v);
          let color=y===to?edge:base;
          if(wood&&border>=2){
            if(drop)color=Math.floor(u)%4===0?shadow:Math.floor(u)%4===1?edge:base;
            else color=border<3?side:(x+y===18||x+y===19||x+y===22)?'#edf9ef':glass;
          }else if(!wood&&y===from+1)color=side;
          else if(wood&&y===from+1)color=glint;
          rect(g,x,drop+y,1,1,color);
        }
      }
    }
    leg(ax-2,1);
    shelf(wood?16:12);
    leg(0,d);leg(span-(wood?4:3),w);
    leg(2*w-2,w+d-1);
    shelf(0);
    return prepareSprite(im,{ax,ay,heightPx:height},false);
  }
  function artSprite(o,info,tone){
    const color=Object.hasOwn(info.variants,o.variant)?o.variant:'base';
    const direction=[0,3,2,1][heading(o)],lamp=RoomShop.isLight(o.k);
    if(lamp&&color==='base')return familySprite(o,tone);
    const key=[o.k,color,direction,lamp?tone:''].join(':');
    if(!furnitureSprites.has(key)){
      if(info.category==='시계'||info.bedside){
        const draw=info.bedside?bedsideSprite:clockSprite;
        const sprite=draw(o,info,info.variants[color].rgb);
        furnitureSprites.set(key,sprite);
        return sprite;
      }
      let art,anchor;
      if(lamp){
        const original=familySprite(o,tone);
        art=original.im;anchor=original;
      }else{
        const rect=info.variants.base.views[direction],mirror=Boolean(o.f);
        art=cropFurniture(rect,mirror);
        anchor={ax:mirror?rect.width-rect.ax:rect.ax,ay:rect.ay};
      }
      if(color!=='base')art=colourBody(art,info.variants[color].rgb);
      furnitureSprites.set(key,prepareSprite(art,anchor,false));
    }
    return furnitureSprites.get(key);
  }
  function surfaceTexture(key,color='base'){
    const info=decor[key],id=key+':'+color;
    if(!surfaceTextures.has(id))surfaceTextures.set(id,cropFurniture((info.variants[color]||info.variants.base).views[0]));
    return surfaceTextures.get(id);
  }
  const names = {A:'롱 스튜디오', B:'L자 거실', C:'현관 투존'};
  const images = new Map();
  const wallDisplay = [
    ['standbyme',2,24], ['styler',14,1], ['wash_b',26,1], ['wash_m',40,1],
    ['wash_s',54,1], ['fridge_bm',69,1], ['fridge_pb',85,1], ['fridge_sg',101,1]
  ];
  function defaults(room, nextId) {
    const entries = room==='A' ? wallDisplay : data.layouts[room];
    const result = entries.map(([k,x,y,f=0,e=0]) => ({id:nextId(),k,x,y,f,e}));
    if (room==='C') result.push({id:nextId(), k:'standbyme', x:14, y:38, f:1, e:0});
    if(room==='B')result.find(o=>o.k==='sofa').turn=1;
    return result;
  }
  function canvas(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c;
  }
  async function loadPNG(src) {
    const im=new Image();
    im.src='data:image/png;base64,'+src;
    await im.decode();
    return im;
  }
  // Match the supplied Retro AA sprites at their native pixel pitch. Work inside
  // the existing silhouette so slender handles, vents and touch masks stay intact.
  function finishAppliance(brush,w,h){
    const image=brush.getImageData(0,0,w,h), pixels=image.data;
    let left=w,right=0,top=h,bottom=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(!pixels[(y*w+x)*4+3])continue;
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    const width=Math.max(1,right-left),height=Math.max(1,bottom-top);
    const ink=[30,20,36],paper=[251,245,226],shade=[.9,.875,.96];
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const i=(y*w+x)*4;
      if(!pixels[i+3])continue;
      const edge=x===left||x===right||y===top||y===bottom||
        !pixels[i-4+3]||!pixels[i+4+3]||!pixels[i-4*w+3]||!pixels[i+4*w+3];
      if(edge){pixels.set(ink,i);continue}
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2],luma=.299*r+.587*g+.114*b;
      const light=(x-left)/width*.42+(y-top)/height*.58+((x+y)%2 ? .045 : -.045);
      // Three stepped tones, with a one-pixel checker transition on the diagonal.
      const highlight=light<.32,shadow=light>.64;
      for(let channel=0;channel<3;channel++){
        let color=(luma-128)*1.16+131+(pixels[i+channel]-luma)*1.3;
        if(shadow)color=color*shade[channel]+(channel===2?4:0);
        if(highlight)color=color*.77+paper[channel]*.23;
        pixels[i+channel]=Math.max(ink[channel],color);
      }
    }
    brush.putImageData(image,0,0);
  }
  // Find both edges of the upper motor on the final (possibly scaled) pose.
  function motorMarks(w,h,pixels){
    const first=pixels.findIndex((v,i)=>i%4===3&&v>100);
    if(first<0)return null;
    const top=Math.floor(first/(4*w));
    const filled=(x,y)=>pixels[(y*w+x)*4+3]>100;
    const y=top+Math.round((h-top)*.11);
    let left=w,right=-1;
    for(let j=y-2;j<=Math.min(y+2,h-1);j++)for(let x=0;x<w;x++){
      if(filled(x,j)){left=Math.min(x,left);right=Math.max(x,right)}
    }
    return right>=left?[left,right,y]:null;
  }
  function prepareSprite(im,sp,finish){
    const w=im.width,h=im.height;
    const copy=canvas(w,h).getContext('2d');
    copy.drawImage(im,0,0);
    if(finish&&!sp.retroAA)finishAppliance(copy,w,h);
    const art=copy.canvas, flipped=canvas(w,h), fx=flipped.getContext('2d');
    fx.translate(w,0); fx.scale(-1,1); fx.drawImage(art,0,0);
    const pixels=copy.getImageData(0,0,w,h).data;
    // A hollow two-colour outline remains visible through foreground furniture.
    const ring=canvas(w+6,h+6), rc=ring.getContext('2d');
    const outline=rc.createImageData(ring.width,ring.height);
    const opaque=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&pixels[(y*w+x)*4+3]>10;
    let heightPx=1;
    for(let y=-3;y<h+3;y++) for(let x=-3;x<w+3;x++){
      if(opaque(x,y)){
        // Remove the isometric slope of the footprint from the visible silhouette.
        heightPx=Math.max(heightPx,sp.ay+Math.abs(x-sp.ax)/2-y);
        continue;
      }
      let distance=4;
      for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++)
        if(opaque(x+i,y+j)) distance=Math.min(distance,Math.max(Math.abs(i),Math.abs(j)));
      if(distance<4) outline.data.set(distance<3?[255,234,148,255]:[62,32,53,255],((y+3)*ring.width+x+3)*4);
    }
    rc.putImageData(outline,0,0);
    return {im:art,flipped,ring,pixels,w,h,heightPx:sp.heightPx??heightPx,ax:sp.ax,ay:sp.ay,mistOutlet:sp.mistOutlet,outlet:sp.outlet,perch:sp.perch,drumCenter:sp.drumCenter,doorEdge:sp.doorEdge,fridgeDoors:sp.fridgeDoors,lid:sp.lid,washerInteraction:sp.washerInteraction,
      ceilingVent:sp.ceilingVent,statusLight:sp.statusLight,cycleLight:sp.cycleLight,ventStream:sp.ventStream,
      motorMarks:sp.motorMarks?motorMarks(w,h,pixels):null,upperVent:sp.upperVent,wideSwing:sp.wideSwing,screen:sp.screen,glass:sp.glass,reviewed:sp.reviewed,base:sp.base};
  }
  // Decode the atlas once per document. Build touch outlines and wood masks only
  // for sprites and rooms that actually appear in this session.
  const lazyImages=new Map();
  function imageFor(key){
    const make=lazyImages.get(key);
    if(make){
      images.set(key,make());
      lazyImages.delete(key);
    }
    return images.get(key);
  }
  // Every background variant of one room (plain, wood, cut-out sky, dim shade), under `key`.
  function installRoom(key,tone,im,overlay){
    images.set(key+':'+tone,im);
    const wood=canvas(im.width,im.height),wc=wood.getContext('2d');
    wc.drawImage(im,0,0);wc.drawImage(overlay,0,0);images.set('wood:'+key+':'+tone,wood);
    // The exported art keeps its original matte. On screen the sky shows through outside the walls.
    for(const [name,source] of [['room',im],['wood',wood]]){
      lazyImages.set('outside:'+name+':'+key+':'+tone,()=>{
        const cut=canvas(im.width,im.height),cc=cut.getContext('2d');
        cc.drawImage(source,0,0);
        const pixels=cc.getImageData(0,0,cut.width,cut.height),rgba=pixels.data;
        const [r,g,b]=rgba;
        // Only the connected room silhouette counts. Isolated stars in the old
        // backdrop must never extend a scanline across the new sky.
        const w=cut.width,h=cut.height,visited=new Uint8Array(w*h),queue=new Int32Array(w*h);
        let silhouette=[];
        for(let i=0;i<w*h;i++)visited[i]=Number(rgba[i*4]===r&&rgba[i*4+1]===g&&rgba[i*4+2]===b);
        for(let start=0;start<visited.length;start++){
          if(visited[start])continue;
          let end=1;queue[0]=start;visited[start]=1;
          const visit=j=>{if(!visited[j]){visited[j]=1;queue[end++]=j}};
          for(let pos=0;pos<end;pos++){
            const j=queue[pos],x=j%w;
            if(x>0)visit(j-1);if(x<w-1)visit(j+1);
            if(j>=w)visit(j-w);if(j+w<w*h)visit(j+w);
          }
          if(end>silhouette.length)silhouette=queue.slice(0,end);
        }
        visited.fill(0);
        for(const j of silhouette)visited[j]=1;
        let tail=0;
        const exterior=j=>{if(!visited[j]){visited[j]=1;queue[tail++]=j}};
        for(let x=0;x<w;x++){exterior(x);exterior((h-1)*w+x)}
        for(let y=0;y<h;y++){exterior(y*w);exterior(y*w+w-1)}
        for(let pos=0;pos<tail;pos++){
          const j=queue[pos],x=j%w;rgba[j*4+3]=0;
          if(x>0)exterior(j-1);if(x<w-1)exterior(j+1);
          if(j>=w)exterior(j-w);if(j+w<w*h)exterior(j+w);
        }
        cc.putImageData(pixels,0,0);return cut;
      });
    }
    const shade=canvas(im.width,im.height),sc=shade.getContext('2d');
    sc.drawImage(im,0,0);const pixels=sc.getImageData(0,0,im.width,im.height),a=pixels.data;
    const base=[a[0],a[1],a[2]];
    for(let i=0;i<a.length;i+=4){
      const isRoom=Math.abs(a[i]-base[0])+Math.abs(a[i+1]-base[1])+Math.abs(a[i+2]-base[2])>45;
      a[i]=35;a[i+1]=28;a[i+2]=65;a[i+3]=isRoom?95:0;
    }
    sc.putImageData(pixels,0,0);images.set('shade:'+key+':'+tone,shade);
  }
  // Rooms enlarged with coins (room-expansion.js). The floor is a grid of equal blocks: the base room is
  // 2 x 2 blocks (half the long side by half the depth = 2평 each) and a block can be added on any open side
  // of the floor, in front (+y) or to the right (+x), never behind the walls. The background is regenerated
  // pixel by pixel: every pixel finds the closest surface of the new shape (floor, left or back wall, a front
  // or right edge) and copies the matching spot of the original art, so colours, outlines and pixel size stay
  // as drawn. The left wall follows the first column and the back wall the first row.
  const roomSources=new Map(),expansions=new Map(),grownData=new Map(),OUTLINE=-2;
  const plansFor=room=>typeof RoomExpansion==='undefined'?null:RoomExpansion[room];
  // Floor geometry is shared with the purchase and loft rules.
  function blockSize(room){
    return plansFor(room)?.block||null;
  }
  const cellKey=(cx,cy)=>cx+','+cy;
  // The blocks of the floor: the base 2 x 2 plus the bought ones ([cx,cy] pairs).
  function floorCells(room,bought){
    const cells=new Set(RoomExpansion.shrink.base);
    for(const [cx,cy] of bought||[])if(Number.isInteger(cx)&&Number.isInteger(cy)&&cx>=0&&cy>=0)cells.add(cellKey(cx,cy));
    return cells;
  }
  // How far the walls run: the left wall along the unbroken first column, the back wall along the first row.
  function wallRuns(cells){
    let rows=0,cols=0;
    while(cells.has(cellKey(0,rows)))rows++;
    while(cells.has(cellKey(cols,0)))cols++;
    return {rows,cols};
  }
  const wallHeights=new Map();
  function wallHeight(room){
    if(wallHeights.has(room))return wallHeights.get(room);
    const R=data.rooms[room].pink,im=roomSources.get(room).tones.pink;
    const read=canvas(im.width,im.height).getContext('2d');read.drawImage(im,0,0);
    const x=R.ox-2*R.D+3,floor=R.oy+R.D+(x-R.ox+2*R.D)/2,px=read.getImageData(x,0,1,im.height).data;
    const matte=[px[0],px[1],px[2]];let top=Math.floor(floor);
    while(top>0&&Math.abs(px[(top-1)*4]-matte[0])+Math.abs(px[(top-1)*4+1]-matte[1])+Math.abs(px[(top-1)*4+2]-matte[2])>12)top--;
    const height=(floor-top)/data.zf;
    wallHeights.set(room,height);
    return height;
  }
  // For each pixel of the larger canvas: the source pixel index in the original art, -1 for the backdrop,
  // or OUTLINE for an open edge that faces away (no wall and no matching edge in the original art).
  function floorMap(room,cells,pad,srcW,srcH){
    const R=data.rooms[room].pink,{ox,oy,W,D}=R,zf=data.zf,{w:cw,d:cd}=blockSize(room),H=wallHeight(room);
    const has=(cx,cy)=>cells.has(cellKey(cx,cy)),{rows,cols}=wallRuns(cells);
    const Lend=rows*cd,Bend=cols*cw,Ex=pad.x,Ey=pad.y;
    const w=srcW+2*Ex+2*Ey,h=srcH+Ex+Ey,X0=ox+2*Ey,map=new Int32Array(w*h);
    let maxCx=0,maxCy=0;for(const k of cells){const [cx,cy]=k.split(',').map(Number);maxCx=Math.max(maxCx,cx);maxCy=Math.max(maxCy,cy)}
    // Copy phase along one axis: next to the far edge borrow the original edge, at the wall keep the wall,
    // otherwise borrow the inner half of the original so no original edge shows inside the new floor.
    const phase=(v,cell,size,full,edge)=>{
      if(edge&&v>(cell+1)*size-2)return (cell+1)*size-full;
      const period=full/2;
      return v<=full-2?0:period*Math.ceil((v-(full-2))/period);
    };
    for(let Y=0;Y<h;Y++)for(let X=0;X<w;X++){
      const a=(X-X0)/2,b=Y-oy;
      let z=-Infinity,sx=0,sy=0,tag=null;
      const offer=(zz,x,y,t=null)=>{if(zz>z){z=zz;sx=x;sy=y;tag=t}};
      // Floor top (z = 0).
      const x0=(a+b)/2,y0=(b-a)/2;
      if(x0>=0&&y0>=0){
        const cx=Math.min(Math.floor(x0/cw),Math.max(0,Math.ceil(x0/cw)-1)),cy=Math.min(Math.floor(y0/cd),Math.max(0,Math.ceil(y0/cd)-1));
        if(has(cx,cy)){
          const openX=x0<cx*cw+.6&&!has(cx-1,cy)&&!(cx===0&&y0<=Lend),openY=y0<cy*cd+.6&&!has(cx,cy-1)&&!(cy===0&&x0<=Bend);
          offer(0,phase(x0,cx,cw,W,!has(cx+1,cy)),phase(y0,cy,cd,D,!has(cx,cy+1)),openX||openY?OUTLINE:null);
        }
      }
      // Walls continued along the first column (left wall, x = 0) and the first row (back wall, y = 0).
      if(Lend>D){
        const yw=-a,zw=(yw-b)/zf;
        if(yw>D-2&&yw<=Lend+4&&zw>=-8&&zw<=H+6)offer(zw,0,yw>Lend-2?Lend-D:(D/2)*Math.ceil((yw-(D-2))/(D/2)));
      }
      if(Bend>W){
        const xw=a,zw=(xw-b)/zf;
        if(xw>W-2&&xw<=Bend+4&&zw>=-8&&zw<=H+6)offer(zw,xw>Bend-2?Bend-W:cw*Math.ceil((xw-(W-2))/cw),0);
      }
      // Edges facing the viewer, below the floor: the front (+y) and right (+x) sides of each block.
      // They reach a hair above the floor so the edge row is never left empty; the floor wins where it exists.
      for(let cy=Math.max(0,Math.ceil((y0-4*zf)/cd)-1);cy<=Math.min(maxCy,Math.floor((y0+.375*zf)/cd)-1);cy++){
        const ye=(cy+1)*cd,x=a+ye,zz=(a+2*ye-b)/zf,cx=Math.floor(x/cw);
        if(zz>=.75||zz<-8||x<0||!has(cx,cy)||has(cx,cy+1))continue;
        const open=x<cx*cw+.6&&!has(cx-1,cy)&&cx>0;
        offer(Math.min(zz,-1e-3),phase(x,cx,cw,W,!has(cx+1,cy)),ye-D,open?OUTLINE:null);
      }
      for(let cx=Math.max(0,Math.ceil((x0-4*zf)/cw)-1);cx<=Math.min(maxCx,Math.floor((x0+.375*zf)/cw)-1);cx++){
        const xe=(cx+1)*cw,y=xe-a,zz=(xe+y-b)/zf,cy=Math.floor(y/cd);
        if(zz>=.75||zz<-8||y<0||!has(cx,cy)||has(cx+1,cy))continue;
        const open=y<cy*cd+.6&&!has(cx,cy-1)&&cy>0;
        offer(Math.min(zz,-1e-3),xe-W,phase(y,cy,cd,D,!has(cx,cy+1)),open?OUTLINE:null);
      }
      const i=Y*w+X;
      if(tag===OUTLINE){map[i]=OUTLINE;continue}
      // The source point is (x - sx, y - sy): on screen that is 2(sy - sx) across and -(sx + sy) down.
      const u=X-2*Ey+2*(sy-sx),v=Y-sx-sy;
      map[i]=u<0||v<0||u>=srcW||v>=srcH?-1:v*srcW+u;
    }
    return {map,w,h,Ex,Ey};
  }
  function applyMap(src,{map,w,h},opaque,outline){
    const read=canvas(src.width,src.height).getContext('2d');read.drawImage(src,0,0);
    const a=read.getImageData(0,0,src.width,src.height).data,out=new ImageData(w,h),o=out.data;
    const matte=opaque?[a[0],a[1],a[2],a[3]]:[0,0,0,0],line=opaque?outline:[0,0,0,0];
    for(let i=0;i<map.length;i++){
      const j=map[i];
      if(j===-1)o.set(matte,i*4);else if(j===OUTLINE)o.set(line,i*4);
      else{const k=j*4;o[i*4]=a[k];o[i*4+1]=a[k+1];o[i*4+2]=a[k+2];o[i*4+3]=a[k+3]}
    }
    const c=canvas(w,h);c.getContext('2d').putImageData(out,0,0);return c;
  }
  // The dark outline under the original front edge, used for open edges that face away.
  function outlineColor(room,im){
    const R=data.rooms[room].pink,read=canvas(im.width,im.height).getContext('2d');read.drawImage(im,0,0);
    const x=R.ox+2*(R.W/2-R.D),col=read.getImageData(x,0,1,im.height).data;
    let best=[34,24,36,255],dark=Infinity;
    for(let y=R.oy+R.W/2+R.D;y<im.height;y++){const s=col[y*4]+col[y*4+1]+col[y*4+2];if(col[y*4+3]>200&&s<dark){dark=s;best=[col[y*4],col[y*4+1],col[y*4+2],255]}}
    return best;
  }
  // Older saves: {left,right} blocks in front of each half become cells in the first two columns.
  function boughtCells(shape){
    if(Array.isArray(shape?.cells))return shape.cells;
    const cells=[];
    for(let i=0;i<(shape?.left|0);i++)cells.push([0,2+i]);
    for(let i=0;i<(shape?.right|0);i++)cells.push([1,2+i]);
    return cells;
  }
  // The open blocks next to the floor that can be added (never behind a wall: cx, cy >= 0).
  function freeNeighbours(room,cells){
    const limit=plansFor(room).maxCellCoordinate;
    const out=new Map();
    for(const k of cells){
      const [cx,cy]=k.split(',').map(Number);
      for(const [nx,ny] of [[cx+1,cy],[cx,cy+1],[cx-1,cy],[cx,cy-1]])
        if(nx>=0&&ny>=0&&nx<=limit&&ny<=limit&&!cells.has(cellKey(nx,ny)))out.set(cellKey(nx,ny),[nx,ny]);
    }
    return [...out.values()].sort((p,q)=>p[1]-q[1]||p[0]-q[0]);
  }
  // shape: {cells:[[cx,cy],...]} bought (or the older {left,right}); plan: null, or the list of chosen
  // cell keys while choosing (expansion mode). In expansion mode the canvas leaves room for one more block.
  function setExpansion(room,shape,plan=null){
    const size=blockSize(room);
    if(!size||!roomSources.has(room)){expansions.delete(room);return false}
    const bought=boughtCells(shape),cells=floorCells(room,bought);

    const R=data.rooms[room].pink;
    let maxX=R.W,maxY=R.D;
    const reach=[...cells].map(k=>k.split(',').map(Number)).concat(plan?freeNeighbours(room,cells):[]);
    for(const [cx,cy] of reach){maxX=Math.max(maxX,(cx+1)*size.w);maxY=Math.max(maxY,(cy+1)*size.d)}
    const pad={x:maxX-R.W,y:maxY-R.D},key=room+'|'+[...cells].sort().join(';')+'|'+pad.x+','+pad.y;
    if(!grownData.has(key)){
      const source=roomSources.get(room),first=Object.values(source.tones)[0];
      const shapeMap=floorMap(room,cells,pad,first.width,first.height),line=outlineColor(room,first);
      const overlay=applyMap(source.overlay,shapeMap,false,line);
      for(const [tone,im] of Object.entries(source.tones))installRoom(key,tone,applyMap(im,shapeMap,true,line),overlay);
      const {rows,cols}=wallRuns(cells);
      let W=R.W,D=R.D;for(const k of cells){const [cx,cy]=k.split(',').map(Number);W=Math.max(W,(cx+1)*size.w);D=Math.max(D,(cy+1)*size.d)}
      grownData.set(key,{...R,src:undefined,woodOverlay:undefined,ox:R.ox+2*pad.y,W,D,cells,block:size,
        walls:{left:rows*size.d,back:cols*size.w},bought:bought.map(c=>[...c]),pad,wall:wallHeight(room)});
    }
    const base=grownData.get(key),planKey=key+'#'+(plan?[...plan].sort().join(';'):'');
    if(plan)grownData.set(planKey,{...base,plan:new Set(plan)});
    expansions.set(room,plan?planKey:key);return true;
  }
  const viewKey=room=>(expansions.get(room)||room).replace(/#.*$/,'');
  // Bought blocks of a room ([cx,cy] pairs beyond the base 2 x 2).
  const blocksOf=room=>(roomData(room).bought||[]).map(c=>[...c]);
  // Extra canvas on each side, for the camera bounds.
  const expansionOf=room=>roomData(room).pad||{x:0,y:0};
  // Is the grid point on floor that exists? Rooms without blocks are a full rectangle.
  function onFloor(room,x,y){
    const R=roomData(room);
    if(!R.cells)return x>=0&&y>=0&&x<=R.W&&y<=R.D;
    return R.cells.has(cellKey(Math.floor(x/R.block.w),Math.floor(y/R.block.d)));
  }
  // Does a footprint lie wholly on existing floor (and wall pieces on the wall that is there)?
  function fitsFloor(room,o,x=o.x,y=o.y){
    const R=roomData(room);
    if(!R.cells)return true;
    const {w,d}=dims(o),{w:bw,d:bd}=R.block;
    if(x<0||y<0||x+w>R.W||y+d>R.D)return false;
    for(let cx=Math.floor(x/bw);cx*bw<x+w;cx++)for(let cy=Math.floor(y/bd);cy*bd<y+d;cy++)
      if(!R.cells.has(cellKey(cx,cy)))return false;
    if(isWall(o))return o.f?y+d<=R.walls.left:x+w<=R.walls.back;
    return true;
  }
  // ── Loft (복층) ─────────────────────────────────────────────────────────────────────────────────────
  // A loft is a raised floor over some blocks along the back walls, reached by a straight stair. Its height is a
  // share of the wall (room-expansion.js loft.height). Everything is drawn in the room's own grid and projection:
  // the deck top re-uses the floor art lifted to the loft height, and each stair step is a box standing on the
  // ground floor, so the first step sits on the floor and the last step's top is level with the loft.
  const lofts=new Map();
  // A loft switched off in room-expansion.js is not drawn and cannot be planned.
  const loftConfig=room=>{const c=plansFor(room)?.loft;return c&&c.enabled!==false?c:null};
  const loftHeight=room=>loftConfig(room)?Math.round(wallHeight(room)*loftConfig(room).height):0;
  const LOFT_SLAB=3,LOFT_RAIL=8;
  // The stair footprint for {x,y,dir}: 'front' climbs toward -y onto a loft edge at y; 'right' toward -x onto x.
  function stairBox(room,stair){
    const c=loftConfig(room).stair,run=c.steps*c.tread;
    return stair.dir==='right'?{x0:stair.x,x1:stair.x+run,y0:stair.y,y1:stair.y+c.width}
      :{x0:stair.x,x1:stair.x+c.width,y0:stair.y,y1:stair.y+run};
  }
  // The free square where a character steps on or off the stair: in front of the bottom step, or beside it.
  function stairEntries(room,stair){
    const b=stairBox(room,stair),e=8;
    return stair.dir==='right'?[{x0:b.x1,x1:b.x1+e,y0:b.y0,y1:b.y1},{x0:b.x1-e,x1:b.x1,y0:b.y1,y1:b.y1+e}]
      :[{x0:b.x0,x1:b.x1,y0:b.y1,y1:b.y1+e},{x0:b.x1,x1:b.x1+e,y0:b.y1-e,y1:b.y1}];
  }
  // loft: {cells:[[cx,cy],...], stair:{x,y,dir}}; preview: null, or {valid} while it is being planned.
  function setLoft(room,loft,preview=null){
    if(!loft?.cells?.length||!loftConfig(room)||!roomSources.has(room)){lofts.delete(room);return false}
    lofts.set(room,{cells:new Set(loft.cells.map(([x,y])=>cellKey(x,y))),list:loft.cells.map(c=>[...c]),z:loftHeight(room),
      stair:loft.stair?{...loft.stair,...stairBox(room,loft.stair)}:null,preview,view:lofts.get(room)?.view||'all'});
    return true;
  }
  const loftOf=room=>lofts.get(room)||null;
  function floorCellSet(room){return roomData(room).cells||floorCells(room,[])}
  // Every grid cell under a rectangle is ground floor and (unless allowed) not under the loft.
  function rectOnGround(room,r,loftCells){
    const {w:bw,d:bd}=blockSize(room),floor=floorCellSet(room);
    if(r.x0<0||r.y0<0)return false;
    for(let cx=Math.floor(r.x0/bw);cx*bw<r.x1;cx++)for(let cy=Math.floor(r.y0/bd);cy*bd<r.y1;cy++){
      const k=cellKey(cx,cy);if(!floor.has(k)||loftCells?.has(k))return false;
    }
    return true;
  }
  const rectsMeet=(a,b)=>a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0;
  const itemRect=o=>{const {w,d}=dims(o);return {x0:o.x,x1:o.x+w,y0:o.y,y1:o.y+d}};
  // Places a stair can land on: along every open front or right edge of the loft, every 4 grid units.
  // The stair along the left wall (as in the design) comes first.
  function stairSpots(room,cells){
    const loftCells=new Set(cells.map(([x,y])=>cellKey(x,y))),{w:cw,d:cd}=blockSize(room),c=loftConfig(room).stair,floor=floorCellSet(room),spots=[];
    for(const [cx,cy] of cells){
      if(floor.has(cellKey(cx,cy+1))&&!loftCells.has(cellKey(cx,cy+1)))
        for(let x=cx*cw;x+c.width<=(cx+1)*cw;x+=4)spots.push({x,y:(cy+1)*cd,dir:'front'});
      if(floor.has(cellKey(cx+1,cy))&&!loftCells.has(cellKey(cx+1,cy)))
        for(let y=cy*cd;y+c.width<=(cy+1)*cd;y+=4)spots.push({x:(cx+1)*cw,y,dir:'right'});
    }
    return spots.sort((a,b)=>(a.dir==='front'?0:1)-(b.dir==='front'?0:1)||a.x-b.x||a.y-b.y);
  }
  // Why a stair cannot go there, or '' when it can.
  function stairIssue(room,cells,stair,items){
    const loftCells=new Set(cells.map(([x,y])=>cellKey(x,y))),box=stairBox(room,stair);
    if(!rectOnGround(room,box,loftCells))return '계단이 바닥 밖이나 복층 아래로 들어가요.';
    const blocking=r=>items.find(o=>products[o.k]&&products[o.k].layer&&!isWall(o)&&rectsMeet(itemRect(o),r));
    const hit=blocking(box);
    if(hit)return (products[hit.k].catalogFamily||products[hit.k].n)+'이(가) 계단 자리를 막고 있어요.';
    if(!stairEntries(room,stair).some(r=>rectOnGround(room,r,loftCells)&&!blocking(r)))return '계단 입구 앞에 설 자리가 없어요.';
    return '';
  }
  // Is a block free for a loft deck above it: nothing on the ground floor under it reaches the deck height?
  function deckClear(room,cx,cy,items=[]){
    const {w:bw,d:bd}=blockSize(room),r={x0:cx*bw,x1:(cx+1)*bw,y0:cy*bd,y1:(cy+1)*bd},z=loftHeight(room);
    return !items.some(o=>o.lv!==2&&products[o.k]?.layer&&!isWall(o)&&rectsMeet(itemRect(o),r)&&topElevation(room,o)>z-LOFT_SLAB);
  }
  // 복층 만들기: every 2평 block along the walls (the left wall runs down the first column, the back wall along the
  // first row) where a stair can come down onto open ground. Each start keeps its stair spots; the free one comes first.
  function loftStarts(room,items=[]){
    const floor=floorCellSet(room),{rows,cols}=wallRuns(floor),out=[],seen=new Set();
    const wall=[];for(let x=0;x<cols;x++)wall.push([x,0]);for(let y=1;y<rows;y++)wall.push([0,y]);
    for(const [cx,cy] of wall){
      const k=cellKey(cx,cy);if(seen.has(k)||!floor.has(k)||!deckClear(room,cx,cy,items))continue;seen.add(k);
      const spots=stairSpots(room,[[cx,cy]]),free=spots.filter(sp=>!stairIssue(room,[[cx,cy]],sp,items));
      if(free.length)out.push({cell:[cx,cy],spots:[...free,...spots.filter(sp=>!free.includes(sp))]});
    }
    return out;
  }
  // Does a footprint lie wholly on the loft deck?
  function fitsLoft(room,o,x=o.x,y=o.y,padding=0){
    const L=lofts.get(room);if(!L)return false;
    const {w,d}=dims(o),{w:bw,d:bd}=blockSize(room);
    if(x-padding<0||y-padding<0)return false;
    for(let cx=Math.floor((x-padding)/bw);cx*bw<x+w+padding;cx++)for(let cy=Math.floor((y-padding)/bd);cy*bd<y+d+padding;cy++)if(!L.cells.has(cellKey(cx,cy)))return false;
    return true;
  }
  // Does a ground item reach up into the loft deck above it?
  function hitsLoftDeck(room,o){
    const L=lofts.get(room);if(!L||o.lv===2||!products[o.k].layer||isWall(o))return false;
    const r=itemRect(o),{w:bw,d:bd}=blockSize(room);
    let under=false;
    for(const [cx,cy] of L.list)if(rectsMeet(r,{x0:cx*bw,x1:(cx+1)*bw,y0:cy*bd,y1:(cy+1)*bd}))under=true;
    return under&&topElevation(room,o)>L.z-LOFT_SLAB;
  }
  // 'all' shows both floors; 'ground' lifts the loft away (its stair footprint stays marked on the floor);
  // 'loft' dims the ground floor so the deck can be furnished.
  function setLoftView(room,view){const L=lofts.get(room);if(L)L.view=view}
  // In the 1층 view the stair's floor is outlined only while furniture is being placed (nothing can stand there);
  // just looking at the room, and on the home card, the floor stays clean.
  let stairMarks=false;
  function setStairMarks(on){stairMarks=!!on}
  const loftView=room=>lofts.get(room)?.view||'all';
  // Most loft blocks allowed: 40% of the ground floor, rounded down to whole blocks.
  function loftLimit(room){return Math.floor(floorCellSet(room).size*.4)}
  // Open floor blocks where the loft can grow next: any ground block sharing a side with the loft (along a wall or
  // turning out into the room), not over the stair and with nothing tall underneath.
  function loftGrowth(room,cells,items=[]){
    const L=lofts.get(room),floor=floorCellSet(room),{w:bw,d:bd}=blockSize(room),have=new Set(cells.map(([x,y])=>cellKey(x,y)));
    const stairCells=new Set();
    if(L?.stair)for(let cx=Math.floor(L.stair.x0/bw);cx*bw<L.stair.x1;cx++)for(let cy=Math.floor(L.stair.y0/bd);cy*bd<L.stair.y1;cy++)stairCells.add(cellKey(cx,cy));
    const out=new Map();
    for(const [cx,cy] of cells)for(const [nx,ny] of [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]]){
      const k=cellKey(nx,ny);
      if(nx>=0&&ny>=0&&floor.has(k)&&!have.has(k)&&!stairCells.has(k)&&deckClear(room,nx,ny,items))out.set(k,[nx,ny]);
    }
    return [...out.values()].sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
  }
  // Ground pieces the loft adds, for placement: the stair blocks the floor it stands on.
  function loftObstacle(room,o){
    const L=lofts.get(room);
    if(!L?.stair||!products[o.k]?.layer||isWall(o))return '';
    return rectsMeet(itemRect(o),L.stair)?'계단':'';
  }
  async function load(rooms=Object.keys(data.rooms)) {
    const icon=canvas(20,24),brush=icon.getContext('2d');
    brush.fillStyle='#463749';brush.fillRect(1,1,18,22);
    brush.fillStyle='#aebfc1';brush.fillRect(3,3,14,18);
    brush.fillStyle='#f5eede';brush.fillRect(5,5,10,8);
    brush.fillStyle='#54666c';brush.fillRect(7,16,6,2);
    images.set('appl:camera_generic',prepareSprite(icon,{ax:10,ay:21},false));
    const jobs=[];
    if(Object.values(decor).some(g=>g.variants)&&!furnitureAtlas){
      furnitureAtlas=new Image();furnitureAtlas.src='/furniture-atlas.png';
      jobs.push(furnitureAtlas.decode().catch(error=>{furnitureAtlas=null;throw error}));
    }else if(furnitureAtlas)jobs.push(furnitureAtlas.decode());
    for (const [group,entries] of Object.entries(data.sprites)) {
      for (const key of Object.keys(entries)) jobs.push((async()=>{
        if(Object.getOwnPropertyDescriptor(entries,key).get){
          lazyImages.set(group+':'+key,()=>{
            const art=entries[key];
            return prepareSprite(art.canvas,art,true);
          });
          return;
        }
        const sp=entries[key];
        const im=await loadPNG(sp.src);
        const appliance=group==='appl'||products[key.replace(/_rear$/,'')]?.c==='가전';
        lazyImages.set(group+':'+key,()=>prepareSprite(im,sp,appliance));
        for(const [sku,g] of Object.entries(decor)){
          if(key!==g.base&&key!==g.base+'_rear')continue;
          lazyImages.set(group+':'+key.replace(g.base,sku),()=>{
            const brush=canvas(im.width,im.height).getContext('2d');
            brush.drawImage(im,0,0);
            const pixels=brush.getImageData(0,0,im.width,im.height),a=pixels.data;
            for(let i=0;i<a.length;i+=4){
              if(a[i+3]===0)continue;
              const light=.30*a[i]+.59*a[i+1]+.11*a[i+2];
              a[i]=light*1.08+11;a[i+1]=light*.81+7;a[i+2]=light*.65+16;
            }
            brush.putImageData(pixels,0,0);
            return prepareSprite(brush.canvas,sp,false);
          });
        }
      })());
    }
    for (const room of rooms){
      const tones=data.rooms[room];
      const overlay=loadPNG(tones.pink.woodOverlay);
      for (const [tone,entry] of Object.entries(tones)) jobs.push((async()=>{
        const im=await loadPNG(entry.src),wood=await overlay;
        if(!roomSources.has(room))roomSources.set(room,{tones:{},overlay:wood});
        roomSources.get(room).tones[tone]=im;
        installRoom(room,tone,im,wood);
      })());
    }
    await Promise.all(jobs);
    for(const room of rooms)if(plansFor(room)&&!expansions.has(room))setExpansion(room,null);
  }
  const sprite=(k,t)=>imageFor(t+':'+k)||imageFor('appl:'+k);
  const bg=(r,t)=>images.get(viewKey(r)+':'+t);
  const roomData=r=>grownData.get(expansions.get(r))||data.rooms[r].pink;
  // Fronts point along +Y, -X, -Y and +X, clockwise on the floor.
  const heading=o=>o.turn??(o.f?3:0);
  const floorDirections=[[0,1],[-1,0],[0,-1],[1,0]];
  const frontStep=turn=>floorDirections[turn];
  const robotSpeed=.005; // room grid units per millisecond
  function robotLegPosition(leg,now){
    const t=Math.max(0,Math.min(1,(now-leg.t0)/(leg.t1-leg.t0)));
    return {x:Math.round(leg.x0+(leg.x1-leg.x0)*t),y:Math.round(leg.y0+(leg.y1-leg.y0)*t),arrived:t>=1};
  }

  const robotTravel=8;
  const directionGuideProducts=new Set(['vacuum','robot_vacuum','puri_p','puri_m','puri_b','tower_ac']);
  const rear=o=>heading(o)===1||heading(o)===2;
  const storedViews=new Map();
  function storedSprite(o){
    const item=products[o.k];
    if(typeof ProductCatalog==='undefined'||!ProductCatalog.storedSprites?.()||!ProductCatalog.hasModel(o.k)||ProductCatalog.reviewedArt(o.k))return;
    const part=item.hasDock&&['mobile','station'].includes(o.robotPart)?o.robotPart+'-':'';
    const view=part+(rear(o)?'rear':'front'),key=o.k+'|'+view;
    if(!storedViews.has(key)){
      storedViews.set(key,null);
      const query=new URLSearchParams({...ProductCatalog.spriteModel(o.k),view});
      fetch('/api/catalog/sprite?'+query).then(async response=>{
        if(!response.ok){if(response.status!==404)throw Error('sprite fetch');return;}
        const meta=JSON.parse(response.headers.get('X-Sprite-Meta'));
        const im=await createImageBitmap(await response.blob());
        try{
          if(im.width===meta.w&&im.height===meta.h){
            storedViews.set(key,prepareSprite(im,meta,false));
          }
        }
        finally{im.close();}
      }).catch(()=>setTimeout(()=>storedViews.delete(key),30000));
    }
    return storedViews.get(key);
  }
  function orientedSprite(o,t){
    if(decor[o.k]?.variants)return artSprite(o,decor[o.k],t);
    if(o.k==='bed')return bedSprite(o,t);
    const stored=storedSprite(o);
    if(stored)return stored;
    const reviewed=typeof ProductCatalog!=='undefined'&&ProductCatalog.reviewedArt?.(o.k);
    const base=familySprite(o,t), item=products[o.k];
    const back=rear(o)&&reviewed?.rear;
    const sameCabinet=item.catalogFamily==='로봇청소기'&&!item.hasDock;
    const art=back||((!rear(o)||sameCabinet||item.spriteKey==='camera_generic'||item.catalogFamily==='조명')&&reviewed);
    if(!art||!base)return base;
    const key='reviewed:'+o.k+':'+t+':'+(back?'rear:':'front:')+reviewed.artVersion;
    if(!images.has(key))images.set(key,reviewedSprite(item,base,art,back?reviewed:art));
    return images.get(key);
  }
  function reviewedSprite(item,base,art,reference){
    const generic=item.spriteKey==='camera_generic';
    const light=item.catalogFamily==='조명';
    const artWidth=art.naturalWidth||art.width,artHeight=art.naturalHeight||art.height;
    const refWidth=reference.naturalWidth||reference.width,refHeight=reference.naturalHeight||reference.height;
    const c=light?canvas(artWidth,artHeight):generic?canvas(39,48):canvas(base?.w||artWidth,base?.h||artHeight);
    const ctx=c.getContext('2d');
    // Screen and door metadata are stored in source pixels, independent of gallery CSS.
    const ratio=Math.min(c.width/refWidth,c.height/refHeight);
    const w=Math.max(1,Math.round(refWidth*ratio)),h=Math.max(1,Math.round(refHeight*ratio));
    const left=Math.floor((c.width-w)/2),top=c.height-h;
    const scaleX=w/artWidth,scaleY=h/artHeight;
    ctx.imageSmoothingEnabled=false;ctx.drawImage(art,left,top,w,h);
    const scaleEdge=edge=>edge.map(([x,y])=>[left+x*scaleX,top+y*scaleY]);
    const glass=art.glass?{top:scaleEdge(art.glass.top),bottom:scaleEdge(art.glass.bottom)}:null;
    const fridgeDoors=art.fridgeDoors?.map(([lx,lt,lb,rx,rt,rb,hinge])=>[
      left+lx*scaleX,top+lt*scaleY,top+lb*scaleY,left+rx*scaleX,top+rt*scaleY,top+rb*scaleY,hinge
    ]);
    const washerInteraction=reference.washerInteraction&&{
      washerTopLoad:true,
      washerLid:art.washerInteraction?.washerLid&&Object.fromEntries(
        Object.entries(art.washerInteraction.washerLid).map(([part,point])=>[part,scaleEdge([point])[0]]))
    };
    let anchor=base;
    if(light||!base)anchor={ax:Math.floor(c.width/2),ay:c.height-1};
    // The reviewed cleaner's wheels meet the center of the floor tile.
    // Legacy atlas origins sit at the tile's back corner.
    if(generic)anchor={ax:Math.round(c.width/2),ay:c.height-1-(item.w+item.d)/2};
    const points={};
    for(const key of ['drumCenter','mistOutlet','outlet']){
      if(art[key])points[key]=scaleEdge([art[key]])[0].map(Math.round);
    }
    const sprite=prepareSprite(c,{...anchor,...points,glass,fridgeDoors,washerInteraction,motorMarks:reference.motorMarks,reviewed:true},false);
    sprite.drumCenterOverride=Boolean(points.drumCenter);
    return sprite;
  }
  function familySprite(o,t){
    const item=products[o.k],part=item.hasDock&&(o.robotPart==='station'||o.robotPart==='mobile')?'_'+o.robotPart:'';
    const key=(item.spriteKey||o.k)+part;
    if(item.airAppearance){
      const cacheKey='climate:'+item.airAppearance+':'+rear(o);
      if(!images.has(cacheKey)){
        const raw=CatalogArt.airConditioner(item.airAppearance,rear(o));
        images.set(cacheKey,prepareSprite(raw.canvas,raw,false));
      }
      return images.get(cacheKey);
    }
    if(item.body&&!item.nativeWasher){
      const back=rear(o),cacheKey=key+(back?'_rear':'');
      if(!images.has(cacheKey)){
        const raw=CatalogArt.renderBody(item,back);
        images.set(cacheKey,prepareSprite(raw.canvas,raw,false));
      }
      return images.get(cacheKey);
    }
    return (rear(o)&&sprite(key+'_rear',t))||sprite(key,t);
  }
  function turnTo(room,o,turn){
    const old=dims(o),wasFlipped=o.f;
    const origin=o.rotationOrigin;
    const useOrigin=origin && origin.atX===o.x && origin.atY===o.y &&
      Number.isFinite(origin.x) && Number.isFinite(origin.y);
    const cx=useOrigin?origin.x:o.x+Math.floor(old.w/2);
    const cy=useOrigin?origin.y:o.y+Math.floor(old.d/2);
    delete o.rotationOrigin;
    o.turn=(turn+4)%4;o.f=o.turn%2;
    const next=dims(o);
    if(isWall(o)&&Boolean(wasFlipped)!==Boolean(o.f)){
      // Carry the mounting point to the same relative position on the other wall.
      const {W,D}=roomData(room);
      if(o.f){o.y=Math.round(o.x/Math.max(1,W-old.w)*(D-next.d));o.x=0}
      else{o.x=Math.round(o.y/Math.max(1,D-old.d)*(W-next.w));o.y=0}
    }else if(!isWall(o)){
      o.x=cx-Math.floor(next.w/2);o.y=cy-Math.floor(next.d/2);
      const wantedX=o.x,wantedY=o.y;
      clamp(room,o);
      if(o.x!==wantedX||o.y!==wantedY)o.rotationOrigin={x:cx,y:cy,atX:o.x,atY:o.y};
    }
  }
  function center(o){
    const {w,d}=dims(o);return {x:o.x+w/2,y:o.y+d/2};
  }
  function facingScreen(o,items){
    const p=center(o);
    let delta=null,best=Infinity;
    for(const tv of items){
      if(!['tvset','standbyme'].includes(products[tv.k].behaviorKey||tv.k))continue;
      const q=center(tv),dx=q.x-p.x,dy=q.y-p.y,dist=dx*dx+dy*dy;
      if(dist<best){best=dist;delta={dx,dy}}
    }
    if(!delta)return null;
    const {dx,dy}=delta;
    return Math.abs(dx)>Math.abs(dy)?(dx<0?1:3):(dy<0?2:0);
  }
  function dims(o) {
    const item=products[o.k];
    const {w,d}=item.previousFootprint&&o.id!=null&&!o.artVersion?item.previousFootprint:item;
    return o.f ? {w:d,d:w} : {w,d};
  }
  function adjustableHeight(item){
    return Boolean(item&&(item.wall||CatalogArt.standlessTV(item)));
  }
  function footprintsOverlap(a,b){
    const left=dims(a),right=dims(b);
    return a.x<b.x+right.w&&a.x+left.w>b.x&&a.y<b.y+right.d&&a.y+left.d>b.y;
  }
  // The floor rectangle the drawing really covers. Generated art reports its own base inside
  // the footprint, so transparent margins around a narrow body are not counted. Hand-drawn
  // sprites fill their footprint. A flipped item swaps the sprite's x and y on the floor.
  function body(o){
    const item=products[o.k],{w,d}=dims(o),base=orientedSprite(o,'pink').base;
    if(!base)return {x0:o.x,x1:o.x+w,y0:o.y,y1:o.y+d};
    const ox=o.x+(w-(o.f?item.d:item.w))/2,oy=o.y+(d-(o.f?item.w:item.d))/2;
    return o.f?{x0:ox+base.y0,x1:ox+base.y1,y0:oy+base.x0,y1:oy+base.x1}
      :{x0:ox+base.x0,x1:ox+base.x1,y0:oy+base.y0,y1:oy+base.y1};
  }
  // Bodies that only touch, or meet within half a cell of grid rounding, do not collide.
  const bodyTolerance=.5;
  function bodiesOverlap(a,b){
    const p=body(a),q=body(b);
    return p.x0<q.x1-bodyTolerance&&p.x1>q.x0+bodyTolerance&&p.y0<q.y1-bodyTolerance&&p.y1>q.y0+bodyTolerance;
  }
  function topElevation(room,o){
    return elevation(room,o)+orientedSprite(o,'pink').heightPx/data.zf;
  }
  function placementBlocker(o,items,room='B'){
    const product=products[o.k],bottom=elevation(room,o);
    return items.find(p=>{
      if(p===o||(o.id!=null&&p.id===o.id)||ProductCatalog.componentOnly(p.k))return false;
      if((p.lv===2||o.lv===2)&&!lofts.get(room))return false;
      const other=products[p.k];
      if(product.layer!==other.layer||!footprintsOverlap(o,p)||!bodiesOverlap(o,p))return false;
      if(!product.layer)return true;
      if(restsOn(room,o,p)||restsOn(room,p,o))return false;
      const otherBottom=elevation(room,p);
      return bottom===otherBottom||(bottom<topElevation(room,p)&&otherBottom<topElevation(room,o));
    });
  }
  // A straight sweep of a rectangular base is itself a rectangle. Touching an
  // edge is safe; occupying floor on both sides of a change in height is not.
  function robotCrossesStep(room,o,travel=robotTravel){
    const {w,d}=dims(o),[dx,dy]=frontStep(heading(o));
    const {W,D,zones}=roomData(room);
    const left=Math.max(0,o.x+Math.min(0,dx*travel)),right=Math.min(W,o.x+w+Math.max(0,dx*travel));
    const top=Math.max(0,o.y+Math.min(0,dy*travel)),bottom=Math.min(D,o.y+d+Math.max(0,dy*travel));
    return zones.some(([x1,y1,x2,y2])=>left<x2&&right>x1&&top<y2&&bottom>y1&&
      (left<x1||right>x2||top<y1||bottom>y2));
  }
  function zone(room,o) {
    const {w,d}=dims(o), cx=o.x+w/2, cy=o.y+d/2;
    for(const [x1,y1,x2,y2,z] of roomData(room).zones)
      if(cx>=x1&&cx<x2&&cy>=y1&&cy<y2) return z;
    return 0;
  }
  // Items on the loft (lv: 2) stand on its deck.
  const elevation=(r,o)=>products[o.k].elev+(o.e??0)+(isWall(o)?0:zone(r,o))+(o.lv===2?lofts.get(r)?.z||0:0);
  // Small decor, monitors and TVs rest on furniture. Every standing piece of furniture has a top: a few older pieces
  // have a measured flat top (desk and table props are left out of it); seats and beds hold things on the seat or the
  // mattress, about half their drawn height; everything else on its drawn top.
  const surfaceTops={nightstand:9,desk:12,dining:11};
  const seatShare={sofa:.5,chair:.45,bench:.55,bed:.5};
  const shopKind=k=>typeof RoomShop!=='undefined'?RoomShop.goods?.[k]?.category:null;
  const seatKinds={'소파':.5,'의자':.45,'침대':.5};
  function isSurface(p){
    const item=products[p?.k];
    if(!item||item.wall||!item.layer||item.c!=='가구')return false;
    if(['floor_lamp','wall_light','shower'].includes(p.k)||shopKind(p.k)==='러그'||shopKind(p.k)==='조명')return false;
    return true;
  }
  const tabletopFamilies=new Set(['모니터','TV','AI 홈 허브','센서']);
  function restsOnFurniture(item){
    return Boolean(item&&!item.wall&&(item.c==='소품'||tabletopFamilies.has(item.catalogFamily)||item.modelCode==='GKW-MD082'));
  }
  function surfaceHeight(room,p){
    if(Object.hasOwn(surfaceTops,p.k))return surfaceTops[p.k];
    const drawn=topElevation(room,p)-elevation(room,p);
    const seat=seatShare[p.k]??seatKinds[shopKind(p.k)];
    return seat?Math.round(drawn*seat*10)/10:drawn;
  }
  function footprintHolds(p,x,y){const {w,d}=dims(p);return x>=p.x&&x<p.x+w&&y>=p.y&&y<p.y+d}
  function centerOf(o){const {w,d}=dims(o);return [o.x+w/2,o.y+d/2]}
  // The highest furniture top under the item's center, or null on the floor.
  // Only furniture on the same floor holds a thing: the ground floor and the loft deck do not mix.
  const sameFloor=(a,b)=>(a.lv===2)===(b.lv===2);
  function surfaceUnder(room,o,items){
    if(!restsOnFurniture(products[o.k]))return null;
    const [cx,cy]=centerOf(o);let best=null;
    for(const p of items){
      if(p===o||(o.id!=null&&p.id===o.id)||!sameFloor(o,p)||!isSurface(p)||!footprintHolds(p,cx,cy))continue;
      const top=elevation(room,p)+surfaceHeight(room,p);
      if(!best||top>best.top)best={item:p,top};
    }
    return best;
  }
  // Map the dragged base to a visible tabletop plane before interpreting it as a floor position.
  function tabletopDrop(room,o,items,dx,dy){
    if(!restsOnFurniture(products[o.k]))return null;
    const [cx,cy]=centerOf(o),start=elevation(room,o);
    const {w,d}=dims(o);
    for(let i=items.length-1;i>=0;i--){
      const p=items[i];
      if(!sameFloor(o,p)||!isSurface(p))continue;
      const top=elevation(room,p)+surfaceHeight(room,p);
      const lift=(top-start)*data.zf/2;
      const x=cx+dx+lift,y=cy+dy+lift;
      if(!footprintHolds(p,x,y))continue;
      const position={x:Math.round(x-w/2),y:Math.round(y-d/2)};
      if(surfaceUnder(room,{...o,...position},items)?.item===p)return {...position,support:p};
    }
    return null;
  }
  // Put a resting item on the furniture under it (or back on the floor). Returns true if raised.
  function settleOnFurniture(room,o,items){
    if(!restsOnFurniture(products[o.k]))return false;
    const surface=surfaceUnder(room,o,items);
    // e is measured from the item's own floor: on the loft, elevation() adds the deck height again by itself.
    const deck=o.lv===2?lofts.get(room)?.z||0:0;
    o.e=surface?surface.top-products[o.k].elev-zone(room,o)-deck:0;
    return !!surface;
  }
  // Items sitting on this piece of furniture, so they can move along with it.
  function restsOn(room,o,p){
    if(!restsOnFurniture(products[o.k])||!sameFloor(o,p)||!isSurface(p)||!footprintHolds(p,...centerOf(o)))return false;
    return Math.abs(elevation(room,o)-(elevation(room,p)+surfaceHeight(room,p)))<0.5;
  }
  function restingOn(room,p,items){
    if(!isSurface(p))return [];
    return items.filter(o=>o!==p&&restsOn(room,o,p));
  }
  function project(room,x,y,z) {
    const {ox,oy}=roomData(room);
    return [Math.round(ox+2*(x-y)),Math.round(oy+x+y-z*data.zf)];
  }
  function place(room,tone,o) {
    const s=orientedSprite(o,tone), item=products[o.k], footprint=dims(o);
    // Centre the current model on the same floor point in pre-catalog saves.
    const x=o.x+(footprint.w-(o.f?item.d:item.w))/2;
    const y=o.y+(footprint.d-(o.f?item.w:item.d))/2;
    // The mood light sprite is anchored at its feet. Put those on the centre
    // of the raised footprint, preserving existing floor placements.
    const raisedLight=item.modelCode==='GKW-MD082'&&o.e>0;
    const [px,py]=raisedLight?project(room,x+footprint.w/2,y+footprint.d/2,elevation(room,o))
      :project(room,x,y,elevation(room,o));
    return {s,x:px-(o.f?s.w-s.ax:s.ax),y:py-s.ay};
  }
  function clamp(room,o) {
    const {W,D}=roomData(room), {w,d}=dims(o);
    o.x=Math.max(0,Math.min(W-w,Math.round(o.x)));
    o.y=Math.max(0,Math.min(D-d,Math.round(o.y)));
    if(isWall(o)){if(o.f)o.x=0;else o.y=0}
    if(wallDraggable(o)){
      const ceiling=roomData(room).wall??wallHeight(room);
      const base=products[o.k].elev,deck=o.lv===2?lofts.get(room)?.z||0:0;
      const pieceHeight=topElevation(room,o)-elevation(room,o);
      o.e=Math.max((isWallLight(o)?0:2)-base,Math.min(o.e??0,Math.floor(ceiling-deck-base-pieceHeight)));
    }
    // An enlarged room can be an L: the footprint stays on floor that exists under all of it.
    // An enlarged room can have notches: move to the nearest spot whose whole footprint is on floor.
    // Items on the loft stay wholly on its deck.
    const fits=o.lv===2?(x,y)=>fitsLoft(room,o,x,y):roomData(room).cells?(x,y)=>fitsFloor(room,o,x,y):null;
    if(fits&&!fits(o.x,o.y)){
      const R=roomData(room),wall=isWall(o);let best=null,dist=Infinity;
      for(let r=1;r<=Math.max(R.W,R.D)&&!best;r++)for(let dx=-r;dx<=r;dx++)for(let dy=-r;dy<=r;dy++){
        if(Math.max(Math.abs(dx),Math.abs(dy))!==r)continue;
        const x=o.x+(wall&&o.f?0:dx),y=o.y+(wall&&!o.f?0:dy),dd=dx*dx+dy*dy;
        if(dd<dist&&fits(x,y)){best={x,y};dist=dd}
      }
      if(best){o.x=best.x;o.y=best.y}
    }
    // B's foreground cut-out starts at grid (52, 48).
    if(room==='B'&&o.x+w>52&&o.y+d>48){
      if(o.x+w-52<o.y+d-48) o.x=52-w; else o.y=48-d;
    }
  }
  function wallLightPosition(room,o,dx,dy){
    const {w,d}=dims(o);
    const horizontal=(o.f?-(o.y+d/2):o.x+w/2)+dx/2;
    const f=horizontal<0?1:0;
    const next={...o,f,turn:f?3:0};
    const size=dims(next);
    next.x=f?0:horizontal-size.w/2;
    next.y=f?-horizontal-size.d/2:0;
    clamp(room,next);
    // Subtract the wall's projected slope so a vertical drag changes only the height.
    const height=Math.round(((next.x+next.y)-(o.x+o.y)-dy)/data.zf)+(o.e??0);
    return {x:next.x,y:next.y,e:height,f,turn:next.turn};
  }
  function sorted(room,list) {
    list=list.filter(o=>!ProductCatalog.componentOnly(o.k));
    const floors=list.filter(o=>!products[o.k].layer).sort((a,b)=>a.x+a.y-b.x-b.y);
    const rest=list.filter(o=>products[o.k].layer)
      .sort((a,b)=>Number(isWall(b))-Number(isWall(a))||a.x+a.y-b.x-b.y||elevation(room,a)-elevation(room,b));
    const behind=(a,b)=>{
      if(restsOn(room,b,a))return true;
      if(restsOn(room,a,b))return false;
      if(footprintsOverlap(a,b)){
        if(elevation(room,a)<elevation(room,b)&&topElevation(room,a)<=elevation(room,b))return true;
        if(elevation(room,b)<elevation(room,a)&&topElevation(room,b)<=elevation(room,a))return false;
      }
      if(isWall(a)!==isWall(b))return isWall(a);
      const {w,d}=dims(a);return a.x+w<=b.x||a.y+d<=b.y;
    };
    const seen=new Set(), result=[];
    function visit(n) {
      if(seen.has(n)) return;
      seen.add(n);
      for(const m of rest) if(m!==n&&behind(m,n)&&!behind(n,m)) visit(m);
      result.push(n);
    }
    rest.forEach(visit);
    return floors.concat(result);
  }
  function hits(room,tone,ordered,x,y) {
    return ordered.filter(o=>{
      const loc=place(room,tone,o), {s}=loc;
      let px=Math.floor(x-loc.x);
      const py=Math.floor(y-loc.y);
      if(px<0||py<0||px>=s.w||py>=s.h) return false;
      if(o.f) px=s.w-1-px;
      return s.pixels[(py*s.w+px)*4+3]>10;
    }).reverse();
  }
  // Only visible pixels count toward a near miss, even when two appliances overlap.
  function nearbyTarget(room,tone,ordered,x,y,radius,interactive,includePixelEdges=false){
    const halfPixel=includePixelEdges?0.5:0;
    const limit=radius*radius;
    let best=includePixelEdges?Infinity:limit, target=null;
    for(let i=ordered.length-1;i>=0;i--){
      const item=ordered[i];
      if(interactive&&!interactive(item))continue;
      const loc=place(room,tone,item),{s}=loc;
      const left=Math.max(0,Math.ceil(x-radius-halfPixel-loc.x-.5)),right=Math.min(s.w-1,Math.floor(x+radius+halfPixel-loc.x-.5));
      const top=Math.max(0,Math.ceil(y-radius-halfPixel-loc.y-.5)),bottom=Math.min(s.h-1,Math.floor(y+radius+halfPixel-loc.y-.5));
      for(let py=top;py<=bottom;py++)for(let px=left;px<=right;px++){
        const sx=item.f?s.w-1-px:px;
        if(s.pixels[(py*s.w+sx)*4+3]<=10)continue;
        const xx=loc.x+px+.5,yy=loc.y+py+.5;
        const dist=Math.max(0,Math.abs(xx-x)-halfPixel)**2+Math.max(0,Math.abs(yy-y)-halfPixel)**2;
        if(dist>limit||dist>=best)continue;
        // With a filter, an ineligible foreground item may hide this pixel.
        // Without one, front-to-back traversal already breaks equal-distance ties.
        if(interactive&&hits(room,tone,ordered,xx,yy)[0]!==item)continue;
        best=dist;target=item;
      }
    }
    return target;
  }
  function mark(ctx,room,tone,o,blocked) {
    const {s,x,y}=place(room,tone,o);
    ctx.save();
    if(o.f){ctx.translate(x+s.w+3,y-3);ctx.scale(-1,1);ctx.drawImage(s.ring,0,0)}
    else ctx.drawImage(s.ring,x-3,y-3);
    ctx.restore();
    const z=elevation(room,o);
    const {w,d}=dims(o);
    const corners=[[0,0],[w,0],[w,d],[0,d]].map(([a,b])=>project(room,o.x+a,o.y+b,z));
    ctx.beginPath();
    corners.forEach(([a,b],i)=>i?ctx.lineTo(a+.5,b+.5):ctx.moveTo(a+.5,b+.5));
    ctx.closePath();
    if(blocked){ctx.fillStyle='rgba(255,68,94,.42)';ctx.fill()}
    ctx.strokeStyle='#40243d';ctx.lineWidth=3;ctx.stroke();
    ctx.strokeStyle=blocked?'#ff667b':'#fff4ac';ctx.lineWidth=1;ctx.setLineDash([3,2]);ctx.stroke();ctx.setLineDash([]);
  }
function raster(w,h,draw){
 const surface=document.createElement('canvas');surface.width=w;surface.height=h;
 const brush=surface.getContext('2d');brush.imageSmoothingEnabled=false;draw(brush);
 return surface;
}
function rect(c,x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h);}
// Pixel arrow pointing down-right in screen space. The tip is the floor anchor.
const frontArrow=raster(21,14,c=>{
  const rows=[
    ' ##','#####','#######',' #######     ##','   #######   ###',
    '     ####### ####','       ###########','         ##########',
    '           ########','          ##########','        #############',
    '          ###########','              #######','                  ###'
  ];
  const filled=(x,y)=>rows[y]?.[x]==='#';
  for(let y=0;y<rows.length;y++)for(let x=0;x<rows[y].length;x++){
    if(!filled(x,y))continue;
    const inside=filled(x-1,y)&&filled(x+1,y)&&filled(x,y-1)&&filled(x,y+1);
    rect(c,x,y,1,1,inside?'#83f6e4':'#243a44');
  }
});
function markFront(ctx,room,o){
  const {w,d}=dims(o),[dx,dy]=frontStep(heading(o)),{W,D}=roomData(room);
  const cx=o.x+w/2,cy=o.y+d/2;
  const loft=o.lv===2?lofts.get(room):null;
  const {w:bw,d:bd}=blockSize(room);
  const onLevel=loft
    ?(x,y)=>loft.cells.has(cellKey(Math.floor(x/bw),Math.floor(y/bd)))
    :(x,y)=>x>=1&&x<=W-1&&y>=1&&y<=D-1&&onFloor(room,x,y)&&!(room==='B'&&x>51&&y>47);
  // Keep the tip on the same floor when it points toward an edge.
  let gx=cx,gy=cy;
  for(let reach=(dx?w:d)/2+9;reach>0;reach--){
    const x=cx+dx*reach,y=cy+dy*reach;
    if(onLevel(x,y)){gx=x;gy=y;break}
  }
  const [x,y]=project(room,gx,gy,loft?.z??zone(room,o));
  ctx.save();ctx.translate(x,y);ctx.scale(dx-dy,dx+dy);
  ctx.drawImage(frontArrow,1-frontArrow.width,1-frontArrow.height);ctx.restore();
}
// SPRINT 11. Each pose shares the same floor point (11, 24).
const catPalette = {
  '#':'#613b2f', s:'#a55b32', o:'#e99145', g:'#ffbc68', c:'#ffdc98',
  p:'#ef9a91', e:'#281e24', h:'#ffefc9'
};
function catPixels(ctx,x,y,rows){
  rows.forEach((row,j)=>{
    for(let i=0;i<row.length;i++){
      const color=catPalette[row[i]];
      if(color)rect(ctx,x+i,y+j,1,1,color);
    }
  });
}
const frontHead=[
  '..##........##','..#gs.....##g#','..#pp#sss#cpp#','..#pooggsgocp#',
  '..#oogggoggoo#','.sogggccggggos','.ogggccccccggos',
  '.oggeegccgeegos','#ogheegccgeehgo#','#gggeegssgeeggg#',
  '#pppccc#sccccpp#','.sppccccccccpps','..soggcccgggos','....soooooos'
];
const sideHead=[
  '...##.......##','...#g#.....#g#','...#pp#sss#gp#','...#pogosggop#',
  '...soggoggggg#','..sogggggcccgos','..ogggggcceego#',
  '.#oosggcccheegos','.#osgggppceeggc#','.#ogggpppcccccs#',
  '..soggggcccccss','...soggggggoss','.....soooos'
];
const backHead=[
  '..##........##','..#os......so#','..#ogs####sgo#','..#oggosggsgo#',
  '..#oogosggogo#','.soggooggogggos','.ogggggggggggos',
  '#oosggggggggsgo#','#osgggggggggsgo#','#oggggggggggggo#',
  '.soggggggggggos','..sooggggggoos','....soooooos'
];
const paws=[
  '..soooooos','..ogcccggo#','.sogcccggos','.sogccgggos',
  '.sogccggogo#','#oogcggsggo#','#ggggogsgoo#','.sgoosssogs',
  '.#ggo#.#ggs','..###...###'
];
const haunch=[
  '....soooos','..sooggccgs','.soggggccco#','.oggggggccos',
  '#oogosgggcos','#ogggosgggos','#ggggosgggoo#','.sgooossgggo#','..#####.####'
];
const curl=[
  '..sss','.#ggo#','#gosgo#','#gos.go#','.ss..go#','....sgo#','...sgos',
  '..sgos','.sgos','ssos'
];
const foldedSide = ['............','............','...ss......ss',
  '..sppooossopp#','...soggosgggo#',...sideHead.slice(5)];
// Resolve fine facial features once at the room's native resolution. Only opaque
// colour contributes to the neighbourhood so transparent edges do not turn dark.
function sharpenRoomPose(tile){
  const ctx=tile.getContext('2d'),{width:w,height:h}=tile;
  const frame=ctx.getImageData(0,0,w,h),output=frame.data,source=new Uint8ClampedArray(output);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*4;
    if(source[i+3]<64)continue;
    const neighbours=[i-4,i+4,i-4*w,i+4*w];
    const weight=neighbours.reduce((sum,n)=>sum+source[n+3],0);
    if(!weight)continue;
    for(let channel=0;channel<3;channel++){
      const mean=neighbours.reduce((sum,n)=>sum+source[n+channel]*source[n+3],0)/weight;
      const value=source[i+channel];
      output[i+channel]=value+0.32*(value-mean);
    }
  }
  ctx.putImageData(frame,0,0);
  return tile;
}
// Scale2x rounds diagonal steps using existing palette pixels. Resolve the four
// samples into one room pixel once, so the room canvas and hit tests stay 1:1.
function catRaster(w,h,draw){
  const source=raster(w,h,draw),brush=source.getContext('2d');
  const pixels=new Uint32Array(brush.getImageData(0,0,w,h).data.buffer);
  const large=raster(w*2,h*2,()=>{}),dest=large.getContext('2d');
  const frame=dest.createImageData(w*2,h*2),out=new Uint32Array(frame.data.buffer);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,mid=pixels[i],up=pixels[y?i-w:i],down=pixels[y<h-1?i+w:i];
    const left=pixels[x?i-1:i],right=pixels[x<w-1?i+1:i];
    const j=4*y*w+2*x,edge=up!==down&&left!==right;
    out[j]=edge&&left===up?left:mid;
    out[j+1]=edge&&up===right?right:mid;
    out[j+2*w]=edge&&left===down?left:mid;
    out[j+2*w+1]=edge&&down===right?right:mid;
  }
  dest.putImageData(frame,0,0);
  brush.clearRect(0,0,w,h);brush.imageSmoothingEnabled=true;
  brush.drawImage(large,0,0,w,h);
  return sharpenRoomPose(source);
}
function catPose(head,{side=false,sitting=false,back=false,step=false}={}){
  return catRaster(23,27,c=>{
    if(side){
      c.save();c.translate(7,0);c.scale(-1,1);catPixels(c,0,13,curl);c.restore();
    }else catPixels(c,15,12,curl);
    const legs=sitting?haunch:step?[...paws.slice(0,-2),'..###..#ggs','........###']:paws;
    catPixels(c,side?5:4,sitting?16:15,legs);
    if(back)catPixels(c,6,16,['sooooooos','ogosgsgoos','ogggggggoo','ogggggggos','sogosgggos']);
    catPixels(c,side?5:1,sitting?4:2,head);
  });
}
const catImage=catPose(frontHead);
const catBack=catPose(backHead,{back:true});
const catWatching=catPose(sideHead,{side:true});
const walkingFront=catPose(frontHead,{step:true});
const walkingSide=catPose(sideHead,{side:true,step:true});
const walkingBack=catPose(backHead,{back:true,step:true});
const seatedWatcher=catPose(sideHead,{side:true,sitting:true});
const windCat=catPose(foldedSide,{side:true});
const curledCat=catRaster(23,27,c=>{
  catPixels(c,0,12,[
    '.........ssssss','.....sssooogggos','...sooggoggggggos',
    '..sogggosggggoooos','.sogggggggggoosggos','.ogggggggggoosggggo#',
    '#ogggggggggooggcccgo#','#oggccggggggggccccgos','#ooggccgggggggggggos',
    '.sogggoossssssoooos','..sogggggccccgggos','....ssoogggggoos','.......ssssssss'
  ]);
  catPixels(c,9,11,[
    '.##.....##','.sp#sss#p#','.sogogggos','.oggccgggos',
    '#ogggcccggos','#og##ccc##g#','#ppcccsccpp#','.sppccccpps','...soooss'
  ]);
});
  function drawRobotLight(ctx,o,s,lit){
    const back=rear(o),item=products[o.k];
    let x=back?20:13,y=back?16:19;
    if(item.catalogFamily==='로봇청소기'){
      if(item.hasDock&&back&&!o.robotPart)return;
      const depth=item.hasDock?(back?2:6):4;
      x=s.ax+2*(4-depth)+(back?2:-2);
      y=s.ay+4+depth-(item.spriteKey.includes('nozzle')?12:8);
    }
    rect(ctx,o.f?s.w-x-2:x,y,2,1,lit?'#a8e4d1':'#478882');
  }
  function topOpeningWasher(item){return item.washerStyle==='top'||item.washerStyle==='drawer'}
  function drawLidIndicator(ctx,o,s,lit){
    if(s.lid){rect(ctx,...s.lid,2,1,lit?'#a5dad4':'#626d77');return}
    // Rear drawings turn the top panel with the cabinet. The caller handles mirroring.
    const pad=products[o.k].washerStyle==='drawer'?4:0;
    rect(ctx,rear(o)?7:36,pad+(rear(o)?11:10),2,1,lit?'#a5dad4':'#626d77');
  }
  // Find an opaque patch on the upper casing once per sprite, including custom catalog dots.
  const purifierLeds=new WeakMap();
  function purifierLed(s){
    if(purifierLeds.has(s))return purifierLeds.get(s);
    const cx=Math.floor(s.w/2),cy=Math.round(s.h*.24);
    let best=null,cost=Infinity;
    for(let y=1;y<s.h-1;y++)for(let x=2;x<s.w-2;x++){
      const distance=Math.abs(x-cx)+Math.abs(y-cy);
      if(distance>=cost)continue;
      let inside=true;
      for(let j=-1;j<=1&&inside;j++)for(let i=-2;i<=2;i++)
        if(s.pixels[((y+j)*s.w+x+i)*4+3]<180){inside=false;break}
      if(inside){best=[x,y];cost=distance}
    }
    purifierLeds.set(s,best);return best;
  }
  function drawAppliance(ctx,o,s,kind,time){
    if(kind==='robot_vacuum'){
      drawRobotLight(ctx,o,s,Math.floor(time/480)%2===0);return;
    }
    if(kind==='washer'&&s.washerInteraction?.washerTopLoad){
      drawTopWasher(ctx,s,o,'washer-top-cycle',time);
      return;
    }
    const air=['air','air-cool','air-dry','air-fan'].includes(kind);
    if(air&&rear(o))return;
    ctx.save();
    if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
    const phase=Math.floor(time/160)%6;
    if(air){
      const wall=(products[o.k].behaviorKey||o.k)==='wall_ac';
      const [x,y]=s.outlet||[wall?17:8,wall?19:15];
      const colors=kind==='air-fan'?['#e7edf1','#9bb2bd']:kind==='air-dry'?['#d0e9e3','#8ebeb3']:['#b9ebfd','#79c7df'];
      if(s.ceilingVent){
        // Emit from the projected edges of the cassette, never the central intake.
        const round=s.ceilingVent==='round',n=round?8:4;
        for(let i=0;i<n;i++){
          const angle=(i+(round?0:.5))*2*Math.PI/n;
          const radius=(round?12:10)+(phase+i%2*3)%6;
          const dx=Math.cos(angle),dy=Math.sin(angle);
          rect(ctx,x+Math.round(dx*radius)-1,y+Math.round(dy*radius/2),3,2,colors[0]);
          rect(ctx,x+Math.round(dx*(radius+2)),y+Math.round(dy*(radius+2)/2)+2,2,1,colors[1]);
        }
      }else for(let i=0;i<3;i++){
        const offset=(phase+i*2)%6;
        if(s.upperVent){
          const dx=x-5+i*4-offset,dy=y-2-offset*2;
          rect(ctx,dx,dy,2,5,colors[0]);rect(ctx,dx-1,dy-2,2,2,colors[1]);
          continue;
        }
        rect(ctx,x-i*3-offset,y+i*4+offset,7,2,colors[0]);
        rect(ctx,x-i*3-offset-3,y+i*4+offset+2,4,1,colors[1]);
      }
    }else if(kind==='styler'){
      drawSteam(ctx,s.w,(time%2100)/2100);
    }else if(kind==='purifier'||kind==='air-clean'||kind==='air-quiet'){
      const sleep=kind==='air-quiet';
      const color=sleep?'#92caff':'#9fe0bd';
      for(let i=0;i<3;i++){
        const rise=(phase+i*2)%6;
        const [cx,cy]=s.outlet||s.mistOutlet||[Math.round(s.w/2),3];
        const x=cx+(i-1)*5;
        rect(ctx,x,cy-rise*2,2,3,color);
        rect(ctx,x+1,cy-1-rise*2,2,1,color);
      }
      const led=s.statusLight||purifierLed(s);
      if(led){
        const [x,y]=led;
        const bright=sleep?'#2583ff':'#00ea83',rim=sleep?'#142f66':'#104732';
        if(s.statusLight){
          // Keep the control on the housing, independent of the airflow origin.
          rect(ctx,x-2,y-1,5,3,rim);
          rect(ctx,x-1,y-2,3,5,rim);
          rect(ctx,x-1,y,3,1,bright);
          rect(ctx,x,y-1,1,3,bright);
        }else{
          ctx.save();ctx.globalAlpha*=.28;
          rect(ctx,x-4,y-2,9,5,bright);
          ctx.restore();
          rect(ctx,x-2,y-1,5,3,rim);
          rect(ctx,x-1,y-1,3,3,bright);
        }
        rect(ctx,x,y-1,1,1,sleep?'#ddf5ff':'#dcffed');
      }
    }else if(kind==='dehumid-auto'){
      const [center,y]=s.outlet||[Math.round(s.w/2),4];
      for(let i=0;i<3;i++){
        const rise=(phase+i*2)%6;
        if(s.ventStream){
          const x=center+(i-1)*3;
          rect(ctx,x,y-3-rise,1,4+rise,'#76a9c5');
          rect(ctx,x-1,y-3-rise,1,2,'#c4e9f5');
        }else rect(ctx,center+(i-1)*5,y-rise*2,2,3,'#a4c7dd');
      }
    }else if(kind==='washer'){
      const item=products[o.k], [drumX,drumY]=s.drumCenter||[item.modelCode?12:10,item.drumY??96];
      if(!s.drumCenterOverride&&(topOpeningWasher(item)||(!rear(o)&&s.lid&&item.body?.detail==='opaqueDoor'))){
        drawLidIndicator(ctx,o,s,phase<3);
      }else if(!rear(o)){
        const angle=phase*Math.PI/3;
        for(let i=0;i<3;i++){
          const a=angle+i*2*Math.PI/3;
          rect(ctx,Math.round(drumX+4*Math.cos(a)),Math.round(drumY+6*Math.sin(a)+2*Math.cos(a)),2,2,'#a7d6e6');
        }
      }
      if(!s.cycleLight){
        const shakeY=item.modelCode?s.h-21:86;
        rect(ctx,-3-(phase%2),shakeY,1,6,'#a5c2cd');rect(ctx,s.w+1+(phase%2),shakeY+2,1,6,'#a5c2cd');
      }
    }
    ctx.restore();
  }
  function washerAngle(progress){
    // The sock and the cat's gaze pause together at the far side of the drum.
    const halfTurns=Math.min(1,progress/.55)+Math.max(0,(progress-.82)/.18);
    return Math.PI*halfTurns;
  }
  function pulse(progress,start,end){
    if(progress<=start||progress>=end)return 0;
    return Math.sin(Math.PI*(progress-start)/(end-start))**2;
  }
  function drawSteam(ctx,width,progress){
    // Stagger the wisps so one is always visible above the closed cabinet.
    ctx.save();
    for(let i=0;i<3;i++){
      const rise=(progress+i/3)%1;
      ctx.globalAlpha=.9*Math.sin(Math.PI*rise);
      const x=Math.round(width/2+(i-1)*6+2*Math.sin(rise*2*Math.PI));
      const y=-3-Math.round(rise*14);
      rect(ctx,x-1,y,3,4,'#c8b4c6');
      rect(ctx,x,y-1,3,4,'#fff2e9');
      rect(ctx,x+2,y-3,2,3,'#fff2e9');
    }
    ctx.restore();
  }
  // The refrigerator front in sprite pixels: left edge, top edge at that column, and the upper door.
  // Catalog sprites follow the room projection (catalog-art.js sprite()), so the door comes from doorEdge.
  // The three hand-drawn demo refrigerators share one measured front.
  function fridgeFront(o,s){
    const item=products[o.k],d=(s.ax-3)/2,h=s.ay-3;
    if(item.d===d&&s.w===2*(item.w+item.d)+7){
      let x0=0,split=28;
      if(s.doorEdge){x0=(s.doorEdge[0]-3)/2-.8;split=h+3+x0+.8+d-s.doorEdge[1]}
      // Full-height doors open from the toe kick (catalog-art.js renderFridge row(4,h-1)).
      if(item.body&&!['four','french','freezerTop','bottom','two','drawerFour','drawerThree','glassDrawers'].includes(item.body.shape))split=4;
      const width=2*(item.w-2*x0),paired=['four','side','drawerFour','french'].includes(item.body?.shape);
      return {hinge:item.body?.shape==='drawerThree'?'right':'left',left:Math.round(3+2*x0),top:Math.round(3+d+x0),door:Math.round(paired?width/2:width),high:1,low:Math.round(h-split-1)};
    }
    return {left:1,top:14,door:11,high:2,low:55};
  }
  const fridgeFood=[
    (c,x,y)=>{rect(c,x,y-3,3,3,'#e2474f');rect(c,x,y-3,1,1,'#ff9d9d');rect(c,x+1,y-4,1,1,'#4f9a44');return 3},
    (c,x,y)=>{rect(c,x,y-5,2,5,'#f4f6ff');rect(c,x,y-3,2,1,'#6f9fe0');return 2},
    (c,x,y)=>{rect(c,x,y-3,3,3,'#ffd8e4');rect(c,x,y-3,3,1,'#ff8db0');rect(c,x+1,y-4,1,1,'#e2474f');return 3},
    (c,x,y)=>{rect(c,x,y-2,3,2,'#ffcd48');rect(c,x+1,y-2,1,1,'#e3a72a');return 3},
    (c,x,y)=>{rect(c,x,y-4,2,4,'#ff9a3c');rect(c,x,y-5,1,1,'#3f7d3f');return 2},
    (c,x,y)=>{rect(c,x,y-3,3,2,'#9b6bd3');rect(c,x+1,y-1,1,1,'#7a4fb3');return 3},
    (c,x,y)=>{rect(c,x,y-2,4,2,'#79c25e');rect(c,x+1,y-3,2,1,'#a8de7e');return 4}
  ];
  const fridgeTextures=new WeakMap();
  const mix=(a,b,t)=>a+(b-a)*t;
  function fridgeTexturesFor(s){
    if(fridgeTextures.has(s))return fridgeTextures.get(s);
    const textures=s.fridgeDoors.map(([lx,lt,lb,rx,rt,rb])=>{
      const width=Math.max(1,Math.round(rx-lx)+1),height=Math.max(1,Math.round(((lb-lt)+(rb-rt))/2));
      const face=canvas(width,height).getContext('2d'),cavity=canvas(width,height).getContext('2d');
      const lining=canvas(width,height).getContext('2d');
      face.imageSmoothingEnabled=false;
      for(let x=0;x<width;x++){
        const t=x/Math.max(1,width-1);
        const top=Math.round(mix(lt,rt,t)),bottom=Math.round(mix(lb,rb,t));
        face.drawImage(s.im,Math.round(mix(lx,rx,t)),top,1,Math.max(1,bottom-top),x,0,1,height);
      }
      rect(cavity,0,0,width,height,'#4b3a4c');
      rect(cavity,1,1,width-2,height-2,'#fff3d4');
      rect(lining,0,0,width,height,'#45414b');
      rect(lining,1,1,width-2,height-2,'#e5e0d9');
      const shelves=Math.max(1,Math.min(3,Math.floor(height/11)));
      for(let i=1;i<=shelves;i++){
        const y=Math.round((height-3)*i/(shelves+.45));
        rect(cavity,1,y,width-2,1,'#bdad93');
        rect(lining,2,y,width-4,1,'#aca69c');
        for(let x=2,n=i;x<width-4;n++){
          x+=fridgeFood[n%fridgeFood.length](cavity,x,y)+1;
        }
      }
      return {face:face.canvas,cavity:cavity.canvas,lining:lining.canvas};
    });
    fridgeTextures.set(s,textures);
    return textures;
  }
  // Project pixel columns between the two measured vertical sides of a compartment.
  function paintFridgePlane(ctx,texture,left,right,reverse=false){
    const span=right[0]-left[0];
    if(Math.abs(span)<1){
      rect(ctx,Math.round(left[0]),Math.round(left[1]),1,Math.round(left[2]-left[1]),'#45414b');
      return;
    }
    for(let x=Math.ceil(Math.min(left[0],right[0]));x<=Math.floor(Math.max(left[0],right[0]));x++){
      const t=(x-left[0])/span;
      const top=Math.round(mix(left[1],right[1],t)),bottom=Math.round(mix(left[2],right[2],t));
      const source=Math.round((reverse?1-t:t)*(texture.width-1));
      ctx.drawImage(texture,source,0,1,texture.height,x,top,1,Math.max(1,bottom-top));
    }
  }
  function drawReviewedFridge(ctx,o,s,open){
    if(!s.fridgeDoors?.length)return;
    const textures=fridgeTexturesFor(s);
    ctx.save();
    if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
    ctx.save();
    ctx.globalAlpha=Math.min(1,open*2);
    for(const [i,[lx,lt,lb,rx,rt,rb]] of s.fridgeDoors.entries()){
      paintFridgePlane(ctx,textures[i].cavity,[lx,lt,lb],[rx,rt,rb]);
    }
    ctx.restore();
    // At 126 degrees a right-hinged door projects almost edge-on. Show its lining at full extension.
    const angle=open*Math.PI*(s.wideSwing ? .84 : .70),cos=Math.cos(angle),sin=Math.sin(angle);
    for(const [i,[lx,lt,lb,rx,rt,rb,hingeSide]] of s.fridgeDoors.entries()){
      const right=hingeSide==='right',hinge=right?[rx,rt,rb]:[lx,lt,lb],free=right?[lx,lt,lb]:[rx,rt,rb];
      const width=rx-lx;
      const edge=[
        hinge[0]+(free[0]-hinge[0])*cos-width*.55*sin,
        hinge[1]+(free[1]-hinge[1])*cos+width*.42*sin,
        hinge[2]+(free[2]-hinge[2])*cos+width*.42*sin
      ];
      // Include the final outline column even when a wide-open door ends between pixels.
      if(s.wideSwing)edge[0]=Math.round(edge[0]);
      const outside=(edge[0]>hinge[0])!==right;
      paintFridgePlane(ctx,outside?textures[i].face:textures[i].lining,hinge,edge,right);
    }
    ctx.restore();
  }
  function drawOpenFridge(ctx,o,s,open){
    if(s.reviewed)return drawReviewedFridge(ctx,o,s,open);
    const f=fridgeFront(o,s),width=f.door,top=f.high,bottom=f.low,height=bottom-top;
    if(width<5||height<10)return;
    ctx.save();
    if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
    // The lit inside sits on the sloping front, with food on every shelf.
    ctx.save();ctx.globalAlpha=Math.min(1,open*1.6);
    ctx.transform(1,.5,0,1,f.left,f.top);
    rect(ctx,0,top,width,height,'#4b3a4c');
    rect(ctx,1,top+1,width-2,height-2,'#fff3d4');
    rect(ctx,1,top+1,width-2,2,'#ffe3a1');
    const shelves=Math.max(2,Math.min(4,Math.floor(height/9)));
    let food=o.id%fridgeFood.length;
    for(let i=1;i<=shelves;i++){
      const y=top+1+Math.round((height-2)*i/(shelves+.4));
      rect(ctx,1,y,width-2,1,'#d8c4a6');
      for(let x=2;;){
        const draw=fridgeFood[food++%fridgeFood.length];
        if(x+4>width-1)break;
        x+=draw(ctx,x,y)+1;
      }
    }
    ctx.restore();
    // The door pivots on the hinge of the compartment shown in the sprite.
    const rightHinge=f.hinge==='right',direction=rightHinge?-1:1;
    const hingeX=f.left+(rightHinge?width:0),hingeY=f.top+(rightHinge?width/2:0);
    const angle=open*Math.PI*.58,reach=width/2;
    const across=direction*Math.cos(angle),out=Math.sin(angle);
    const dx=2*reach*(across-out),dy=reach*(across+out);
    const at=(x,y)=>{
      const i=((Math.min(s.h-1,Math.max(0,y))*s.w)+Math.min(s.w-1,Math.max(0,x)))*4;
      return s.pixels[i+3]?'rgb('+s.pixels[i]+','+s.pixels[i+1]+','+s.pixels[i+2]+')':'#e8e2da';
    };
    const coat=at(f.left+3,f.top+top+Math.round(height/2)+1),columns=Math.max(1,Math.round(Math.abs(dx)));
    for(let i=0;i<=columns;i++){
      const t=i/columns,x=Math.round(hingeX+dx*t),y0=Math.round(hingeY+top+dy*t),y1=Math.round(hingeY+bottom+dy*t);
      const edge=i===columns||i===0;
      rect(ctx,x,y0,1,y1-y0,edge?'#3e2f43':open>.5?'#f2ede6':coat);
      rect(ctx,x,y0,1,1,'#3e2f43');rect(ctx,x,y1-1,1,1,'#3e2f43');
      if(open>.5&&!edge&&columns>2)for(const share of [.32,.62,.88]){
        const y=Math.round(y0+(y1-y0)*share);
        rect(ctx,x,y,1,1,'#c9b9a6');
        if(i%3===1)rect(ctx,x,y-2,1,2,['#6f9fe0','#ffcd48','#e2474f'][(Math.floor(i/3)+Math.round(share*10))%3]);
      }
    }
    ctx.restore();
  }
  function drawHearts(ctx,progress,ease){
    // Three hearts rise one after another above the cat's head.
    for(let i=0;i<3;i++){
      const rise=((progress-.12-i*.27)%1+1)%1;
      if(rise>=.55)continue;
      const t=rise/.55,x=[-8,2,-3][i]+Math.round(Math.sin(t*6)),y=-29-Math.round(12*t);
      ctx.save();ctx.globalAlpha=ease*Math.sin(Math.PI*t);
      rect(ctx,x,y,2,1,'#ff4f7b');rect(ctx,x+3,y,2,1,'#ff4f7b');rect(ctx,x,y+1,5,1,'#ff4f7b');
      rect(ctx,x+1,y+2,3,1,'#ff4f7b');rect(ctx,x+2,y+3,1,1,'#ff4f7b');rect(ctx,x,y,1,1,'#ffd3de');
      ctx.restore();
    }
  }
  // A tiny side-scroller on the monitor: a pink hero hops over blocks while stars drift by.
  // The frame is drawn flat, then laid onto the glass one column at a time so it follows slope and curve.
  const gameFrames=new Map();
  function drawGlass(ctx,s,flipped,paint){
    const {top,bottom}=s.glass;
    const at=(edge,x)=>{
      for(let i=1;i<edge.length;i++){
        const [ax,ay]=edge[i-1],[bx,by]=edge[i];
        if(x<=bx||i===edge.length-1)return ay+(by-ay)*Math.min(1,Math.max(0,(x-ax)/((bx-ax)||1)));
      }
      return edge[0][1];
    };
    const x0=Math.ceil(top[0][0]),width=Math.floor(top.at(-1)[0])-x0,height=Math.round(at(bottom,x0)-at(top,x0));
    if(width<4||height<4)return;
    const id=width+'x'+height;
    if(!gameFrames.has(id))gameFrames.set(id,canvas(width,height));
    const frame=gameFrames.get(id);
    paint(frame.getContext('2d'),width,height);
    ctx.save();if(flipped){ctx.translate(s.w,0);ctx.scale(-1,1)}
    for(let i=0;i<=width;i++){
      const upper=Math.round(at(top,x0+i)),lower=Math.round(at(bottom,x0+i))+1;
      if(lower>upper)ctx.drawImage(frame,Math.min(i,width-1),0,1,height,x0+i,upper,1,lower-upper);
    }
    ctx.restore();
  }
  function drawMonitorGame(ctx,s,flipped,time){
    drawGlass(ctx,s,flipped,(g,width,height)=>{
      const t=time/90,ground=height-3;
      rect(g,0,0,width,height,'#22264a');
      for(let i=0;i<3;i++){const sx=Math.round(width-((t*.4+i*9)%(width+2)));rect(g,sx,1+(i*2)%Math.max(1,ground-6),1,1,'#fff6c8')}
      rect(g,0,ground,width,height-ground,'#5fbf6a');
      for(let gx=-(Math.floor(t)%4);gx<width;gx+=4)rect(g,gx,ground+1,2,1,'#3f8f55');
      const block=width-(Math.floor(t)%(width+6));
      rect(g,block,ground-2,2,2,'#ffc95e');
      const hero=Math.max(3,Math.round(width*.28)),near=block-hero;
      const hop=near>-3&&near<4?Math.round(3*Math.sin(Math.PI*(near+3)/7)):Math.floor(t/2)%2;
      rect(g,hero,ground-3-hop,2,3,'#ff7eb0');rect(g,hero+1,ground-3-hop,1,1,'#2a1c2c');
      if(Math.floor(t/3)%2)rect(g,1,1,3,1,'#ffd36b');
    });
  }
  function drawTapEffect(ctx,o,s,fx,originX,originY){
    const {progress,kind}=fx.reaction;
    if(kind==='washer'&&products[o.k].catalogFamily==='건조기'&&rear(o))return;
    if(['lamp','humidifier','tv','switch','inspect','clock'].includes(kind))return; // These effects also apply during the approach.
    if(kind==='monitor'){
      if(o.id===fx.tv&&fx.playing)return;
      if(!rear(o)){
        if(s.glass)drawMonitorGame(ctx,s,o.f,fx.time);
        else{
          // Generated art has no screen polygon. Keep the game cue off the bezel.
          const x=o.f?s.w-1-s.ax:s.ax,y=-5-Math.round(2*Math.sin(progress*Math.PI));
          rect(ctx,x-2,y,6,1,'#ffde88');
          rect(ctx,x,y-2,2,5,'#fff2bc');
        }
      }
      return;
    }
    const localX=x=>o.f?s.w-x:x;
    if(fx.reaction.perchPose)return;
    if(kind==='washer'&&s.washerInteraction?.washerTopLoad){
      if(fx.appliances?.[o.id]==='washer')return;
      const time=progress*3500;
      drawTopWasher(ctx,s,o,progress<.6?'washer-lid':'washer-top-cycle',progress<.6?time/.6:fx.time);
      return;
    }
    if(kind==='dehumidifier'){
      const [x,y]=s.outlet||[s.ax,s.ay-29];
      rect(ctx,localX(x)-(o.f?2:0),y,2,1,progress<.5?'#c1f2cd':'#8ccba9');
      return;
    }
    if(kind==='air'){
      if(rear(o))return;
      const wall=(products[o.k].behaviorKey||o.k)==='wall_ac';
      const [x,ventY]=s.outlet||[wall?17:8,wall?20:16],ventX=localX(x);
      const headX=fx.cat.x-originX,headY=fx.cat.y-originY-19;
      for(let i=0;i<3;i++){
        const t=(progress*2+i/3)%1;
        const x=Math.round(ventX+(headX-ventX)*t),y=Math.round(ventY+(headY-ventY)*t-4*Math.sin(t*Math.PI));
        rect(ctx,x,y,5,2,'#caeff6');rect(ctx,x+1,y-1,2,1,'#83bfce');
      }
    }else if(kind==='purifier'){
      // Two little streams lift out of the grille, then fade as the cat lowers its chin.
      ctx.save();ctx.globalAlpha=pulse(progress,.02,.98);
      for(let i=0;i<2;i++){
        const rise=(progress*1.5+i*.5)%1;
        const [cx,cy]=s.outlet||s.mistOutlet||[10,1];
        const x=localX(cx-3+i*6+Math.round(2*Math.sin(2*Math.PI*rise)));
        const y=cy-Math.round(17*rise);
        const sleep=fx.appliances?.[o.id]==='air-quiet';
        rect(ctx,x,y,2,4,sleep?'#92caff':'#acf0d1');rect(ctx,x+1,y-2,2,2,sleep?'#ddf5ff':'#e0fff0');
      }
      ctx.restore();
    }else if(kind==='styler'){
      drawSteam(ctx,s.w,progress);
    }else if(kind==='fridge'){
      const open=fx.reaction.human?pulse(fx.reaction.once,.08,.86):(fx.reaction.settle??1);
      if(open>.03&&!rear(o))drawOpenFridge(ctx,o,s,open);
    }else if(kind==='vacuum'){
      // Short vibration strokes at the motor, timed just before the cat recoils.
      if(progress>.1&&progress<.39){
        const shake=Math.floor(progress*30)%2;
        const [left,right,y]=s.motorMarks||[0,s.w-1,14];
        ctx.save();
        if(s.motorMarks&&o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
        for(const x of [left-3-shake,right+2+shake]){
          rect(ctx,x,y-1,1,4,'#655a70');rect(ctx,x+1,y-2,1,2,'#fff1d8');
        }
        ctx.restore();
      }
    }else if(kind==='robot_vacuum'){
      drawRobotLight(ctx,o,s,Math.floor(progress*4)%2===1);
    }else if(!s.drumCenterOverride&&(topOpeningWasher(products[o.k])||(!rear(o)&&s.lid&&products[o.k].body?.detail==='opaqueDoor'))){
      ctx.save();
      if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
      drawLidIndicator(ctx,o,s,progress<.5);
      ctx.restore();
    }else if(!rear(o)){
      const angle=washerAngle(progress);
      const item=products[o.k];
      const [cx,cy]=s.drumCenter||[Math.min(s.w-5,item.modelCode?12:10),item.drumY??Math.round(s.h*.58)];
      const x=Math.round(localX(cx+4*Math.cos(angle))),y=Math.round(cy-5*Math.sin(angle));
      rect(ctx,x-1,y-2,3,5,'#f7c8ad');rect(ctx,x-2,y+1,3,2,'#eea0a5');
      rect(ctx,x-1,y-2,3,1,'#fff3cf');
    }else{
      // The lower door is out of view. A brief movement at the edge reads from behind.
      const x=localX(1),y=s.h-25-Math.round(2*Math.sin(progress*Math.PI*2));
      rect(ctx,x-2,y,2,5,'#bbd5dc');
    }
  }
  function drawFilm(ctx,w,h,time){
    rect(ctx,0,0,w,h,'#27375a');
    rect(ctx,0,h*.54,w,h*.46,'#c18aaa');
    const t=time/100;
    rect(ctx,(Math.floor(t)%(w+7))-4,4,6,5,'#ffe8a7');
    const cloud=w-(Math.floor(t*.7)%(w+12));
    rect(ctx,cloud,2,8,2,'#dae6ec');rect(ctx,cloud+3,1,3,1,'#dae6ec');
    for(let i=0;i<w;i++){
      const j=Math.round(h*.67+Math.sin((i+t)/6)*3);
      rect(ctx,i,j,1,h-j,'#648f9f');rect(ctx,i,j+5,1,h,'#355971');
    }
  }
  function drawEffects(ctx,o,s,fx,originX,originY) {
    if(o.robotPart==='station')return;
    const kind=fx.appliances?.[o.id];
    const mistPhase=fx.mist?.itemId===o.id?fx.mist.phase:
      ['humidify','humidifier'].includes(kind)?(fx.time%2800)/2800:null;
    if(mistPhase!==null){
      const [x,y]=s.mistOutlet||[s.ax,3],vent=o.f?s.w-1-x:x;
      ctx.save();
      const sway=Math.sin(2*Math.PI*mistPhase);
      ctx.globalAlpha=.62;
      rect(ctx,vent-1,y-3,2,3,'#e2f3f4');rect(ctx,vent-1+Math.round(sway),y-5,2,2,'#daeff1');
      for(const offset of [0,1/3,2/3]){
        const rise=(mistPhase+offset)%1;
        const px=vent+Math.round(2*Math.sin(rise*Math.PI*2));
        const py=y-1-Math.round(rise*19);
        ctx.globalAlpha=.85*Math.sin(rise*Math.PI);
        rect(ctx,px-1,py,2,4,'#c1d9df');rect(ctx,px,py-2,2,4,'#f4ffff');
        if(rise>.35)rect(ctx,px+1,py-3,3,2,'#e4f4f7');
      }
      ctx.restore();
    }
    if(fx.reaction?.itemId===o.id&&!['monitor-off','tv-off','power-off','light-off'].includes(kind))drawTapEffect(ctx,o,s,fx,originX,originY);
    const robotAlreadyLit=kind==='robot_vacuum'&&fx.reaction?.itemId===o.id;
    if(kind&&!robotAlreadyLit&&!['light-on','light-off','light-dim','tv-on','tv-off','air-off','robot-pause'].includes(kind))drawAppliance(ctx,o,s,kind,fx.time);
    if((kind==='tv-on'||kind==='monitor-on'||(kind!=='tv-off'&&o.id===fx.tv&&fx.playing))&&!rear(o)){
      if(s.glass&&o.id===fx.tv&&products[o.k].catalogFamily==='모니터')drawMonitorGame(ctx,s,o.f,fx.time);
      else if(s.glass)drawGlass(ctx,s,o.f,(frame,w,h)=>drawFilm(frame,w,h,fx.time));
      else if(!s.reviewed){
        const tv=o.k==='tvset',[x,y,w,h]=s.screen||products[o.k].screen||(tv?[17,3,39,27]:[2,3,25,20]);
        ctx.save();if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
        ctx.transform(1,.5,0,1,x,y);
        ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
        drawFilm(ctx,w,h,fx.time);
        ctx.restore();
      }
    }
    if((o.k==='floor_lamp'||o.k==='wall_light'||products[o.k]?.catalogFamily==='조명')&&kind!=='light-off'&&(kind==='light-on'||kind==='light-dim'||fx.lampLit||fx.litLamps?.has(o.id)||(fx.dimmedLight&&fx.dimmedLight===o.deviceId))){
      // The wall light's shade sits at the drawing's anchor, mirrored with the sprite.
      const sconce=o.k==='wall_light'||isBulb(o)&&isWall(o),x=sconce?(o.f?s.w-s.ax:s.ax):s.w/2,y=sconce?s.ay-3:12;
      const level=fx.moodBrightness?.get(o.deviceId);
      if(level!=null)ctx.globalAlpha*=0.12+0.88*level/100;
      const glow=ctx.createRadialGradient(x,y,2,x,y,24);
      glow.addColorStop(0,fx.dim?'rgba(255,209,108,.65)':'rgba(255,225,166,.95)');glow.addColorStop(1,'rgba(255,210,115,0)');
      ctx.fillStyle=glow;ctx.fillRect(x-24,y-24,48,48);
      ctx.fillStyle='#ffe59e';
      if(sconce)ctx.fillRect(x-3,y-1,6,4);else ctx.fillRect(4,3,12,3);
    }
  }
  // Every pose uses the same foot anchor as the original cat (11, 24).
  const catPoses={front:catImage,back:catBack,side:catWatching,walkFront:walkingFront,walkBack:walkingBack,walkSide:walkingSide,
    sit:seatedWatcher,wind:windCat,sleep:curledCat};
  let actor=catPoses;
  async function useCharacter(key){
    if(!key||key==='cat'){actor=catPoses;return}
    const image=new Image();
    image.src='/characters/'+encodeURIComponent(key)+'.png';
    await image.decode();
    // Source art for these characters looks to the left; the movement code mirrors a right-facing pose.
    const mirror=['mouse','shiba','dachshund','pony','sheep','rooster'].includes(key);
    function pose(width,height,{side=false,step=false}={}){
      const tile=canvas(23,27),g=tile.getContext('2d');
      const x=Math.floor((23-width)/2),y=24-height;
      if(side&&mirror){g.translate(23,0);g.scale(-1,1)}
      g.imageSmoothingQuality='high';
      if(step){
        // Lift one paw without moving the rest of the silhouette.
        const sole=3,w=image.naturalWidth,h=image.naturalHeight,cut=h*(height-sole)/height;
        g.drawImage(image,0,0,w,cut,x,y,width,height-sole);
        g.drawImage(image,0,cut,w/2,h-cut,x,24-sole,width/2,sole-1);
        g.drawImage(image,w/2,cut,w/2,h-cut,x+width/2,24-sole,width/2,sole);
      }else g.drawImage(image,x,y,width,height);
      return sharpenRoomPose(tile);
    }
    if(key.startsWith('person-')||['man','woman','neutral'].includes(key)){
      const scale=Math.min(22/image.width,24/image.height);
      const human=pose(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
      const back=humanBack(human,key);
      actor={key,human,back,sit:seatedPerson(human,false),sitBack:seatedPerson(back,true),sleepHead:sleepingHead(human,key)};
      return;
    }
    const front=pose(22,22),side=pose(22,22,{side:true}),walk=pose(22,21,{side:true,step:true});
    actor={key,roomPoses:roomAnimalPoses(key),front,back:side,side,walkFront:pose(22,21,{step:true}),walkSide:walk,walkBack:walk,
      sit:pose(22,19,{side:true}),wind:pose(22,20,{side:true}),sleep:pose(23,14,{side:true})};
  }
  // Small, dedicated rear and resting silhouettes, anchored at (11,24) like the front art.
  // The head is drawn separately so ears and beaks keep their shape when the body settles.
  const coats={
    squirrel:['#363849','#766c80','#c5b5ba'],mouse:['#a6a2b2','#ebe6ef','#fff6f3'],
    shiba:['#9b502a','#e49b49','#ffda91'],puppy:['#9797a6','#ede9eb','#fffafa'],
    dachshund:['#302b37','#49414a','#ac6c45'],rabbit:['#9d899b','#f4e9ec','#fff8fc'],
    pony:['#633c33','#a56542','#dc9c66'],sheep:['#a29097','#eeded5','#fff6e8'],
    hamster:['#655f6a','#aaa5a7','#fff0dc'],rooster:['#764733','#c28248','#ffd080'],
    chick:['#ab7433','#f4c44c','#fff193']
  };
  function roomAnimalPoses(key){
    const [edge,coat,light]=coats[key];
    function make(sleep){
      const img=canvas(23,27),g=img.getContext('2d');
      const box=(x,y,w,h,c)=>rect(g,x,y,w,h,c);
      function oval(x,y,w,h,c){
        box(x+2,y,w-4,h,c);box(x,y+2,w,h-4,c);
        box(x+1,y+1,w-2,h-2,c);
      }
      const y=sleep?12:8;
      oval(4,16,15,8,edge);oval(5,16,13,7,coat);
      if(key==='squirrel'||key==='shiba'){oval(1,13,7,9,edge);oval(2,14,5,6,light)}
      if(key==='mouse'){box(1,20,4,2,'#cb939d');box(0,16,2,5,'#cb939d')}
      oval(5,y,14,12,edge);oval(6,y+1,12,10,coat);
      if(key==='rabbit'){
        for(const x of [7,13]){box(x,y-6,4,8,edge);box(x+1,y-5,2,7,light)}
      }else if(['mouse','hamster','squirrel'].includes(key)){
        for(const x of [4,15]){oval(x,y-3,6,6,edge);box(x+1,y-2,3,3,light)}
      }else if(['puppy','dachshund','sheep'].includes(key)){
        for(const x of [3,16]){oval(x,y+2,5,8,edge);box(x+1,y+3,3,5,coat)}
        if(key==='sheep'){oval(7,y-1,9,5,light);oval(12,y,6,4,light)}
      }else if(key==='rooster'||key==='chick'){
        if(key==='rooster'){box(8,y-3,3,4,'#b44b48');box(11,y-4,3,5,'#da5b4d')}
        box(18,y+5,3,2,'#d79237');
      }else{
        for(const x of [6,14]){box(x,y-2,4,5,edge);box(x+1,y-3,2,5,coat)}
        if(key==='pony'){box(9,y-1,4,12,edge);box(11,y,2,9,'#825138')}
      }
      if(sleep){box(14,y+5,3,1,edge);box(17,y+4,1,1,edge)}
      else{box(7,21,3,2,light);box(14,21,3,2,light)}
      return img;
    }
    return {back:make(false),sleep:make(true)};
  }
  // Paint the back of the head inside the source silhouette. The original hair outline,
  // clothing, height and foot anchor stay identical as the person turns towards the device.
  function humanBack(front,key){
    const tile=canvas(23,27),g=tile.getContext('2d');
    g.drawImage(front,0,0);
    const pixels=g.getImageData(0,0,23,27);
    const colors=key==='neutral'?[[255,226,210],[233,186,170]]:
      key==='person-sleepy'?[[216,177,140],[167,125,97]]:
      key==='man'?[[85,55,53],[106,68,61]]:[[104,67,61],[129,81,71]];
    for(let y=5;y<14;y++)for(let x=3;x<20;x++){
      const i=(y*23+x)*4;
      if(!pixels.data[i+3])continue;
      const inner=[-1,1,-23,23].every(d=>pixels.data[i+4*d+3]>150);
      if(inner)pixels.data.set(colors[y>=12||x<7?1:0],i);
    }
    g.putImageData(pixels,0,0);
    return tile;
  }
  // Hip contact is (11,23). Bent knees project toward the viewer in front
  // views and recede onto the cushion in rear views. Mirror the whole pose at draw time.
  function seatedPerson(source,rear){
    const tile=canvas(23,rear?23:29),g=tile.getContext('2d');
    const ink='#503944',shade='#79738f',cloth='#aaa5c4',sock='#fff6ee',sole='#906358';
    const palette={x:ink,s:shade,c:cloth,w:sock,b:sole};
    const legs=rear?[
      '..........xxx..',
      '........xxwwx..',
      '......xxccssx..',
      '....xxccssxx...',
      '..xxxxssxx.xxx.',
      '.xsssccccxxwwx.',
      '.xsssssscsxbbx.',
      '..xxxxxxxxxxx..'
    ]:[
      '..xxxxxxx......',
      '.xsscccccxxx...',
      '.xsssccsccccx..',
      '..xccccsxcccx..',
      '..xsscccxwwwx..',
      '...xxsssxwwwxx.',
      '.....xwwxxbbbx.',
      '.....xwwwxxxx..',
      '.....xbbbx.....',
      '......xxx......'
    ];
    if(!rear)g.drawImage(source,0,0,23,21,0,0,23,21);
    legs.forEach((line,y)=>{
      for(let x=0;x<line.length;x++){
        const color=palette[line[x]];
        if(color)rect(g,x+6,y+(rear?15:19),1,1,color);
      }
    });
    if(rear)g.drawImage(source,0,0,23,21,0,0,23,21);
    return tile;
  }
  // Keep the native standing pixels, including bangs, glasses and long side locks.
  function sleepingHead(front,key){
    const tile=canvas(23,19),g=tile.getContext('2d'),chin=key==='neutral'?14:15;
    const source=front.getContext('2d').getImageData(0,0,23,19);
    g.putImageData(source,0,0,0,0,23,chin);
    if(key==='woman'){
      for(const x of [0,16])g.putImageData(source,0,0,x,chin,7,19-chin);
    }
    // The sleepy avatar already has closed lids. The other portraits share the
    // same eye columns; the bald portrait and the glasses use different rows.
    if(key==='person-sleepy')return tile;
    const glasses=key==='person-glasses',eyeY=key==='neutral'?8:glasses?11:10;
    for(const x of [8,14]){
      const cheek=x===8?10:12;
      if(!glasses)g.drawImage(front,cheek,12,1,1,x-1,eyeY,3,2);
      g.drawImage(front,x,eyeY,1,1,x-1,eyeY+Number(!glasses),2,1);
    }
    return tile;
  }
  function drawRoomHuman(ctx,p,fx){
    const r=fx.reaction,kind=r?.kind,t=r?.once??0;
    const sweep=kind==='vacuum'?Math.sin(Math.PI*2*t):0;
    const step=fx.walking&&Math.floor(fx.time/120)%2;
    const bend=['washer','dehumidifier','vacuum'].includes(kind)?2:0;
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));
    if(fx.facingLeft)ctx.scale(-1,1);
    ctx.translate(Math.round(2*sweep),0);
    const sprite=fx.facingAway?actor.back:actor.human;
    ctx.drawImage(sprite,-11,-24+bend-(step?1:0),23,27-bend);
    if(step)rect(ctx,2,-2,3,2,'#644d53');
    if(r&&kind!=='clock'){
      const hand=(x,y)=>{
        rect(ctx,3,-11,4,3,'#c89ca1');
        rect(ctx,6,Math.min(-10,y),2,Math.abs(-10-y)+2,'#f3c7b8');
        rect(ctx,7,y,x-6,2,'#ffe2ce');
      };
      const box=(x,y,w,h,c)=>rect(ctx,x,y,w,h,c);
      if(kind==='tv'||kind==='air'||kind==='robot_vacuum'){
        const y=t<.76?-14:-10;
        hand(10,y);box(9,y-3,4,5,'#344158');box(10,y-2,2,2,kind==='robot_vacuum'?'#8bd7dc':'#d8d9dd');
      }else if(kind==='vacuum'){
        const nozzle=13+Math.round(6*sweep);
        hand(9,-10);box(8,-13,4,5,'#64516a');
        for(let i=0;i<9;i++)box(Math.round(10+(nozzle-10)*i/8),-9+i,2,2,'#a5b6bd');
        box(nozzle-2,-2,7,2,'#514959');
      }else if(kind==='fridge'){
        hand(t<.55?12:9,-10);
        if(t>.45){box(9,-13,4,6,'#84bfcb');box(10,-15,2,2,'#467886');box(10,-12,1,3,'#d6f7ef')}
      }else if(kind==='washer'){
        hand(11,-8);
        if(r.dryer?t>.42:t<.58){box(8,-10,6,4,'#b0c4df');box(9,-10,5,1,'#e4edf5')}
      }else if(kind==='styler'){
        hand(11,-14);
        if(t<.68){box(10,-17,1,3,'#655865');box(7,-14,8,2,'#d8aaa5');box(9,-12,5,5,'#eed3bf')}
      }else if(kind==='dehumidifier'){
        hand(10,-8);
        if(t>.25&&t<.82){box(8,-8,6,5,'#729ba8');box(9,-7,4,2,'#c3e7eb')}
      }else if(kind==='monitor'){
        hand(12,-8+Math.round(Math.sin(4*Math.PI*t)));box(8,-6,7,1,'#878396');
      }else{
        const raised=t<.8&&['switch','lamp','humidifier','purifier'].includes(kind);
        hand(raised?11:9,raised?-14:-10);
      }
    }
    ctx.restore();
  }
  // 쉬기: beds are slept on, sofas and chairs sat on.
  function restKind(o){
    const kind=shopKind(o?.k);
    if(o?.k==='bed'||kind==='침대')return 'sleep';
    if(['sofa','chair','stool','bench','decor_stool'].includes(o?.k)||kind==='소파'||kind==='의자')return 'sit';
    return null;
  }
  // Cushion contacts and the parts of each rear sprite that sit in front of the character.
  // The opposite views mirror these coordinates in the sprite's own pixel grid.
  const cushionArt={
    art_01a:{front:[29,48],rear:[25,43],back:[[29,22],[62,19],[61,54],[43,62],[30,59],[28,45]]},
    art_01b:{front:[39,45],rear:[34,42],back:[[34,39],[70,17],[82,20],[82,55],[34,63]]},
    art_01c:{front:[37,53],rear:[28,51],back:[[32,38],[69,20],[72,52],[53,65],[34,62]]},
    art_03d:{front:[26,49],rear:[22,51],back:[[29,13],[54,12],[54,49],[42,57],[27,58],[27,38]],
      arm:[[8,39],[16,39],[21,42],[19,49],[16,56],[10,54],[8,49]]},
    art_08a:{front:[22,33],rear:[18,35],back:[[22,22],[41,12],[42,36],[23,46],[21,39]]},
    art_08b:{front:[24,34],rear:[19,36],back:[[22,19],[46,11],[47,39],[23,47],[21,38]]}
  };
  // Original furniture uses its projected surface for contact. Backless seats
  // have no foreground layer, so never repaint their entire cushion over the sitter.
  const legacyBackrests={
    chair:{back:[[16,20],[31,12],[31,32],[17,40]]},
    sofa:{back:[[23,30],[55,13],[56,43],[23,57]],arm:[[4,26],[10,25],[24,32],[24,56],[4,46]]}
  };
  // The middle of the seat or the mattress, on its surface (the loft deck included).
  function restPoint(room,o){
    const {w,d}=dims(o),cx=o.x+w/2,cy=o.y+d/2,depth=cx+cy;
    const turn=heading(o),kind=restKind(o),art=cushionArt[o.k];
    if(kind==='sit'&&art){
      const {s,x,y}=place(room,'pink',o);
      const [u,v]=rear(o)?art.rear:art.front;
      return {x:x+(turn>=2?s.w-1-u:u),y:y+v,depth};
    }
    const z=elevation(room,o)+surfaceHeight(room,o);
    const [x,y]=project(room,cx,cy,z);
    const seat={x,y,depth};
    if(kind!=='sleep')return seat;
    // A bed's front is its foot end. The head goes on the pillow and the body runs along the bed.
    const [fx,fy]=frontStep(turn);
    return {...seat,head:bedPoint(room,'pink',o),along:[2*(fx-fy),fx+fy],across:[-2*(fx+fy),fx-fy]};
  }
  // Sample the equipped duvet in bed coordinates. Pull its hem up to the shoulders
  // and taper it back into the original print. Cache in sprite space, including on a loft.
  const sleepingCovers=new WeakMap();
  function sleepingCover(p,bed,loc){
    const surface=bed.f?loc.s.flipped:loc.s.im;
    if(sleepingCovers.has(surface))return sleepingCovers.get(surface);
    const ctx=canvas(loc.s.w,loc.s.h).getContext('2d');
    const cover=ctx.createImageData(loc.s.w,loc.s.h),pixels=loc.s.pixels;
    const [lx,ly]=p.along,[sx,sy]=p.across;
    const hx=Math.round(p.head.x-loc.x),hy=Math.round(p.head.y-loc.y);
    const edge=bed.k==='bed'?5.5:7;
    const det=lx*sy-ly*sx;
    for(let dy=-22;dy<=22;dy++)for(let dx=-38;dx<=38;dx++){
      const v=(dx*sy-dy*sx)/det,u=(dy*lx-dx*ly)/det;
      const width=1-(u/4.2)**2;
      if(width<=0)continue;
      const hem=edge-(edge-2.6)*width;
      if(v<hem||v>edge+8)continue;
      const fade=1-(v-hem)/(edge+8-hem);
      const shift=(edge+2-hem)*fade,relief=width*fade;
      const x=hx+dx,y=hy+dy;
      const sampleX=Math.round(x+lx*shift),sampleY=Math.round(y+ly*shift+relief);
      const src=4*(sampleY*loc.s.w+(bed.f?loc.s.w-1-sampleX:sampleX));
      const dst=4*(y*loc.s.w+x);
      const light=v-hem<.7?.94:v-hem<1.6?1.04:1+relief*(u<0?.03:-.04);
      for(let c=0;c<3;c++)cover.data[dst+c]=pixels[src+c]*light;
      cover.data[dst+3]=pixels[src+3];
    }
    ctx.putImageData(cover,0,0);
    const layers={duvet:ctx.canvas,board:null};
    // Only the headboard itself can hide the face. Keep the openings between slats.
    if(rear(bed)){
      const g=canvas(loc.s.w,loc.s.h).getContext('2d');
      if(bed.f){g.translate(loc.s.w,0);g.scale(-1,1)}
      if(bed.k==='bed')g.drawImage(bedArt(true,bed.bedding,'pink').layers[1],0,0);
      else{
        const slats=bed.k==='art_05a',end=slats?53:67;
        const base=slats?artSprite({...bed,variant:'base'},decor[bed.k]).pixels:null;
        for(let x=7;x<end;x++)for(let y=Math.ceil(46+(x-7)/2);y<loc.s.h;y++){
          const i=(y*loc.s.w+x)*4;
          if(!slats||base[i+1]<176)g.drawImage(loc.s.im,x,y,1,1,x,y,1,1);
        }
      }
      layers.board=g.canvas;
    }
    sleepingCovers.set(surface,layers);
    return layers;
  }
  function drawLyingPerson(ctx,p,bed,loc){
    const h=p.head;
    const {duvet,board}=sleepingCover(p,bed,loc);
    // The collar follows the mattress. Only this strip of the selected shirt
    // rotates with the body; the face keeps the standing sprite's pixel scale.
    ctx.save();ctx.translate(h.x,h.y);
    ctx.rotate(Math.atan2(p.along[1],p.along[0])-Math.PI/2);
    ctx.drawImage(actor.human,5,15,13,4,-6,3,13,7);
    ctx.restore();
    ctx.drawImage(duvet,loc.x,loc.y);
    ctx.save();ctx.translate(Math.round(h.x),Math.round(h.y-(board?4:2)));
    ctx.rotate(-Math.sign(p.along[0])*Math.PI/16);
    ctx.drawImage(actor.sleepHead,-11,-8);
    ctx.restore();
    if(board)ctx.drawImage(board,loc.x,loc.y);
  }
  // Direct seating and watching a screen share the same pose and foreground layers.
  function drawResting(ctx,fx,item,loc){
    const {point:p,kind,heading}=fx.rest,breath=kind==='sleep'&&fx.time?Math.floor(fx.time/900)%2:0;
    if(actor.human&&kind==='sleep'){
      if(item){drawLyingPerson(ctx,p,item,loc);drawSleepZ(ctx,p.head,fx.time)}
      return;
    }
    // A rear-facing backrest is in front of the sitter in the isometric view.
    const backrest=kind==='sit'&&(heading===1||heading===2);
    const [dx,dy]=frontStep(heading);
    const facingLeft=kind==='sit'?dx<dy:fx.facingLeft;
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));
    if(facingLeft)ctx.scale(-1,1);
    if(actor.human){
      ctx.drawImage(backrest?actor.sitBack:actor.sit,-11,-23);
    }else if(kind==='sleep')ctx.drawImage(actor.roomPoses?.sleep||actor.sleep,-11,-24-breath,23,27+breath);
    else if(backrest)ctx.drawImage(actor.roomPoses?.back||actor.back,0,0,23,24,-11,-24,23,24);
    else ctx.drawImage(actor.roomPoses?.sit||actor.sit,-11,-24);
    ctx.restore();
    const art=backrest&&item&&(cushionArt[item.k]||legacyBackrests[item.k]);
    if(art){
      ctx.save();
      // Restrict repainting to the sitter to avoid darkening translucent seat edges.
      ctx.beginPath();
      ctx.rect(Math.round(p.x)-(facingLeft?12:11),Math.round(p.y)-24,23,24);
      ctx.clip();
      ctx.beginPath();
      for(const outline of art.arm?[art.back,art.arm]:[art.back]){
        for(const [i,[u,v]] of outline.entries()){
          const x=loc.x+(heading===2?loc.s.w-u:u),y=loc.y+v;
          if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
        }
        ctx.closePath();
      }
      ctx.clip();
      ctx.drawImage(item.f?loc.s.flipped:loc.s.im,loc.x,loc.y);
      ctx.restore();
    }
    if(kind==='sleep')drawSleepZ(ctx,{x:p.x,y:p.y-14},fx.time);
  }
  // Two small z's drift up from a sleeper's head.
  function drawSleepZ(ctx,at,time){
    if(!time)return;
    const t=(time%3000)/3000;ctx.fillStyle='#574351';
    for(const [k,glyph] of [[0,['###','.#.','###']],[.5,['####','..#.','.#..','####']]]){
      const r=(t+k)%1,zx=Math.round(at.x)+6+Math.round(4*r),zy=Math.round(at.y)-12-Math.round(10*r);
      ctx.globalAlpha=Math.min(1,2*(1-r));
      glyph.forEach((row,j)=>[...row].forEach((ch,i)=>{if(ch==='#')ctx.fillRect(zx+i,zy+j,1,1)}));
    }
    ctx.globalAlpha=1;
  }
  function drawCat(ctx,p,fx) {
    if(actor.human&&fx.actorTap){drawRoomHuman(ctx,p,fx);return}
    if(actor.human){
      ctx.drawImage(actor.human,Math.round(p.x)-11,Math.round(p.y)-24);
      return;
    }
    const stepping=fx.walking && Math.floor(fx.time/110)%2===1;
    let cat=fx.facingAway?actor.back:actor.front;
    if(fx.facingSide)cat=actor.side;
    if(stepping)cat=fx.facingSide?actor.walkSide:fx.facingAway?actor.walkBack:actor.walkFront;
    ctx.save();ctx.translate(Math.round(p.x),Math.round(p.y));
    if(fx.facingLeft)ctx.scale(-1,1);
    if(fx.actorTap&&actor.roomPoses&&fx.facingAway&&!fx.facingSide)cat=actor.roomPoses.back;
    if(fx.reaction)drawReactingCat(ctx,fx.reaction,fx);
    else ctx.drawImage(cat,-11,-24);
    ctx.restore();
  }

  function drawReactingCat(ctx,{kind,progress,wall,perchPose,settle=1,gazeX=0,gazeY=0,watchingCleaner=false,directTap=false,once=0},direction){
    if(perchPose){
      ctx.drawImage(perchPose==='jump'?actor.side:actor.sit,-11,-24);
      return;
    }
    const ease=settle*settle*(3-2*settle);
    const roomPoses=directTap&&actor.roomPoses;
    if(kind==='tv'||kind==='switch'||kind==='inspect'||kind==='clock'){
      const watching=direction.facingAway?(roomPoses?.back||actor.back):direction.facingSide?actor.side:actor.front;
      ctx.drawImage(watching,-11,-24);
      return;
    }
    if(kind==='styler'){
      // Lower the entire silhouette towards the paws before curling up.
      if(ease<0.65){
        const drop=Math.round(9*ease);
        ctx.drawImage(actor.sit,-11,-24+drop,23,27-drop);
      }else{
        const breath=Math.round(pulse(progress,.05,.85));
        ctx.drawImage(roomPoses?.sleep||actor.sleep,-11,-24-breath,23,27+breath);
      }
      return;
    }
    if(kind==='humidifier'||kind==='dehumidifier'){
      ctx.drawImage(actor.sit,-11,-24);
      return;
    }
    if(kind==='monitor'){
      // Face the screen from its viewing side while tapping the controls.
      const bob=Math.round(ease*(Math.floor(progress*16)%2));
      const watching=direction.facingAway?(roomPoses?.back||actor.back):direction.facingSide?actor.side:actor.front;
      ctx.drawImage(watching,-11,-24+bob,23,27-bob);
      return;
    }
    let lean=0,lift=0,sprite=actor.side;
    if(kind==='air'){
      const gust=Math.sin(Math.PI*progress);
      lift=(wall?2:0)+gust;
      lean=-gust;
      sprite=actor.wind;
      if(roomPoses&&actor.key==='rabbit'){
        // A rabbit's long ears lower towards the nape for the whole gust.
        ctx.drawImage(actor.side,0,9,23,18,-11,-15,23,18);
        rect(ctx,-7,-16,9,3,'#c9b8c5');rect(ctx,-8,-16,7,1,'#f9eff2');
        return;
      }
      if(roomPoses&&['chick','rooster'].includes(actor.key)){
        ctx.drawImage(actor.side,-11,-24);
        rect(ctx,-5,-9+Math.round(gust),3,1,coats[actor.key][2]);
        return;
      }
    }else if(kind==='purifier'){
      const sniff=pulse(progress,.24,.46)+pulse(progress,.52,.77);
      lift=pulse(progress,.03,.94)+sniff;
      lean=2*sniff;
    }else if(kind==='fridge'){
      // Look up at the food, then two happy hops.
      const look=Math.min(1,pulse(progress,.04,.94)*2);
      lift=-1+4*look;lean=1+look;
      ctx.translate(0,-Math.round(3*(pulse(directTap?once:progress,.22,.38)+pulse(directTap?once:progress,.42,.58))*ease));
    }else if(kind==='lamp'){
      lift=2;lean=1;
    }else if(kind==='vacuum'){
      // The whole cat steps back quickly, then eases forward and peers at the nozzle.
      const recoil=Math.min(1,Math.max(0,(progress-.15)/.12),Math.max(0,(.71-progress)/.32));
      ctx.translate(-Math.round(6*recoil*ease),-Math.round(2*pulse(progress,.15,.32)*ease));
      lean=2*pulse(progress,.63,.99)-recoil;lift=recoil;
    }else if(kind==='robot_vacuum'){
      if(watchingCleaner)sprite=actor.sit;
      lift=-1+gazeY;lean=1+gazeX;
    }else{
      const angle=washerAngle(progress);
      lean=2*Math.cos(angle);lift=2*Math.sin(angle);
    }
    // Move the face as one piece. Between the chin and paws, sample every
    // destination row so leaning never opens a transparent seam at the neck.
    lift=Math.round(lift*ease);
    const chin=14,feet=23;
    for(let y=-lift;y<sprite.height;y++){
      const weight=Math.min(1,Math.max(0,(feet-y)/(feet-chin+lift)));
      const sourceY=y+Math.round(lift*weight);
      ctx.drawImage(sprite,0,sourceY,sprite.width,1,-11+Math.round(lean*ease*weight),y-24,sprite.width,1);
    }
    if(kind==='fridge'&&(!directTap||once<1))drawHearts(ctx,directTap?once:progress,ease);
  }

  // ---- Bed: a low oak frame drawn as pixel boxes, so the blanket can wear any bedding and a sleeper
  // can lie between the pillow and the blanket. Floor footprint and headboard side match the old sprite:
  // 26 x 41 cells, headboard along the y=0 edge (top right on screen), foot toward the lower left.
  const BED_D=41;
  const bedMaterials={
    wood:{top:'#ddad74',left:'#c9925a',right:'#ad7944',line:'#6f4b2e'},
    mattress:{top:'#fbf7ee',left:'#ece4d6',right:'#dcd2c2',line:'#a39584'},
    pillow:{top:'#ffffff',left:'#f1ede6',right:'#e0dad1',line:'#a29a90'},
    yellow:{top:'#ffe983',left:'#f6d65f',right:'#e6c04b',line:'#a7832f'}
  };
  // Bedding prints use blanket coordinates: u across the bed (0-26) and w from the folded edge to the foot.
  // Every print has a large shape or a strong contrast so it still reads on a phone at 1x.
  const beddingArt={
    pink:{base:'#f7a9c4',fold:'#ffe3ec',line:'#b9637f'},
    lime:{base:'#c7d98f',fold:'#f1f6d8',line:'#7d8f4e'},
    bedding_hotel:{base:'#f8f2e4',fold:'#ffffff',line:'#8f8676',
      top:(u,w,L)=>{const e=Math.min(u,26-u,L-w);return e>=1.4&&e<2.6||e>=3.6&&e<4.8?'#22336e':null},
      side:(c,z,z0)=>z<z0+2.2?'#22336e':null},
    bedding_denim:{base:'#7d9ec7',fold:'#f3ebd7',line:'#3f5779',
      top:u=>(u+1)%6.5<2.4?'#f3ebd7':null,side:(c,z,z0,face)=>face===2&&(c+1)%6.5<2.4?'#f3ebd7':null},
    bedding_gingham:{base:'#fff5d6',fold:'#fffbea',line:'#b08a2c',
      top:(u,w)=>{const a=Math.floor(u/3)%2,b=Math.floor(w/3)%2;return a&&b?'#e8b543':a||b?'#f6d878':null},
      side:(c,z)=>{const a=Math.floor(c/3)%2,b=Math.floor(z/2)%2;return a&&b?'#e8b543':a||b?'#f6d878':null}},
    bedding_plum:{base:'#7b3762',fold:'#f8c6d6',line:'#4a1d3b',
      top:(u,w)=>(u+w)%5<.9||(u-w+100)%5<.9?'#b4679a':null,side:(c,z,z0)=>z<z0+1.4?'#f8c6d6':null},
    bedding_star:{base:'#1d2654',fold:'#34407c',line:'#0e1433',
      top:(u,w)=>((u*7+w*13)|0)%23===0?'#46528c':null,
      stars:[[4,4],[11,15],[21,6],[5,23],[17,25],[23,17],[13,6],[8,9]],moon:[5,13]}
  };
  const bedHex=hex=>{const n=parseInt(hex.slice(1),16);return [n>>16&255,n>>8&255,n&255]};
  const bedShade=(hex,k)=>bedHex(hex).map(c=>Math.round(c*k));
  function bedBoxes(back,hump){
    const mirror=b=>back?{...b,y0:BED_D-b.y1,y1:BED_D-b.y0}:b;
    const head={x0:0,x1:26,y0:0,y1:2,z0:0,z1:17,m:'wood',grain:true}; // low enough to show the face when it faces the room
    const frame={x0:0,x1:26,y0:2,y1:41,z0:0,z1:5,m:'wood'};
    const mattress={x0:1,x1:25,y0:2,y1:40,z0:5,z1:10,m:'mattress'};
    const spare={x0:2,x1:12,y0:3,y1:10,z0:10,z1:14,m:'pillow'};
    const pillow={x0:14,x1:24,y0:3,y1:10,z0:10,z1:14,m:'yellow'};
    const blanket={x0:0,x1:26,y0:12,y1:41,z0:3,z1:12,m:'blanket'};
    const fold={x0:0,x1:26,y0:12,y1:15,z0:12,z1:13,m:'fold'};
    const body=hump?[{x0:15,x1:24,y0:15,y1:33,z0:12,z1:12+hump,m:'blanket',soft:true}]:[];
    // Painter's order: farther boxes first. The sleeper's head goes between the two lists.
    const layers=back?[[frame,mattress,blanket,...body,fold,spare,pillow],[head]]:[[head,frame,mattress,spare,pillow],[blanket,fold,...body]];
    return layers.map(list=>list.map(mirror));
  }
  const bedCache=new Map();
  function bedArt(back,bedding,tone,hump=0){
    const id=beddingArt[bedding]&&bedding.startsWith('bedding_')?bedding:tone==='lime'?'lime':'pink';
    const key=[back,id,hump].join(':');
    if(bedCache.has(key))return bedCache.get(key);
    const print=beddingArt[id],layers=bedBoxes(back,hump),all=bedBoxes(back,3).flat(),pad=1;
    const minX=Math.min(...all.map(b=>2*(b.x0-b.y1))),maxX=Math.max(...all.map(b=>2*(b.x1-b.y0)));
    const minY=Math.min(...all.map(b=>b.x0+b.y0-b.z1)),maxY=Math.max(...all.map(b=>b.x1+b.y1-b.z0));
    const ax=pad-minX,ay=pad-minY,W=maxX-minX+2*pad,H=maxY-minY+2*pad;
    const frontV=v=>back?BED_D-v:v,L=BED_D-12;
    function paint(b,face,u,v,edge){
      if(b.m==='blanket'||b.m==='fold'){
        // The body under the blanket is a soft rise: its edges are a shade of the print, not a seam.
        if(edge)return b.soft?bedShade(print.base,face===1?.86:.74):bedHex(print.line);
        if(b.m==='fold')return bedShade(print.fold,face===1?1:face===2?.94:.84);
        let c;
        if(face===1)c=print.top?.(u,frontV(v)-12,L)||print.base;
        else c=print.side?.(u,v,b.z0,face)||print.base;
        return bedShade(c,face===1?1:face===2?.9:.78);
      }
      const m=bedMaterials[b.m];
      if(edge)return bedHex(m.line);
      if(b.grain&&face>1&&Math.floor(v)%6===3)return bedHex(m.right);
      return bedHex(face===1?m.top:face===2?m.left:m.right);
    }
    const out={ax,ay,w:W,h:H,layers:[],
      pillow:{x:ax+2*(19-(back?BED_D-6.5:6.5)),y:ay+19+(back?BED_D-6.5:6.5)-14}};
    for(const list of layers){
      const c=canvas(W,H).getContext('2d'),img=c.createImageData(W,H),a=img.data,printed=new Uint8Array(W*H);
      for(const b of list){
        const face=new Uint8Array(W*H),U=new Float32Array(W*H),V=new Float32Array(W*H);
        for(let py=0;py<H;py++)for(let px=0;px<W;px++){
          const s=(px+.5-ax)/2,cy=py+.5-ay,i=py*W+px;
          let x=(s+cy+b.z1)/2,y=(cy+b.z1-s)/2;
          if(x>=b.x0&&x<b.x1&&y>=b.y0&&y<b.y1){face[i]=1;U[i]=x;V[i]=y;continue}
          x=s+b.y1;let z=x+b.y1-cy;
          if(x>=b.x0&&x<b.x1&&z>=b.z0&&z<b.z1){face[i]=2;U[i]=x;V[i]=z;continue}
          y=b.x1-s;z=b.x1+y-cy;
          if(y>=b.y0&&y<b.y1&&z>=b.z0&&z<b.z1){face[i]=3;U[i]=y;V[i]=z}
        }
        for(let py=0;py<H;py++)for(let px=0;px<W;px++){
          const i=py*W+px,f=face[i];if(!f)continue;
          const edge=!px||!py||px===W-1||py===H-1||!face[i-1]||!face[i+1]||!face[i-W]||!face[i+W]||
            f>1&&face[i-W]===1||f===2&&face[i+1]===3;
          a.set(paint(b,f,U[i],V[i],edge),i*4);a[i*4+3]=255;
          printed[i]=b.m==='blanket'&&f===1&&!edge?1:0;
        }
      }
      // Stars and the moon are stamped in screen pixels so they stay crisp on the slanted blanket.
      if(print.stars&&list.some(b=>b.m==='blanket')){
        const at=(u,w,top=12)=>{const v=back?BED_D-(w+12):w+12;return [Math.round(ax+2*(u-v)),Math.round(ay+u+v-top)]};
        const dot=(x,y,col)=>{if(x>=0&&y>=0&&x<W&&y<H&&printed[y*W+x])a.set(bedHex(col),(y*W+x)*4)};
        for(const [u,w] of print.stars){
          const [x,y]=at(u,w,hump&&u>=15&&u<24&&w>=3&&w<21?12+hump:12);
          dot(x,y,'#fffbe6');for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])dot(x+dx,y+dy,'#ffd95e');
        }
        const [mx,my]=at(...print.moon);
        ['.###','##..','#...','#...','##..','.###'].forEach((row,j)=>[...row].forEach((ch,k)=>{if(ch==='#')dot(mx+k-2,my+j-3,'#ffd95e')}));
      }
      c.putImageData(img,0,0);out.layers.push(c.canvas);
    }
    const whole=canvas(W,H).getContext('2d');for(const layer of out.layers)whole.drawImage(layer,0,0);
    out.all=whole.canvas;bedCache.set(key,out);return out;
  }
  function bedSprite(o,t){
    const back=rear(o),id=beddingArt[o.bedding]&&o.bedding?.startsWith('bedding_')?o.bedding:t;
    const key='bed:'+id+(back?':rear':'');
    if(!images.has(key)){const art=bedArt(back,o.bedding,t);images.set(key,prepareSprite(art.all,art,false))}
    return images.get(key);
  }
  // The point on the yellow pillow, in front of the headboard, where the sleeper's face rests.
  function bedPoint(room,tone,o){
    const loc=place(room,tone,o),back=rear(o);
    // Local sprite anchors measured on the pillow seam of each catalogue bed;
    // the cushioned double uses the near pillow. place() includes loft height.
    let p;
    if(o.k==='bed')p=bedArt(back,o.bedding,tone).pillow;
    else if(o.k==='art_05b')p=back?{x:64,y:75}:{x:110,y:51};
    else p=back?{x:48,y:68}:{x:93,y:44};
    return {x:loc.x+(o.f?loc.s.w-p.x:p.x),y:loc.y+p.y,depth:o.x+o.y};
  }
  // Expansion mode: every open block next to the floor shows as a dashed floor with a +; a chosen block
  // turns translucent purple, and where it continues the left or back wall that wall rises with it.
  function expansionChoices(room){
    const R=roomData(room);
    if(!R.plan)return [];
    const {w,d}=R.block;
    // A block that joins the floor on its left side widens the room (right side); otherwise it deepens it (front).
    return freeNeighbours(room,R.cells).map(([cx,cy])=>({key:cellKey(cx,cy),cx,cy,x0:cx*w,x1:(cx+1)*w,y0:cy*d,y1:(cy+1)*d,
      side:R.cells.has(cellKey(cx-1,cy))?'right':'front',chosen:R.plan.has(cellKey(cx,cy))}));
  }
  function drawExpansionPlan(ctx,room){
    const R=roomData(room),p=(x,y,z=0)=>project(room,x,y,z);
    const shape=(points,fill,dash)=>{
      ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));ctx.closePath();
      if(fill){ctx.fillStyle=fill;ctx.fill()}
      ctx.setLineDash(dash);ctx.stroke();
    };
    ctx.save();ctx.lineWidth=1;
    for(const c of expansionChoices(room)){
      // Front blocks are sky blue and right-side blocks pink until chosen, then purple.
      ctx.strokeStyle=c.chosen?'#6a45c9':c.side==='right'?'#ff9ec5':'#a9d8ff';
      if(c.chosen&&c.cx===0&&c.y0===R.walls.left)shape([p(0,c.y0,R.wall),p(0,c.y1,R.wall),p(0,c.y1),p(0,c.y0)],'rgba(150,112,230,.42)',[3,2]);
      if(c.chosen&&c.cy===0&&c.x0===R.walls.back)shape([p(c.x0,0,R.wall),p(c.x1,0,R.wall),p(c.x1,0),p(c.x0,0)],'rgba(150,112,230,.42)',[3,2]);
      shape([p(c.x0,c.y0),p(c.x1,c.y0),p(c.x1,c.y1),p(c.x0,c.y1)],c.chosen?'rgba(150,112,230,.38)':c.side==='right'?'rgba(255,158,197,.2)':'rgba(169,216,255,.2)',[3,2]);
      // A pixel + badge in the middle of the block (a - once chosen).
      const [cx,cy]=p((c.x0+c.x1)/2,(c.y0+c.y1)/2);
      rect(ctx,cx-6,cy-6,13,13,'#302735');rect(ctx,cx-5,cy-5,11,11,c.chosen?'#b79cf2':'#ffffff');
      rect(ctx,cx-3,cy-1,7,3,c.chosen?'#ffffff':'#ff77a8');if(!c.chosen)rect(ctx,cx-1,cy-3,3,7,'#ff77a8');
    }
    ctx.restore();
  }
  // The block key under a canvas point in expansion mode, or null.
  function expansionChoiceAt(room,px,py){
    const R=roomData(room),a=(px-R.ox)/2,b=py-R.oy,x=(a+b)/2,y=(b-a)/2;
    return expansionChoices(room).find(c=>x>=c.x0&&x<=c.x1&&y>=c.y0&&y<=c.y1)?.key||null;
  }
  // Crisp one-pixel line between projected points.
  function pxLine(ctx,[ax,ay],[bx,by],color){
    const dx=Math.abs(bx-ax),dy=-Math.abs(by-ay),sx=ax<bx?1:-1,sy=ay<by?1:-1;let err=dx+dy;ctx.fillStyle=color;
    for(;;){ctx.fillRect(ax,ay,1,1);if(ax===bx&&ay===by)break;const e=2*err;if(e>=dy){err+=dy;ax+=sx}if(e<=dx){err+=dx;ay+=sy}}
  }
  function fillPoly(ctx,pts,color){
    ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  // 복층 꾸미기: four finishes, each in three parts (deck floor with its slab edge, stair, railing). A room keeps one
  // choice per part, so the whole set or a single part can change; new blocks and a moved stair use the same choice.
  const loftSets={
    wood:{name:'원목',floor:null,slab:{front:'#b07c4f',frontLight:'#c99561',right:'#8b5a36',edge:'#6b4529'},
      stair:{tread:'#e2b07a',riser:'#c48a55',string:'#9b6a42'},
      rail:{rail:'#e3b57e',railMid:'#c48c58',railDark:'#8f5d35',spindle:'#e8c091',spindleDark:'#a8733f',post:'#d09a62',postDark:'#9a663b'}},
    terrazzo:{name:'아이보리 테라조',floor:{base:'#f2ecdf',line:'#e2d9c8',tile:16,chips:['#a89c8a','#7f7a76','#d6b49b','#c9c2b5']},
      slab:{front:'#d9d0c0',frontLight:'#ece6d9',right:'#c0b5a3',edge:'#8d8273'},
      stair:{tread:'#f6ecd4',riser:'#e5d6b6',string:'#c2b08c'},
      rail:{rail:'#55555b',railMid:'#404046',railDark:'#26262b',spindle:'#5d5d63',spindleDark:'#323237',post:'#4c4c52',postDark:'#2a2a2f'}},
    midnight:{name:'미드나잇 블루',floor:{base:'#8196ab',line:'#62788f',tile:8,shade:'#7488a0'},
      slab:{front:'#4f6279',frontLight:'#6a7f97',right:'#3b4c62',edge:'#2c3a4d'},
      stair:{tread:'#3a4a82',riser:'#2a3765',string:'#1d264a'},
      rail:{rail:'#eef1f5',railMid:'#bfc7d1',railDark:'#838d99',spindle:'#dde2e8',spindleDark:'#9aa4b0',post:'#cdd4dc',postDark:'#8e98a4'}},
    terracotta:{name:'테라코타',floor:{base:'#c4643f',line:'#9c4a2e',tile:10,shade:'#b65a37'},
      slab:{front:'#a3502f',frontLight:'#bd6a45',right:'#863f24',edge:'#62301b'},
      stair:{tread:'#e6d2a6',riser:'#cfb788',string:'#ab9064'},
      rail:{rail:'#6e4b2b',railMid:'#573a20',railDark:'#3c2716',spindle:'#7c5734',spindleDark:'#4b311c',post:'#6c4a2b',postDark:'#402a18'}}
  };
  const loftParts=['floor','stair','rail'];
  const loftFinishes=new Map(); // kept apart from the loft itself, so growing, shrinking or rebuilding keeps it
  function loftFinish(room){const f=loftFinishes.get(room)||{};return Object.fromEntries(loftParts.map(k=>[k,loftSets[f[k]]?f[k]:'wood']))}
  function setLoftFinish(room,finish){loftFinishes.set(room,{...(finish||{})})}
  // The colours the loft pieces are drawn with, for the room being painted.
  function loftPalette(finish){
    const f=Object.fromEntries(loftParts.map(k=>[k,loftSets[finish?.[k]]?finish[k]:'wood']));
    return {ink:'#22182a',...loftSets[f.floor].slab,...loftSets[f.stair].stair,...loftSets[f.rail].rail,floorPattern:loftSets[f.floor].floor};
  }
  let WOOD=loftPalette({});
  // A tiled or terrazzo deck: base colour, grout lines every `tile` floor units and, for terrazzo, small chips.
  function drawDeckPattern(ctx,room,c,z,pat){
    const p=(x,y)=>project(room,x,y,z),{x0,y0,x1,y1,cx,cy}=c;
    fillPoly(ctx,[p(x0,y0),p(x1,y0),p(x1,y1),p(x0,y1)],pat.base);
    if(pat.shade)for(let x=x0;x<x1;x+=pat.tile)for(let y=y0;y<y1;y+=pat.tile)
      if(((x-x0)/pat.tile+(y-y0)/pat.tile)%2===1)fillPoly(ctx,[p(x,y),p(Math.min(x1,x+pat.tile),y),p(Math.min(x1,x+pat.tile),Math.min(y1,y+pat.tile)),p(x,Math.min(y1,y+pat.tile))],pat.shade);
    for(let x=x0+pat.tile;x<x1;x+=pat.tile)pxLine(ctx,p(x,y0),p(x,y1),pat.line);
    for(let y=y0+pat.tile;y<y1;y+=pat.tile)pxLine(ctx,p(x0,y),p(x1,y),pat.line);
    if(pat.chips){
      let seed=(cx*73856093)^(cy*19349663);const rand=()=>((seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff);
      for(let i=0;i<70;i++){const [px,py]=p(x0+rand()*(x1-x0),y0+rand()*(y1-y0));ctx.fillStyle=pat.chips[i%pat.chips.length];ctx.fillRect(Math.round(px),Math.round(py),i%5?1:2,1)}
    }
  }
  // A square wooden beam standing from z0 up to z1 at a floor point: lit face, shaded face, dark outline.
  function drawBeam(ctx,room,x,y,z0,z1,width=4){
    const [bx,by]=project(room,x,y,z0),[,ty]=project(room,x,y,z1),h=by-ty,half=width/2;
    rect(ctx,bx-half-1,ty-1,width+2,h+2,WOOD.ink);
    rect(ctx,bx-half,ty,half,h,WOOD.post);rect(ctx,bx,ty,width-half,h,WOOD.postDark);
    rect(ctx,bx-half,ty,width,1,WOOD.rail);
  }
  // A run of railing between two floor points at height z: chunky top and bottom rails, spindles every
  // 4 grid units and newel posts at the ends; the stair opening is left free.
  function drawRail(ctx,room,from,to,z,gaps){
    const p=(x,y,zz)=>project(room,x,y,zz),[x0,y0]=from,[x1,y1]=to,len=Math.hypot(x1-x0,y1-y0);
    const at=t=>[x0+(x1-x0)*t,y0+(y1-y0)*t],open=t=>{const [x,y]=at(t);return gaps.some(g=>x>=g.x0-.01&&x<=g.x1+.01&&y>=g.y0-.01&&y<=g.y1+.01)};
    const steps=Math.max(1,Math.round(len/4));
    for(let i=1;i<steps;i++){
      const t=i/steps;if(open(t))continue;const [x,y]=at(t),[sx,sy]=p(x,y,z),[,ty]=p(x,y,z+LOFT_RAIL);
      rect(ctx,sx-1,ty,2,sy-ty,WOOD.spindle);rect(ctx,sx,ty,1,sy-ty,WOOD.spindleDark);
    }
    for(let i=0;i<steps;i++){
      const a=i/steps,b=(i+1)/steps;if(open(a)||open(b)||open((a+b)/2))continue;
      const [ax,ay]=at(a),[bx,by]=at(b);
      const top=[p(ax,ay,z+LOFT_RAIL),p(bx,by,z+LOFT_RAIL)],low=[p(ax,ay,z+1.5),p(bx,by,z+1.5)];
      pxLine(ctx,[top[0][0],top[0][1]-1],[top[1][0],top[1][1]-1],WOOD.ink);
      pxLine(ctx,top[0],top[1],WOOD.rail);pxLine(ctx,[top[0][0],top[0][1]+1],[top[1][0],top[1][1]+1],WOOD.railMid);
      pxLine(ctx,[top[0][0],top[0][1]+2],[top[1][0],top[1][1]+2],WOOD.railDark);
      pxLine(ctx,low[0],low[1],WOOD.railMid);pxLine(ctx,[low[0][0],low[0][1]+1],[low[1][0],low[1][1]+1],WOOD.railDark);
    }
    // Newel posts where the railing starts and ends (and on both sides of the stair opening).
    for(const t of [0,1]){if(!open(t)){const [x,y]=at(t);drawBeam(ctx,room,x,y,z,z+LOFT_RAIL+1,3)}}
    for(const g of gaps)for(const [x,y] of [[g.x0,g.y0],[g.x1,g.y1]]){
      const t=Math.abs(x1-x0)>Math.abs(y1-y0)?(x-x0)/(x1-x0):(y-y0)/(y1-y0);
      if(t>0.01&&t<0.99&&Math.abs((y1-y0)*(x-x0)-(x1-x0)*(y-y0))<.01)drawBeam(ctx,room,x,y,z,z+LOFT_RAIL+1,3);
    }
  }
  const loftRailGaps=stair=>!stair?[]:[stair.dir==='front'
    ?{x0:stair.x0,x1:stair.x1,y0:stair.y0,y1:stair.y0}
    :{x0:stair.x0,x1:stair.x0,y0:stair.y0,y1:stair.y1}];
  function drawLoftFrontRails(ctx,room,c,loft){
    const {cx,cy,x0,x1,y0,y1}=c,{cells,z,stair}=loft,gaps=loftRailGaps(stair);
    if(!cells.has(cellKey(cx,cy+1)))drawRail(ctx,room,[x0,y1],[x1,y1],z,gaps);
    if(!cells.has(cellKey(cx+1,cy)))drawRail(ctx,room,[x1,y0],[x1,y1],z,gaps);
  }
  // One loft block: the deck edge faces, the deck (floor art lifted), and railings on the open sides only, so two
  // joined blocks share a floor with no railing between them. No posts reach down to the ground floor.
  function drawLoftCell(ctx,room,c,floorArt){
    const L=lofts.get(room),z=L.z,p=(x,y,zz)=>project(room,x,y,zz),{x0,y0,x1,y1,cx,cy}=c;
    const has=(a,b)=>L.cells.has(cellKey(a,b)),openFront=!has(cx,cy+1),openRight=!has(cx+1,cy);
    const gaps=loftRailGaps(L.stair);
    if(openFront){
      fillPoly(ctx,[p(x0,y1,z),p(x1,y1,z),p(x1,y1,z-LOFT_SLAB),p(x0,y1,z-LOFT_SLAB)],WOOD.front);
      pxLine(ctx,p(x0,y1,z-.5),p(x1,y1,z-.5),WOOD.frontLight);
    }
    if(openRight)fillPoly(ctx,[p(x1,y0,z),p(x1,y1,z),p(x1,y1,z-LOFT_SLAB),p(x1,y0,z-LOFT_SLAB)],WOOD.right);
    ctx.save();ctx.beginPath();[p(x0,y0,z),p(x1,y0,z),p(x1,y1,z),p(x0,y1,z)].forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.closePath();ctx.clip();
    if(WOOD.floorPattern)drawDeckPattern(ctx,room,c,z,WOOD.floorPattern);else ctx.drawImage(floorArt,0,-Math.round(z*data.zf));
    ctx.restore();
    if(openFront){pxLine(ctx,p(x0,y1,z),p(x1,y1,z),WOOD.edge);pxLine(ctx,p(x0,y1,z-LOFT_SLAB),p(x1,y1,z-LOFT_SLAB),WOOD.ink)}
    if(openRight){pxLine(ctx,p(x1,y0,z),p(x1,y1,z),WOOD.edge);pxLine(ctx,p(x1,y0,z-LOFT_SLAB),p(x1,y1,z-LOFT_SLAB),WOOD.ink)}
    // Open edges facing away (the inner side of the ㄱ): no face shows, only the deck edge and its railing.
    const openLeft=cx>0&&!has(cx-1,cy),openBack=cy>0&&!has(cx,cy-1);
    if(openLeft){pxLine(ctx,p(x0,y0,z),p(x0,y1,z),WOOD.edge);drawRail(ctx,room,[x0,y0],[x0,y1],z,gaps)}
    if(openBack){pxLine(ctx,p(x0,y0,z),p(x1,y0,z),WOOD.edge);drawRail(ctx,room,[x0,y0],[x1,y0],z,gaps)}
  }
  // The stair: every step is a box standing on the ground floor, the top one level with the loft.
  function drawStair(ctx,room){
    const L=lofts.get(room),s=L.stair,c=loftConfig(room).stair,n=c.steps,tr=c.tread,z=L.z,p=(x,y,zz)=>project(room,x,y,zz);
    const front=s.dir==='front';
    for(let i=0;i<n;i++){
      const zt=z*(n-i)/n;
      if(front){
        const ya=s.y0+i*tr,yb=ya+tr;
        fillPoly(ctx,[p(s.x1,ya,zt),p(s.x1,yb,zt),p(s.x1,yb,0),p(s.x1,ya,0)],WOOD.string);
        fillPoly(ctx,[p(s.x0,yb,zt),p(s.x1,yb,zt),p(s.x1,yb,0),p(s.x0,yb,0)],WOOD.riser);
        fillPoly(ctx,[p(s.x0,ya,zt),p(s.x1,ya,zt),p(s.x1,yb,zt),p(s.x0,yb,zt)],WOOD.tread);
        pxLine(ctx,p(s.x0,yb,zt),p(s.x1,yb,zt),WOOD.edge);
      }else{
        const xa=s.x0+i*tr,xb=xa+tr;
        fillPoly(ctx,[p(xa,s.y1,zt),p(xb,s.y1,zt),p(xb,s.y1,0),p(xa,s.y1,0)],WOOD.string);
        fillPoly(ctx,[p(xb,s.y0,zt),p(xb,s.y1,zt),p(xb,s.y1,0),p(xb,s.y0,0)],WOOD.riser);
        fillPoly(ctx,[p(xa,s.y0,zt),p(xb,s.y0,zt),p(xb,s.y1,zt),p(xa,s.y1,zt)],WOOD.tread);
        pxLine(ctx,p(xb,s.y0,zt),p(xb,s.y1,zt),WOOD.edge);
      }
    }
    // The bottom edge where the stair meets the floor, and a handrail on the open side.
    if(front){
      pxLine(ctx,p(s.x1,s.y0,0),p(s.x1,s.y1,0),WOOD.ink);pxLine(ctx,p(s.x0,s.y1,0),p(s.x1,s.y1,0),WOOD.ink);
      for(let i=0;i<n;i+=2){const y=s.y0+(i+.5)*tr,zt=z*(n-i)/n;pxLine(ctx,p(s.x1-1,y,zt),p(s.x1-1,y,zt+LOFT_RAIL),WOOD.spindle)}
      pxLine(ctx,p(s.x1-1,s.y1-tr/2,z/n+LOFT_RAIL),p(s.x1-1,s.y0,z+LOFT_RAIL),WOOD.rail);
    }else{
      pxLine(ctx,p(s.x0,s.y1,0),p(s.x1,s.y1,0),WOOD.ink);pxLine(ctx,p(s.x1,s.y0,0),p(s.x1,s.y1,0),WOOD.ink);
      for(let i=0;i<n;i+=2){const x=s.x0+(i+.5)*tr,zt=z*(n-i)/n;pxLine(ctx,p(x,s.y1-1,zt),p(x,s.y1-1,zt+LOFT_RAIL),WOOD.spindle)}
      pxLine(ctx,p(s.x1-tr/2,s.y1-1,z/n+LOFT_RAIL),p(s.x0,s.y1-1,z+LOFT_RAIL),WOOD.rail);
    }
    if(L.preview&&!L.preview.valid){
      ctx.save();ctx.globalAlpha=.45;
      fillPoly(ctx,[p(s.x0,s.y0,z),p(s.x1,s.y0,z),p(s.x1,s.y1,0),p(s.x0,s.y1,0)],'#ff5a6e');
      ctx.restore();
    }
  }
  // 복층 넓히기: open blocks along the walls as pink dashed deck outlines with a +; chosen ones tinted purple.
  function drawLoftGrowth(ctx,room){
    const L=lofts.get(room),g=L.preview.grow,{w:bw,d:bd}=blockSize(room),p=(x,y)=>project(room,x,y,L.z);
    ctx.save();ctx.lineWidth=1;ctx.setLineDash([3,2]);
    for(const [cx,cy] of g.choices){
      const chosen=g.chosen.has(cellKey(cx,cy)),x0=cx*bw,x1=x0+bw,y0=cy*bd,y1=y0+bd;
      ctx.beginPath();[p(x0,y0),p(x1,y0),p(x1,y1),p(x0,y1)].forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));ctx.closePath();
      ctx.fillStyle=chosen?'rgba(150,112,230,.35)':'rgba(255,158,197,.22)';ctx.strokeStyle=chosen?'#6a45c9':'#ff77a8';ctx.fill();ctx.stroke();
      const [mx,my]=p((x0+x1)/2,(y0+y1)/2);
      rect(ctx,mx-6,my-6,13,13,'#302735');rect(ctx,mx-5,my-5,11,11,chosen?'#b79cf2':'#ffffff');
      rect(ctx,mx-3,my-1,7,3,chosen?'#ffffff':'#ff77a8');if(!chosen)rect(ctx,mx-1,my-3,3,7,'#ff77a8');
    }
    ctx.restore();
  }
  // 줄이기: a − on every block that can be picked (on the ground, or on the loft deck at its height). The chosen block
  // turns red, a block that cannot go yet turns grey with what is in the way outlined in orange (loft blocks or the
  // stair), and the furniture that would go back to the inventory is tinted red.
  const shrinks=new Map(),redCache=new WeakMap();
  function setShrink(room,plan){if(plan)shrinks.set(room,plan);else shrinks.delete(room)}
  function redSilhouette(s,flip){
    let pair=redCache.get(s);if(!pair){pair={};redCache.set(s,pair)}
    const k=flip?'f':'n';
    if(!pair[k]){
      const c=canvas(s.w,s.h).getContext('2d');c.drawImage(flip?s.flipped:s.im,0,0);
      c.globalCompositeOperation='source-atop';c.fillStyle='rgba(232,58,82,.55)';c.fillRect(0,0,s.w,s.h);pair[k]=c.canvas;
    }
    return pair[k];
  }
  function drawShrinkPlan(ctx,room,tone,ordered){
    const P=shrinks.get(room),L=lofts.get(room),{w:bw,d:bd}=blockSize(room),z=P.layer==='loft'?L?.z||0:0;
    for(const o of ordered)if(P.doomed?.has(o.id)){const {s,x,y}=place(room,tone,o);ctx.drawImage(redSilhouette(s,o.f),x,y)}
    const quad=(x0,y0,x1,y1,zz)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(([x,y])=>project(room,x,y,zz));
    const path=pts=>{ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));ctx.closePath()};
    ctx.save();ctx.lineWidth=1;
    for(const [cx,cy] of P.choices){
      const k=cellKey(cx,cy),chosen=P.chosen===k,blocked=P.blockedCells.has(k);
      path(quad(cx*bw,cy*bd,(cx+1)*bw,(cy+1)*bd,z));ctx.setLineDash(chosen?[]:[3,2]);
      ctx.fillStyle=chosen?'rgba(240,70,96,.42)':blocked?'rgba(110,100,120,.38)':'rgba(255,158,197,.2)';
      ctx.strokeStyle=chosen?'#d8304d':blocked?'#6b6274':'#ff77a8';ctx.fill();ctx.stroke();
      const [mx,my]=project(room,(cx+.5)*bw,(cy+.5)*bd,z);
      rect(ctx,mx-6,my-6,13,13,'#302735');rect(ctx,mx-5,my-5,11,11,chosen?'#ff9aae':blocked?'#d9d4de':'#ffffff');
      if(blocked){
        for(let i=-3;i<=3;i++){
          rect(ctx,mx+i,my+i,2,2,'#534959');rect(ctx,mx+i,my-i,2,2,'#534959');
        }
      }else rect(ctx,mx-3,my-1,7,3,chosen?'#ffffff':'#e0405a');
    }
    ctx.setLineDash([]);ctx.lineWidth=2;ctx.strokeStyle='#ff9a1f';
    for(const [cx,cy] of P.blockers?.cells||[]){path(quad(cx*bw,cy*bd,(cx+1)*bw,(cy+1)*bd,L?.z||0));ctx.stroke()}
    if(P.blockers?.stair&&L?.stair){const s=L.stair;path(quad(s.x0,s.y0,s.x1,s.y1,0));ctx.stroke()}
    ctx.restore();
  }
  // The block under a canvas point on the plane being shrunk, or null.
  function shrinkChoiceAt(room,px,py){
    const P=shrinks.get(room);if(!P)return null;
    const z=P.layer==='loft'?lofts.get(room)?.z||0:0,R=roomData(room),a=(px-R.ox)/2,b=py-R.oy+z*data.zf,x=(a+b)/2,y=(b-a)/2,{w:bw,d:bd}=blockSize(room);
    const hit=P.choices.find(([cx,cy])=>x>=cx*bw&&x<=(cx+1)*bw&&y>=cy*bd&&y<=(cy+1)*bd);
    return hit?cellKey(...hit):null;
  }
  // 계단 옮기기: every place the stair can go is outlined on the floor (pink when free, grey when something is in the
  // way); where it stands now keeps a purple outline. The chosen place shows the real stair.
  function drawStairChoices(ctx,room){
    const {choices,home}=lofts.get(room).preview.stairs,p=(x,y)=>project(room,x,y,0);
    const outline=(b,fill,stroke,dash)=>{
      ctx.beginPath();[p(b.x0,b.y0),p(b.x1,b.y0),p(b.x1,b.y1),p(b.x0,b.y1)].forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));
      ctx.closePath();ctx.setLineDash(dash);ctx.fillStyle=fill;ctx.strokeStyle=stroke;ctx.fill();ctx.stroke();
    };
    ctx.save();ctx.lineWidth=1;
    for(const c of choices)outline(c,c.free?'rgba(255,158,197,.22)':'rgba(110,100,120,.18)',c.free?'#ff77a8':'#8d8496',[3,2]);
    if(home)outline(home,'rgba(150,112,230,.12)','#6a45c9',[1,2]);
    ctx.restore();
  }
  // The stair place under a canvas point on the floor (its footprint, or the nearest one close by), or -1.
  function stairChoiceAt(room,px,py){
    const choices=lofts.get(room)?.preview?.stairs?.choices;if(!choices)return -1;
    const R=roomData(room),a=(px-R.ox)/2,b=py-R.oy,x=(a+b)/2,y=(b-a)/2;
    let best=-1,near=12;
    choices.forEach((c,i)=>{
      const inside=x>=c.x0&&x<=c.x1&&y>=c.y0&&y<=c.y1,d=Math.hypot(x-(c.x0+c.x1)/2,y-(c.y0+c.y1)/2)-(inside?100:0);
      if(d<near){near=d;best=i}
    });
    return best;
  }
  // Is a canvas point on the stair (its footprint or its slope up to the loft)?
  function stairAt(room,px,py){
    const L=lofts.get(room),s=L?.stair;if(!s)return false;
    const p=(x,y,z)=>project(room,x,y,z),q=s.dir==='front'
      ?[p(s.x0,s.y0,L.z),p(s.x1,s.y0,L.z),p(s.x1,s.y1,0),p(s.x0,s.y1,0)]
      :[p(s.x0,s.y0,L.z),p(s.x1,s.y0,0),p(s.x1,s.y1,0),p(s.x0,s.y1,L.z)];
    let inside=false;
    for(let i=0,j=q.length-1;i<q.length;j=i++){
      const [xi,yi]=q[i],[xj,yj]=q[j];
      if((yi>py)!==(yj>py)&&px<(xj-xi)*(py-yi)/(yj-yi)+xi)inside=!inside;
    }
    return inside;
  }
  // A small picture of a loft finish (or one part of it) for the finish picker.
  function loftSwatch(canvasEl,finish,part=null){
    const g=canvasEl.getContext('2d'),P=loftPalette(finish),w=canvasEl.width,h=canvasEl.height;
    g.clearRect(0,0,w,h);g.imageSmoothingEnabled=false;
    const show=k=>!part||part===k;
    if(show('floor')){
      const pat=P.floorPattern;g.fillStyle=pat?pat.base:'#d9a46c';g.fillRect(0,0,w,h*.62);
      g.fillStyle=pat?pat.line:'#c48a55';const t=pat?Math.max(6,pat.tile):10;
      for(let x=t;x<w;x+=t)g.fillRect(x,0,1,h*.62);for(let y=t;y<h*.62;y+=t)g.fillRect(0,y,w,1);
      if(pat?.chips)for(let i=0;i<40;i++){g.fillStyle=pat.chips[i%pat.chips.length];g.fillRect((i*37)%w,(i*23)%Math.round(h*.6),1,1)}
      g.fillStyle=P.front;g.fillRect(0,h*.62,w,4);
    }
    if(show('stair'))for(let i=0;i<4;i++){g.fillStyle=P.riser;g.fillRect(6+i*8,h-10-i*6,10,10+i*6);g.fillStyle=P.tread;g.fillRect(6+i*8,h-12-i*6,10,3)}
    if(show('rail')){g.fillStyle=P.rail;g.fillRect(w*.45,h*.18,w*.5,3);g.fillStyle=P.railDark;g.fillRect(w*.45,h*.18+3,w*.5,1);
      for(let x=w*.48;x<w*.95;x+=6){g.fillStyle=P.spindle;g.fillRect(Math.round(x),h*.18+4,2,h*.3)}}
  }
  // The growth block under a canvas point (read on the deck plane), or null.
  function loftGrowthAt(room,px,py){
    const L=lofts.get(room),g=L?.preview?.grow;if(!g)return null;
    const R=roomData(room),a=(px-R.ox)/2,b=py-R.oy+L.z*data.zf,x=(a+b)/2,y=(b-a)/2,{w:bw,d:bd}=blockSize(room);
    const hit=g.choices.find(([cx,cy])=>x>=cx*bw&&x<=(cx+1)*bw&&y>=cy*bd&&y<=(cy+1)*bd);
    return hit?cellKey(...hit):null;
  }
  // The loft and stair as pieces in the drawing order: a piece goes after everything under or behind it.
  function withLoft(room,ordered){
    const L=lofts.get(room);
    // Things on a loft that is not shown (switched off) stay saved but out of sight.
    if(!L)return ordered.some(o=>o.lv===2)?ordered.filter(o=>o.lv!==2):ordered;
    if(L.view==='ground')return ordered.filter(o=>o.lv!==2);
    const {w:cw,d:cd}=blockSize(room);
    const pieces=L.list.map(([cx,cy])=>({loft:'cell',cx,cy,x0:cx*cw,x1:(cx+1)*cw,y0:cy*cd,y1:(cy+1)*cd}));
    if(L.stair)pieces.push({loft:'stair',x0:L.stair.x0,x1:L.stair.x1,y0:L.stair.y0,y1:L.stair.y1});
    pieces.sort((a,b)=>a.x0+a.y0-b.x0-b.y0||a.x0-b.x0);
    const merged=[...ordered];
    const footprint=e=>e.loft?e:itemRect(e);
    for(const piece of pieces){
      let at=0;
      merged.forEach((e,i)=>{
        const f=footprint(e);
        if((!e.loft&&isWall(e))||rectsMeet(f,piece)||f.x1<=piece.x0||f.y1<=piece.y0)at=i+1;
      });
      merged.splice(at,0,piece);
    }
    // Things standing on the deck come after the deck blocks under them.
    // Taken from the front back, each goes right after its deck block and ahead of the ones already moved, so the
    // order sorted() gave them (furniture before what rests on it) is kept.
    for(const o of merged.filter(e=>!e.loft&&e.lv===2).reverse()){
      const r=itemRect(o);let last=-1;
      merged.forEach((e,i)=>{if(e.loft==='cell'&&rectsMeet(r,e))last=i});
      const at=merged.indexOf(o);
      if(last>at){merged.splice(at,1);merged.splice(last,0,o)}
    }
    // Front rails sit in front of the objects on their deck cell, including moving cleaners.
    for(const cell of pieces.filter(piece=>piece.loft==='cell')){
      let after=merged.indexOf(cell);
      merged.forEach((o,i)=>{
        if(!o.loft&&o.lv===2&&rectsMeet(cell,itemRect(o)))after=Math.max(after,i);
      });
      merged.splice(after+1,0,{...cell,loft:'rail'});
    }
    return merged;
  }
  const finishedBackgrounds=new WeakMap();
  function applySurfaceArt(background,room){
    const choices=roomFinishes.get(room);
    const texture=group=>{
      const choice=choices?.[group],good=choice&&decor[choice.sku];
      return good?.category===group&&Object.hasOwn(good.variants,choice.variant)?surfaceTexture(choice.sku,choice.variant):null;
    };
    const wall=texture('벽지'),floor=texture('바닥');
    if(!wall&&!floor)return background;
    const previous=finishedBackgrounds.get(background);
    if(previous?.wall===wall&&previous.floor===floor)return previous.art;
    const R=roomData(room),art=canvas(background.width,background.height),ctx=art.getContext('2d');
    ctx.drawImage(background,0,0);ctx.imageSmoothingEnabled=false;
    if(wall){
      const height=Math.max(0,(R.wall??wallHeight(room))*data.zf-2);
      for(const [sign,run] of [[-1,R.walls?.left??R.D],[1,R.walls?.back??R.W]]){
        ctx.save();ctx.transform(sign,0.5,0,1,R.ox,R.oy);
        ctx.fillStyle=ctx.createPattern(wall,'repeat');ctx.fillRect(0,-height,run*2-1,height);
        if(sign<0){ctx.fillStyle='rgba(45,30,24,.12)';ctx.fillRect(0,-height,run*2-1,height)}
        ctx.restore();
      }
    }
    if(floor){
      ctx.save();ctx.transform(2,1,-2,1,R.ox,R.oy);ctx.fillStyle=ctx.createPattern(floor,'repeat');
      if(R.cells){
        ctx.beginPath();
        for(const cell of R.cells){const [x,y]=cell.split(',').map(Number);ctx.rect(x*R.block.w,y*R.block.d,R.block.w,R.block.d)}
        ctx.fill();
      }else ctx.fillRect(0,0,R.W,R.D);
      ctx.restore();
    }
    finishedBackgrounds.set(background,{wall,floor,art});return art;
  }
  // While a smart switch is being linked: a dashed line from the switch to each light picked so far, numbered in
  // the order they will come on, and a ring on the lights that can still be picked.
  const DIGITS={'1':['010','110','010','010','111'],'2':['111','001','111','100','111'],'3':['111','001','111','001','111']};
  function drawSwitchLinks(ctx,room,tone,ordered,links){
    const mid=o=>{const {s,x,y}=place(room,tone,o);return [Math.round(x+s.w/2),Math.round(y+s.h/2)]};
    const byId=new Map(ordered.map(o=>[o.id,o]));
    const from=byId.get(links.from);
    if(!from)return;
    const start=mid(from);
    ctx.save();
    ctx.lineWidth=1;
    const badge=(cx,cy,text,solid)=>{
      ctx.fillStyle=solid?'#6a45c9':'#ffffff';ctx.strokeStyle='#6a45c9';
      ctx.beginPath();ctx.arc(cx+.5,cy+.5,5.5,0,Math.PI*2);ctx.fill();ctx.stroke();
      const rows=DIGITS[text];
      if(rows){ctx.fillStyle=solid?'#ffffff':'#6a45c9';rows.forEach((row,j)=>[...row].forEach((bit,i)=>{if(bit==='1')ctx.fillRect(cx-1+i,cy-2+j,1,1)}))}
      else{ctx.fillStyle='#6a45c9';ctx.fillRect(cx-2,cy,5,1);ctx.fillRect(cx,cy-2,1,5)}
    };
    ctx.setLineDash([3,2]);ctx.strokeStyle='#6a45c9';
    links.to.forEach(id=>{
      const light=byId.get(id);if(!light)return;
      const end=mid(light);
      ctx.beginPath();ctx.moveTo(start[0]+.5,start[1]+.5);ctx.lineTo(end[0]+.5,end[1]+.5);ctx.stroke();
    });
    ctx.setLineDash([]);
    for(const id of links.candidates){const light=byId.get(id);if(light){const [cx,cy]=mid(light);badge(cx,cy,'+',false)}}
    links.to.forEach((id,i)=>{const light=byId.get(id);if(light){const [cx,cy]=mid(light);badge(cx,cy,String(i+1),true)}});
    ctx.restore();
  }
  // Routine preview: where the cleaner has been, as a pale trail on the floor.
  function drawCleanTrail(ctx,room,trail){
    ctx.save();
    ctx.fillStyle='#eefbff';
    for(const [x,y,fade] of trail){
      const [px,py]=project(room,x,y,0);
      ctx.globalAlpha=.2*fade;
      ctx.fillRect(px-5,py-2,10,4);
    }
    ctx.restore();
  }
  // Routine preview: the light, weather and temperature of the condition a routine was found under.
  function drawAmbient(ctx,box,ambient,time){
    const [left,top,right,bottom]=box,w=right-left,h=bottom-top;
    const tint=({morning:'rgba(255,238,170,.14)',evening:'rgba(255,128,48,.27)',night:'rgba(18,32,92,.42)'})[ambient.band];
    ctx.save();
    ctx.beginPath();ctx.rect(left,top,w,h);ctx.clip();
    // Tint only what the room has drawn, so the sky around a cropped card keeps its own colour.
    const wash=color=>{ctx.globalCompositeOperation='source-atop';ctx.fillStyle=color;ctx.fillRect(left,top,w,h);ctx.globalCompositeOperation='source-over'};
    if(tint)wash(tint);
    if(ambient.temperature==='hot')wash('rgba(255,96,40,.1)');
    if(ambient.temperature==='cold')wash('rgba(80,140,255,.14)');
    if(ambient.humid)wash('rgba(222,236,246,.16)');
    const t=time||0;
    if(ambient.band==='morning'){
      ctx.fillStyle='rgba(255,255,255,.1)';
      for(const offset of [.2,.5]){
        const x=left+w*offset;
        ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x+w*.1,top);ctx.lineTo(x+w*.4,bottom);ctx.lineTo(x+w*.3,bottom);ctx.closePath();ctx.fill();
      }
    }
    if(ambient.band==='night'){
      ctx.fillStyle='#fff7c8';
      for(let i=0;i<12;i++){
        if(t&&Math.floor(t/500+i)%5===0)continue;
        ctx.fillRect(left+(i*83)%w,top+8+(i*37)%Math.round(h*.3),3,3);
      }
    }
    if(ambient.temperature==='hot'){
      const pulse=t?1+.12*Math.sin(t/400):1;
      ctx.fillStyle='#ffd23f';ctx.strokeStyle='#ffd23f';ctx.lineWidth=3;
      const cx=left+34,cy=top+34;
      ctx.beginPath();ctx.arc(cx,cy,13*pulse,0,Math.PI*2);ctx.fill();
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4;
        ctx.beginPath();ctx.moveTo(cx+Math.cos(a)*19,cy+Math.sin(a)*19);ctx.lineTo(cx+Math.cos(a)*(25+4*pulse),cy+Math.sin(a)*(25+4*pulse));ctx.stroke();
      }
    }
    if(ambient.weather==='rain'){
      ctx.strokeStyle='rgba(160,200,255,.85)';ctx.lineWidth=2;
      for(let i=0;i<34;i++){
        const x=left+((i*97+Math.floor(t*(.16+(i%3)*.04)))%(w+30))-10,y=top+((i*53+Math.floor(t*(.5+(i%4)*.08)))%h);
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-3,y+9);ctx.stroke();
      }
    }
    if(ambient.weather==='snow'||ambient.temperature==='cold'){
      ctx.fillStyle='rgba(255,255,255,.92)';
      const flakes=ambient.weather==='snow'?34:12;
      for(let i=0;i<flakes;i++){
        const sway=Math.sin(t/700+i)*6,y=top+((i*61+Math.floor(t*(.05+(i%3)*.02)))%h);
        ctx.fillRect(left+((i*89)%w)+sway,y,3,3);
      }
    }
    if(ambient.humid){
      ctx.strokeStyle='rgba(235,247,255,.9)';ctx.lineWidth=1.5;
      for(let i=0;i<10;i++){
        const x=left+((i*131)%w),y=bottom-((i*47+Math.floor(t*.03*(1+i%3)))%Math.round(h*.7));
        ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.stroke();
      }
    }
    ctx.restore();
  }
  // Routine preview: a sensor sends out rings, and dashed lines carry a dot to the appliances that react.
  function drawSignals(ctx,room,tone,ordered,signals){
    const mid=o=>{const {s,x,y}=place(room,tone,o);return [Math.round(x+s.w/2),Math.round(y+s.h/2)]};
    const byId=new Map(ordered.map(o=>[o.id,o]));
    const time=signals.time||0;
    ctx.save();
    ctx.lineWidth=2;ctx.strokeStyle='#ff9f1c';ctx.fillStyle='#ff9f1c';
    ctx.setLineDash([4,3]);ctx.lineDashOffset=-Math.floor(time/80);
    for(const [from,to] of signals.links){
      const a=byId.get(from),b=byId.get(to);
      if(!a||!b)continue;
      const [x0,y0]=mid(a),[x1,y1]=mid(b);
      ctx.beginPath();ctx.moveTo(x0+.5,y0+.5);ctx.lineTo(x1+.5,y1+.5);ctx.stroke();
    }
    ctx.setLineDash([]);
    for(const [from,to] of signals.links){
      const a=byId.get(from),b=byId.get(to);
      if(!a||!b)continue;
      const [x0,y0]=mid(a),[x1,y1]=mid(b),t=time?(time%900)/900:.5;
      ctx.fillRect(Math.round(x0+(x1-x0)*t)-2,Math.round(y0+(y1-y0)*t)-2,5,5);
    }
    for(const id of signals.sources){
      const o=byId.get(id);
      if(!o)continue;
      const [cx,cy]=mid(o);
      for(const offset of [0,.5]){
        const phase=time?((time%1200)/1200+offset)%1:.35+offset*.4;
        ctx.globalAlpha=1-phase;
        ctx.beginPath();ctx.arc(cx+.5,cy+.5,4+phase*14,0,Math.PI*2);ctx.stroke();
      }
      ctx.globalAlpha=1;
      ctx.fillRect(cx-2,cy-2,5,5);
    }
    ctx.restore();
  }
  // The atlas leaves a transparent fringe inside a rug's placement rectangle. Extend only
  // adjoining edges, in floor coordinates. Never resize the saved layout or the shop thumbnail.
  const rugJoins=new WeakMap();
  const straightRugs=new Set(['art_04a','art_04d','art_04f','art_04h','art_04i']);
  function joinedRug(room,o,s,rugs){
    const {w,d}=dims(o);
    const straight=straightRugs.has(o.k);
    let left=false,back=false,right=0,front=0,trimX=0,trimY=0;
    for(const p of rugs){
      if(p===o||(p.lv===2)!==(o.lv===2)||elevation(room,p)!==elevation(room,o))continue;
      const size=dims(p);
      // Straighten a slightly staggered outside hem without moving either stored item.
      if(straight&&o.k===p.k&&size.w===w&&size.d===d){
        const dx=p.x-o.x,dy=p.y-o.y;
        if(Math.abs(dx)<=2&&Math.abs(dy)===d)trimX=dx;
        if(Math.abs(dy)<=2&&Math.abs(dx)===w)trimY=dy;
      }
      // A one-cell seam in an old layout is covered by the lower-coordinate tile.
      if(o.y<p.y+size.d&&p.y<o.y+d){
        if(o.x===p.x+size.w||o.x===p.x+size.w+1)left=true;
        if(p.x===o.x+w||p.x===o.x+w+1)right=p.x-o.x-w+1;
      }
      if(o.x<p.x+size.w&&p.x<o.x+w){
        if(o.y===p.y+size.d||o.y===p.y+size.d+1)back=true;
        if(p.y===o.y+d||p.y===o.y+d+1)front=p.y-o.y-d+1;
      }
    }
    if(!left&&!right&&!back&&!front)return null;
    if(trimX>0?left:right)trimX=0;
    if(trimY>0?back:front)trimY=0;
    const key=[left,back,right,front,trimX,trimY].join(':');
    if(!rugJoins.has(s))rugJoins.set(s,new Map());
    const cache=rugJoins.get(s);
    if(cache.has(key))return cache.get(key);
    const W=w+Number(right===2),D=d+Number(front===2);
    const tile=canvas(2*(W+D),W+D),pen=tile.getContext('2d');
    const frame=pen.createImageData(tile.width,tile.height);
    const ax=o.f?s.w-s.ax:s.ax;
    function sample(t,size,start,end,trim){
      if(trim>0&&t<trim+3)return t-trim;
      if(trim<0&&t>size+trim-3)return t-trim;
      if(!straight){
        // Expand curved outlines smoothly toward contact without squaring off their corners.
        if(start&&t<5)return 1+t*.8;
        if(end&&t>size-5)return size-5+(t-size+5)*4/(end===2?6:5);
        return t;
      }
      // Mirror the interior textile past the shaded border.
      if(start&&t<2.5)return 5-t;
      if(end&&t>size-2.5)return 2*size-5-t;
      return t;
    }
    for(let py=0;py<tile.height;py++)for(let px=0;px<tile.width;px++){
      const dx=px+.5-2*D,dy=py+.5,u=dy/2+dx/4,v=dy/2-dx/4;
      if(u<Math.max(0,trimX)||v<Math.max(0,trimY)||u>=W+Math.min(0,trimX)||v>=D+Math.min(0,trimY))continue;
      const a=sample(u,w,left,right,trimX),b=sample(v,d,back,front,trimY);
      const x=Math.floor(ax+2*(a-b)),y=Math.floor(s.ay+a+b);
      if(x<0||y<0||x>=s.w||y>=s.h)continue;
      const src=4*(y*s.w+(o.f?s.w-1-x:x));
      frame.data.set(s.pixels.subarray(src,src+4),4*(py*tile.width+px));
    }
    pen.putImageData(frame,0,0);
    const result={tile,dx:ax-2*D,dy:s.ay};
    cache.set(key,result);
    return result;
  }
  function paint(ctx,room,tone,ordered,selected,fx,blocked=false,wood=false,outdoors=false) {
    ctx.imageSmoothingEnabled=false;
    WOOD=loftPalette(loftFinishes.get(room));
    // A character up on the loft or the stair is drawn after the loft piece it stands on.
    let catHeld=!!(fx?.cat?.gz>0);
    if(outdoors)ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
    const view=viewKey(room);
    const base=outdoors?imageFor('outside:'+(wood?'wood':'room')+':'+view+':'+tone):wood?images.get('wood:'+view+':'+tone):bg(room,tone);
    const background=applySurfaceArt(base,room);
    ctx.drawImage(background,0,0);
    if(fx?.dim) ctx.drawImage(images.get('shade:'+view+':'+tone),0,0);
    if(roomData(room).plan)drawExpansionPlan(ctx,room);
    if(fx?.trail?.length)drawCleanTrail(ctx,room,fx.trail);
    let catPainted=!fx?.cat;
    const perchId=fx?.reaction?.perchPose?fx.reaction.itemId:null;
    const loft=lofts.get(room);
    if(loft?.view==='ground'&&loft.stair&&stairMarks){
      const s=loft.stair,p=(x,y)=>project(room,x,y,0);
      ctx.save();ctx.strokeStyle='#6a45c9';ctx.lineWidth=1;ctx.setLineDash([3,2]);ctx.fillStyle='rgba(150,112,230,.18)';
      ctx.beginPath();[p(s.x0,s.y0),p(s.x1,s.y0),p(s.x1,s.y1),p(s.x0,s.y1)].forEach(([x,y],i)=>i?ctx.lineTo(x+.5,y+.5):ctx.moveTo(x+.5,y+.5));
      ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    }
    const rugs=ordered.filter(o=>shopKind(o.k)==='러그');
    for(const o of withLoft(room,ordered)){
      if(loft?.view==='loft'&&!o.loft&&o.lv!==2){ctx.save();ctx.globalAlpha=.35;const {s:sp,x,y}=place(room,tone,o);ctx.drawImage(o.f?sp.flipped:sp.im,x,y);ctx.restore();continue}
      if(o.loft){
        ctx.save();if(loft.preview)ctx.globalAlpha=.85;
        if(o.loft==='cell')drawLoftCell(ctx,room,o,background);
        else if(o.loft==='rail'){
          if(!catPainted&&catHeld===false&&fx?.cat.gz===loft.z&&!fx.rest&&perchId==null&&
            fx.cat.gx>=o.x0&&fx.cat.gx<o.x1&&fx.cat.gy>=o.y0&&fx.cat.gy<o.y1){
            drawCat(ctx,fx.cat,fx);catPainted=true;
          }
          drawLoftFrontRails(ctx,room,o,loft);
        }else drawStair(ctx,room);
        ctx.restore();
        if(catHeld&&fx.cat.gx>=o.x0-1&&fx.cat.gx<=o.x1+1&&fx.cat.gy>=o.y0-1&&fx.cat.gy<=o.y1+1)catHeld=false;
        continue;
      }
      const {s,x,y}=place(room,tone,o);
      if(fx && !catPainted && !catHeld && !fx.rest && perchId==null && products[o.k].layer && !isWall(o) && o.x+o.y>fx.depth){
        drawCat(ctx,fx.cat,fx);catPainted=true;
      }
      const glow=fx?.focusedProduct===o.id&&fx.tapGlow>0;
      if(glow){ctx.save();ctx.filter='brightness('+(1+0.25*fx.tapGlow)+')'}
      const join=rugs.length>1&&shopKind(o.k)==='러그'&&joinedRug(room,o,s,rugs);
      if(join)ctx.drawImage(join.tile,x+join.dx,y+join.dy);
      else ctx.drawImage(o.f?s.flipped:s.im,x,y);
      if(glow)ctx.restore();
      if(fx){
        ctx.save();ctx.translate(x,y);drawEffects(ctx,o,s,fx,x,y);ctx.restore();
        if(!catPainted&&o.id===perchId){drawCat(ctx,fx.cat,fx);catPainted=true}
        if(!catPainted&&fx.rest&&o.id===fx.rest.itemId){drawResting(ctx,fx,o,{s,x,y});catPainted=true}
      }
    }
    if(fx&&!catPainted){if(fx.rest)drawResting(ctx,fx);else drawCat(ctx,fx.cat,fx)}
    if(fx?.ambient)drawAmbient(ctx,fx.ambient.box,fx.ambient,fx.ambient.time);
    if(fx?.switchLinks)drawSwitchLinks(ctx,room,tone,ordered,fx.switchLinks);
    if(fx?.signals)drawSignals(ctx,room,tone,ordered,fx.signals);
    if(loft?.preview?.grow)drawLoftGrowth(ctx,room);
    if(loft?.preview?.stairs)drawStairChoices(ctx,room);
    if(shrinks.has(room))drawShrinkPlan(ctx,room,tone,ordered);
    if(selected&&(!fx||fx.focusedProduct!==selected.id)){
      mark(ctx,room,tone,selected,blocked);
      if(!fx&&directionGuideProducts.has(products[selected.k].behaviorKey||selected.k))markFront(ctx,room,selected);
    }
  }
  function previewCleaningRoute(turn){
    const distance=12,travel=distance/robotSpeed,legTime=travel+180;
    const corners=[{x:0,y:0}];
    for(let leg=0;leg<4;leg++){
      const [dx,dy]=frontStep((turn+leg)%4),start=corners[leg];
      corners.push({x:start.x+dx*distance,y:start.y+dy*distance});
    }
    const center={x:corners[2].x/2,y:corners[2].y/2};
    const project=({x,y})=>({x:2*(x-center.x-y+center.y),y:x-center.x+y-center.y});
    return {points:corners.map(project),pose(time){
      const elapsed=time%(4*legTime+700);
      const step=Math.floor(elapsed/legTime);
      if(step>=4)return {...project(corners[0]),turn};
      const from=corners[step],to=corners[step+1];
      const pos=robotLegPosition({x0:from.x,y0:from.y,x1:to.x,y1:to.y,t0:step*legTime,t1:step*legTime+travel},elapsed);
      return {...project(pos),turn:(turn+step)%4};
    }};
  }
  function drawPreviewCleaningRoute(ctx,anchor,points){
    ctx.save();
    ctx.translate(anchor.x,anchor.y);
    ctx.beginPath();
    ctx.moveTo(points[0].x,points[0].y);
    for(const point of points.slice(1))ctx.lineTo(point.x,point.y);
    ctx.strokeStyle='#baaccb';
    ctx.lineWidth=1;
    ctx.setLineDash([2,2]);
    ctx.stroke();
    const start=points[0];
    ctx.fillStyle='#d0c2df';
    ctx.beginPath();
    ctx.ellipse(start.x,start.y,7,4,0,0,Math.PI*2);
    ctx.fill();
    ctx.restore();
  }
  function drawTopWasher(ctx,s,o,kind,time){
    const lid=s.washerInteraction?.washerLid;
    if(!lid||rear(o))return;
    ctx.save();
    if(o.f){ctx.translate(s.w,0);ctx.scale(-1,1)}
    if(kind==='washer-top-cycle'){
      const [x,y]=lid.display.map(Math.round);
      rect(ctx,x-3,y-1,6,1,'#405d62');
      rect(ctx,x-2,y,2,1,'#c3eadb');
      rect(ctx,x+1,y,2,1,Math.floor(time/440)%2?'#96c6bc':'#c3eadb');
      if(!s.cycleLight){
        const shake=Math.floor(time/90)%2;
        rect(ctx,-2-shake,s.h-19,1,5,'#a5c2cd');
        rect(ctx,s.w+1+shake,s.h-17,1,5,'#a5c2cd');
      }
    }else{
      const phase=time%3500;
      const open=Math.max(0,Math.min(1,(phase-220)/580,(2920-phase)/640));
      if(open>.02){
        const [x,y]=lid.hingeLeft,[rx,ry]=lid.hingeRight,[fx,fy]=lid.frontLeft;
        const plane=(dx,dy)=>ctx.transform((rx-x)/32,(ry-y)/32,dx/16,dy/16,x,y);
        const dx=fx-x,dy=fy-y;
        ctx.save();
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(rx,ry);ctx.lineTo(...lid.frontRight);ctx.lineTo(fx,fy);ctx.closePath();ctx.clip();
        plane(dx,dy);
        rect(ctx,0,0,32,16,'#9d9fa8');
        rect(ctx,1,1,30,14,'#585d6d');
        ctx.fillStyle='#b9bdc4';ctx.beginPath();ctx.ellipse(16,8,12,6,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#303743';ctx.beginPath();ctx.ellipse(16,8,10,4.5,0,0,Math.PI*2);ctx.fill();
        ctx.restore();
        const angle=open*Math.PI*.46;
        plane(dx*Math.cos(angle),dy*Math.cos(angle)-Math.hypot(dx,dy)*1.15*Math.sin(angle));
        rect(ctx,0,0,32,16,'#777d8c');
        rect(ctx,1,1,30,14,'#bbc0ca');
        rect(ctx,3,3,26,10,'#9da5b2');
        rect(ctx,3,3,26,1,'#d7dbe2');
      }
    }
    ctx.restore();
  }
  function interactionPreview(item,front,back){
    const k='review-appliance';
    products[k]={...item,k};
    const product=products[k],base=familySprite({k,turn:0},'pink');
    const frontSprite=reviewedSprite(product,base,front,front);
    const rearSprite=reviewedSprite(product,base,back,front);
    const firstRow=s=>Math.floor(s.pixels.findIndex((value,i)=>i%4===3&&value>0)/4/s.w);
    const screen=['TV','모니터'].includes(product.catalogFamily);
    const trimTop=screen?Math.max(0,Math.min(firstRow(frontSprite),firstRow(rearSprite))):0;
    const robot=product.catalogFamily==='로봇청소기';
    const x=robot?32:15,y=(robot?30:24)-trimTop;
    const frame=canvas(frontSprite.w+x+(robot?60:32),frontSprite.h+y+(robot?25:11)),scene=frame.getContext('2d');
    scene.imageSmoothingEnabled=false;
    const cat={x:x+frontSprite.w+(robot?41:17),y:y+frontSprite.h+3};
    const anchor={x:x+frontSprite.ax,y:y+frontSprite.ay};
    const station=robot&&product.hasDock?[0,1,2,3].map(turn=>familySprite({k,turn,robotPart:'station'},'pink')):null;
    const mobile=station?[0,1,2,3].map(turn=>familySprite({k,turn,robotPart:'mobile'},'pink')):null;
    const routes=robot?[0,1,2,3].map(previewCleaningRoute):null;
    return (ctx,{turn=0,kind,effect,time=0,playing=false})=>{
      const route=kind==='robot_vacuum'?routes?.[turn]:null;
      const cleaning=route&&playing;
      const pose=route?route.pose(playing?time:0):{x:0,y:0,turn};
      const o={id:1,k,turn:pose.turn,f:pose.turn%2,x:0,y:0,e:0};
      if(cleaning&&mobile?.[o.turn])o.robotPart='mobile';
      const s=o.robotPart?mobile[o.turn]:rear(o)?rearSprite:frontSprite,W=ctx.canvas.width,H=ctx.canvas.height;
      const washing=playing&&kind==='washer-top-cycle'&&s.washerInteraction?.washerLid&&!rear(o);
      const left=robot?anchor.x+pose.x-(o.f?s.w-s.ax:s.ax):x+(washing?Math.round(Math.sin(time/45)):0);
      const top=robot?anchor.y+pose.y-s.ay:y;
      const progress=(time%2100)/2100;
      const fx={cat,time,facingLeft:cat.x>left+s.w/2,facingSide:true};
      scene.clearRect(0,0,frame.width,frame.height);
      if(route)drawPreviewCleaningRoute(scene,anchor,route.points);
      const dock=cleaning&&station?.[turn];
      if(dock){
        const start=route.points[0];
        scene.drawImage(turn%2?dock.flipped:dock.im,anchor.x+start.x-(turn%2?dock.w-dock.ax:dock.ax),anchor.y+start.y-dock.ay);
      }
      scene.drawImage(o.f?s.flipped:s.im,left,top);
      if(playing){
        if(effect)fx.appliances={[o.id]:effect};
        if(kind)fx.reaction={itemId:o.id,kind,progress,once:progress,settle:Math.min(1,time%2100/380),directTap:true};
        scene.save();scene.translate(left,top);
        if(kind==='washer-lid'||kind==='washer-top-cycle')drawTopWasher(scene,s,o,kind,time);
        else drawEffects(scene,o,s,fx,left,top);
        scene.restore();
        drawCat(scene,cat,fx);
      }
      // Zoom the appliance, animation, and character together in room proportions.
      const scale=Math.min(W/frame.width,H/frame.height);
      const w=Math.round(frame.width*scale),h=Math.round(frame.height*scale);
      ctx.clearRect(0,0,W,H);ctx.imageSmoothingEnabled=false;
      ctx.drawImage(frame,Math.floor((W-w)/2),Math.floor((H-h)/2),w,h);
    };
  }
  function thumbnail(c,k,tone,pose={f:0}) {
    const x=c.getContext('2d'),s=orientedSprite({...pose,k},tone),flipped=pose.f;
    x.clearRect(0,0,c.width,c.height);
    // Keep monitors on a common scale in adjacent inventory cards as well as in the room.
    const monitor=products[k]?.catalogFamily==='모니터';
    const scale=Math.min((c.width-4)/Math.max(s.w,monitor?66:0),(c.height-4)/Math.max(s.h,monitor?59:0),2);
    const w=Math.round(s.w*scale),h=Math.round(s.h*scale);
    x.imageSmoothingEnabled=false;x.drawImage(flipped?s.flipped:s.im,Math.round((c.width-w)/2),Math.round((c.height-h)/2),w,h);
  }
  return {interactionPreview,catalogSprite:familySprite,setStairMarks,restKind,restPoint,stairAt,loftSwatch,loftSets,loftFinish,setLoftFinish,stairChoiceAt,useCharacter,isHuman:()=>!!actor.human,canClimbCatTower:()=>actor===catPoses,surfaceTexture,setFinishes:(room,finishes)=>roomFinishes.set(room,finishes||{}),setShrink,shrinkChoiceAt,loftGrowthAt,fitsLoft,hitsLoftDeck,setLoftView,loftView,loftLimit,loftGrowth,withLoft,setLoft,loftOf,loftHeight,stairSpots,stairIssue,stairBox,loftStarts,loftObstacle,setExpansion,expansionOf,blocksOf,blockSize,expansionChoiceAt,expansionChoices,onFloor,fitsFloor,heading,frontStep,robotSpeed,robotLegPosition,robotTravel,robotCrossesStep,turnTo,facingScreen,products,names,defaults,load,bg,roomData,dims,body,isBulb,isWall,isWallLight,wallDraggable,wallLightPosition,adjustableHeight,placementBlocker,zone,elevation,topElevation,restsOnFurniture,surfaceUnder,tabletopDrop,settleOnFurniture,restingOn,project,place,bedPoint,bedArt,beddingIds:Object.keys(beddingArt).filter(k=>k.startsWith('bedding_')),clamp,sorted,hits,nearbyTarget,paint,thumbnail};
})();
