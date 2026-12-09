(() => {
  const query = new URLSearchParams(location.search);
  const inRoom = !document.body.classList.contains('thinq');
  const hompy = document.body.classList.contains('hompy');
  const root = document.documentElement;
  const theme = document.querySelector('meta[name="theme-color"]');
  if (theme && inRoom) {
    const syncTheme = () => {
      const color = getComputedStyle(root).getPropertyValue('--status-surface').trim();
      if (color) theme.content = color;
    };
    syncTheme();
    new MutationObserver(syncTheme).observe(root, {attributes:true, attributeFilter:['data-skin']});
    if(document.querySelector('#overview')){
      let overview=document.body.classList.contains('room-overview');
      new MutationObserver(()=>{
        const active=document.body.classList.contains('room-overview');
        if(active===overview)return;
        overview=active;syncTheme();
      }).observe(document.body,{attributeFilter:['class']});
    }
  }
  if (inRoom && !hompy && query.get('app') !== 'thinq') return;

  const tabs = [
    ['home', '홈', '/?tab=home'], ['devices', '디바이스', '/?tab=devices'],
    ['my', '마이룸', '/miniroom/home?space='+ (query.get('space') === 'my' ? 'my' : 'dream')],
    ['care', '케어', '/?tab=care'], ['menu', '메뉴', '/?tab=menu']
  ];
  const icons = {
    home: '<path d="m3 11 9-8 9 8v9H5v-9m5 9v-7h5v7"/>',
    devices: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="m14 17 3 3 5-6"/>',
    care: '<path d="m3 10 9-7 9 7v11H3Z M7 17v-2m5 2v-4m5 4v-7"/>',
    menu: '<rect x="2.5" y="2.5" width="19" height="19" rx="5"/><path d="M7 8h10M7 12h10M7 16h10"/>',
    my: '<path d="m12 2 9 5v10l-9 5-9-5V7Zm0 10v10M3 7l9 5 9-5"/><path d="m7 9 9-5"/>',
    user: '<circle cx="12" cy="7" r="4"/><path d="M3 21c0-9 18-9 18 0Z"/>',
    support: '<path d="M3 15v-3a9 9 0 0 1 18 0v5q0 4-7 4"/><path d="M3 11h3v7H3zm15 0h3v7h-3z"/>',
    diagnose: '<rect x="2" y="3" width="15" height="16" rx="4"/><path d="M9 7v8m-4-4h8m4 1h5v10h-5z"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v2"/>',
    book: '<path d="M4 3h15v18H5q-2 0-2-3V6q0-3 2-3Zm0 14h15M8 7h7"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v5m10-5v5M3 10h18"/>',
    play: '<path d="m3 10 9-7 9 7v11H3Z"/><path d="m10 10 6 4-6 4z"/>',
    routine: '<path d="M3 12a9 9 0 1 1 3 7m-4 1 1-6 5 3m0-6 3 3 6-6"/>'
  };
  function icon(key) {
    return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[key]+'</svg>';
  }
  let active;
  if (inRoom) {
    active = hompy || ['dream','my'].includes(query.get('space')) ? 'my' : 'menu';
  } else {
    active = ['devices','care','menu'].includes(query.get('tab')) ? query.get('tab') : 'home';
    const clock = document.querySelector('[data-thinq-clock]');
    const formatter = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
    const tick = () => { clock.textContent = formatter.format(new Date()); };
    tick();
    setInterval(tick, 1000);
    window.addEventListener('pageshow', tick);
    for (const screen of document.querySelectorAll('.screen')) screen.hidden = screen.id !== active;
    for (const slot of document.querySelectorAll('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);
    if (active === 'devices') void import('/thinq/devices.js');
    if (active === 'menu') {
      const portrait = document.getElementById('menuPortrait');
      const refreshPortrait = async () => {
        try {
          const response = await fetch('/api/members/me', {cache:'no-store'});
          if (response.ok) {
            const {user} = await response.json();
            if (user) return MiniPortrait.draw(portrait, user);
          }
        } catch { /* The profile link also works with the default person icon. */ }
        portrait.classList.remove('framed-portrait');
        portrait.innerHTML = icon('user');
      };
      refreshPortrait();
      window.addEventListener('pageshow', event => { if (event.persisted) refreshPortrait(); });
    }
    document.title = 'LG ThinQ · '+tabs.find(([id]) => id === active)[1];
    // The UID itself is only shown on the member's own profile.
    if(active==='home'&&sessionStorage.getItem('miniroom.welcomed')==='1'){
      const note=document.createElement('p');
      note.setAttribute('role','status');note.textContent='가입했어요 · 내 UID는 설정의 내 프로필에서 볼 수 있어요';
      document.querySelector('#home header').after(note);
      sessionStorage.removeItem('miniroom.welcomed');
    }
  }
  const footer = document.createElement('footer');
  footer.className = 'thinq-footer';
  const nav = document.createElement('nav');
  nav.className = 'thinq-tabs';
  nav.setAttribute('aria-label','ThinQ 하단 메뉴');
  for (const [id,label,url] of tabs) {
    const link = document.createElement('a');
    link.href = id === 'my' && !inRoom ? document.querySelector('.room-invite').getAttribute('href') : url;
    if (id === active) link.setAttribute('aria-current','page');
    link.innerHTML = icon(id)+'<span>'+label+'</span>';
    nav.append(link);
  }
  const deviceEntry=!inRoom&&active==='devices';
  // Every tab shows the same icons as the room tab. They are masks, so the icon follows the tab's text color.
  nav.querySelectorAll('svg').forEach((slot,i)=>{
    const icon=document.createElement('i');icon.className='tab-icon';icon.setAttribute('aria-hidden','true');
    icon.style.setProperty('--icon','url(/onboarding/nav-'+['home','grid','room','care','menu'][i]+'.svg)');slot.replaceWith(icon);
  });
  if(deviceEntry){
    const tip=document.createElement('span');tip.className='entry-tip';tip.setAttribute('aria-hidden','true');
    tip.textContent='NEW  탭해서 미니룸 시작하기';
    document.body.append(tip);
  }
  footer.append(nav);
  document.body.append(footer);

  // Each tab is its own page, so the highlight cannot simply move. It is a separate element: tapping another tab
  // slides it there (and fades its color) before the page changes, and the next page draws it where it ended up.
  const current = nav.querySelector('[aria-current="page"]');
  if (current) {
    const links = [...nav.querySelectorAll('a')];
    const pill = document.createElement('i');
    pill.className = 'tab-pill';
    pill.setAttribute('aria-hidden','true');
    nav.prepend(pill);
    const pillColor = link => link === links[2] ? 'var(--notebook-tone, #ff77a8)' : '#3c3e40';
    pill.style.background = pillColor(current);
    current.classList.add('on-pill');
    const place = (link, animate) => {
      if (!animate) pill.style.transition = 'none';
      pill.style.left = link.offsetLeft+'px';
      pill.style.top = link.offsetTop+'px';
      pill.style.width = link.offsetWidth+'px';
      pill.style.height = link.offsetHeight+'px';
      if (!animate) { void pill.offsetWidth; pill.style.transition = ''; }
    };
    place(current, false);
    let leaving = false, destination = '', timer = 0, colors;
    // The bar can be hidden when this script runs (the room editor shows it later) or change size on resize:
    // keep the highlight on the current tab whenever the bar's size changes.
    new ResizeObserver(() => { if (!leaving) place(current, false); }).observe(nav);
    // Coming back through the browser's back button restores this page as it was left, pill and all.
    addEventListener('pageshow', event => {
      if (!event.persisted) return;
      leaving = false; destination = ''; clearTimeout(timer);
      for (const link of links) link.style.color = '';
      pill.style.background = pillColor(current);
      place(current, false);
    });
    nav.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link === current && !leaving) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      event.preventDefault();
      // Remember the two label colors before any are overridden: the current tab's is the highlighted one.
      colors ??= { active: getComputedStyle(current).color, idle: getComputedStyle(links.find(a => a !== current)).color };
      // The latest tap wins, so tapping two tabs quickly opens the second one (tapping the current tab again cancels).
      leaving = true;
      destination = link === current ? '' : link.href;
      for (const other of links) other.style.color = other === link ? colors.active : colors.idle;
      // The room tab is highlighted with the theme color, the others with gray.
      pill.style.background = pillColor(link);
      place(link, true);
      clearTimeout(timer);
      if (destination) timer = setTimeout(() => { location.href = destination; }, 200);
      else leaving = false;
    });
  }
})();
