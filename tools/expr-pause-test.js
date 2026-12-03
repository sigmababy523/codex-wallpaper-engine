(async () => {
  const p = document.querySelector('.cwpe-panel');
  if (p.hidden) document.querySelector('.cwpe-fab').click();
  await new Promise((r) => setTimeout(r, 200));
  document.querySelector('.cwpe-tab[data-tab=wall]').click();
  await new Promise((r) => setTimeout(r, 250));
  const pauseChip = document.querySelector('#cwpe-fps [data-fps="pause"]');
  pauseChip.click();
  await new Promise((r) => setTimeout(r, 900));
  const v1 = document.querySelector('#cwpe-layer video');
  const t1 = v1 ? v1.currentTime : null;
  await new Promise((r) => setTimeout(r, 900));
  const v2 = document.querySelector('#cwpe-layer video');
  return JSON.stringify({
    paused: v2 ? v2.paused : null,
    autoplay: v2 ? v2.autoplay : null,
    t1, t2: v2 ? v2.currentTime : null,
    frozen: v2 && v1 ? Math.abs(v2.currentTime - t1) < 0.05 : null,
    chips: [...document.querySelectorAll('#cwpe-fps [data-fps]')].map((b) => b.dataset.fps + ':' + b.dataset.on),
    note: (document.querySelector('#cwpe-fps-note') || {}).textContent || '',
  });
})()
