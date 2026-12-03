(async () => {
  const c = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  const p = document.querySelector('.cwpe-panel');
  if (p && p.hidden) document.querySelector('.cwpe-fab').click();
  const items = [...document.querySelectorAll('.cwpe-item')].map((x) => x.dataset.id).slice(0, 6);
  return JSON.stringify({ cfgWallpaper: c.cwpeWallpaper, items, layer: !!document.getElementById('cwpe-layer') });
})()
