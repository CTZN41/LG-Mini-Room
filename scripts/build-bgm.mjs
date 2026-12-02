// Build the BGM library from the downloaded CC0 pack: data/bgm/<id>.mp3 plus data/bgm-tracks.json.
//
//   node scripts/build-bgm.mjs "<folder that holds playlist.ko.json and the audio files>" [--force]
//
// The MP3s are large, so data/bgm/ is not committed (see .gitignore). The manifest is small and committed:
// the server validates a member's playlist against it. Set FFMPEG to the ffmpeg binary if it is not on PATH.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import {cpus} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),force=args.includes('--force');
const source=args.find(a=>!a.startsWith('--'));
if(!source)throw Error('Usage: node scripts/build-bgm.mjs "<source folder>" [--force]');
const out=path.resolve(process.env.MINIROOM_BGM_DIR||path.join(root,'data','bgm'));
const manifestFile=path.join(root,'data','bgm-tracks.json');
const ffmpeg=process.env.FFMPEG||'ffmpeg';

// Not BGM: a 5-second sound effect, and two re-uploads of a loop that is already in the pack.
const skipped=new Set([
  "Gone Fishin' - the_reel_winner_by_memoraphile_CC0.mp3",
  'Music loop, strong, downtempo, seamless - space_ranger_single_run.wav',
  'Music loop, strong, downtempo, seamless - space_ranger_seamless_loop_preview_no_watermark_0.mp3'
]);

const pack=JSON.parse(await readFile(path.join(source,'playlist.ko.json'),'utf8'));
const tracks=pack.tracks.filter(t=>!skipped.has(t.originalFileName));
await mkdir(out,{recursive:true});

function encode(input,output){
  return new Promise((resolve,reject)=>{
    // loudnorm evens out the volume: the pack ranges from -9 dB to -32 dB, which is jarring inside a playlist.
    const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',input,'-vn','-map_metadata','-1',
      '-af','loudnorm=I=-18:TP=-1.5:LRA=11','-ar','44100','-ac','2','-codec:a','libmp3lame','-b:a','96k',output],{windowsHide:true});
    let stderr='';child.stderr.on('data',c=>stderr+=c);
    child.on('error',reject);
    child.on('exit',code=>code===0?resolve():reject(Error(path.basename(input)+': '+stderr.trim())));
  });
}
async function exists(file){try{return (await stat(file)).size>0}catch{return false}}

const manifest=new Array(tracks.length);
let next=0,done=0;
async function worker(){
  while(next<tracks.length){
    const index=next++,t=tracks[index];
    const id='b'+createHash('sha1').update(t.originalFileName).digest('hex').slice(0,8);
    const input=path.join(source,path.basename(t.file));
    const file=id+'.mp3',output=path.join(out,file);
    if(force||!await exists(output)){await encode(input,output)}
    const bytes=await readFile(output);
    manifest[index]={id,title:t.koTitle,originalTitle:t.title,artist:t.artist,category:t.category,
      durationSec:Math.round(t.analysis.duration_s),license:t.license,sourceUrl:t.sourceUrl,
      file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    console.log(String(++done).padStart(3),'/',tracks.length,t.koTitle);
  }
}
await Promise.all(Array.from({length:Math.max(1,Math.min(4,cpus().length-1))},worker));
manifest.sort((a,b)=>a.category.localeCompare(b.category,'ko')||a.title.localeCompare(b.title,'ko'));
await writeFile(manifestFile,JSON.stringify(manifest,null,2)+'\n');
const total=manifest.reduce((n,t)=>n+t.bytes,0);
console.log('Wrote',manifest.length,'tracks,',(total/1048576).toFixed(0)+'MB ->',out);
