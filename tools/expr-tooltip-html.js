(() => {
  const t = document.querySelector('.Tooltip-sLfqIo');
  if (!t) return 'no tooltip';
  const wrap = t.parentElement;
  const dump = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName, cls: (el.className || '').toString().slice(0, 120),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      pos: cs.position, display: cs.display, bg: cs.backgroundColor, color: cs.color,
      fs: cs.fontSize, fw: cs.fontWeight, pad: cs.padding, radius: cs.borderRadius,
      shadow: cs.boxShadow, transform: cs.transform, opacity: cs.opacity,
      transition: cs.transition, animation: cs.animationName + ' ' + cs.animationDuration,
    };
  };
  const out = { tooltip: dump(t), wrap: dump(wrap), html: t.outerHTML.slice(0, 900), kids: [] };
  t.querySelectorAll('*').forEach((k) => out.kids.push(dump(k)));
  return JSON.stringify(out, null, 1);
})()