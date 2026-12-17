'use strict';
// A stand-in for the Arduino miniature: it takes My Room's commands and answers like the board.
(() => {
  const $ = id => document.getElementById(id);
  const names = {tv:'TV',air:'에어컨',purifier:'공기청정기',ceiling:'천장 조명',mood:'침대 간접 조명'};
  const airNames={cool:'냉방',dry:'제습',fan:'송풍'};
  const statusText = {pending:'보내는 중',sent:'전달됨',ok:'완료',failed:'실패',timeout:'응답 없음'};
  const headers = {'X-Miniroom':'1','Content-Type':'application/json'};
  let devices = {}, polling = false;

  const slider=$('moodLevel').querySelector('input');
  slider.oninput=()=>{slider.nextElementSibling.textContent=slider.value+'%'};
  slider.onchange=async()=>{
    const level=slider.valueAsNumber;
    const body={device:'mood',power:level?'on':'off',level};
    try{await fetch('/api/miniature/event',{method:'POST',headers,body:JSON.stringify(body)})}
    finally{await refresh()}
  };
  function paint(state) {
    $('moodLevel').hidden=!state.moodDimming;
    if(!slider.matches(':active')){
      slider.value=state.moodLevel??0;
      slider.oninput();
    }
    devices = state.devices;
    const link = $('link');
    link.dataset.state = state.connected ? 'online' : 'offline';
    link.textContent = state.connected ? '미니어처 연결됨' : '미니어처 연결 안 됨';
    for (const unit of document.querySelectorAll('.unit')) {
      const power = devices[unit.dataset.device] === 'on' ? 'on' : 'off';
      unit.dataset.power = power;
      const sleep=unit.dataset.device==='purifier'&&power==='on'&&state.purifierMode==='sleep';
      unit.classList.toggle('sleep',sleep);
      const air=unit.dataset.device==='air'&&power==='on'&&airNames[state.airMode];
      unit.querySelector('.power').textContent = air?air:sleep?'취침':power === 'on' ? '켜짐' : '꺼짐';
      unit.querySelector('.press').textContent = power === 'on' ? '미니어처에서 끄기' : '미니어처에서 켜기';
      // Draw each lamp from its last confirmed value.
      const pattern = unit.dataset.device === 'ceiling' ? state.patterns?.ceiling : null;
      unit.querySelectorAll('.lamps span').forEach((lamp, i) => {
        const level=unit.dataset.device==='mood'?state.moodLevel:undefined;
        lamp.dataset.lit = (level!=null?level>0:pattern ? pattern[i] === '1' : power === 'on') ? 'on' : 'off';
        if(level!=null)lamp.style.opacity=String(.35+.65*level/100);
      });
    }
    $('log').replaceChildren(...state.commands.slice().reverse().map(command => {
      const row = document.createElement('li');
      row.dataset.status = command.status;
      const what = document.createElement('span');
      what.textContent = names[command.device] + (airNames[command.mode]?' '+airNames[command.mode]:command.mode==='sleep'?' 취침':command.level!=null?' '+command.level+'%':command.power === 'on' ? ' 켜기' : ' 끄기');
      const result = document.createElement('b');
      result.textContent = statusText[command.status] || command.status;
      row.append(what, result);
      return row;
    }));
    if (!state.commands.length) {
      const row = document.createElement('li');
      row.textContent = '마이룸에서 TV·에어컨·공기청정기·벽 조명·무드등을 눌러 보세요.';
      $('log').append(row);
    }
  }

  async function refresh() {
    try {
      const response = await fetch('/api/miniature/status', {cache:'no-store'});
      if (response.status === 404) {
        $('disabled').hidden = false;
        return false;
      }
      if (response.ok) {
        $('desk').hidden = $('controls').hidden = false;
        paint(await response.json());
      }
    } catch {
      $('link').dataset.state = 'offline';
      $('link').textContent = '서버에 연결할 수 없어요';
    }
    return true;
  }

  // Acting as the board: take commands, light up, and answer OK like the sketch does.
  async function serve() {
    if (polling) return;
    polling = true;
    while ($('simulate').checked && !document.hidden) {
      try {
        const response = await fetch('/api/miniature/next?wait=15000&mood=level&purifier=mode&air=mode', {cache:'no-store', headers});
        if (!response.ok) throw Error(String(response.status));
        const {commands} = await response.json();
        for (const command of commands) {
          await new Promise(resolve => setTimeout(resolve, 120));
          // Same lines as miniroom_v3.ino.
          const lines = {tv:{on:'TV ON',off:'TV OFF'}, air:{on:['dry','fan'].includes(command.mode)?'FAN LOW':'FAN MID',off:'FAN OFF'}, purifier:{on:'AIR GREEN',off:'AIR OFF'},
            ceiling:{on:'LIGHT CEILING 100',off:'LIGHT CEILING 0'}, mood:{on:'LIGHT MOOD 100',off:'LIGHT MOOD 0'}};
          const reply = command.mode==='sleep'?'OK AIR SLEEP':command.level!=null?'OK LIGHT MOOD '+command.level:'OK ' + lines[command.device][command.power];
          await fetch('/api/miniature/result', {method:'POST', headers, body:JSON.stringify({id:command.id, ok:true, reply})});
        }
        if (commands.length) await refresh();
      } catch {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }
    polling = false;
  }

  for (const unit of document.querySelectorAll('.unit')) {
    const button = unit.querySelector('.press');
    button.addEventListener('click', async () => {
      button.disabled = true;
      const power = devices[unit.dataset.device] === 'on' ? 'off' : 'on';
      try {
        const response = await fetch('/api/miniature/event', {method:'POST', headers, body:JSON.stringify({device:unit.dataset.device, power})});
        if (response.ok) paint(await response.json());
      } finally { button.disabled = false; }
    });
  }
  $('simulate').addEventListener('change', () => { if ($('simulate').checked) serve(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); serve(); } });

  refresh().then(enabled => {
    if (!enabled) return;
    serve();
    setInterval(() => { if (!document.hidden) refresh(); }, 1000);
  });
})();
