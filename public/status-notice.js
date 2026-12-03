// A manual popover keeps feedback visible even when the action came from a dialog.
const showStatusNotice=(()=>{
  const timers=new WeakMap();
  return (box,text,duration=3600)=>{
    clearTimeout(timers.get(box));
    const close=()=>{
      if(box.hidePopover&&box.hasAttribute('popover'))box.hidePopover();
      box.textContent='';box.hidden=true;
    };
    if(!text){close();return}
    box.textContent=text;box.hidden=false;
    if(box.showPopover&&box.classList.contains('float-notice')){
      box.setAttribute('popover','manual');
      // A dialog may have opened above the previous message.
      if(box.matches(':popover-open'))box.hidePopover();
      box.showPopover();
    }
    timers.set(box,setTimeout(close,duration));
  };
})();
