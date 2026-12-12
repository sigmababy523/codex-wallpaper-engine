(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  panel.querySelector('[data-tab="glass"]').click();
  await sleep(320);
  return JSON.stringify({
    pane: panel.querySelector('.cwpe-pane[data-pane="glass"]').hidden,
    groups: Array.from(panel.querySelectorAll('.cwpe-pane[data-pane="glass"] .cwpe-ghead')).map((g) => g.textContent.trim()),
  });
})()
