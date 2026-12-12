(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  panel.querySelector('[data-tab="wall"]').click();
  await sleep(260);
  const pane = panel.querySelector('.cwpe-pane[data-pane="wall"]');
  const head = document.getElementById('cwpe-lib-sect');
  pane.scrollTop = 1e5;
  pane.scrollTop = Math.max(0, head.offsetTop - 120);
  await sleep(120);
  const hr = head.getBoundingClientRect();
  return JSON.stringify({ head: [Math.round(hr.left), Math.round(hr.top), Math.round(hr.width), Math.round(hr.height)], libn: !!document.getElementById('cwpe-libn'), tabs: Array.from(panel.querySelectorAll('.cwpe-libt')).map((b) => b.textContent.trim()) });
})()
