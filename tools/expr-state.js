(() => {
  const p = document.querySelector('.cwpe-panel');
  const onTab = [...document.querySelectorAll('.cwpe-tab')].find((b) => b.getAttribute('data-on') === '1');
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  return JSON.stringify({
    open: !!p && !p.hidden,
    left: p ? Math.round(p.getBoundingClientRect().left) : null,
    tab: onTab ? onTab.dataset.tab : null,
    seg: !!document.querySelector('#cwpe-mode-seg'),
    cfgGlass: cfg.glass, cfgWall: cfg.cwpeWallpaper,
    html: [...document.documentElement.classList].join(' '),
    layer: !!document.getElementById('cwpe-layer'),
    items: document.querySelectorAll('#cwpe-grid .cwpe-item').length,
  });
})();