(() => {
  const p = document.querySelector('.cwpe-panel');
  p.hidden = false;
  document.querySelector('[data-tab="radius"]').click();
  const r = p.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
})()
