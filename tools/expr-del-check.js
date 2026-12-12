(function () {
  const p = document.querySelector('.cwpe-panel');
  if (!p) return 'no-panel';
  if (p.hidden) document.querySelector('.cwpe-fab').click();
  const g = p.querySelector('#cwpe-grid');
  if (!g) return 'no-grid';
  const hidden = JSON.parse(localStorage.getItem('cwpe-hidden-v1') || '[]');
  const target = '3455588157';
  return JSON.stringify({
    hidden: hidden.length,
    items: g.querySelectorAll('.cwpe-item').length,
    back: !!g.querySelector('[data-del="' + target + '"]'),
    pct: hidden.includes(target),
  });
})()