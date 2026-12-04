const MiniPortrait=Object.freeze({
  image(avatar,character='cat'){
    return '/characters/'+(avatar==='cat'?character+'-face':avatar)+'.png';
  },
  animalOptions(grid,animals,choose){
    grid.replaceChildren();
    for(const {id,name} of animals){
      const button=document.createElement('button'),img=new Image();
      button.type='button';button.value=id;img.alt='';img.src='/characters/'+id+'.png';
      button.append(img,document.createTextNode(name));button.onclick=()=>choose(id);grid.append(button);
    }
  },
  draw(node,member){
    const level=Number.isInteger(member.frameLevel)?member.frameLevel:1;
    node.classList.add('framed-portrait');
    node.dataset.frame=String(level);
    node.style.setProperty('--portrait-frame','url("/profile-frames/'+level+'.png")');
    node.style.setProperty('--avatar-tone',['#81cbb5','#9bc6fc','#ffbe76','#bd9ce9'][Number(member.id)%4]||'#ffe5ee');
    const face=document.createElement('span');
    face.className='portrait-face';
    const img=new Image();
    img.src=MiniPortrait.image(member.avatar||'cat',member.character);
    img.alt='';face.append(img);
    node.replaceChildren(face);
  }
});
