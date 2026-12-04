const MiniPortrait=Object.freeze({
  image(avatar,character='cat'){
    return '/characters/'+(avatar==='cat'?character+'-face':avatar)+'.png';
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
