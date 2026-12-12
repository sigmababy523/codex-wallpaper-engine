(function () {
  const p = document.querySelector('.cwpe-panel');
  const q = (s) => p.querySelector(s);
  const pane = (n) => p.querySelector('.cwpe-pane[data-pane="' + n + '"]');
  const rows = (n) => pane(n) ? pane(n).querySelectorAll('.cwpe-crow').length : -1;
  const rb = q('#cwpe-radiusbox');
  const wl = pane('wall');
  return JSON.stringify({
    tabs: Array.from(p.querySelectorAll('.cwpe-tab')).map(b => b.textContent + (b.dataset.on === '1' ? '*' : '')),
    rows: { look: rows('look'), glass: rows('glass'), radius: rows('radius') },
    radiusHTML: rb ? rb.innerHTML.length : -1,
    radiusVisible: rb ? rb.getBoundingClientRect().height : -1,
    hero: (q('#cwpe-hero') || {}).clientHeight,
    scrollbarW: wl ? wl.offsetWidth - wl.clientWidth : -1,
    paneH: wl ? wl.clientHeight : -1,
    groups: Array.from(p.querySelectorAll('[data-gbadge]')).map(b => b.dataset.gbadge + '=' + b.textContent),
  });
})()
