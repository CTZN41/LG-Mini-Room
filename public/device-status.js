'use strict';

// Both screens follow the visible registered IDs. Each subscription owns its pending read.
function watchDevicePower(labels, source, owner) {
  const unknown = '확인할 수 없음';
  function display(readings, prefix) {
    for (const [id, label] of labels) {
      const power = readings.get(id);
      const text = power === 'on' ? prefix + '켜짐' : power === 'off' ? prefix + '꺼짐' : unknown;
      if (label.textContent !== text) label.textContent = text;
      label.dataset.power = power === 'on' || power === 'off' ? power : 'unknown';
    }
  }
  display(new Map(), '');
  if (!owner || !labels.size) return () => {};

  let request, timer, stopped = false;
  function pause() {
    clearTimeout(timer);
    request?.abort();
    request = null;
  }
  async function read() {
    if (stopped || document.hidden || request) return;
    const current = new AbortController();
    request = current;
    const deadline = setTimeout(() => current.abort(), 5000);
    let values = new Map(), prefix = '';
    try {
      const response = await fetch('/api/members/device-status', { cache:'no-store', signal:current.signal });
      if (response.ok) {
        const data = await response.json();
        if (data.owner === owner && data.source === source && ['demo','thinq'].includes(source) && Array.isArray(data.readings)) {
          values = new Map(data.readings.map(row => [row.deviceId, row.power]));
          prefix = source === 'demo' ? '체험 · ' : '';
        }
      }
    } catch {
      // A failed read clears even a previously known power state.
    } finally {
      clearTimeout(deadline);
      if (request === current) {
        request = null;
        display(values, prefix);
        timer = setTimeout(read, 15000);
      }
    }
  }
  function resume() {
    pause();
    display(new Map(), '');
    if (!document.hidden) void read();
  }
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  void read();
  return () => {
    stopped = true;
    pause();
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', resume);
  };
}
