(async () => {
  // 15fps + 1080p：应起一次新的抽帧（key 里带 1920）
  document.querySelector('#cwpe-fps [data-fps="15"]').click();
  await new Promise((r) => setTimeout(r, 600));
  document.querySelector('#cwpe-fps [data-quality="1920"]').click();
  const seen = [];
  for (let i = 0; i < 14; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const v = document.querySelector('#cwpe-layer video');
    const note = (document.querySelector('#cwpe-fps-note') || {}).textContent || '';
    seen.push({ src: v ? String(v.currentSrc).split('/').slice(-1)[0].slice(0, 28) : 'none', w: v ? v.videoWidth : 0, note: note.trim() });
    if (v && v.videoWidth && v.videoWidth <= 1920) break;
  }
  const v = document.querySelector('#cwpe-layer video');
  return JSON.stringify({ seen: seen.slice(-4), final: v ? { w: v.videoWidth, h: v.videoHeight, paused: v.paused } : null }, null, 1);
})()
