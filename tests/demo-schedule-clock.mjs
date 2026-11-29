import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setupSchedules,tickSchedules,lastScheduledRun} from '../demo-schedules.mjs';

const dir=mkdtempSync(join(tmpdir(),'miniroom-clock-')),file=join(dir,'accounts.sqlite');
let db=new DatabaseSync(file);
try{
  db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY);
    INSERT INTO members VALUES('alpha'),('beta');
    CREATE TABLE saves(owner TEXT,key TEXT,value TEXT);
    CREATE TABLE demo_power(owner TEXT,device_id TEXT,power TEXT,PRIMARY KEY(owner,device_id))`);
  setupSchedules(db);
  const movie={templateId:'movie-night',bindings:{'tv-on':'my-tv-2','light-dim':'my-light-1'},
    condition:{days:'weekend',time:'00:00'},demoSchedule:true};
  const home={myFixtureId:'sample-home-v1',registeredTvIds:['my-tv-2'],myLayout:{'light-slot':'my-light-1'},savedRoutines:[movie]};
  const insert=db.prepare("INSERT INTO saves VALUES(?,'lg-miniroom.state',?)");
  insert.run('alpha',JSON.stringify(home));
  insert.run('beta',JSON.stringify({...home,savedRoutines:[{...movie,demoSchedule:false}]}));
  const tick=date=>tickSchedules(db,new Date(date));
  const last=()=>lastScheduledRun(db,'alpha','movie-night');
  const count=()=>db.prepare('SELECT count(*) n FROM demo_scheduled_runs').get().n;
  tick('2026-11-26T15:00:00Z'); // Friday in Korea
  tick('2026-11-27T14:59:59Z');
  assert.equal(count(),0);
  tick('2026-11-27T15:00:00Z');
  assert.equal(last().slot,'2026-11-28 00:00');
  assert.deepEqual(last().steps.map(s=>s.status),['confirmed','confirmed','excluded']);
  assert.equal(lastScheduledRun(db,'beta','movie-night'),null);
  db.exec("UPDATE demo_power SET power='off' WHERE device_id='my-tv-2'");
  // Restart between two polls of the same due minute. An already processed TV must stay off.
  db.close();
  db=new DatabaseSync(file);
  tick('2026-11-27T15:00:59Z');
  assert.equal(count(),1);
  assert.equal(db.prepare("SELECT power FROM demo_power WHERE device_id='my-tv-2'").get().power,'off');
  function save(){db.prepare("UPDATE saves SET value=? WHERE owner='alpha'").run(JSON.stringify(home))}
  home.registeredTvIds=[];save();
  tick('2026-11-28T15:00:00Z');
  assert.deepEqual(last().steps.map(step=>step.status),['failed','skipped','excluded']);
  assert.equal(count(),2);
  movie.condition.days='daily';movie.condition.rain=true;save();
  tick('2026-11-29T15:00:00Z');assert.equal(count(),2);
  delete movie.condition.rain;delete movie.demoSchedule;save();
  tick('2026-11-29T15:00:00Z');assert.equal(count(),2);
  movie.demoSchedule=true;save();tick('2026-11-29T15:01:00Z');assert.equal(count(),2);
  // A failed device write must also roll back the minute claim, allowing a clean retry.
  home.registeredTvIds=['my-tv-2'];save();
  db.exec("CREATE TRIGGER fail_lamp BEFORE INSERT ON demo_power WHEN NEW.device_id='my-light-1' BEGIN SELECT RAISE(ABORT,'fixture error'); END");
  assert.throws(()=>tick('2026-11-30T15:00:00Z'),/fixture error/);
  assert.equal(count(),2);
  assert.equal(db.prepare("SELECT power FROM demo_power WHERE device_id='my-tv-2'").get().power,'off');
  db.exec('DROP TRIGGER fail_lamp');
  tick('2026-11-30T15:00:10Z');assert.equal(count(),3);
}finally{db.close();rmSync(dir,{recursive:true,force:true})}
console.log('PASS Korean midnight, weekday exclusion, one run per minute, account isolation, stale binding, weather, opt-out and no catch-up');
