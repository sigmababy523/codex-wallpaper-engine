(async () => {
  // 切到视频壁纸 3393921585 再测暂停
  await fetch('http://127.0.0.1:9327/wallpaper-engine/settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: '3393921585' }),
  });
  const p = document.querySelector('.cwpe-panel');
  if (p.hidden) document.querySelector('.cwpe-fab').click();
  document.querySelector('[data-act=refresh]').click();
  await new Promise((r) => setTimeout(r, 1500));
  const v0 = document.querySelector('#cwpe-layer video');
  const before = v0 ? { paused: v0.paused, t: +v0.currentTime.toFixed(2), src: String(v0.currentSrc).split('/').pop().slice(0, 24) } : null;

  document.querySelector('#cwpe-fps [data-fps="pause"]').click();
  await new Promise((r) => setTimeout(r, 1200));
  const v1 = document.querySelector('#cwpe-layer video');
  const t1 = v1 ? +v1.currentTime.toFixed(2) : null;
  await new Promise((r) => setTimeout(r, 1000));
  const v2 = document.querySelector('#cwpe-layer video');
  return JSON.stringify({
    before,
    after: v2 ? { paused: v2.paused, autoplay: v2.autoplay, t1, t2: +v2.currentTime.toFixed(2), frozen: Math.abs(v2.currentTime - t1) < 0.05 } : null,
  });
})()
