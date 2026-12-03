// Rooms that can be enlarged with quest coins. Change the sizes and price here only.
// maxCellCoordinate limits new purchases. Previously bought blocks remain part of the floor.
const RoomExpansion={
  A:{space:'dream',basePyeong:8,blockPyeong:2,price:150,maxCellCoordinate:40}
};
if(typeof module!=='undefined')module.exports=RoomExpansion;
