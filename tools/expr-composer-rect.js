(() => {
  const el = document.querySelector('[class*="ComposerLayoutRoot"]');
  const r = el.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x) - 8, y: Math.round(r.y) - 8, w: Math.round(r.width) + 16, h: Math.round(r.height) + 16, radius: getComputedStyle(el).borderTopLeftRadius });
})()
