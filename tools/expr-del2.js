(async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const p = document.querySelector('.cwpe-panel');
  if (!p) return 'no-panel';
  if (p.hidden) document.querySelector('.cwpe-fab').click();
  await wait(300);
  p.querySelector('.cwpe-tab[data-tab=wall]').click();
  await wait(400);
  const g = p.querySelector('#cwpe-grid');
  const del = g && g.querySelector('.cwpe-del');
  if (!del) return 'no-del';
  const id = del.getAttribute('data-del');
  del.click();
  await wait(200);
  const hiddenNow = JSON.parse(localStorage.getItem('cwpe-hidden-v1') || '[]');
  return JSON.stringify({ deleted: id, hiddenKey: hiddenNow, gone: !g.querySelector('[data-del="' + id + '"]'), items: g.querySelectorAll('.cwpe-item').length });
})()