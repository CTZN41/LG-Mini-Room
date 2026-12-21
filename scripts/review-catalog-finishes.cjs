// Replay the reviewed P2/P3 and follow-up changes on the pack from #337.
// node scripts/review-catalog-finishes.cjs input.pack.gz output.pack.gz
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const sharp=require('sharp');
const targets=require('./catalog-finish-targets.json');
const ink=0x282433,light=0xf5f2ec;
const shade=(rgb,d)=>[16,8,0].reduce((c,s)=>c+(Math.max(0,Math.min(255,((rgb>>s)&255)+d))<<s),0);

// All dimensions are unscaled sprite pixels. A positive x step on a cabinet
// front adds half a pixel to y. Do not draw over transparent placement margins.
function surface(data,{w,h}){
  const pos=(x,y)=>4*(x+w*y);
  const solid=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&data[pos(x,y)+3]>127;
  const color=(x,y)=>data.readUInt32BE(pos(x,y))>>>8;
  const lum=(x,y)=>{const i=pos(x,y);return (data[i]+data[i+1]+data[i+2])/3};
  function dot(x,y,c){if(solid(x,y))data.writeUInt32BE(c*256+255,pos(x,y))}
  function line(x,y,n,c){for(let k=0;k<n;k++)dot(x+k,y+(k>>1),c)}
  function rect(x,y,a,b,c){for(let j=0;j<b;j++)for(let i=0;i<a;i++)dot(x+i,y+j,c)}
  function oval(x,y,a,b,c){
    for(let j=-b;j<=b;j++){
      const r=Math.round(a*Math.sqrt(1-j*j/(b*b)));
      rect(x-r,y+j,r*2+1,1,c);
    }
  }
  function each(fn){for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(solid(x,y))fn(x,y,lum(x,y))}
  return {w,h,data,solid,color,lum,dot,line,rect,oval,each};
}
function fridge(p,m,task,code,rear){
  const {dot,rect,line,each,color}=p;
  function tallDoor(right){
    m.reviewed=true;m.wideSwing=right;
    m.fridgeDoors=[[6,17,92,30,29,104,right?'right':'left']];
  }
  function grip(right){
    for(let x=7;x<=10;x++)for(let y=23;y<48;y++)dot(x,y,color(13,49));
    const x=right?27:8,y=right?53:44;
    rect(x,y,2,16,ink);rect(x,y+1,1,14,0x9d979b);rect(x,y+2,1,9,light);
  }
  switch(task){
    case '화이트 이지핸들': {
      // White metal front and cooler side shadows. Keep rear vents and outlines.
      const palette=new Map([[0xeeebe3,0xf5f6f4],[0xd6cedc,0xd9dfe3],[0xfffcf5,0xffffff]]);
      each((x,y)=>{
        const tone=palette.get(color(x,y));
        if(tone!==undefined)dot(x,y,tone);
      });
      if(!rear){
        grip(true);
        tallDoor(false);
        m.doorEdge=[28,60];
      }
      break;
    }
    case '손잡이와 회전축':
    case '손잡이 위치': {
      const right=task==='손잡이 위치'||['X322GB8SK','Y322GB3SK','Y322GP3SK','Y322GY3SK'].includes(code);
      grip(right);tallDoor(!right);break;
    }
    case '전면 표시부':
      if(code==='F-A201GDW'){
        line(9,21,18,ink);line(12,24,10,0x93a5ae);break;
      }
      if(code!=='M451SS53'){grip(false);tallDoor(true)}
      rect(17,29,3,10,ink);rect(18,30,1,2,0xb5d4e1);
      dot(18,34,0x999dae);dot(18,36,0x999dae);break;
    case '칸 높이': {
      const cut=({M301S31:59,M336DS123:60,M341S43:61,Q342GNN153S:61,Q405MEE151:58})[code];
      for(let x=6;x<=30;x++){
        const dy=(x-6)>>1;
        const lower=color(x,76+dy);
        for(let y=cut+2;y<=70;y++)dot(x,y+dy,lower);
        dot(x,cut+dy,ink);dot(x,cut+dy+1,0x494451);
        if(x>6&&x<30)dot(x,cut+dy+2,shade(lower,20));
      }
      m.doorEdge=[8,cut+1];m.reviewed=true;m.wideSwing=true;
      m.fridgeDoors=[[6,17,cut,30,29,cut+12,'right']];
      if(code==='M341S43'){rect(17,28,3,9,ink);rect(18,30,1,2,0xb5d4e1)}
      break;
    }
    case '상단 패널 색상':
      each((x,y,l)=>{
        if(l>78&&y<55+Math.floor((x-3)/2)-Math.max(0,x-33))
          dot(x,y,shade(0xcfa49e,Math.round((l-180)*.6)));
        else if(l>78&&(rear||x>33))dot(x,y,shade(0xe6d7c8,Math.round((l-207)*.85)));
      });break;
    case '색상 계열':
      each((x,y,l)=>{if(l>46)dot(x,y,shade(color(x,y),x<34?55:39))});break;
    case '상부 진열창':
    case '노크온 창 대비':
    case '와인셀러 선반': {
      const wine=task==='와인셀러 선반',wide=task==='상부 진열창';
      const x=wine||wide?8:20,y=wide||wine?20:26,n=wide||wine?21:12;
      const h=wine?p.h-43:wide?41:33;
      for(let j=0;j<h;j++)for(let i=0;i<n;i++){
        const edge=i===0||i===n-1||j===0||j===h-1;
        let c=edge?0x555561:shade(wide?0x4a5963:0x373848,Math.round(14*(1-i/n)));
        if(!edge&&j%(wine?9:10)===7)c=wine?0xc7ab89:0x909ea9;
        if(!edge&&(i===2||i+j===10))c=shade(c,24);
        dot(x+i,y+j+(i>>1),c);
      }
      if(wine)line(14,y+5,7,ink);
      break;
    }
    case '급수부 명암':
      line(6,36,10,0xa4a6ae);line(6,49,10,0xc5c7c7);line(7,50,8,0x606979);
      rect(10,41,2,3,0x818991);break;
    case '손잡이 대비': {
      const y=m.doorEdge[1]-1;
      line(5,y,28,0x4d4553);line(6,y+2,26,0xbbb5b7);
      if(code==='F756SI014')rect(18,38,1,23,0x67606c);
      break;
    }
  }
}

// Upper dryer / lower washer. Preserve outlines, portholes and controls.
const colors={E:0xe6d7c8,D:0xab706c,R:0xa1897b,P:0xe8b9c2,G:0x70867c,N:0x93b5ac,Y:0x45485d,T:0xa39185,A:0xe0cbb0};
const towers={
  W16DR:'RD',W16ED:'DE',W20ED:'DE',W20RD:'DR',
  W16RE:'ER',W16RP:'PR',W20ERM:'RE',W20NEM:'EN',W20NGM:'GN',W20NRM:'RN',
  W20REZM:'ER',W20REM:'ER',W21EGZ:'GE',WL21NEHU:'EN',WL21NEZU:'EN',
  WL21RNZU:'NR',WA2323GEHN:'EG',WA2323GEZN:'EG',WA2525TAP6Z:'AT',WL22YEHU:'EY',WL22YEZU:'EY'
};
function laundry(p,m,task,code,rear){
  const {each,color,line,dot,rect,lum}=p;
  if(!rear)m.cycleLight=true;
  if(task==='통돌이 작동 표시'){
    const lid=m.washerInteraction.washerLid;
    const y=lid.hingeRight[1]-2;
    lid.display=[33,y];
    line(27,y-4,12,ink);line(27,y-3,12,0x474854);
    return;
  }
  if(task==='본체 마감'){
    each((x,y,l)=>{
      if(l>105&&(rear||!(x<26&&Math.hypot(x-15,(y-45)*.75)<11)))
        dot(x,y,shade(0x535361,Math.round((l-200)*.39)));
    });
    if(!rear){line(16,25,7,0xbdbec9);line(17,27,4,0x84b7cc)}
  }
  if(task.startsWith('하단 구성품')){
    const mini=task.endsWith('미니');
    const x=m.w===53?8:4,y=m.h===95?63:m.h===91?62:52;
    if(m.h===79){
      // Shorten the original cabinet in place to make room for the drawer.
      const copy=Buffer.from(p.data);
      each((i,j)=>{
        const dy=Math.floor((i-3)/2)-Math.max(0,i-25);
        const z=j-dy;
        if(z<15||z>61||i===3||i===25||i===45)return;
        const from=z<52?15+Math.floor((z-15)*47/37):60;
        const src=((from+dy)*m.w+i)*4;
        if(copy[src+3])dot(i,j,copy.readUInt32BE(src)>>>8);
      });
      if(!rear)m.drumCenter=[15,40];
    }
    line(x,y,21,ink);line(x,y+1,21,0x817f87);
    for(let i=0;i<19;i++)dot(x+21+i,y+10-(i>>1),0x575060);
    if(!rear){
      line(x+4,y+5,13,ink);line(x+5,y+6,11,0x777784);
      if(mini){line(x+5,y+7,11,0x483f51);line(x+15,y+10,3,0x95c9d4)}
    }
    return;
  }
  if(task.startsWith('워시타워')){
    const tones=towers[code];
    if(tones){
      each((x,y,l)=>{
        const z=y-Math.floor((x-3)/2)+Math.max(0,x-25);
        if(l<62||(!rear&&x<=26&&[34,85].some(c=>Math.hypot(x-15,(z-c)*.69)<12)))return;
        const base=colors[tones[z<64?0:1]];
        dot(x,y,shade(base,(x>25?-43:0)+(z<14?17:0)+Math.round((l-155)*.1)));
      });
    }
    if(rear){
      line(4,62,22,0x494252);line(4,63,22,0xb9ada6);
      for(let i=0;i<19;i++)dot(26+i,72-(i>>1),0x494252);
    }else{
      for(let i=0;i<5;i++)line(4,62+i,22,ink);
      line(6,65,4,0xb3c6cb);line(12,68,5,0xe4e3df);line(19,71,4,0x9ebdc4);
    }
  }
}
function air(p,m,task,code){
  const {line,rect,dot,oval,color}=p;
  if(task==='벽걸이 하단 루버'){
    for(let i=0;i<26;i++){
      const x=4+i,y=16+(i>>1);
      for(let j=0;j<=5;j++)dot(x,y+j,j===3?ink:j===4?0x92929c:color(x,y-2));
    }
    m.outlet=[16,25];return;
  }
  if(task.startsWith('천장형')){
    const round=task.endsWith('원형');
    m.ceilingVent=round?'round':'square';
    m.outlet=[21,round?12:13];
    if(round){
      oval(21,12,12,5,0x958f90);oval(21,12,11,4,0x3e3943);
      oval(21,12,9,3,0xcbcbd1);
      for(let j=-2;j<=2;j++)for(let i=-7;i<=7;i+=2)dot(21+i,12+j,0x888993);
    }else{
      for(let i=-8;i<=8;i++)for(let j=-8;j<=8;j++){
        const r=Math.max(Math.abs(i),Math.abs(j));
        if(r<=5||r===7)dot(21+i-j,13+Math.floor((i+j)/2),r===7?ink:(i+j)%2?0x7c7b89:0x4b4857);
      }
    }
    return;
  }
  if(task==='상업용 그릴'){
    for(let i=0;i<18;i++){
      const x=4+i,y=12+(i>>1);
      for(let k=0;k<76;k++){
        const top=k<13,grill=k>=22&&(/PF|F9S/.test(code)||k%10<4);
        dot(x,y+k,top?(k%3?ink:0x696676):grill?(k%2?0x98969e:0xc2bfc2):0xe3dfd9);
      }
    }
    line(10,31,6,0x6b6774);m.outlet=[12,22];return;
  }
  const window=code.startsWith('WQ'),vertical=task==='세로 그릴';
  const end=window?16:14;
  for(let x=4;x<=end;x++){
    const z=10+((x-4)>>1);
    const tone=color(x,window?49:75);
    const edge=Math.min(x-4,end-x);
    for(let j=0;j<(window?39:42);j++){
      const rail=vertical?(window||edge<=3):edge<2&&j>2-edge*2&&j<39+edge*2;
      dot(x,z+j,rail?(vertical?(x%2?0x777680:ink):ink):tone);
    }
  }
  if(!vertical){
    oval(9,27,2,2,0x737588);rect(9,26,1,2,0xddded9);
    line(6,49,6,0x868693);
  }
  m.outlet=[5,18];
}
function purifier(p,m,task,code){
  const {color,lum,dot,oval,rect,w,h,solid}=p;
  if(task==='테이블형 표시등'){m.statusLight=[34,15];return}
  if(task==='에어로타워 표시등'){m.statusLight=[19,60];return}
  if(task==='본체 타공'){
    const portable=code.startsWith('AP'),wide=code==='AS185LGAA';
    const cx=w>>1;
    for(let y=portable?13:Math.round(h*.46);y<h-(portable?7:13);y+=2){
      for(let x=cx-9+(y%4===0?1:0);x<=cx+9;x+=wide?2:3){
        if(!solid(x-2,y)||!solid(x+2,y)||lum(x,y)<43)continue;
        dot(x,y,shade(color(x,y),lum(x,y)>145?-45:35));
      }
    }
    return;
  }
  const x=w>>1,y=h===98?21:22;
  const rim=lum(x,y+3)<110?0x514e5c:0xb2b3b9;
  oval(x,y,9,9,ink);oval(x,y,8,8,rim);
  oval(x,y,7,7,0x31313f);
  for(let i=-6;i<=6;i+=2)for(let j=-6;j<=6;j++)if(i*i+j*j<=39)dot(x+i,y+j,0x60606a);
  oval(x,y,4,4,0x888a94);oval(x,y,3,3,0x464756);
  rect(x-4,y-7,5,1,shade(rim,32));m.statusLight=[x,y];
}

function monitor(p,m){
  const {top,bottom}=m.glass;
  const copy=Buffer.from(p.data),left=top[0][0],right=top.at(-1)[0];
  // Move the bezel and glass together toward the endpoint chord. Keep the stand fixed.
  const shifts=top.map(([x,y])=>Math.round((top[0][1]+(x-left)*.5-y)*.65));
  for(let x=left;x<=right;x++){
    const i=top.findIndex(([u])=>u>=x)||1;
    const f=(x-top[i-1][0])/(top[i][0]-top[i-1][0]);
    const lerp=(a,b)=>Math.round(a*(1-f)+b*f);
    const dy=lerp(shifts[i-1],shifts[i]),b=lerp(bottom[i-1][1],bottom[i][1]);
    for(let y=0;y<=b+dy+1;y++){
      const a=4*(y*p.w+x);
      if(y>=dy)copy.copy(p.data,a,a-4*p.w*dy,a-4*p.w*dy+4);
      else p.data.fill(0,a,a+4);
    }
  }
  for(const curve of [top,bottom])curve.forEach((pt,i)=>pt[1]+=shifts[i]);
  for(let x=right+2;x<p.w;x++)for(let y=0;y<=bottom.at(-1)[1];y++){
    if(p.solid(x,y)&&!p.solid(x+1,y)&&p.solid(x-1,y)){
      p.dot(x-1,y,ink);p.data.writeUInt32BE(0,4*(y*p.w+x));
    }
  }
}
function tv(p,m,task,code,rear,screen){
  const [x,y,w,h]=screen;
  const white=task==='흰색 TV 프레임',consoleTV=task==='하단 콘솔';
  p.each((i,j,l)=>{
    const a=i-x,b=j-y-a/2;
    if(!rear&&a>=0&&a<w&&b>=-1&&b<=h)return;
    if(white){
      p.dot(i,j,!p.solid(i-1,j)||!p.solid(i+1,j)||!p.solid(i,j+1)||!p.solid(i,j-1)?0x40394a:l<50?0xcecad2:light);
    }else if(consoleTV&&b>=h+1){
      p.dot(i,j,b<h+2?ink:b<h+5?0xa29c9b:0x746f72);
    }else if(task==='특수형 프레임'){
      if(b>=h+1)p.dot(i,j,l>100?0xd3ccd0:0x484255);
      else if(b<0)p.dot(i,j,shade(p.color(i,j),13));
    }
  });
  if(white&&!rear){
    p.line(x-1,y-1,w+2,light);p.line(x-1,y+h+1,w+2,light);
  }
  if(!rear&&task==='특수형 프레임'){
    if(code.startsWith('OLED'))p.line(x,y+h+2,w,0x85818c);
    else if(code==='27LX5QMNA')p.line(x-2,y+h+4,w+4,0xbba697);
    else p.line(x+2,y+h+2,w-4,0x78747e);
    if(code==='42LX3QKNA'||code==='27TQ615SP'){
      const cx=x+(w>>1),cy=y+h+(w>>2)+5;
      p.rect(cx-1,cy-4,3,5,ink);
      for(let i=-8;i<=8;i++)p.dot(cx+i,cy+Math.floor(i*.36+Math.abs(i)*.27),0x747281);
    }
  }
}
function small(p,m,task,rear){
  const {dot,rect,oval,line,each}=p;
  switch(task){
    case '로봇 상판':
      oval(19,17,7,4,ink);oval(19,17,6,3,0x45414d);rect(17,16,5,1,0xd5d0c6);
      rect(18,21,3,8,ink);rect(18,21,3,1,light);dot(19,23,0x85889a);break;
    case '로봇 전면부':
      rect(14,19,4,6,ink);rect(15,20,2,2,0x807d8a);
      line(5,23,17,0x716d75);line(5,24,17,ink);break;
    case '센서 외형':
      p.data.fill(0);
      for(let j=0;j<14;j++)for(let i=-5;i<=5;i++){
        const y=j+10+Math.round(Math.sqrt(25-i*i)*.42);
        p.data.writeUInt32BE((Math.abs(i)===5||j===13?ink:i>2?0xc4c1cd:light)*256+255,(y*p.w+11+i)*4);
      }
      for(let j=-3;j<=3;j++)for(let i=-5;i<=5;i++)if(i*i/25+j*j/9<=1)
        p.data.writeUInt32BE(ink*256+255,((j+10)*p.w+11+i)*4);
      oval(11,10,4,2,0xd5d3df);oval(11,10,2,2,0x96a3b1);dot(10,9,light);break;
    case '스위치 구분선':
      line(4,10,10,0x817987);line(4,11,10,light);break;
    case '가습기 상부':
      for(let y=12;y<=22;y++)for(let x=10;x<=32;x++){
        if(p.lum(x,y)>60)dot(x,y,x===14?light:y<19?0xb2c3cc:0x859ca8);
      }
      oval(21,12,10,3,0x494756);oval(21,12,8,2,0xa8bac8);oval(21,12,5,1,0x687381);
      m.mistOutlet=[21,11];break;
    case '제습기 모서리':
      each((x,y,l)=>{
        if(l<100)return;
        if(!p.solid(x-2,y)||!p.solid(x,y-2))dot(x,y,shade(p.color(x,y),16));
        else if(!p.solid(x+4,y)||!p.solid(x,y+3))dot(x,y,shade(p.color(x,y),-22));
      });break;
    default:throw Error('Unhandled '+task);
  }
}
async function update(pack){
  const lookup=new Map(pack.entries.map(([family,code,views])=>[family+'|'+code,views]));
  const seen=new Set();
  const both=['화이트 이지핸들','워시타워 패널','워시타워 후면','하단 구성품 미니','하단 구성품 수납','본체 마감','흰색 TV 프레임','하단 콘솔','특수형 프레임','센서 외형','색상 계열','상단 패널 색상'];
  for(const phase of Object.values(targets))for(const [task,groups] of Object.entries(phase)){
    for(const [family,codes] of Object.entries(groups))for(const code of codes){
      const key=family+'|'+code,views=lookup.get(key);
      if(!views||seen.has(key))throw Error('Invalid target '+key);
      seen.add(key);
      const screen=pack.frames[views.front][1].screen;
      for(const view of both.includes(task)?['front','rear']:['front']){
        const rear=view==='rear';
        const [original,old]=pack.frames[views[view]],meta=structuredClone(old);
        const {data,info}=await sharp(Buffer.from(pack.images[original],'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
        if(meta.w!==info.width||meta.h!==info.height)throw Error('Dimensions '+code);
        const before=Buffer.from(data),p=surface(data,meta);
        switch(family){
          case '냉장고':fridge(p,meta,task,code,rear);break;
          case '세탁기':case '건조기':laundry(p,meta,task,code,rear);break;
          case '에어컨':air(p,meta,task,code);break;
          case '공기청정기':purifier(p,meta,task,code);break;
          case '모니터':monitor(p,meta);break;
          case 'TV':tv(p,meta,task,code,rear,screen);break;
          default:small(p,meta,task,rear);
        }
        let hash=original;
        if(!before.equals(data)){
          const png=await sharp(data,{raw:{width:meta.w,height:meta.h,channels:4}}).png({compressionLevel:9}).toBuffer();
          hash=createHash('sha256').update(png).digest('hex');
          pack.images[hash]=png.toString('base64');
        }else if(JSON.stringify(meta)===JSON.stringify(old))throw Error('No change '+key+' '+view);
        views[view]=pack.frames.push([hash,meta])-1;
      }
    }
  }
  if(seen.size!==334)throw Error('Unexpected target count');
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
