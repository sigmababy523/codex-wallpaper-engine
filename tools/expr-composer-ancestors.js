(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const out = [];
  let p = body;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    const flags = [];
    if (cs.transform !== 'none') flags.push('transform:' + cs.transform.slice(0, 24));
    if (cs.filter !== 'none') flags.push('filter:' + cs.filter.slice(0, 20));
    if (cs.backdropFilter !== 'none') flags.push('backdrop:' + cs.backdropFilter.slice(0, 18));
    if (cs.isolation === 'isolate') flags.push('isolate');
    if (cs.contain !== 'none') flags.push('contain:' + cs.contain);
    if (cs.willChange !== 'auto') flags.push('willChange:' + cs.willChange);
    if (cs.mixBlendMode !== 'normal') flags.push('blend:' + cs.mixBlendMode);
    if (flags.length) out.push({ cls: String(p.className).slice(0, 40), flags });
    p = p.parentElement;
  }
  return JSON.stringify(out);
})()
