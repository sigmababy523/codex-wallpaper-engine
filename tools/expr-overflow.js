(function () {
  const panel = document.querySelector('.cwpe-panel');
  if (!panel) return 'no panel';
  if (panel.hidden) { const e = document.querySelector('[data-cwpe-entry]'); if (e) e.click(); }
  const panes = ['wall', 'look', 'glass', 'radius'];
  const out = [];
  for (const name of panes) {
    const tab = Array.from(panel.querySelectorAll('.cwpe-tabs button')).find((b) => (b.textContent || '').trim() === ({ wall: '壁纸', look: '外观', glass: '玻璃', radius: '圆角' })[name]);
    if (tab) tab.click();
    const pane = panel.querySelector('.cwpe-pane[data-pane="' + name + '"]');
    if (!pane) { out.push([name, 'missing']); continue; }
    const pr = pane.getBoundingClientRect();
    const nodes = pane.querySelectorAll('*');
    for (const n of nodes) {
      const r = n.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const overRight = Math.round(r.right - (pr.right - 2));
      const overLeft = Math.round((pr.left + 2) - r.left);
      if (overRight > 0 || overLeft > 0) {
        out.push({
          pane: name,
          tag: n.tagName,
          cls: String(n.className || '').slice(0, 34),
          txt: (n.textContent || '').trim().slice(0, 16),
          overRight, overLeft,
          rect: [Math.round(r.left), Math.round(r.right)],
          paneRect: [Math.round(pr.left), Math.round(pr.right)],
        });
      }
    }
  }
  const t = Array.from(panel.querySelectorAll('.cwpe-tabs button')).find((b) => (b.textContent || '').trim() === '壁纸');
  if (t) t.click();
  return JSON.stringify(out.slice(0, 24));
})()