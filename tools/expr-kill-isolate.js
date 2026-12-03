(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no composer';
  const changed = [];
  let p = body;
  while (p && p !== document.documentElement) {
    const cs = getComputedStyle(p);
    if (cs.isolation === 'isolate') {
      p.style.setProperty('isolation', 'auto', 'important');
      changed.push(String(p.className).slice(0, 30));
    }
    if (cs.filter !== 'none') { p.style.setProperty('filter', 'none', 'important'); changed.push('filter:' + String(p.className).slice(0, 20)); }
    p = p.parentElement;
  }
  return JSON.stringify({ changed });
})()
