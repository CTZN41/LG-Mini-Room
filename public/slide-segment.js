// Sliding highlight for toggle groups such as 마이룸/드림룸 and 가전/루틴/가구.
//
// A toggle marks its chosen item with aria-pressed="true" (or aria-current). Instead of repainting the item, the
// highlight is a separate element that slides to the newly chosen item: it takes over the item's background, border and
// corner radius, and the item itself turns transparent. Groups whose items are links to another page (the room editor's
// 마이룸/드림룸) slide first and open the page about 0.2s later, like the bottom tab bar.
(() => {
  const GROUPS = [
    ['.switch', '[data-space]'],      // home: which room the preview shows
    ['.space-switch', 'a'],           // room editor: 마이룸 / 드림룸 (links)
    ['#bagFilters', 'button'],        // inventory: 가전 / 루틴 / 가구
    ['.inventory-switch', 'button']   // inventory: 마이룸·드림룸·전체보기, 내 루틴·도감
  ];
  const isActive = item => item.getAttribute('aria-pressed') === 'true' || item.hasAttribute('aria-current');

  function attach(group, selector) {
    const items = [...group.querySelectorAll(selector)];
    if (items.length < 2 || group.classList.contains('seg')) return;
    const pill = document.createElement('i');
    pill.className = 'seg-pill';
    pill.setAttribute('aria-hidden', 'true');
    group.classList.add('seg');
    if (getComputedStyle(group).position === 'static') group.style.position = 'relative';
    group.prepend(pill);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let current = null, placed = false, leaving = false, destination = '', timer = 0;

    // How an item looks when chosen. Read while it still has its own chosen style (once the highlight has taken over
    // it is transparent), then kept so the highlight can be redrawn later.
    // The accent color depends on the room the page shows (body[data-space]), and the page may switch that a moment
    // after the toggle, so read it as it will be for the room this item stands for. No paint happens in between.
    const look = item => {
      const space = item.dataset.space || (item.href && new URL(item.href, location.href).searchParams.get('space'));
      const before = document.body.dataset.space;
      if (space) document.body.dataset.space = space;
      // The group's own rules keep every item transparent, so switch them off for the instant the style is read.
      group.classList.remove('seg');
      const style = getComputedStyle(item);
      const snapshot = { background: style.backgroundColor, radius: style.borderRadius,
        border: style.borderTopWidth + ' ' + style.borderTopStyle + ' ' + style.borderTopColor };
      group.classList.add('seg');
      if (space) { if (before === undefined) delete document.body.dataset.space; else document.body.dataset.space = before; }
      return snapshot;
    };
    const paint = snapshot => {
      pill.style.background = snapshot.background;
      pill.style.borderRadius = snapshot.radius;
      pill.style.border = snapshot.border;
    };
    let currentLook = null;
    const place = (item, animate) => {
      // A hidden group (a closed dialog, a layout without a box) has no size yet; ResizeObserver places it later.
      if (!group.getClientRects().length || !item.offsetWidth) { pill.style.display = 'none'; return false; }
      pill.style.display = '';
      if (!animate) pill.style.transition = 'none';
      pill.style.left = item.offsetLeft + 'px';
      pill.style.top = item.offsetTop + 'px';
      pill.style.width = item.offsetWidth + 'px';
      pill.style.height = item.offsetHeight + 'px';
      if (!animate) { void pill.offsetWidth; pill.style.transition = ''; }
      return true;
    };
    const mark = item => { for (const other of items) other.classList.toggle('on-seg', other === item); };

    function sync() {
      const chosen = items.find(isActive) || null;
      if (chosen === current && placed) return;
      if (chosen && chosen !== current) { currentLook = look(chosen); paint(currentLook); }
      const animate = placed && !!current && !!chosen && !leaving;
      current = chosen;
      mark(chosen);
      if (!chosen) { pill.style.display = 'none'; placed = false; return; }
      placed = place(chosen, animate) || placed;
    }

    new MutationObserver(sync).observe(group, { attributes: true, subtree: true, attributeFilter: ['aria-pressed', 'aria-current'] });
    // Re-place when the group first becomes visible, resizes, or an item's text (and so its width) changes.
    const resize = new ResizeObserver(() => { if (current && !leaving) placed = place(current, false); });
    resize.observe(group);
    for (const item of items) resize.observe(item);
    sync();

    // Links to another page: slide first, then go. The latest tap wins; tapping the current item again cancels.
    if (items.every(item => item.matches('a[href]'))) {
      group.addEventListener('click', event => {
        const item = event.target.closest(selector);
        if (!item || !items.includes(item) || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // The page may already block a click on the current item (the editor does). Cancelling a pending move still works.
        if (item === current && !leaving) return;
        if (event.defaultPrevented && item !== current) return;
        if (reduced.matches) return;
        event.preventDefault();
        leaving = true;
        destination = item === current ? '' : item.href;
        // What the item will look like when chosen: borrow the chosen style for a moment (no paint happens before it is put back).
        const had = item.hasAttribute('aria-current');
        item.setAttribute('aria-current', 'page');
        paint(look(item));
        if (!had) item.removeAttribute('aria-current');
        place(item, true);
        clearTimeout(timer);
        if (destination) timer = setTimeout(() => { location.href = destination; }, 200);
        else { leaving = false; paint(currentLook); }
      });
      // Back/forward cache restores the page as it was left: put the highlight under the page's own item again.
      addEventListener('pageshow', event => {
        if (!event.persisted) return;
        leaving = false; destination = ''; clearTimeout(timer);
        if (current) { paint(currentLook); place(current, false); }
      });
    }
  }

  const start = () => { for (const [group, selector] of GROUPS) document.querySelectorAll(group).forEach(el => attach(el, selector)); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
