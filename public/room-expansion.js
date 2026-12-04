// Rooms that can be enlarged with quest coins. Change the sizes and prices here only.
// The floor is a grid of blocks of blockPyeong (the base room is 2 x 2 blocks); maxCellCoordinate limits new
// purchases and previously bought blocks remain part of the floor. A loft (복층) is built over blocks along the
// back walls for loft.price coins per block (bought one block at a time), at loft.height of the wall, with a straight stair of loft.stair steps.
// loft.enabled is the switch: false hides lofts everywhere and stops new purchases (bought lofts are kept).
const RoomExpansion={
  // block: one grid block in floor units (a square quarter of the base floor).
  A:{space:'dream',basePyeong:8,blockPyeong:2,price:150,maxCellCoordinate:40,block:{w:62,d:62},
    loft:{enabled:true,price:150,height:.5,stair:{width:10,steps:10,tread:3}}}
};
// Existing expanded studios use the original 62 × 32 grid. The paid cell IDs stay the same.
Object.defineProperty(RoomExpansion,'forFloor',{value:(room,floor)=>{
  const plan=room==='A'?RoomExpansion.A:null;
  return plan&&floor?.geometry==='studio' ? {...plan,block:{w:62,d:32}} : plan;
}});
// 줄이기 (shrink): which 2평 block can be taken away, shared by the page (to show −, reasons and blockers) and the
// server (to refuse what the page would refuse). Floors are sets of 'x,y' block keys; the base 2 x 2 always stays.
// Not enumerable, so code that walks the rooms above never sees it.
Object.defineProperty(RoomExpansion,'shrink',{value:(()=>{
  const key=(x,y)=>x+','+y,at=k=>k.split(',').map(Number),base=new Set(['0,0','1,0','0,1','1,1']);
  const sides=([x,y])=>[[x+1,y],[x-1,y],[x,y+1],[x,y-1]];
  function connected(set){
    const all=[...set];if(all.length<2)return true;
    const seen=new Set([all[0]]),todo=[at(all[0])];
    while(todo.length)for(const [u,v] of sides(todo.pop()))if(set.has(key(u,v))&&!seen.has(key(u,v))){seen.add(key(u,v));todo.push([u,v])}
    return seen.size===set.size;
  }
  // The stair footprint and the squares in front of its bottom step, in floor units (same as dot-scene).
  function stairBox(plan,s){
    const c=plan.loft.stair,run=c.steps*c.tread;
    return s.dir==='right'?{x0:s.x,x1:s.x+run,y0:s.y,y1:s.y+c.width}:{x0:s.x,x1:s.x+c.width,y0:s.y,y1:s.y+run};
  }
  function stairEntries(plan,s){
    const b=stairBox(plan,s),e=8;
    return s.dir==='right'?[{x0:b.x1,x1:b.x1+e,y0:b.y0,y1:b.y1},{x0:b.x1-e,x1:b.x1,y0:b.y1,y1:b.y1+e}]
      :[{x0:b.x0,x1:b.x1,y0:b.y1,y1:b.y1+e},{x0:b.x1,x1:b.x1+e,y0:b.y1-e,y1:b.y1}];
  }
  function blocksUnder(plan,r){
    const {w,d}=plan.block,out=[];
    for(let cx=Math.floor(r.x0/w);cx*w<r.x1;cx++)for(let cy=Math.floor(r.y0/d);cy*d<r.y1;cy++)out.push(key(cx,cy));
    return out;
  }
  // The loft blocks the top of the stair rests on: the loft cannot lose them while the rest of it stays.
  function stairTop(plan,s){
    const {w,d}=plan.block,c=plan.loft.stair,out=new Set();
    for(let i=0;i<c.width;i++)out.add(s.dir==='front'?key(Math.floor((s.x+i)/w),s.y/d-1):key(s.x/w-1,Math.floor((s.y+i)/d)));
    return out;
  }
  const outer=(set,k)=>sides(at(k)).some(([u,v])=>!set.has(key(u,v)));
  const limit=n=>Math.floor(n*.4);
  // Ground block k out of the floor (bought blocks plus the base), with the loft {cells,stair} or null.
  // Returns null when it can go, or {code,message,blockers:{cells,stair}} saying what to change first.
  function groundIssue(plan,floor,loft,k){
    if(base.has(k))return {code:'base',message:'기본 '+plan.basePyeong+'평은 줄일 수 없어요.'};
    if(!floor.has(k))return {code:'missing',message:'없는 바닥이에요.'};
    const rest=new Set(floor);rest.delete(k);
    if(!connected(rest))return {code:'split',message:'이 칸을 빼면 바닥이 두 조각으로 끊겨요. 바깥쪽 끝 칸부터 줄여 주세요.'};
    if(loft){
      const cells=loft.cells.map(([x,y])=>key(x,y));
      if(cells.includes(k))return {code:'loft-above',message:'이 칸 위에 복층이 있어요. 복층에서 이 칸을 먼저 줄여 주세요.',blockers:{cells:[at(k)]}};
      if(loft.stair){
        if(blocksUnder(plan,stairBox(plan,loft.stair)).includes(k))
          return {code:'stair',message:'계단이 이 칸에 있어요. 계단을 다른 곳으로 옮기면 줄일 수 있어요.',blockers:{stair:true}};
        if(!stairEntries(plan,loft.stair).some(r=>blocksUnder(plan,r).every(b=>rest.has(b)&&!cells.includes(b))))
          return {code:'stair-entry',message:'계단 입구 앞 바닥이 사라져요. 계단을 다른 곳으로 옮기면 줄일 수 있어요.',blockers:{stair:true}};
      }
      if(cells.length>limit(rest.size)){
        const most=limit(rest.size);
        return {code:'loft-limit',message:most?'복층을 '+most*plan.blockPyeong+'평까지 줄이면 1층을 줄일 수 있어요.':'복층을 모두 철거하면 1층을 줄일 수 있어요.',blockers:{cells:loft.cells}};
      }
    }
    return null;
  }
  // Loft block k: the rest stays in one piece and keeps the blocks the stair top rests on. The last block takes
  // the stair with it ({demolish:true}).
  function loftIssue(plan,loft,k){
    const cells=new Set(loft.cells.map(([x,y])=>key(x,y)));
    if(!cells.has(k))return {code:'missing',message:'없는 복층 칸이에요.'};
    if(cells.size===1)return null;
    const rest=new Set(cells);rest.delete(k);
    if(!connected(rest))return {code:'split',message:'이 칸을 빼면 복층이 두 조각으로 끊겨요. 바깥쪽 끝 칸부터 줄여 주세요.'};
    if(loft.stair&&stairTop(plan,loft.stair).has(k))
      return {code:'stair-top',message:'계단이 이 칸으로 올라와요. 남은 복층에 계단으로 오를 수 없게 돼요. 계단을 옮기거나 다른 끝 칸부터 줄여 주세요.',blockers:{stair:true}};
    return null;
  }
  // Blocks that show a −: outer blocks of that floor (the ground base stays).
  function choices(layer,floor,loft){
    if(layer==='loft'){const cells=new Set((loft?.cells||[]).map(([x,y])=>key(x,y)));return [...cells].filter(k=>cells.size===1||outer(cells,k)).map(at)}
    return [...floor].filter(k=>!base.has(k)&&outer(floor,k)).map(at);
  }
  return {key,base,groundIssue,loftIssue,choices,stairBox};
})()});
if(typeof module!=='undefined')module.exports=RoomExpansion;
