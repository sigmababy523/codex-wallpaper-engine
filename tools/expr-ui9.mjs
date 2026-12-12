(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  if (panel.hidden) window.__CWPE_TOGGLE__();
  await sleep(200);
  const pane = panel.querySelector('.cwpe-pane[data-pane="wall"]');
  pane.scrollTop = 1e5;
  const head = document.getElementById('cwpe-lib-sect');
  pane.scrollTop = Math.max(0, head.offsetTop - 180);
  await sleep(60);
  const b = document.getElementById('cwpe-filterbtn');
  const r = b.getBoundingClientRect();
  b.click();
  await sleep(150);
  const f = document.getElementById('cwpe-fpop');
  const fr = f.getBoundingClientRect();
  return JSON.stringify({
    panelHidden: panel.hidden, panelRect: [Math.round(panel.getBoundingClientRect().left), Math.round(panel.getBoundingClientRect().width)],
    btn: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    popHidden: f.hidden, pop: [Math.round(fr.left), Math.round(fr.top), Math.round(fr.width), Math.round(fr.height)],
    parent: f.parentElement.tagName,
  });
})()
