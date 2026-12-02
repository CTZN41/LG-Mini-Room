// Rooms that can be enlarged with quest coins. Change the sizes and price here only.
// The long front edge is split into a left and a right half; each half grows forward by blocks of
// blockPyeong, bought one at a time on either side, for `price` coins per block.
const RoomExpansion={
  A:{space:'dream',basePyeong:8,blockPyeong:2,price:150}
};
if(typeof module!=='undefined')module.exports=RoomExpansion;
