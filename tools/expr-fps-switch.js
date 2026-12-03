(async () => {
  document.querySelector('#cwpe-fps [data-fps="15"]').click();
  const seen = [];
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const v = document.querySelector('#cwpe-layer video');
    const note = (document.querySelector('#cwpe-fps-note') || {}).textContent || '';
    seen.push({
      src: v ? (String(v.currentSrc).includes('/cwpe/transcoded/') ? 'transcoded' : 'original') : 'none',
      paused: v ? v.paused : null,
      note: note.trim(),
    });
    if (seen[seen.length - 1].src === 'transcoded') break;
  }
  const v = document.querySelector('#cwpe-layer video');
  return JSON.stringify({ seen, finalSrc: v ? String(v.currentSrc).split('/').slice(-2).join('/') : null }, null, 1);
})()
