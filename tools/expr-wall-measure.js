(function () {
  const p = document.querySelector('.cwpe-panel');
  if (p.hidden) { const e = document.querySelector('[data-cwpe-entry]'); if (e) e.click(); }
  const pick = (t) => Array.from(document.querySelectorAll('.cwpe-tabs button')).find((b) => (b.textContent || '').trim() === t);
  pick('壁纸').click();
  const q = (s) => { const e = p.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; };
  return JSON.stringify({
    hidden: p.hidden,
    hero: q('.cwpe-hero'), libn: q('#cwpe-libn'), tabs: q('.cwpe-libtabs'), q: q('#cwpe-q'), fb: q('.cwpe-filterbtn'), grid: q('#cwpe-grid'),
    items: p.querySelectorAll('.cwpe-item').length,
  });
})()
