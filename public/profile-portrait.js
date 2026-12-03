const MiniPortrait=Object.freeze({
  draw(node,member){
    const level=Number.isInteger(member.frameLevel)?member.frameLevel:1;
    node.classList.add('framed-portrait');
    node.dataset.frame=String(level);
    node.style.setProperty('--portrait-frame','url("/profile-frames/'+level+'.png")');
    node.style.setProperty('--avatar-tone',['#81cbb5','#9bc6fc','#ffbe76','#bd9ce9'][Number(member.id)%4]||'#ffe5ee');
    const face=document.createElement('span');
    face.className='portrait-face';
    if(member.avatar==='cat'){
      const img=new Image();
      img.src='/onboarding/door-cat.svg';img.alt='';face.append(img);
    }else face.textContent=({man:'👨',woman:'👩',neutral:'🙂'})[member.avatar]||'🐱';
    node.replaceChildren(face);
  }
});
