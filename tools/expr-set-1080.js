(async () => {
  const v = document.querySelector('#cwpe-layer video');
  if (!v) return 'no video';
  v.src = 'http://127.0.0.1:9327/cwpe/transcoded/aaaaaaaaaaaaaaaa.mp4?fps=15';
  await new Promise((r) => setTimeout(r, 800));
  try { await v.play(); } catch (e) {}
  await new Promise((r) => setTimeout(r, 2500));
  return JSON.stringify({ src: String(v.currentSrc).split('/').pop(), paused: v.paused, w: v.videoWidth, h: v.videoHeight });
})()
