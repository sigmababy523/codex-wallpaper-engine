(async () => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  c.cwpeWallpaper = true; c.glass = true; c.cwpeRadius = true;
  localStorage.setItem(KEY, JSON.stringify(c));
  window.__CWPE_APPLY_CONFIG__();
  await new Promise((r) => setTimeout(r, 2500));
  const layer = document.getElementById('cwpe-layer');
  const v = layer && layer.querySelector('video');
  const cfgNow = JSON.parse(localStorage.getItem(KEY) || '{}').cwpeWallpaper;
  return JSON.stringify({
    cfgNow,
    layer: !!layer,
    childTags: layer ? [...layer.children].map((x) => x.tagName) : null,
    video: v ? { paused: v.paused, t: +v.currentTime.toFixed(2), srcTail: String(v.currentSrc).split('/').slice(-1)[0].slice(0, 20) } : null,
    currentId: (window.__CWPE_DEBUG__ && window.__CWPE_DEBUG__.preflight) ? 'n/a' : 'n/a',
  });
})()
