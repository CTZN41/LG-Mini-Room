// Rooms that can be enlarged with quest coins. Change the sizes and prices here only.
// The floor is a grid of blocks of blockPyeong (the base room is 2 x 2 blocks); maxCellCoordinate limits new
// purchases and previously bought blocks remain part of the floor. A loft (복층) is built over blocks along the
// back walls for loft.price coins per block (bought one block at a time), at loft.height of the wall, with a straight stair of loft.stair steps.
// loft.enabled is the switch: false hides lofts everywhere and stops new purchases (bought lofts are kept).
const RoomExpansion={
  // block: one grid block in floor units (half the long side by half the depth of room A).
  A:{space:'dream',basePyeong:8,blockPyeong:2,price:150,maxCellCoordinate:40,block:{w:62,d:32},
    loft:{enabled:true,price:150,height:.5,stair:{width:10,steps:10,tread:3}}}
};
if(typeof module!=='undefined')module.exports=RoomExpansion;
