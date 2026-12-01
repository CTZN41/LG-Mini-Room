// Keep the current page mounted while the shared room inventory is open.
(() => {
  const link = document.querySelector('nav.side a[href^="/inventory"]');
  if (!link) return;

  const pageTitle = document.title;
  let overlay;
  const content = document.querySelector("main");
  let scrollTop;
  function unmount() {
    if (!overlay) return;
    overlay.close();
    overlay.remove();
    overlay = null;
    document.title = pageTitle;
    link.focus({preventScroll: true});
    // History traversal may still scroll to a fragment after popstate returns.
    if (content) setTimeout(() => { if (!overlay) content.scrollTop = scrollTop; }, 0);
  }

  function open(url) {
    if (overlay) return;
    scrollTop = content?.scrollTop;
    overlay = document.createElement('dialog');
    overlay.id = 'inventoryOverlay';
    overlay.setAttribute('aria-label', '미니룸 인벤토리');
    const frame = document.createElement('iframe');
    frame.id = 'inventoryFrame';
    frame.title = '인벤토리';
    frame.src = url;
    frame.addEventListener('inventory-dismiss', () => history.back());
    frame.addEventListener('inventory-enter-room', () => {
      // Keep the live editor and the product the user has just picked up.
      history.replaceState({inventoryRoom: true}, '', frame.contentWindow.location.href);
      document.title = frame.contentDocument.title;
      frame.title = document.title;
      overlay.setAttribute('aria-label', document.title);
    });
    frame.addEventListener('load', () => {
      const dest = frame.contentWindow.location;
      if (dest.origin === location.origin && dest.pathname !== '/inventory') {
        location.replace(dest.href);
      }
    });
    overlay.addEventListener('cancel', event => {
      event.preventDefault();
      history.back();
    });
    overlay.append(frame);
    document.body.append(overlay);
    overlay.showModal();
  }

  link.addEventListener('click', event => {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (overlay) return;
    history.pushState({...history.state, inventoryPopup: link.href}, '', location.href);
    open(link.href);
  });
  window.addEventListener('popstate', () => {
    if (history.state?.inventoryRoom) location.reload();
    else if (history.state?.inventoryPopup) open(history.state.inventoryPopup);
    else unmount();
  });
  if (history.state?.inventoryPopup) open(history.state.inventoryPopup);
})();
