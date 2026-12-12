(function () {
  if (window.__PD) return 'already';
  window.__PD = [];
  document.addEventListener('pointerdown', (e) => {
    const t = e.target;
    window.__PD.push([Math.round(performance.now()), t && t.tagName, t && String(t.className || '').slice(0, 30), !!t && !!t.closest && !!t.closest('.cwpe-panel')]);
  }, true);
  document.addEventListener('mousedown', (e) => { window.__PD.push(['m', e.target && String(e.target.className || '').slice(0, 24)]); }, true);
  const en = document.querySelector('[data-cwpe-entry]');
  if (en) en.click();
  return 'armed';
})()
