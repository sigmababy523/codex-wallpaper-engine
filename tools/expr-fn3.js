(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const out = {};
  const panel = $('.cwpe-panel');
  out.open = !!panel && !panel.hidden;

  // 筛选：类型
  const fb = $('[data-act="filter"]');
  fb && fb.click();
  await wait(150);
  const fp = $('#cwpe-fpop');
  out.fpop = fp ? !fp.hidden : 'missing';
  const n0 = document.querySelectorAll('#cwpe-grid .cwpe-item').length;
  const scene = fp && fp.querySelector('[data-fk="type"][data-fv="scene"]');
  scene && scene.click();
  await wait(600);
  out.filter = { from: n0, to: document.querySelectorAll('#cwpe-grid .cwpe-item').length };
  const all = fp && fp.querySelector('[data-fk="type"][data-fv=""]');
  all && all.click();
  await wait(500);

  // 上传视图
  const up = $('[data-lib="up"]');
  up && up.click();
  await wait(500);
  out.upload = {
    tabOn: up && up.dataset.on,
    card: !!$('#cwpe-grid .cwpe-upcard'),
    empty: !!$('#cwpe-grid .cwpe-upempty'),
    items: document.querySelectorAll('#cwpe-grid .cwpe-item').length,
  };
  const backAll = $('[data-lib="all"]');
  backAll && backAll.click();
  await wait(500);

  // 删除：先取第一张，删除后还原配置
  const saved = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeHidden || [];
  const first = document.querySelector('#cwpe-grid .cwpe-item');
  const fid = first && first.dataset.wid;
  const del = first && first.querySelector('.cwpe-del');
  del && del.click();
  await wait(600);
  out.del = {
    id: fid,
    gone: ![...document.querySelectorAll('#cwpe-grid .cwpe-item')].some((i) => i.dataset.wid === fid),
    hiddenLen: (JSON.parse(localStorage.getItem('cwpe-config-v1')).cwpeHidden || []).length,
  };
  const c2 = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  c2.cwpeHidden = saved;
  localStorage.setItem('cwpe-config-v1', JSON.stringify(c2));
  const rf = $('[data-act="refresh"]');
  rf && rf.click();
  await wait(1600);

  // 回到顶部
  const pane = $('.cwpe-pane[data-pane="wall"]');
  if (pane) { pane.scrollTop = 900; await wait(150); }
  const tt = $('.cwpe-totop');
  out.toTop = tt ? { on: tt.dataset.on, bottomGap: Math.round(innerHeight - tt.getBoundingClientRect().bottom) } : 'missing';
  if (pane) pane.scrollTop = 0;

  out.errs = (window.__ERRS || []).slice(-3);
  out.gen = window.__CWPE_GEN__;
  return JSON.stringify(out);
})();