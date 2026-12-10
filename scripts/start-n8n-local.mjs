import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {docker,dockerWorkflow,importIntakeCredential,importWorkflow,workflowId} from '../ai-intake/n8n-docker.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=process.env.MINIROOM_N8N_LOCAL_DIR||join(process.env.LOCALAPPDATA||homedir(),'miniroom-n8n-local');
const container='miniroom-n8n-local', appPort=14173, reviewPort=15682, n8nPort=15681;
const appOrigin='http://127.0.0.1:'+appPort, reviewOrigin='http://127.0.0.1:'+reviewPort;
const n8nOrigin='http://127.0.0.1:'+n8nPort;
const catalog=join(dir,'catalog.sqlite'),members=join(dir,'members.sqlite');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function ready(url){
  for(let attempt=0;attempt<75;attempt++){
    if(await fetch(url,{signal:AbortSignal.timeout(1500)}).then(r=>r.ok,()=>false))return;
    await wait(400);
  }
  throw Error('서비스가 준비되지 않았어요. '+url);
}

async function localCatalog(){
  const path=await access(catalog).then(()=>catalog,()=>join(root,'data','lg_appliances.db'));
  const source=new DatabaseSync(path,{readOnly:true});
  try{
    if(source.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_photo_store'").get())
      throw Error('개발용 카탈로그 DB를 설치한 뒤 실행해 주세요.');
    if(path!==catalog)source.prepare('VACUUM INTO ?').run(catalog);
  }finally{source.close()}
}

async function localKey(){
  const file=join(dir,'intake-key');
  try{return (await readFile(file,'utf8')).trim()}catch(error){if(error.code!=='ENOENT')throw error}
  const value=randomBytes(32).toString('hex');
  await writeFile(file,value+'\n',{flag:'wx',mode:0o600});
  return value;
}

async function detectorEnvironment(){
  const base=join(dir,'detectors');
  let settings;
  try{settings=JSON.parse(await readFile(join(base,'config.json'),'utf8'))}
  catch(error){if(error.code==='ENOENT')return {};throw error}
  const result={YOLO_CONFIG_DIR:dir};
  for(const [name,value] of Object.entries(settings)){
    if(name==='MINIROOM_YOLO_ADAPTER'){
      if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value))throw Error('YOLO 어댑터 설정을 확인해 주세요.');
      result[name]=value;
      continue;
    }
    if(!/^(PYTHONPATH|MINIROOM_DISPLAY_WEIGHTS|MINIROOM_[A-Z_]+_MODEL_DIR)$/.test(name)||
       !/^[A-Z_]+(?:\/[A-Za-z0-9._-]+\.pt)?$/.test(value))
      throw Error('로컬 YOLO 가중치 경로를 확인해 주세요.');
    result[name]=join(base,value);
    await access(result[name]);
  }
  return result;
}

async function n8n(key){
  const matches=await docker(['ps','-a','--filter','name=^/'+container+'$','--format','{{.Names}}']);
  if(!matches){
    await docker(['run','-d','--name',container,'-p','127.0.0.1:'+n8nPort+':5678',
      '-v',container+'-data:/home/node/.n8n',
      '-e','N8N_DIAGNOSTICS_ENABLED=false','-e','N8N_PERSONALIZATION_ENABLED=false','-e','N8N_VERSION_NOTIFICATIONS_ENABLED=false',
      '-e','N8N_EDITOR_BASE_URL='+n8nOrigin,'-e','WEBHOOK_URL='+n8nOrigin+'/',
      process.env.MINIROOM_N8N_IMAGE||'n8nio/n8n:latest']);
  }else if(await docker(['inspect','--format','{{.State.Running}}',container])!=='true'){
    await docker(['start',container]);
  }
  await ready(n8nOrigin+'/healthz/readiness');
  const installed=JSON.parse(await docker(['exec',container,'node','--input-type=commonjs','-e',`
    const {DatabaseSync}=require('node:sqlite');
    const db=new DatabaseSync(process.env.HOME+'/.n8n/database.sqlite',{readOnly:true});
    const row=db.prepare('SELECT active,nodes FROM workflow_entity WHERE id=?').get(process.argv[1]);
    console.log(JSON.stringify(row&&{active:!!row.active,credentials:Object.fromEntries(JSON.parse(row.nodes)
      .filter(node=>node.credentials).map(node=>[node.name,node.credentials]))}||null));
  `,workflowId]));
  if(!installed){
    await importIntakeCredential(container,key);
    await importWorkflow(container,await dockerWorkflow({appPort,reviewPort}));
  }else if(process.argv.includes('--refresh-workflow')){
    if(installed.active)throw Error('게시된 워크플로는 n8n에서 게시를 내린 뒤 갱신해 주세요.');
    const workflow=await dockerWorkflow({appPort,reviewPort});
    for(const node of workflow.nodes){
      if(installed.credentials[node.name])node.credentials=installed.credentials[node.name];
    }
    await importWorkflow(container,workflow);
  }
}

const children=[];
function start(path,environment){
  const process=spawn(processExec,[path],{cwd:root,windowsHide:true,stdio:'inherit',env:environment});
  children.push(process);
  return process;
}
const processExec=process.execPath;
const stop=()=>{for(const child of children)child.kill()};
process.once('SIGINT',stop);process.once('SIGTERM',stop);

try{
  await mkdir(dir,{recursive:true});
  await localCatalog();
  const key=await localKey();
  await n8n(key);
  const env={...await detectorEnvironment(),...process.env,MINIROOM_CATALOG_DB:catalog,
    MINIROOM_MEMBERS_DB:members,MINIROOM_REVIEW_PORT:String(reviewPort)};
  if(process.platform==='win32'){
    const runtime=join(dir,'msvc-v14','runtime');
    if(await access(join(runtime,'vcruntime140_threads.dll')).then(()=>true,()=>false)){
      const pathKey=Object.keys(env).find(name=>name.toUpperCase()==='PATH')||'PATH';
      env[pathKey]=runtime+';'+(env[pathKey]||'');
    }
  }
  for(const name of ['MINIROOM_PHOTO_BUCKET','MINIROOM_ADMIN_URL','MINIROOM_REVIEW_LINK_KEY','THINQ_PAT',
    'MINIROOM_MINIATURE_KEY','MINIROOM_MINIATURE_UIDS','MINIROOM_VISITOR_ONLY'])delete env[name];
  const ai=start('ai-intake/server.mjs',env);
  const room=start('server.mjs',{...env,LG_MINI_ROOM_HOST:'127.0.0.1',LG_MINI_ROOM_PORT:String(appPort),
    MINIROOM_N8N_CAMERA_PORT:String(n8nPort),MINIROOM_N8N_CAMERA_KEY:key});
  const exited=Promise.race([ai,room].map(child=>new Promise((resolve,reject)=>{
    child.once('error',reject);child.once('exit',resolve);
  })));
  await Promise.race([
    Promise.all([ready(appOrigin+'/api/catalog/models'),ready(reviewOrigin+'/ai/admin')]),
    exited.then(()=>{throw Error('앱 또는 AI 서버가 시작하기 전에 종료됐어요.')})
  ]);
  console.log('앱 '+appOrigin+' · 검수 '+reviewOrigin+'/ai/admin');
  console.log('n8n '+n8nOrigin+'/workflow/'+workflowId);
  await exited;
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}finally{stop()}
