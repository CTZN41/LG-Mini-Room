export function purchasedFloors(db,id){
  const floors={};
  for(const r of db.prepare('SELECT room FROM room_expansions WHERE owner=?').all(id))floors[r.room]={cells:[[0,2],[1,2]]};
  for(const r of db.prepare('SELECT room,left_blocks,right_blocks FROM room_floors WHERE owner=?').all(id)){
    const cells=[];
    for(let i=0;i<r.left_blocks;i++)cells.push([0,2+i]);
    for(let i=0;i<r.right_blocks;i++)cells.push([1,2+i]);
    floors[r.room]={cells};
  }
  for(const r of db.prepare('SELECT room,cells FROM room_cells WHERE owner=?').all(id))floors[r.room]={cells:JSON.parse(r.cells)};
  return floors;
}

function hasTable(db,name){
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
}
function version(db,v){
  return hasTable(db,'room_geometry_versions')&&!!db.prepare('SELECT 1 FROM room_geometry_versions WHERE version=?').get(v);
}
function snapshot(db,id){
  const cells=purchasedFloors(db,id).A?.cells||[];
  const loft=db.prepare("SELECT cells,stair FROM room_lofts WHERE owner=? AND room='A'").get(id);
  const saved=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id);
  return {cells,deck:JSON.parse(loft?.cells||'[]'),stair:JSON.parse(loft?.stair||'null'),layout:JSON.parse(saved?.value||'null')};
}
const cellIds=cells=>cells.map(c=>c.join(',')).sort().join(';');

// The caller holds a consistent read of the backup and one transaction on the target.
// Never replace a layout from a backup. Only restore the y that #159 moved,
// after matching this item and its exact transformed y against the prior save.
export function restoreStudios(before,db,{apply=false}={}){
  if(version(before,1)||!version(db,1))throw Error('정사각형 전환 직전 백업과 전환 이후 회원 DB가 필요합니다.');
  if(apply&&!version(db,2))throw Error('새 릴리스의 회원 DB 초기화 후 적용하세요.');
  const result={eligible:0,withLoft:0,withoutLoft:0,changedSinceBackup:0,alreadyRestored:0};
  const registered=hasTable(db,'studio_floors');
  for(const {owner,username} of before.prepare('SELECT owner,username FROM member_credentials').all()){
    if(db.prepare('SELECT username FROM member_credentials WHERE owner=?').get(owner)?.username!==username)continue;
    if(registered&&db.prepare("SELECT 1 FROM studio_floors WHERE owner=? AND room='A'").get(owner)){
      result.alreadyRestored++;continue;
    }
    const old=snapshot(before,owner),now=snapshot(db,owner);
    const oldItems=old.layout?.layouts?.A||[],items=now.layout?.layouts?.A||[];
    const wasShifted=old.cells.length>0||old.stair!=null;
    if(!wasShifted&&!oldItems.length)continue;
    const toSquare=y=>wasShifted?y+Math.floor(y/32)*30:y;
    const previous=new Map(oldItems.map(o=>[o.id,o]));
    const matches=items.every(o=>{
      const p=previous.get(o.id);
      return p&&p.k===o.k&&Number.isFinite(p.y)&&p.y>=0&&toSquare(p.y)===o.y;
    });
    const sameStair=old.stair&&now.stair
      ? old.stair.dir===now.stair.dir&&old.stair.x===now.stair.x&&toSquare(old.stair.y)===now.stair.y
      : old.stair===now.stair;
    if(cellIds(old.cells)!==cellIds(now.cells)||cellIds(old.deck)!==cellIds(now.deck)||!sameStair||!matches){
      result.changedSinceBackup++;continue;
    }
    result.eligible++;
    if(now.stair)result.withLoft++;else result.withoutLoft++;
    if(!apply)continue;
    if(wasShifted&&items.some(o=>o.y!==previous.get(o.id).y)){
      for(const o of items)o.y=previous.get(o.id).y;
      db.prepare("UPDATE saves SET value=? WHERE owner=? AND key='dotroom'").run(JSON.stringify(now.layout),owner);
    }
    if(now.stair&&now.stair.y!==old.stair.y){
      now.stair.y=old.stair.y;
      db.prepare("UPDATE room_lofts SET stair=? WHERE owner=? AND room='A'").run(JSON.stringify(now.stair),owner);
    }
    db.prepare("INSERT INTO studio_floors VALUES(?,'A')").run(owner);
  }
  return result;
}
