(function () {
  const first = document.querySelector('.cwpe-panel');
  const e = document.querySelector('[data-cwpe-entry]');
  if (first.hidden && e) e.click();
  const log = [];
  const t0 = performance.now();
  const t = setInterval(() => {
    const p = document.querySelector('.cwpe-panel');
    log.push([Math.round(performance.now() - t0), p === first ? 'same' : 'other', p ? p.hidden : 'gone', document.querySelectorAll('.cwpe-panel').length]);
    if (log.length >= 10) { clearInterval(t); window.__PLOG2 = log; }
  }, 500);
  return 'go';
})()
