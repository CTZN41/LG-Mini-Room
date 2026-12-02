// BGM library: the track list (data/bgm-tracks.json, committed) and the audio files (data/bgm/, not committed).
// Tracks are CC0, so both the list and the files are public. MINIROOM_BGM_DIR / MINIROOM_BGM_MANIFEST let a server
// keep the audio outside the release folder, the same way the product DB is kept.
import {createReadStream,readFileSync} from 'node:fs';
import {stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'data');
const audioDir=()=>path.resolve(process.env.MINIROOM_BGM_DIR||path.join(root,'bgm'));
const manifestFile=()=>path.resolve(process.env.MINIROOM_BGM_MANIFEST||path.join(root,'bgm-tracks.json'));
const types={'.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg'};

let loaded;
function library(){
  if(loaded)return loaded;
  let tracks=[];
  try{tracks=JSON.parse(readFileSync(manifestFile(),'utf8'))}catch{}
  return loaded={tracks,byId:new Map(tracks.map(t=>[t.id,t])),byFile:new Map(tracks.map(t=>[t.file,t]))};
}
export const trackIds=()=>new Set(library().byId.keys());
export const knownTrack=id=>library().byId.has(id);

export async function serveBgm(request,response,url){
  const send=(status,headers,body)=>response.writeHead(status,headers).end(request.method==='HEAD'?undefined:body);
  if(url.pathname==='/api/bgm/tracks'){
    const tracks=library().tracks.map(({id,title,originalTitle,artist,category,durationSec,license,sourceUrl,file})=>
      ({id,title,originalTitle,artist,category,durationSec,license,sourceUrl,file}));
    return send(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-cache'},JSON.stringify({tracks}));
  }
  // Only names listed in the manifest are served, so a request can never reach another file.
  let name='';
  try{name=decodeURIComponent(url.pathname.slice('/bgm/'.length))}catch{}
  const track=library().byFile.get(name);
  const file=track&&path.join(audioDir(),track.file);
  let size;
  try{size=file&&(await stat(file)).size}catch{}
  if(!size)return send(404,{'Content-Type':'text/plain; charset=utf-8'},'Not found');
  const headers={'Content-Type':types[path.extname(track.file)]||'application/octet-stream','Accept-Ranges':'bytes',
    'Cache-Control':'public, max-age=86400'};
  // Phones seek and resume with Range requests; without 206 answers audio would restart from the top.
  const range=/^bytes=(\d*)-(\d*)$/.exec(request.headers.range||'');
  let start=0,end=size-1,status=200;
  if(range&&(range[1]||range[2])){
    if(range[1]){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]))}
    else{start=Math.max(0,size-Number(range[2]))}
    if(start>end||start>=size)return send(416,{'Content-Range':'bytes */'+size},'');
    status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length']=end-start+1;
  response.writeHead(status,headers);
  if(request.method==='HEAD')return response.end();
  const stream=createReadStream(file,{start,end});
  stream.on('error',()=>response.destroy());
  response.on('close',()=>stream.destroy());
  stream.pipe(response);
}
