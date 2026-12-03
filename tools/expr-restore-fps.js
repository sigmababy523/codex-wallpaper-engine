(async () => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  c.cwpeWallpaperFps = 'max';
  c.cwpeWallpaperMaxWidth = 0;
  localStorage.setItem(KEY, JSON.stringify(c));
  window.__CWPE_APPLY_CONFIG__();
  await new Promise((r) => setTimeout(r, 1500));
  const p = document.querySelector('.cwpe-panel');
  if (p && !p.hidden) { p.hidden = true; }
  return JSON.stringify({ fps: c.cwpeWallpaperFps, quality: c.cwpeWallpaperMaxWidth });
})()
