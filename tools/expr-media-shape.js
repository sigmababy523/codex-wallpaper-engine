(async () => {
  const r = await fetch('http://127.0.0.1:9327/wallpaper-engine/inventory', { cache: 'no-store' });
  const j = await r.json();
  const v = [...document.querySelectorAll('#cwpe-layer video')];
  const list = (j.wallpapers || []).filter((w) => w.type === 'video').slice(0, 2);
  return JSON.stringify({
    sample: list.map((w) => ({ id: w.id, media: w.media, preview: String(w.preview || '').slice(0, 60) })),
    videoSrc: v.map((x) => ({ src: x.getAttribute('src'), current: x.currentSrc, paused: x.paused })),
    base: 'http://127.0.0.1:9327',
  }, null, 1);
})()
