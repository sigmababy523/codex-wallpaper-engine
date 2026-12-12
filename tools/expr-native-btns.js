(() => {
  const out = [];
  const cands = [...document.querySelectorAll('nav button, [role="button"], button')].filter((b) => {
    const r = b.getBoundingClientRect();
    return r.width >= 24 && r.width <= 40 && r.left < 80 && r.top > innerHeight - 260;
  });
  for (const b of cands.slice(0, 8)) {
    const r = b.getBoundingClientRect();
    const cs = getComputedStyle(b);
    const pb = getComputedStyle(b, '::before');
    out.push({
      label: (b.getAttribute('aria-label') || b.title || b.className || '').toString().slice(0, 30),
      w: Math.round(r.width), h: Math.round(r.height),
      left: Math.round(r.left), top: Math.round(r.top),
      radius: cs.borderRadius,
      pbRadius: pb.borderRadius, pbBg: pb.backgroundColor, pbContent: pb.content,
    });
  }
  const entry = document.querySelector('.cwpe-entry');
  const e = entry && { w: Math.round(entry.getBoundingClientRect().width), radius: getComputedStyle(entry).borderRadius, pbRadius: getComputedStyle(entry, '::before').borderRadius };
  return JSON.stringify({ nativeButtons: out, entry: e });
})();