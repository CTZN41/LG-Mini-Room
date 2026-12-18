import furniture from './furniture-catalog.cjs';
import roomShop from './public/shop-catalog.js';
import {characters,people,sceneCharacter} from './room-characters.mjs';
import {frames} from './profile-frames.mjs';
import {serveSubmission} from './catalog-submissions.mjs';
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import {sendSharedText} from './shared-text.mjs';
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import {notebookHud,phoneStatus} from './notebook-hud.mjs';
import {cameraUnitId,uniqueDevices} from "./public/registered-units.mjs";
import {myDeviceRegistration,bootstrap, saveThinQLights, notebookBalance, memberFor, sessionStamp, memberHomePoint, serveMembers, archiveWeather, startDemoScheduler} from './members.mjs';
import {serveBgm} from './bgm.mjs';
import {createMiniature,serveMiniature} from './miniature.mjs';
import {weatherService,homeWeatherGrid} from './weather.mjs';
import {evaluateRule,needsWeather,validateRule} from './public/routine-conditions.mjs';
let weatherKey=process.env.MINIROOM_KMA_KEY;
if(!weatherKey && process.platform==='win32' && process.env.LOCALAPPDATA && process.env.MINIROOM_WEATHER_PROVIDER!=='open-meteo'){
  try{
    weatherKey=(await readFile(join(process.env.LOCALAPPDATA,'LG Mini Room','secrets','kma.key'),'utf8')).trim();
  }catch(error){
    if(error.code!=='ENOENT')console.warn('기상청 로컬 인증 설정을 읽을 수 없습니다.');
  }
}
const routineContext=weatherService({key:weatherKey});
const require = createRequire(import.meta.url);
const publicCameraOrigin='https://lg-camera-lab.pages.dev';
const cameraUrl=new URL(process.env.MINIROOM_CAMERA_ORIGIN||publicCameraOrigin);
if(cameraUrl.protocol!=='https:'&&!(cameraUrl.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(cameraUrl.hostname)))
  throw Error('카메라는 HTTPS 또는 로컬 주소를 사용해 주세요.');
const cameraOrigin=cameraUrl.origin;

// Render the first rows with their real catalog prices while the room engine initializes.
const initialShopGallery='<ul id="shopGallery" data-tab="decor">'+roomShop.inventoryFurniture.slice(0,8).map(sku=>{
  const item=roomShop.goods[sku];
  const frame=item.variants?.base.views?.[0];
  const name=item.name.replaceAll('&','&amp;').replaceAll('<','&lt;');
  // The inner viewport clips neighboring sprites in the atlas before scaling.
  let image='<span aria-hidden="true"></span>';
  if(frame){
    const viewBox=[frame.x,frame.y,frame.width,frame.height].join(' ');
    const texture=`<image href="/furniture-atlas.png" width="${furniture.atlas.readUInt32BE(16)}" height="${furniture.atlas.readUInt32BE(20)}"/>`;
    image=`<svg aria-hidden="true" width="48" height="42" viewBox="0 0 ${frame.width} ${frame.height}"><svg width="${frame.width}" height="${frame.height}" viewBox="${viewBox}">${texture}</svg></svg>`;
  }
  return `<li class="shop-card">${image}<span>${name}</span><small>${item.price}P</small><button class="shop-purchase" disabled>구매</button></li>`;
}).join('')+'</ul>';

const runFile=promisify(execFile);
const miniature=createMiniature();
const pendingInventories=new Map();
const demoHomeUids=new Set((process.env.MINIROOM_THINQ_DEMO_UIDS||'').split(',').map(uid=>uid.trim()).filter(uid=>/^\d{8}$/.test(uid)));
async function sendInventory(request,response,forDeviceTab=false){
  const json=(status,body)=>response.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(body));
  const user=memberFor(request);
  if(forDeviceTab&&!user)return json(401,{error:'login_required'});
  async function sendHome(mode,devices=[]){
    if(!forDeviceTab)return json(200,mode==='demo'?{mode}:{mode,devices});
    const {records,layouts}=myDeviceRegistration(user.id,mode);
    const {deviceModel}=await import('./catalog.mjs');
    const placed=new Set((layouts.A||[]).filter(o=>o?.deviceId&&o.bundleId==null&&!o.exhibit).map(o=>o.deviceId));
    function card(id,name,category,modelCode,room,model){
      return {id,name:name||modelCode||category,category:model?.category||category||'가전',modelCode,
        room:typeof room==='string'?room.trim():'',placed:placed.has(id),photoId:model?.id||null};
    }
    const live=devices.flatMap(d=>{
      const model=d.category?deviceModel(d.modelCode,d.category):null;
      // ThinQ may report an internal code (CST_…) instead of a sale model: keep the unit by its kind, without a photo.
      if(!model&&!d.category&&d.k!=='floor_lamp')return [];
      return [card(d.id,d.name,d.category,d.modelCode,d.room,model)];
    });
    const saved=records.filter(r=>r?.modelCode).map(r=>card(cameraUnitId(r.modelCode),r.displayName,r.category,
      r.modelCode,r.room,deviceModel(r.modelCode,r.category)||deviceModel(r.modelCode)));
    return json(200,{devices:uniqueDevices([...live,...saved])});
  }
  try{
    let token;
    if(user){
      if(process.env.MINIROOM_THINQ_TOKENS_FILE){
        const tokens=JSON.parse(await readFile(process.env.MINIROOM_THINQ_TOKENS_FILE,'utf8'));
        token=tokens[user.id];
      }
      if(!token&&user.id===process.env.MINIROOM_THINQ_OWNER_UID)token=process.env.THINQ_PAT;
    }
    const demoHome=user&&!token&&demoHomeUids.has(user.id);
    if(!token&&!demoHome){
      if(user)saveThinQLights(user.id,null);
      return await sendHome('demo');
    }
    const key=user.id;
    if(!pendingInventories.has(key)){
      const args=[fileURLToPath(new URL("./thinq_inventory.py",import.meta.url))];
      if(demoHome)args.push('--demo-home');
      const task=runFile(process.env.MINIROOM_PYTHON||(process.platform==='win32'?'python':'python3'),args,
        {timeout:20000,windowsHide:true,env:{...process.env,THINQ_PAT:token||''}})
        .then(({stdout})=>JSON.parse(stdout)).finally(()=>pendingInventories.delete(key));
      pendingInventories.set(key,task);
    }
    const devices=await pendingInventories.get(key);
    if(user)saveThinQLights(user.id,devices);
    return await sendHome('thinq',devices);
  }catch{return json(503,{mode:"unavailable"})}
}

const host = process.env.LG_MINI_ROOM_HOST || "127.0.0.1";
const port = Number(process.env.LG_MINI_ROOM_PORT ?? "4173");
const visitorOnly = process.env.MINIROOM_VISITOR_ONLY === "1";
const guestPages = new Map([
  ["/typography.css", ["typography.css", "text/css; charset=utf-8"]],
  ["/icon-cross.css", ["icon-cross.css", "text/css; charset=utf-8"]],
  ["/experience", ["experience.html", "text/html; charset=utf-8"]],
  ["/experience/qr", ["experience-qr.html", "text/html; charset=utf-8"]],
  ["/experience.js", ["experience.js", "text/javascript; charset=utf-8"]],
  ["/experience.css", ["experience.css", "text/css; charset=utf-8"]],
  ["/experience-tv.jpg", ["experience-tv.jpg", "image/jpeg"]],
]);
const guestAssets = new Set(["/manifest.webmanifest","/icon-192.png","/icon-512.png","/apple-touch-icon.png","/slide-segment.js","/slide-segment.css","/dot-assets.js","/dot-scene.js","/purifier-profiles.js","/catalog-art.js","/product-catalog.js","/state.js","/dream-stock.mjs","/routine-conditions.mjs","/routine-templates.mjs","/demo-models.mjs","/onboarding/sky.svg","/fonts/jua.woff","/fonts/silkscreen.woff"]);
for(const asset of ['/registered-units.mjs','/routine-location.mjs','/dream-dex.mjs','/dream-dex-view.mjs','/dream-preview-script.mjs','/preview-hud.mjs','/dream-dex.json','/sprite-screen.mjs','/appliance-controls.mjs'])guestAssets.add(asset);
const pages = new Map([
  ['/dream-dex.json',['dream-dex.json','application/json']],
  ...['dream-dex','dream-dex-view','dream-preview-script','preview-hud','dex-personal','sprite-screen','status-message'].map(n=>['/'+n+'.mjs',[n+'.mjs','text/javascript; charset=utf-8']]),
  ["/profile-frame-picker.js",["profile-frame-picker.js","text/javascript; charset=utf-8"]],
  ["/profile-portrait.js",["profile-portrait.js","text/javascript; charset=utf-8"]],
  ["/profile-frames.css",["profile-frames.css","text/css; charset=utf-8"]],
  ...[...Array.from(characters.keys()).flatMap(key=>[key,key+'-face']), ...people.keys()].map(key=>{
    const path='characters/'+key+'.png';
    return ['/'+path,[path,'image/png']];
  }),
  ...Array.from(frames.keys(),level=>{
    const path='profile-frames/'+level+'.png';
    return ['/'+path,[path,'image/png']];
  }),
  ["/shop-catalog.js",["shop-catalog.js","text/javascript; charset=utf-8"]],
  ["/room-expansion.js",["room-expansion.js","text/javascript; charset=utf-8"]],
  ...guestPages,
  ["/experience/start", ["experience-start.html", "text/html; charset=utf-8"]],
  ["/miniroom/home", ["mini-home.html","text/html; charset=utf-8"]],
  ["/mini-shell.css", ["mini-shell.css","text/css; charset=utf-8"]],
  ...["jua","silkscreen"].map(name=>[`/fonts/${name}.woff`,[`fonts/${name}.woff`,"font/woff"]]),
  ["/fonts/status.ttf", ["fonts/status.ttf","font/ttf"]],
  ["/mini-music.css", ["mini-music.css","text/css; charset=utf-8"]],
  ["/slide-segment.js", ["slide-segment.js","text/javascript; charset=utf-8"]],
  ["/slide-segment.css", ["slide-segment.css","text/css; charset=utf-8"]],
  ["/mini-music.js", ["mini-music.js","text/javascript; charset=utf-8"]],
  ["/camera-entry.js", ["camera-entry.js","text/javascript; charset=utf-8"]],
  ["/mini-home.js", ["mini-home.js","text/javascript; charset=utf-8"]],
  ["/home-icons.svg", ["home-icons.svg","image/svg+xml"]],
  ["/profile.css", ["profile.css","text/css; charset=utf-8"]],
  ["/mini-home.css", ["mini-home.css","text/css; charset=utf-8"]],
  ["/miniroom/start", ["onboarding.html","text/html; charset=utf-8"]],
  ["/onboarding.js", ["onboarding.js","text/javascript; charset=utf-8"]],
  ...['banner','bell','signals','room','transition','grass','door','door-cat','sky','loading-cat','pointer',
    'nav-home','nav-grid','nav-room','nav-care','nav-menu'].map(name=>['/onboarding/'+name+'.svg',['onboarding/'+name+'.svg','image/svg+xml']]),
  ["/onboarding/room-photo.png", ["onboarding/room-photo.png","image/png"]],
  ["/login", ["login.html","text/html; charset=utf-8"]],
  ["/login.js", ["login.js","text/javascript; charset=utf-8"]],
  ["/login.css", ["login.css","text/css; charset=utf-8"]],
  ...['dream-stock','routine-templates','routine-conditions','routine-places','routine-location','routine-condition-editor','demo-models','appliance-controls'].map(name=>['/'+name+'.mjs',[name+'.mjs','text/javascript; charset=utf-8']]),
  ["/members", ["members.html", "text/html; charset=utf-8"]],
  ["/miniature", ["miniature.html", "text/html; charset=utf-8"]],
  ["/miniature.js", ["miniature.js", "text/javascript; charset=utf-8"]],
  ["/miniature.css", ["miniature.css", "text/css; charset=utf-8"]],
  ["/status-notice.js", ["status-notice.js", "text/javascript; charset=utf-8"]],
  ["/status-notice.css", ["status-notice.css", "text/css; charset=utf-8"]],
  ["/quest-toast.css", ["quest-toast.css", "text/css; charset=utf-8"]],
  ["/reward-fx.css", ["reward-fx.css", "text/css; charset=utf-8"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json; charset=utf-8"]],
  ["/icon-192.png", ["icon-192.png", "image/png"]],
  ["/icon-512.png", ["icon-512.png", "image/png"]],
  ["/apple-touch-icon.png", ["apple-touch-icon.png", "image/png"]],
  ["/reward-fx.js", ["reward-fx.js", "text/javascript; charset=utf-8"]],
  ["/quest-toast.js", ["quest-toast.js", "text/javascript; charset=utf-8"]],
  ["/visitor-routines.js", ["visitor-routines.js","text/javascript; charset=utf-8"]],
  ["/members.css", ["members.css", "text/css; charset=utf-8"]],
  ["/members.js", ["members.js", "text/javascript; charset=utf-8"]],
  ["/device-status.js",["device-status.js","text/javascript; charset=utf-8"]],
  ["/session-guard.js", ["session-guard.js", "text/javascript; charset=utf-8"]],
  ["/account-storage.js", ["account-storage.js", "text/javascript; charset=utf-8"]],
  ["/thinq/shell.css", ["thinq/shell.css", "text/css; charset=utf-8"]],
  ["/registered-units.mjs", ["registered-units.mjs","text/javascript; charset=utf-8"]],
  ["/thinq/devices.js", ["thinq/devices.js","text/javascript; charset=utf-8"]],
  ["/thinq/shell.js", ["thinq/shell.js", "text/javascript; charset=utf-8"]],
  ...["home","support","devices","care","energy","usage","coupon"].map(name => {
    const file = "thinq/" + name + ".webp";
    return ["/" + file, [file, "image/webp"]];
  }),
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/shop", ["dot-room.html", "text/html; charset=utf-8"]],
  ["/inventory", ["dot-room.html", "text/html; charset=utf-8"]],
  ["/editor", ["dot-room.html", "text/html; charset=utf-8"]],
  ["/dot-room.html", ["dot-room.html", "text/html; charset=utf-8"]],
  ["/room-environment.css", ["room-environment.css","text/css; charset=utf-8"]],
  ["/room-environment.js", ["room-environment.js","text/javascript; charset=utf-8"]],
  ["/dot-editor.css", ["dot-editor.css", "text/css; charset=utf-8"]],
  ["/dot-assets.js", ["dot-assets.js", "text/javascript; charset=utf-8"]],
  ["/purifier-profiles.js", ["purifier-profiles.js", "text/javascript; charset=utf-8"]],
  ["/catalog-art.js", ["catalog-art.js", "text/javascript; charset=utf-8"]],
  ["/product-catalog.js", ["product-catalog.js", "text/javascript; charset=utf-8"]],
  ["/dot-scene.js", ["dot-scene.js", "text/javascript; charset=utf-8"]],
  ["/dot-editor.js", ["dot-editor.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/state.js", ["state.js", "text/javascript; charset=utf-8"]],
]);

const server = createServer(async (request, response) => {
  if(!visitorOnly&&request.url==='/api/product-submissions')return serveSubmission(request,response,memberFor(request));
  if(!visitorOnly&&request.url?.startsWith('/api/miniature/')){
    const url=new URL(request.url,'http://localhost');
    return serveMiniature(request,response,url,()=>memberFor(request),miniature,(owner,test)=>
      (myDeviceRegistration(owner,'thinq').layouts.A||[]).some(item=>
        item&&!item.exhibit&&item.bundleId==null&&test(item)));
  }
  if(!visitorOnly&&request.url?.startsWith('/api/members/'))
    return serveMembers(request,response,new URL(request.url,'http://localhost'),routineContext);
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  const path = (request.url ?? "").split("?", 1)[0];
  if (path === "/experience-qr.js") {
    try {
      const body = await readFile(require.resolve("qrcode-generator"));
      response.writeHead(200, {"Content-Type":"text/javascript; charset=utf-8"}).end(request.method === "HEAD" ? undefined : body);
    } catch { response.writeHead(503).end("Install dependencies with npm ci"); }
    return;
  }
  if (!visitorOnly && (path === "/api/bgm/tracks" || path.startsWith("/bgm/")))
    return serveBgm(request, response, new URL(request.url, "http://localhost"));
  if (visitorOnly && path === "/") { response.writeHead(302,{Location:"/experience"}).end(); return; }
  if (visitorOnly && !guestPages.has(path) && !guestAssets.has(path)) { response.writeHead(404).end(); return; }
  if(path==='/api/catalog/scan'||path==='/api/catalog/camera-products'){
    response.setHeader('Vary','Origin');
    if(request.headers.origin===publicCameraOrigin||request.headers.origin===cameraOrigin)
      response.setHeader('Access-Control-Allow-Origin',request.headers.origin);
    return (await import('./catalog.mjs')).serveCatalog(new URL(request.url,'http://localhost'),response,request);
  }
  if(path==="/api/catalog/ai-version"||path==="/api/catalog/retired-sales"||path==="/api/catalog/models"||path==="/api/catalog/bundles"||path==="/api/catalog/bodies"||path==="/api/catalog"||path==="/api/catalog/photo"||path==="/api/catalog/sprite"||path==="/api/catalog/product")
    return (await import('./catalog.mjs')).serveCatalog(new URL(request.url,'http://localhost'),response,request);
  if(path==="/api/routine-context"){
    const params=new URL(request.url,'http://localhost').searchParams;
    try{
      const rule=params.has('rule')?JSON.parse(params.get('rule')):undefined;
      if(rule!==undefined)validateRule(rule);
      const place=rule&&!needsWeather(rule)?null:params.get('place');
      const location=place==='home'?homeWeatherGrid(memberHomePoint(request)):place;
      const result=await routineContext(location);
      if(!visitorOnly&&place!=='home')archiveWeather(result);
      if(rule)result.check=evaluateRule(rule,result);
      response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(result));
    }catch{
      response.writeHead(400,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({error:'지역과 조건을 확인해 주세요.'}));
    }
    return;
  }
  if(path==='/api/thinq/devices')return sendInventory(request,response,true);
  if(path==="/api/my-appliances")return sendInventory(request,response);
  if(path==='/furniture-atlas.png'){
    const etag='"'+furniture.version+'"';
    response.setHeader('ETag',etag);
    response.setHeader('Cache-Control','public, max-age=0, must-revalidate');
    if(request.headers['if-none-match']===etag){response.writeHead(304).end();return}
    response.writeHead(200,{'Content-Type':'image/png'}).end(request.method==='HEAD'?undefined:furniture.atlas);return;
  }
  const page = pages.get(path);

  if (!page) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  const [file, contentType] = page;
  try {
    const params=new URL(request.url,'http://localhost').searchParams;
    const inRoom=path==='/shop'||(file==='dot-room.html'&&params.get('app')==='thinq');
    const isMember=(file==='index.html'||file==='onboarding.html'||file==='members.html'||file==='login.html'||file==='mini-home.html'||file==='miniature.html'||inRoom)&&memberFor(request);
    const redirect=target=>response.writeHead(302,{Location:target,'Cache-Control':'no-store'}).end();
    if(file==='index.html'&&!isMember&&!params.size)return redirect('/?tab=devices');
    if(file==='members.html'&&!isMember)return redirect((params.has('visit')||params.get('edit')==='profile')?'/login?'+new URLSearchParams({next:request.url}):'/login');
    if(file==='miniature.html'&&!isMember)return redirect('/login');
    if(path==='/shop'&&!params.size)return redirect('/shop?app=thinq');
    if((inRoom||file==='mini-home.html')&&!isMember)return redirect('/miniroom/start?'+new URLSearchParams({next:request.url}));
    if(file==='dot-room.html'&&params.get('space')==='menu'&&!params.has('observe')&&(isMember||memberFor(request)))return redirect('/miniroom/home?space=dream');
    if(isMember && (file==='login.html' || (file==='onboarding.html' && isMember.intro_seen && params.get('replay')!=='1'))){
      const next=params.get('next');
      return redirect(next&&/^\/(?:shop|inventory|editor|miniroom\/home|members)\?[^#\r\n]*$/.test(next)?next:(file==='onboarding.html'||params.get('from')==='miniroom')?'/miniroom/home?space=dream':'/');
    }
    let body = await readFile(new URL("./public/" + file, import.meta.url));
    if(inRoom && !params.has('homePreview') && !['finish','sale'].includes(params.get('shopTab'))){
      body=Buffer.from(body.toString().replace('<ul id="shopGallery"></ul>',()=>initialShopGallery));
    }
    if(file==='shop-catalog.js')
      body=Buffer.from('const furnitureCatalog='+JSON.stringify(furniture.collection)+';\n'+body);
    if(file==='index.html'){
      const tab=['devices','care','menu'].includes(params.get('tab'))?params.get('tab'):'home';
      body=Buffer.from(body.toString()
        .replace('<html ','<html data-thinq-tab="'+tab+'" ')
        .replace('<!-- phone-status -->',()=>phoneStatus('status','data-thinq-clock'))
        .replace('data-member="false"', 'data-member="'+Boolean(isMember)+'"'));
      if(tab==='home')body=Buffer.from(body.toString().replace('name="theme-color" content="#000000"','name="theme-color" content="#151d42"'));
    }
    if(file==='index.html' && isMember?.intro_seen){
      body=Buffer.from(body.toString().replaceAll('href="/miniroom/start"','href="/miniroom/home?space=dream"'));
    }
    if(file==='mini-home.html' && /^\d{8}$/.test(isMember.id)){
      body=Buffer.from(body.toString().replace('id="sheet"',`id="sheet" data-owner="${isMember.id}" data-character="${sceneCharacter(isMember)}"`));
    }
    // Revalidate shared code on navigation so a deployment takes effect immediately.
    // HTML embeds the member's current snapshot and must always be served fresh.
    if(/\.(?:m?js|css|svg)$/.test(file)||file==='dream-dex.json'){
      const policy=file==='dot-assets.js'?'private, max-age=60':file.endsWith('.svg')?'private, max-age=300':'private, no-cache';
      return await sendSharedText(request,response,file,body,contentType,policy);
    }
    if(path==='/editor' && ['my','dream'].includes(params.get('space')) && !params.has('camera')){
      const hints=[
        '<link rel="modulepreload" href="/state.js">',
        ...['models?labels=1','bodies','retired-sales'].map(name=>
          '<link rel="preload" as="fetch" crossorigin href="/api/catalog/'+name+'">')
      ];
      if(params.get('space')==='my')hints.push('<link rel="modulepreload" href="/routine-condition-editor.mjs">');
      body=Buffer.from(body.toString().replace('</head>',()=>hints.join('')+'</head>'));
    }
    if(isMember && ['index.html','members.html','mini-home.html','dot-room.html'].includes(file)){
      const attrs=['skin','tone','note_alert'].map(key=>'data-'+key.replace('_','-')+'="'+String(isMember[key]).replace(/[^a-z]/g,'')+'"').join(' ');
      body=Buffer.from(body.toString().replace('<html ', '<html '+attrs+' '));
    }
    if(['members.html','mini-home.html','dot-room.html'].includes(file)){
      const statusColors={sky:'#6fb8f7',sunset:'#ffa98e',night:'#505589',blossom:'#f5accd'};
      const statusColor=Object.hasOwn(statusColors,isMember?.skin)?statusColors[isMember.skin]:statusColors.sky;
      body=Buffer.from(body.toString().replace('name="theme-color" content="#6fb8f7"','name="theme-color" content="'+statusColor+'"'));
    }
    if(file==='onboarding.html'&&isMember)body=Buffer.from(body.toString().replace('id="journey"','id="journey" data-owner="'+isMember.id+'"'));
    if(file==='experience.html'&&visitorOnly)
      body=Buffer.from(body.toString().replace('href="/login?from=miniroom">ThinQ에서 내 방 만들기','href="#finish">체험 마무리'));
    if(file==='dot-room.html'&&cameraOrigin!==publicCameraOrigin)
      body=Buffer.from(body.toString().replace('name="camera-origin" content="'+publicCameraOrigin+'"','name="camera-origin" content="'+cameraOrigin+'"'));
    if(file==='experience-qr.html'&&!visitorOnly){
      const entry=params.get('audience')==='judges'?'/experience/start':'/miniroom/start';
      body=Buffer.from(body.toString().replace('data-entry="/experience"','data-entry="'+entry+'"').replace('href="/experience"','href="'+entry+'"'));
    }
    const visitHome=file==='mini-home.html' && params.has('visit');
    if(visitHome)body=Buffer.from(body.toString().replace('<script defer src="/mini-home.js">','<link rel="stylesheet" href="/members.css"><script defer src="/visitor-routines.js"></script><script defer src="/mini-home.js">'));
    const snapshot=file==='dot-room.html'||file==='members.html'||visitHome?bootstrap(request):null;
    if(file==='dot-room.html'||file==='members.html'||file==='mini-home.html'){
      const owner=snapshot?.user.id||isMember?.id;
      const header=notebookHud(file,owner?notebookBalance(owner):null,owner||'');
      body=Buffer.from(body.toString().replace(/<!-- notebook-hud -->(?:<header[\s\S]*?<!-- \/notebook-hud -->)?/,()=>header));
    }
    // The editor page is not a member page above, but its buttons follow the theme color the member picked.
    if(file==='dot-room.html'&&!isMember&&snapshot?.user?.tone)body=Buffer.from(body.toString().replace('<html ','<html data-tone="'+String(snapshot.user.tone).replace(/[^a-z]/g,'')+'" '));
    if(isMember||snapshot?.user){
      const guard='<script src="/session-guard.js" data-page="'+sessionStamp(request)+'"></script>';
      body=Buffer.from(body.toString().replace('<head>',()=>'<head>'+guard));
    }
    if(snapshot){
      const data=JSON.stringify(snapshot).replaceAll('<','\\u003c');
      body=Buffer.from(body.toString().replace('<head>',()=>'<head><script type="application/json" id="account-data">'+data+'</script>'));
    }
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": body.length,
      "Cache-Control": response.getHeader('Cache-Control')??(file==='dot-assets.js'?'private, max-age=60':/\.(?:svg|woff|ttf)$/.test(file)?'private, max-age=300':'no-store'),
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error("Could not read the local page:", error.code);
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Unable to load the local page");
  }
});

server.on("error", (error) => {
  console.error("Could not start the Mini Room server:", error.message);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  if(!visitorOnly)server.once('close',startDemoScheduler(routineContext));
  console.log("LG Mini Room is running at http://" + host + ":" + server.address().port);
});
