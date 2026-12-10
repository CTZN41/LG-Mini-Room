import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

export const workflowId='miniroomUnifiedIntake';
export const headerCredential={id:'miniroomLocalIntakeHeader',name:'미니룸 로컬 접수'};

export async function dockerWorkflow({appPort=14173,reviewPort=15682}={}){
  const workflow=JSON.parse(await readFile(new URL('./miniroom-unified-intake.json',import.meta.url),'utf8'));
  for(const node of workflow.nodes){
    if(node.type==='n8n-nodes-base.webhook'){
      node.credentials={httpHeaderAuth:headerCredential};
    }
    const {parameters}=node;
    if(parameters.url?.includes('http://127.0.0.1:4173/')){
      parameters.url=parameters.url.replace('http://127.0.0.1:4173/','http://host.docker.internal:'+appPort+'/');
    }else if(parameters.url?.includes('http://127.0.0.1:5682/')){
      parameters.url=parameters.url.replace('http://127.0.0.1:5682/','http://host.docker.internal:'+reviewPort+'/');
      parameters.sendHeaders=true;
      parameters.headerParameters={parameters:[{name:'Host',value:'127.0.0.1:'+reviewPort}]};
    }
  }
  return workflow;
}

export function docker(args,input){
  return new Promise((resolve,reject)=>{
    const process=spawn('docker',args,{windowsHide:true,stdio:[input===undefined?'ignore':'pipe','pipe','pipe']});
    let out='',error='';
    process.stdout.setEncoding('utf8').on('data',data=>{out+=data});
    process.stderr.setEncoding('utf8').on('data',data=>{error+=data});
    process.on('error',reject);
    process.on('close',code=>code===0?resolve(out.trim()):reject(Error(error.trim()||out.trim()||'Docker 명령 실패')));
    if(input!==undefined){
      process.stdin.on('error',reject);
      process.stdin.end(input);
    }
  });
}

async function importJson(container,kind,value){
  const file='/tmp/miniroom-import-'+randomUUID()+'.json';
  try{
    await docker(['exec','-i',container,'sh','-c','umask 077; cat > "$1"','sh',file],JSON.stringify(value));
    await docker(['exec',container,'n8n','import:'+kind,'--input='+file]);
  }finally{
    await docker(['exec',container,'rm','-f',file]);
  }
}

export const importWorkflow=(container,workflow)=>importJson(container,'workflow',workflow);

export const importIntakeCredential=(container,key)=>importJson(container,'credentials',[{
  ...headerCredential,type:'httpHeaderAuth',data:{name:'X-Miniroom-Intake-Key',value:key}
}]);
