(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  if (panel.hidden) window.__CWPE_TOGGLE__();
  await sleep(320);
  panel.querySelector('[data-tab="wall"]').click();
  await sleep(260);
  const pane = panel.querySelector('.cwpe-pane[data-pane="wall"]');
  pane.scrollTop = 0;
  await sleep(200);
  const layer = document.getElementById('cwpe-layer');
  const media = layer && layer.querySelector('video, img');
  return JSON.stringify({
    layer: !!layer, media: media ? media.tagName : null,
    hero: (function () { const h = document.getElementById('cwpe-hero'); const r = h.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
    connlib: !!document.getElementById('cwpe-connlib'),
  });
})()
