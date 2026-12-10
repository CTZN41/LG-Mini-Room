// The routine preview's status panel (clock, weather and the values a routine changes). It is a plain element laid
// over the room's viewport, not part of the room drawing, so it keeps its size when the room is zoomed or enlarged.
const ease=p=>p*p*(3-2*p);
export function hudLines(hud){
  const lines=[{text:hud.clock,bold:true}];
  if(hud.weather)lines.push({text:hud.weather});
  for(const row of hud.rows){
    const p=ease(Math.max(0,Math.min(1,row.progress||0)));
    if(row.words){
      const current=row.words[p<.5?0:1];
      const color=current==='나쁨'?'#d64550':current==='꺼짐'?'#8a7f90':['켜짐','보통'].includes(current)?'#b86f00':'#2e8b57';
      lines.push({text:row.label+'  '+row.words[0]+' → '+row.words[1],color});
    }else{
      const now=Math.round(row.from+(row.to-row.from)*p);
      lines.push({text:row.label+'  '+now+row.unit+' → '+row.to+row.unit,color:'#302730'});
    }
  }
  return lines;
}
export function renderPreviewHud(container,hud){
  let panel=container.querySelector(':scope > .preview-hud');
  if(!hud){panel?.remove();return}
  if(!panel){
    panel=document.createElement('div');
    panel.className='preview-hud';panel.setAttribute('aria-hidden','true');
    container.append(panel);
  }
  const lines=hudLines(hud),key=JSON.stringify(lines);
  if(panel.dataset.key===key)return;
  panel.dataset.key=key;
  panel.replaceChildren(...lines.map(line=>{
    const row=document.createElement('div');
    row.textContent=line.text;
    if(line.bold)row.style.fontWeight='700';
    if(line.color)row.style.color=line.color;
    return row;
  }));
}
