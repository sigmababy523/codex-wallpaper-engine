(() => {
  const bodies = [...document.querySelectorAll('[class*="Composer"]')].slice(0, 8).map((n) => ({ cls: String(n.className).slice(0, 44), w: Math.round(n.getBoundingClientRect().width), h: Math.round(n.getBoundingClientRect().height) }));
  return JSON.stringify({ count: document.querySelectorAll('[class*="Composer"]').length, bodies });
})()
