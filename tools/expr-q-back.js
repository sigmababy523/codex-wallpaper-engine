(async () => {
  document.querySelector('#cwpe-fps [data-quality="0"]').click();
  await new Promise((r) => setTimeout(r, 2500));
  const v = document.querySelector('#cwpe-layer video');
  const n = document.querySelector('#cwpe-fps-note');
  return JSON.stringify({ w: v ? v.videoWidth : 0, src: v ? String(v.currentSrc).split('/').slice(-1)[0] : 'none', note: n ? n.textContent.trim() : '' });
})()
