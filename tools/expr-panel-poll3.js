(function () {
  const p = document.querySelector('.cwpe-panel');
  if (p.hidden) { const e = document.querySelector('[data-cwpe-entry]'); if (e) e.click(); }
  const first = document.querySelector('.cwpe-panel');
  const tab = Array.from(document.querySelectorAll('.cwpe-tabs button')).find((b) => (b.textContent || '').trim() === '玻璃');
  tab.click();
  const log = [];
  const t0 = performance.now();
  const iv = setInterval(() => {
    const q = document.querySelector('.cwpe-panel');
    log.push([Math.round(performance.now() - t0), q === first ? 'same' : 'other', q ? q.hidden : 'gone', window.__CWPE_GEN__]);
    if (log.length >= 12) { clearInterval(iv); window.__PLOG3 = log; }
  }, 100);
  return 'go';
})()
