(function () {
  const p = document.querySelector('.cwpe-panel');
  if (p.hidden) { const e = document.querySelector('[data-cwpe-entry]'); if (e) e.click(); }
  window.__HIDE_LOG = [];
  const obs = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.attributeName === 'hidden') {
        window.__HIDE_LOG.push({ t: Math.round(performance.now()), now: document.querySelector('.cwpe-panel').hidden });
        break;
      }
    }
  });
  obs.observe(document.querySelector('.cwpe-panel'), { attributes: true, attributeFilter: ['hidden'] });
  window.__HIDE_OBS = obs;
  return 'watching';
})()
