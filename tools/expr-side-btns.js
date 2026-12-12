(function () {
  const out = [];
  const scope = document.querySelector('aside.app-shell-left-panel') || document.body;
  for (const b of scope.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width < 10 || r.top > 300) continue;
    out.push({
      label: b.getAttribute('aria-label') || b.getAttribute('title') || '',
      cls: String(b.className).slice(0, 40),
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    });
  }
  const nav = document.querySelector('nav');
  return JSON.stringify({ nav: nav ? Math.round(nav.getBoundingClientRect().width) : -1, buttons: out.slice(0, 14) });
})()