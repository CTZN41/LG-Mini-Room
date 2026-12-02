// Publish the four original app loops using the deployment operator's AWS session.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {GetObjectCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import loops from '../public/mini-music-loops.js';

const bucket=process.env.MINIROOM_PHOTO_BUCKET;
if(!bucket) throw Error('Set MINIROOM_PHOTO_BUCKET to the private media bucket');
const client=new S3Client({region:'ap-northeast-2'});
const manifest=[];
for(const track of loops.tracks){
  const samples=loops.renderSamples(track);
  const pcm=Buffer.alloc(samples.length*2);
  samples.forEach((sample,index)=>pcm.writeInt16LE(Math.round(sample*32767),index*2));
  const encoded=spawnSync(process.env.FFMPEG || 'ffmpeg',[
    '-hide_banner','-loglevel','error','-f','s16le','-ar',String(loops.rate),'-ac','1','-i','pipe:0',
    '-map_metadata','-1','-codec:a','libmp3lame','-b:a','64k','-f','mp3','pipe:1'
  ],{input:pcm});
  if(encoded.error) throw encoded.error;
  if(encoded.status!==0) throw Error(encoded.stderr.toString());
  const bytes=encoded.stdout;
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const key='bgm/'+track.id+'/'+sha256+'.mp3';
  const object={Bucket:bucket,Key:key};
  try{
    await client.send(new PutObjectCommand({...object,Body:bytes,ContentType:'audio/mpeg',
      ChecksumSHA256:Buffer.from(sha256,'hex').toString('base64'),IfNoneMatch:'*'}));
  }catch(error){if(error.$metadata?.httpStatusCode!==412)throw error}
  const stored=await client.send(new GetObjectCommand(object));
  const restored=Buffer.from(await stored.Body.transformToByteArray());
  if(stored.ContentType!=='audio/mpeg'||!restored.equals(bytes))throw Error('Upload mismatch: '+track.id);
  const decoded=spawnSync(process.env.FFMPEG || 'ffmpeg',['-v','error','-xerror','-f','mp3','-i','pipe:0','-f','null','-'],{input:restored});
  if(decoded.status!==0)throw Error('Decode failed: '+track.id);
  manifest.push({id:track.id,name:track.name,key,sha256,bytes:bytes.length,loopSamples:samples.length,sampleRate:loops.rate});
  console.log('Verified',track.id,bytes.length);
}
await writeFile(new URL('../data/bgm-tracks.json',import.meta.url),JSON.stringify(manifest,null,2)+'\n');
