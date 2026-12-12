(function () {
  const log = [];
  const e = document.querySelector('[data-cwpe-entry]');
  if (e) e.click();
  const t0 = performance.now();
  const timer = setInterval(() => {
    const p = document.querySelector('.cwpe-panel');
    log.push([Math.round(performance.now() - t0), p ? p.hidden : 'x']);
    if (log.length >= 8) { clearInterval(timer); window.__PLOG = log; }
  }, 500);
  return 'started';
})()
