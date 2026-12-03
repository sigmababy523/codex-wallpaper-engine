(async () => {
  // 先确认现在到底在播什么
  const v = document.querySelector('#cwpe-layer video');
  return JSON.stringify({
    vis: document.visibilityState,
    cfgFps: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaperFps,
    video: v ? { src: String(v.currentSrc).includes('/cwpe/transcoded/') ? 'transcoded' : 'original', paused: v.paused, t: +v.currentTime.toFixed(2), w: v.videoWidth, h: v.videoHeight } : 'none',
  });
})()
