(() => {
  const b = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!b) return 'none';
  const r = b.getBoundingClientRect();
  const cs = getComputedStyle(b);
  return JSON.stringify({ rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], bg: cs.backgroundColor, blur: (cs.backdropFilter || 'none').slice(0, 24), shadow: cs.boxShadow.slice(0, 80), border: cs.borderTopWidth + ' ' + cs.borderTopColor });
})()
