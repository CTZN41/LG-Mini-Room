// Game effects for rewards. The HUD (level, EXP bar, coins) is the single source: whenever its numbers go up -
// a collected appliance, a claimed quest, anything - this plays the matching effects:
//   - the EXP bar fills with a glow, a floating "+N EXP", and a bigger bar card on top of everything (also over dialogs)
//   - a newly collected appliance adds a "NEW!" burst
//   - a level-up gets a full celebration that names the new profile frame, if one opened
// Short sounds are synthesized, so no audio files are needed.
(() => {
  const hud = document.querySelector('header[aria-label="미니룸 현황"]');
  const bar = hud?.querySelector('progress');
  const levelLink = hud?.querySelector('#level, #roomLevel');
  const coinValue = hud?.querySelector('#coinsValue, #roomPointsValue');
  if (!bar || !levelLink) return;

  const owner = hud.dataset.owner || '';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const PER_LEVEL = 10;
  const seenKey = owner && 'miniroom.fx.seen.' + owner;
  const tone = () => getComputedStyle(document.documentElement).getPropertyValue('--notebook-tone').trim() || '#ff79ab';

  // ---- reading and remembering the HUD ----
  const read = () => {
    const match = /LV\.\s*(\d+)/.exec(levelLink.textContent);
    const points = Number((coinValue?.textContent || '').replace(/[^\d-]/g, ''));
    return { level: match ? Number(match[1]) : NaN, val: Number(bar.value), points: Number.isFinite(points) && coinValue?.textContent.trim() ? points : NaN };
  };
  const valid = s => Number.isFinite(s.level) && Number.isFinite(s.val);
  const remember = s => { try { if (seenKey && valid(s)) localStorage.setItem(seenKey, JSON.stringify({ level: s.level, val: s.val, points: s.points })); } catch { /* optional */ } };
  let shown = read();       // what the player has already been shown
  let busy = false;         // our own writes to the HUD must not count as a change
  let collectedAt = 0;

  // ---- sound ----
  let audio = null;
  function context() {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      return audio;
    } catch { return null; }
  }
  // Browsers only start sound after a tap, so the first tap anywhere wakes the audio up for later effects.
  addEventListener('pointerdown', () => context(), { once: true, capture: true });
  function note(freq, at, length, { type = 'sine', gain = .1, slide = 0 } = {}) {
    if (document.hidden) return;
    const c = context();
    if (!c || c.state !== 'running') return;
    const t = c.currentTime + at, osc = c.createOscillator(), amp = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + length);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + .012);
    amp.gain.exponentialRampToValueAtTime(.0001, t + length);
    osc.connect(amp).connect(c.destination);
    osc.start(t); osc.stop(t + length + .03);
  }
  const sfx = {
    collect() { [1047, 1319, 1568, 2093].forEach((f, i) => note(f, i * .08, .22, { type: 'triangle', gain: .12 })); },
    coin() { note(1760, 0, .08, { type: 'square', gain: .04 }); note(2349, .07, .22, { type: 'square', gain: .04 }); },
    tick(step) { note(560 + step * 38, 0, .06, { type: 'sine', gain: .06 }); },
    wrap() { note(660, 0, .1, { type: 'triangle', gain: .1 }); note(990, .08, .16, { type: 'triangle', gain: .1 }); },
    level() {
      [523, 659, 784, 1047].forEach((f, i) => note(f, i * .12, .3, { type: 'triangle', gain: .13 }));
      [1047, 1319, 1568].forEach(f => note(f, .52, .7, { type: 'triangle', gain: .09 }));
      note(262, .52, .8, { type: 'sine', gain: .1 });
    }
  };

  // ---- layers that sit above dialogs (the popover top layer) ----
  const popovers = typeof HTMLElement.prototype.showPopover === 'function';
  function layer(tag, className, html) {
    const el = document.createElement(tag);
    el.className = className;
    if (html) el.innerHTML = html;
    if (popovers) el.setAttribute('popover', 'manual');
    return el;
  }
  function open(el) {
    document.body.append(el);
    if (popovers) { try { el.showPopover(); } catch { /* shown as a plain fixed element */ } }
  }
  function close(el) {
    if (popovers) { try { el.hidePopover(); } catch { /* already closed */ } }
    el.remove();
  }

  // ---- confetti and sparks ----
  let canvas = null, particles = [], frame = 0;
  function burst(x, y, count, { spread = Math.PI * 2, angle = 0, power = 7, gravity = .22, colors = null, size = 6 } = {}) {
    if (reduced.matches) return;
    const palette = colors || [tone(), '#ffd34d', '#ffffff', '#8bd7ff', '#ff9ec7'];
    if (!canvas) {
      canvas = layer('canvas', 'fx-canvas');
      open(canvas);
    }
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
    for (let i = 0; i < count; i++) {
      const a = angle - spread / 2 + Math.random() * spread, v = power * (.35 + Math.random() * .75);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: gravity, life: 70 + Math.random() * 50, age: 0, size: size * (.6 + Math.random() * .8),
        color: palette[i % palette.length], rot: Math.random() * 6, spin: (Math.random() - .5) * .4, star: Math.random() < .3 });
    }
    if (!frame) frame = requestAnimationFrame(step);
  }
  function step() {
    frame = 0;
    if (!canvas) return;
    const ratio = Math.min(2, devicePixelRatio || 1), c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, innerWidth, innerHeight);
    particles = particles.filter(p => p.age < p.life);
    for (const p of particles) {
      p.age++; p.vy += p.g; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.rot += p.spin;
      c.globalAlpha = Math.max(0, Math.min(1, (p.life - p.age) / 25));
      c.fillStyle = p.color;
      c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
      if (p.star) {
        c.beginPath();
        for (let k = 0; k < 8; k++) { const r = k % 2 ? p.size * .45 : p.size; c.lineTo(Math.cos(k * Math.PI / 4) * r, Math.sin(k * Math.PI / 4) * r); }
        c.closePath(); c.fill();
      } else c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * .66);
      c.restore();
    }
    c.globalAlpha = 1;
    if (particles.length) frame = requestAnimationFrame(step);
    else { close(canvas); canvas = null; }
  }

  // ---- the EXP card, the HUD tween and floating numbers ----
  function floatText(text, host, className) {
    const el = document.createElement('span');
    el.className = 'fx-float ' + className;
    el.textContent = text;
    host.append(el);
    setTimeout(() => el.remove(), 1700);
  }
  const ease = t => 1 - Math.pow(1 - t, 3);
  const expOf = s => (s.level - 1) * PER_LEVEL + (s.level >= 99 ? 0 : s.val);

  function play(from, to, gain, coins) {
    const collected = Date.now() - collectedAt < 10000 && coins > 0;
    collectedAt = 0;
    if (document.hidden) return;
    if (collected) showCollected(gain, coins);
    if (gain > 0) fillBar(from, to, gain, coins, collected); else if (coins > 0) { sfx.coin(); floatText('+' + coins, hud, 'fx-coin-float'); }
  }

  function fillBar(from, to, gain, coins, collected) {
    const start = expOf(from), reducedMotion = reduced.matches;
    const chip = layer('div', 'fx-chip mini-notice', '<b class="fx-lv"></b><span class="fx-track"><i class="fx-fill"></i><em class="fx-shine"></em></span>' +
      '<span class="fx-gains"><b class="fx-exp"></b><b class="fx-coin"></b></span>');
    chip.setAttribute('role', 'status');
    const lv = chip.querySelector('.fx-lv'), fill = chip.querySelector('.fx-fill'), exp = chip.querySelector('.fx-exp'), coin = chip.querySelector('.fx-coin');
    const paint = pos => {
      const level = Math.min(99, 1 + Math.floor(pos / PER_LEVEL)), val = level === 99 ? PER_LEVEL : pos % PER_LEVEL;
      lv.textContent = 'LV.' + level;
      fill.style.width = Math.min(100, val / PER_LEVEL * 100) + '%';
      return { level, val };
    };
    exp.textContent = '+' + gain + ' EXP';
    coin.textContent = coins > 0 ? '+' + coins + ' 코인' : '';
    coin.hidden = !(coins > 0);
    paint(start);
    // Keep the HUD's own numbers in step with the card, then leave them exactly where the server says.
    busy = true;
    const hudPos = pos => {
      const { val } = paint(pos);
      bar.style.setProperty('--fx-progress', (val / PER_LEVEL * 100) + '%');
    };
    hudPos(start);
    open(chip);
    hud.classList.add('fx-gain');
    floatText('+' + gain + ' EXP', hud, 'fx-exp-float');
    if (coins > 0) { setTimeout(() => floatText('+' + coins, hud, 'fx-coin-float'), 260); }
    if (!collected) sfx.coin();
    const duration = reducedMotion ? 0 : Math.max(900, Math.min(2600, 700 + gain * 55));
    const t0 = performance.now();
    let lastLevel = from.level, lastTick = 0;
    const finish = () => {
      busy = false;
      bar.style.removeProperty('--fx-progress');
      paint(expOf(to));

      hud.classList.remove('fx-gain');
      const rect = fill.getBoundingClientRect();
      burst(rect.right, rect.top + rect.height / 2, 18, { power: 5, spread: Math.PI, angle: -Math.PI / 2, size: 5 });
      if (to.level > from.level) setTimeout(() => levelUp(from.level, to.level), 450);
      setTimeout(() => { chip.classList.add('leaving'); setTimeout(() => close(chip), 400); }, to.level > from.level ? 1500 : 1900);
      check();
    };
    if (!duration) { finish(); return; }
    (function tick(now) {
      const t = Math.min(1, (now - t0) / duration), pos = start + gain * ease(t);
      hudPos(pos);
      const level = Math.min(99, 1 + Math.floor(pos / PER_LEVEL));
      if (level !== lastLevel) {
        lastLevel = level; sfx.wrap();
        chip.classList.add('wrap'); setTimeout(() => chip.classList.remove('wrap'), 500);
        levelLink.classList.add('fx-level-pop'); setTimeout(() => levelLink.classList.remove('fx-level-pop'), 700);
        const r = fill.getBoundingClientRect();
        burst(r.right, r.top + r.height / 2, 22, { power: 6, spread: Math.PI, angle: -Math.PI / 2, size: 6 });
      } else if (now - lastTick > 90 && t < 1) { lastTick = now; sfx.tick(Math.round(t * 10)); }
      if (t < 1) requestAnimationFrame(tick); else finish();
    })(t0);
  }

  // ---- a newly collected appliance ----
  function showCollected(gain, coins) {
    const el = layer('div', 'fx-collected mini-notice', '<span class="fx-rays" aria-hidden="true"></span><strong>NEW!</strong><b>새 가전을 수집했어요</b>' +
      '<small>' + (gain ? '+' + gain + ' EXP' : '') + (gain && coins ? ' · ' : '') + (coins ? '+' + coins + ' 코인' : '') + '</small>');
    el.setAttribute('role', 'status');
    open(el);
    sfx.collect();
    burst(innerWidth / 2, innerHeight * .3, 46, { power: 9, spread: Math.PI * 1.6, angle: -Math.PI / 2, size: 7 });
    setTimeout(() => { el.classList.add('leaving'); setTimeout(() => close(el), 420); }, 1700);
  }

  // ---- level up ----
  let frames = null;
  async function frameInfo() {
    try {
      const response = await fetch('/api/members/profile-frames', { cache: 'no-store' });
      if (response.ok) frames = await response.json();
    } catch { /* the celebration still works without the frame list */ }
    return frames;
  }
  async function levelUp(fromLevel, toLevel) {
    if (document.querySelector('.fx-level')) return;
    const info = await frameInfo();
    if (document.querySelector('.fx-level')) return;
    const opened = info?.frames.filter(f => f.level > fromLevel && f.level <= toLevel).at(-1);
    const next = info?.frames.find(f => f.level > toLevel);
    const el = layer('div', 'fx-level', '<span class="fx-rays" aria-hidden="true"></span><div class="fx-card mini-notice" role="alertdialog" aria-modal="true" aria-labelledby="fxLevelTitle">' +
      '<small class="fx-up">LEVEL UP!</small><strong id="fxLevelTitle"></strong><span class="fx-from"></span>' +
      '<p class="fx-unlock"></p><img class="fx-frame" alt="" hidden><div class="fx-actions"><a class="fx-go" hidden></a><button type="button" class="fx-close">닫기</button></div></div>');
    el.querySelector('strong').textContent = 'Lv.' + toLevel;
    el.querySelector('.fx-from').textContent = fromLevel < toLevel - 1 ? 'Lv.' + fromLevel + ' → Lv.' + toLevel : '레벨이 올랐어요!';
    const message = el.querySelector('.fx-unlock'), picture = el.querySelector('.fx-frame'), go = el.querySelector('.fx-go');
    if (opened) {
      message.textContent = '새 프로필 테두리가 열렸어요 · ' + opened.name;
      picture.src = '/profile-frames/' + opened.level + '.png'; picture.hidden = false;
      go.textContent = '새 테두리 확인하기'; go.href = '/members?edit=frames#profile'; go.hidden = false;
      el.classList.add('has-frame');
    } else message.textContent = next ? '다음 테두리는 Lv.' + next.level + ' · ' + next.name : '모든 테두리가 열려 있어요.';
    const restore = document.activeElement;
    const dismiss = () => {
      removeEventListener('keydown', onKey, true);
      el.classList.add('leaving');
      setTimeout(() => { close(el); restore?.focus?.({ preventScroll: true }); }, 300);
    };
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); dismiss(); } };
    addEventListener('keydown', onKey, true);
    el.querySelector('.fx-close').onclick = dismiss;
    el.onclick = event => { if (event.target === el) dismiss(); };
    open(el);
    (go.hidden ? el.querySelector('.fx-close') : go).focus({ preventScroll: true });
    sfx.level();
    const x = innerWidth / 2, y = innerHeight * .4;
    burst(x, y, 90, { power: 12, spread: Math.PI * 2, size: 8, gravity: .18 });
    setTimeout(() => burst(innerWidth * .2, innerHeight * .7, 40, { power: 11, spread: Math.PI / 2, angle: -Math.PI / 3, size: 7 }), 250);
    setTimeout(() => burst(innerWidth * .8, innerHeight * .7, 40, { power: 11, spread: Math.PI / 2, angle: -Math.PI * 2 / 3, size: 7 }), 400);
  }

  // ---- watching the HUD ----
  function check() {
    if (busy) return;
    const now = read();
    if (!valid(now)) return;
    if (!valid(shown)) { shown = now; remember(now); return; }
    if (now.level === shown.level && now.val === shown.val && Object.is(now.points, shown.points)) return;
    const gain = expOf(now) - expOf(shown);
    const coins = Number.isFinite(now.points) && Number.isFinite(shown.points) ? now.points - shown.points : 0;
    const from = shown;
    shown = now; remember(now);
    // Level 99 keeps the bar full, so only coins can still rise there.
    if (gain > 0 || coins > 0) play(from, now, Math.max(0, gain), Math.max(0, coins));
  }
  new MutationObserver(check).observe(hud, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['value'] });
  addEventListener('miniroom-collection-saved', event => { collectedAt = event.detail?.addedModel ? Date.now() : 0; });

  // Gains made while this page was not open (another tab, a claimed reward elsewhere) are shown on arrival.
  if (valid(shown)) {
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(seenKey) || 'null'); } catch { /* none */ }
    if (seen && Number.isFinite(seen.level) && Number.isFinite(seen.val)) {
      const gain = expOf(shown) - expOf(seen);
      if (gain > 0) {
        shown = seen;
        check();
      }
    }
    remember(shown);
  }
})();
