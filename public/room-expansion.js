// Rooms that can be enlarged with quest coins. Change areas (평) and the price here only:
// the server charges `price`, and the room grows its short depth toward the open front by toPyeong/fromPyeong.
const RoomExpansion={
  A:{space:'dream',fromPyeong:8,toPyeong:12,price:300}
};
if(typeof module!=='undefined')module.exports=RoomExpansion;
