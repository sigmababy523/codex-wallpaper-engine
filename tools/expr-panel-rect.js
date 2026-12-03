(() => {
  const p = document.getElementById('cwpe-panel');
  if (p) p.hidden = false;
  document.querySelector('[data-tab="look"]').click();
  const r = p.getBoundingClientRect();
  return JSON.stringify({ x: Math.max(0, Math.round(r.x)), y: Math.max(0, Math.round(r.y)), w: Math.round(r.width), h: Math.round(r.height) });
})()
