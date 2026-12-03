(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const changed = [];
  let p = body.parentElement;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    if (cs.isolation === 'isolate') { p.style.setProperty('isolation', 'auto', 'important'); changed.push('isolate:' + String(p.className).slice(0, 24)); }
    if (cs.contain !== 'none') { p.style.setProperty('contain', 'none', 'important'); changed.push('contain:' + String(p.className).slice(0, 20)); }
    if (cs.opacity !== '1') { p.style.setProperty('opacity', '1', 'important'); changed.push('opacity:' + String(p.className).slice(0, 20)); }
    p = p.parentElement;
  }
  return JSON.stringify({ changed });
})()
