(() => {
  const panel = document.querySelector('.cwpe-panel');
  if (panel) panel.hidden = false;
  const sel = ['.cwpe-head .cwpe-tbtn', '.cwpe-tab', '.cwpe-chip', '.cwpe-totop', '.cwpe-del', '.cwpe-star', '.cwpe-seg button', '.cwpe-libt', '.cwpe-filter', '.cwpe-swatch', '.cwpe-switch'];
  const out = {};
  for (const s of sel) {
    const el = document.querySelector(s);
    if (!el) { out[s] = 'missing'; continue; }
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    out[s] = { w: Math.round(r.width), h: Math.round(r.height), radius: cs.borderRadius };
  }
  return JSON.stringify(out);
})();