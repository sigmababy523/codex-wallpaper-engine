(() => {
  const search = document.querySelector('button[aria-label="Search"]');
  if (!search) return JSON.stringify({ err: 'no search' });
  const parent = search.parentElement;
  const cs = getComputedStyle(search);
  const svg = search.querySelector('svg');
  const pc = parent ? getComputedStyle(parent) : null;
  const svgInfo = svg ? { w: svg.getBoundingClientRect().width, vb: svg.getAttribute('viewBox'), sw: getComputedStyle(svg).strokeWidth, attrs: svg.outerHTML.slice(0, 320) } : null;
  return JSON.stringify({
    btn: { cls: search.className, rect: search.getBoundingClientRect().toJSON(), radius: cs.borderRadius, color: cs.color, bg: cs.backgroundColor, font: cs.fontSize, pad: cs.padding, border: cs.border, transition: cs.transition.slice(0, 60) },
    parent: parent ? { cls: String(parent.className).slice(0, 120), display: pc.display, gap: pc.gap, align: pc.alignItems, justify: pc.justifyContent, rect: parent.getBoundingClientRect().toJSON(), kids: [...parent.children].map((c) => ({ tag: c.tagName, label: c.getAttribute('aria-label') || '', w: Math.round(c.getBoundingClientRect().width) })) } : null,
    svg: svgInfo,
    grand: parent && parent.parentElement ? { cls: String(parent.parentElement.className).slice(0, 100), rect: parent.parentElement.getBoundingClientRect().toJSON() } : null,
  });
})()