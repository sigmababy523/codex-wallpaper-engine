(() => {
  const t = document.getElementById('cwpe-tip');
  const b = document.querySelector('[data-cwpe-entry]');
  if (!t) return JSON.stringify({ tip: false, entry: !!b });
  const cs = getComputedStyle(t);
  const r = t.getBoundingClientRect();
  const br = b.getBoundingClientRect();
  return JSON.stringify({
    tip: true,
    on: t.dataset.on === '1',
    txt: t.textContent,
    rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    entry: [Math.round(br.left), Math.round(br.top), Math.round(br.width), Math.round(br.height)],
    centerDelta: Math.round((r.left + r.width / 2) - (br.left + br.width / 2)),
    gap: Math.round(r.top - br.bottom),
    bg: cs.backgroundColor,
    radius: cs.borderRadius,
    pad: cs.padding,
    fs: cs.fontSize,
    lh: cs.lineHeight,
    fw: cs.fontWeight,
    shadow: cs.boxShadow,
    opacity: cs.opacity,
  });
})()