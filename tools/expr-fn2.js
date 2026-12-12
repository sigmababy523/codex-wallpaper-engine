(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const out = {};
  const panel = () => $('.cwpe-panel');
  if (panel() && panel().hidden) { const e = $('[data-cwpe-entry]'); e && e.click(); await wait(400); }
  out.open0 = !panel().hidden;

  // 筛选
  $('[data-act="filter"]') && $('[data-act="filter"]').click();
  await wait(150);
  const fp = $('#cwpe-fpop');
  out.fpop = fp ? !fp.hidden : 'missing';
  const fk = fp && fp.querySelector('[data-fk="type"][data-fv="scene"]');
  out.fkBtn = !!fk;
  const n0 = document.querySelectorAll('#cwpe-grid .cwpe-item').length;
  fk && fk.click();
  await wait(600);
  const items = [...document.querySelectorAll('#cwpe-grid .cwpe-item')];
  out.filter = { from: n0, to: items.length, meta: items.slice(0, 2).map((i) => (i.querySelector('.cwpe-item-meta') || {}).textContent) };
  const allBtn = fp && fp.querySelector('[data-fk="type"][data-fv=""]');
  allBtn && allBtn.click();
  await wait(500);

  // 回到顶部
  const pane = $('.cwpe-pane[data-pane="wall"]');
  if (pane) {
    pane.scrollTop = 900;
    await wait(120);
  }
  const tt = $('.cwpe-totop');
  out.toTop = tt ? { on: tt.dataset.on, bottom: Math.round(innerHeight - tt.getBoundingClientRect().bottom) } : 'missing';
  if (pane) pane.scrollTop = 0;

  // 删除 + 还原
  const saved = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeHidden || [];
  const first = document.querySelector('#cwpe-grid .cwpe-item');
  const fid = first && first.dataset.id;
  const del = first && first.querySelector('[data-del]');
  del && del.click();
  await wait(700);
  out.del = { id: fid, still: [...document.querySelectorAll('#cwpe-grid .cwpe-item')].some((i) => i.dataset.id === fid), hidden: (JSON.parse(localStorage.getItem('cwpe-config-v1')).cwpeHidden || []).length };
  const c2 = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  c2.cwpeHidden = saved;
  localStorage.setItem('cwpe-config-v1', JSON.stringify(c2));
  const rf = $('[data-act="refresh"]'); rf && rf.click();
  await wait(1800);

  // 模式
  const modes = [];
  let nb = $('#cwpe-mode-seg [data-mode="native"]');
  nb && nb.click(); await wait(700);
  modes.push({ step: 'native', glass: document.documentElement.classList.contains('cwpe-glass'), layer: !!document.getElementById('cwpe-layer'), panel: !panel().hidden });
  let lb = $('#cwpe-mode-seg [data-mode="liquid"]');
  modes.push({ step: 'btn', liquid: !!lb });
  lb && lb.click(); await wait(1600);
  modes.push({ step: 'liquid', glass: document.documentElement.classList.contains('cwpe-glass'), layer: !!document.getElementById('cwpe-layer'), panel: !panel().hidden });
  out.modes = modes;

  out.errs = (window.__ERRS || []).slice(-3);
  return JSON.stringify(out);
})();