'use strict';
// Keep the camera callback synchronous so iOS sees the tap that opened the picker.
function chooseApplianceSource(camera,search){
  if(document.querySelector('dialog.camera-entry[open]'))return;
  const dialog=document.createElement('dialog');
  dialog.className='camera-entry';
  dialog.setAttribute('aria-labelledby','cameraEntryTitle');
  dialog.innerHTML='<header><h2 id="cameraEntryTitle">가전 수집</h2><button type="button" class="icon-cross" aria-label="가전 수집 닫기">×</button></header>'+
    '<button type="button" class="capture">카메라 사용</button>'+
    '<button type="button" class="search">제품명으로 검색</button>';
  function close(){dialog.close();dialog.remove()}
  dialog.querySelector('.icon-cross').onclick=close;
  dialog.oncancel=close;
  dialog.querySelector('.capture').onclick=()=>{close();camera()};
  dialog.querySelector('.search').onclick=()=>{close();search()};
  document.body.append(dialog);dialog.showModal();
}
