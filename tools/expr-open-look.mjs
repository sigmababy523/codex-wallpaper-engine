(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  if (panel.hidden) window.__CWPE_TOGGLE__();
  await sleep(380);
  const tab = panel.querySelector('[data-tab="look"]');
  tab.click();
  await sleep(300);
  const pr = panel.getBoundingClientRect();
  return JSON.stringify({ hidden: panel.hidden, left: Math.round(pr.left), w: Math.round(pr.width), pane: panel.querySelector('.cwpe-pane[data-pane="look"]').hidden });
})()
