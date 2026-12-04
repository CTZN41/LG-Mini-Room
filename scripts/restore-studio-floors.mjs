import {DatabaseSync} from 'node:sqlite';
import {realpathSync} from 'node:fs';
import {restoreStudios} from '../room-floor-history.mjs';

const [backup,target,mode,...extra]=process.argv.slice(2);
if(!backup||!target||extra.length||(mode&&mode!=='--apply')||realpathSync(backup)===realpathSync(target))
  throw Error('사용법: node scripts/restore-studio-floors.mjs <전환 전 회원 백업> <현재 회원 DB> [--apply]');
const apply=mode==='--apply';
const before=new DatabaseSync(backup,{readOnly:true});
const db=new DatabaseSync(target,{readOnly:!apply});
try{
  before.exec('BEGIN');
  db.exec('PRAGMA busy_timeout=5000');
  db.exec(apply?'BEGIN IMMEDIATE':'BEGIN');
  const result=restoreStudios(before,db,{apply});
  db.exec('COMMIT');
  console.log(JSON.stringify({mode:apply?'applied':'read-only',...result}));
}finally{db.close();before.close()}
