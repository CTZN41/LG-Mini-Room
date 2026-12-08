module.exports=async function chooseTime(form,hour,minute){
  await form.getByRole('button',{name:/정확한 한국 시각/}).tap({position:{x:4,y:16}});
  await form.getByLabel('오전·오후').selectOption(hour<12?'am':'pm');
  await form.getByLabel('시',{exact:true}).selectOption(String(hour%12||12));
  await form.getByLabel('분',{exact:true}).selectOption(String(minute));
  await form.getByRole('button',{name:'확인',exact:true}).tap();
};
