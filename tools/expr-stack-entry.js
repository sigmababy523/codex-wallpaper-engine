(() => {
  const pts = [[270, 59], [250, 50], [300, 59]];
  const rows = pts.map(([x, y]) => ({
    at: [x, y],
    stack: document.elementsFromPoint(x, y).slice(0, 8).map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName,
        cls: String(el.className || '').slice(0, 46),
        id: el.id || '',
        w: Math.round(r.width),
        h: Math.round(r.height),
        bg: cs.backgroundColor,
        bgi: cs.backgroundImage === 'none' ? '' : 'img',
        radius: cs.borderRadius,
        opacity: cs.opacity,
        filter: cs.filter,
        shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 40),
      };
    }),
  }));
  const hoverables = [...document.querySelectorAll('button')].filter((b) => b.matches(':hover')).map((b) => String(b.className).slice(0, 30));
  return JSON.stringify({ rows, hoverables });
})()