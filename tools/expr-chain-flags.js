(() => {
  document.getElementById('cwpe-synth-glass')?.remove();
  document.getElementById('cwpe-blur-probe')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const out = [];
  let p = body;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    const f = [];
    if (cs.filter !== 'none') f.push('filter');
    if (cs.backdropFilter !== 'none') f.push('backdropFilter');
    if (parseFloat(cs.opacity) < 1) f.push('opacity=' + cs.opacity);
    if (cs.transform !== 'none') f.push('transform=' + cs.transform.slice(0, 28));
    if (cs.translate && cs.translate !== 'none') f.push('translate=' + cs.translate);
    if (cs.rotate && cs.rotate !== 'none') f.push('rotate');
    if (cs.scale && cs.scale !== 'none') f.push('scale=' + cs.scale);
    if (cs.maskImage && cs.maskImage !== 'none') f.push('mask');
    if (cs.clipPath !== 'none') f.push('clipPath');
    if (cs.mixBlendMode !== 'normal') f.push('blend=' + cs.mixBlendMode);
    if (cs.contain !== 'none') f.push('contain=' + cs.contain);
    if (cs.willChange !== 'auto') f.push('willChange=' + cs.willChange);
    if (cs.isolation === 'isolate') f.push('isolate');
    if (cs.transformStyle === 'preserve-3d') f.push('preserve-3d');
    if (cs.perspective !== 'none') f.push('perspective');
    out.push({ tag: p.tagName, cls: String(p.className).slice(0, 34), flags: f });
    p = p.parentElement;
  }
  return JSON.stringify(out);
})()
