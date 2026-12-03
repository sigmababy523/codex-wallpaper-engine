(async () => {
  document.querySelector('#cwpe-fps [data-fps="60"]').click();
  await new Promise((r) => setTimeout(r, 2500));
  const v = document.querySelector('#cwpe-layer video');
  const note = (document.querySelector('#cwpe-fps-note') || {}).textContent || '';
  return JSON.stringify({
    src: v ? (String(v.currentSrc).includes('/cwpe/transcoded/') ? 'transcoded' : 'original') : 'none',
    paused: v ? v.paused : null,
    note: note.trim(),
  });
})()
