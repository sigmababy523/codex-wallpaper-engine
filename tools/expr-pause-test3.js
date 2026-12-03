(async () => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  c.cwpeWallpaper = true;
  c.glass = true;
  c.cwpeRadius = true;
  localStorage.setItem(KEY, JSON.stringify(c));
  window.__CWPE_APPLY_CONFIG__();
  await new Promise((r) => setTimeout(r, 2500));
  const v0 = document.querySelector('#cwpe-layer video');
  const before = v0 ? { paused: v0.paused, t: +v0.currentTime.toFixed(2) } : 'no-video';

  // 确认在播（显示器档）
  document.querySelector('#cwpe-fps [data-fps="max"]').click();
  await new Promise((r) => setTimeout(r, 1200));
  const v1 = document.querySelector('#cwpe-layer video');
  const playing = v1 ? { paused: v1.paused, t: +v1.currentTime.toFixed(2) } : 'no-video';
  await new Promise((r) => setTimeout(r, 800));
  const v2 = document.querySelector('#cwpe-layer video');
  const advanced = v2 ? +v2.currentTime.toFixed(2) : null;

  // 暂停
  document.querySelector('#cwpe-fps [data-fps="pause"]').click();
  await new Promise((r) => setTimeout(r, 900));
  const v3 = document.querySelector('#cwpe-layer video');
  const t3 = v3 ? +v3.currentTime.toFixed(2) : null;
  await new Promise((r) => setTimeout(r, 1200));
  const v4 = document.querySelector('#cwpe-layer video');
  return JSON.stringify({
    before, playing, advanced,
    afterPause: v4 ? { paused: v4.paused, t3, t4: +v4.currentTime.toFixed(2), frozen: Math.abs(v4.currentTime - t3) < 0.05 } : null,
  });
})()
