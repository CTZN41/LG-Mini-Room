// Use the inventory's real placement handoff and confirm each starter piece.
module.exports=async function placeMovieLighting(page,base){
  for(const k of ['floor_lamp','wall_light','catalog:switch:TMCS2W4W']){
    await page.goto(base+'/editor?space=dream&placeItem='+encodeURIComponent(k));
    await page.locator('#bagPlaceConfirm').tap();
    await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
    await page.evaluate(()=>roomStorage.whenSynced?.());
  }
  await page.locator('#overviewEdit').filter({hasText:'배치 편집'}).waitFor();
  await page.locator('#overview').tap();
  await page.getByRole('button',{name:'취소',exact:true}).tap();
  await page.locator('#roomListAll').waitFor();
};
