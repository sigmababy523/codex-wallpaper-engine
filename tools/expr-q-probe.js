(async () => {
  const before = { cfgMax: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaperMaxWidth };
  document.querySelector('#cwpe-fps [data-quality="1920"]').click();
  await new Promise((r) => setTimeout(r, 2500));
  const v = document.querySelector('#cwpe-layer video');
  return JSON.stringify({
    before,
    cfgMaxAfter: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaperMaxWidth,
    note: (document.querySelector('#cwpe-fps-note') || {}).textContent.trim(),
    src: v ? String(v.currentSrc).split('/').slice(-1)[0] : 'none',
    w: v ? v.videoWidth : 0,
    qChip: [...document.querySelectorAll('#cwpe-fps [data-quality]')].map((b) => b.dataset.quality + ':' + b.dataset.on).join(' '),
  });
})()
