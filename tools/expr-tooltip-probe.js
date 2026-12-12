(() => {
  const out = [];
  const sels = '[role="tooltip"],[data-radix-popper-content-wrapper],[class*="tooltip"],[class*="Tooltip"]';
  document.querySelectorAll(sels).forEach((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    out.push({
      tag: el.tagName,
      cls: (el.className && el.className.toString ? el.className.toString() : '').slice(0, 140),
      txt: (el.textContent || '').trim().slice(0, 40),
      bg: cs.backgroundColor,
      color: cs.color,
      radius: cs.borderRadius,
      fs: cs.fontSize,
      lh: cs.lineHeight,
      pad: cs.padding,
      shadow: cs.boxShadow,
      blur: cs.backdropFilter,
      h: Math.round(r.height),
      w: Math.round(r.width),
      top: Math.round(r.top),
      left: Math.round(r.left),
      opacity: cs.opacity,
      transform: cs.transform,
      transition: cs.transition,
    });
  });
  return JSON.stringify(out, null, 1);
})()