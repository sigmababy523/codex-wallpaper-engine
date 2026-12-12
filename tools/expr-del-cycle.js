(async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const panel = document.querySelector('.cwpe-panel');
  if (!panel) return 'no-panel';
  if (panel.hidden) document.querySelector('.cwpe-fab').click();
  await wait(200);
  const grid = panel.querySelector('#cwpe-grid');
  const del = grid.querySelector('.cwpe-del');
  if (!del) return 'no-del';
  const id = del.getAttribute('data-del');
  del.click();
  await wait(120);
  const afterDel = !!grid.querySelector('[data-del="' + id + '"]');
  // 关面板、再开
  document.querySelector('.cwpe-fab').click();
  await wait(200);
  document.querySelector('.cwpe-fab').click();
  await wait(900);
  const p2 = document.querySelector('.cwpe-panel');
  const g2 = p2.querySelector('#cwpe-grid');
  const back = !!g2.querySelector('[data-del="' + id + '"]');
  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'); } catch (e) {}
  return JSON.stringify({ id, afterDel, backAfterReopen: back, hidden: cfg.cwpeHidden, items: g2.querySelectorAll('.cwpe-item').length });
})()