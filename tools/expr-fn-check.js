(async () => {
  const out = {};
  const panel = document.querySelector('.cwpe-panel');
  const Q = (s) => document.querySelector(s);

  // 1) 回到顶部位置
  Q('#cwpe-pane') && (Q('#cwpe-pane').scrollTop = 800);
  const tt = Q('#cwpe-totop');
  if (tt) {
    const r = tt.getBoundingClientRect();
    out.toTop = { bottomGap: Math.round(innerHeight - r.bottom), rightGap: Math.round(innerWidth - r.right) };
  }

  // 2) 筛选弹层
  const fb = Q('#cwpe-filterbtn');
  fb && fb.click();
  await new Promise((r) => setTimeout(r, 150));
  const fp = Q('#cwpe-fpop');
  out.fpopOpen = fp ? !fp.hidden : 'missing';
  const items = [...document.querySelectorAll('#cwpe-grid .cwpe-item')];
  const before = items.length;
  const scene = fp && fp.querySelector('[data-type="scene"]');
  scene && scene.click();
  await new Promise((r) => setTimeout(r, 400));
  const after = [...document.querySelectorAll('#cwpe-grid .cwpe-item')];
  out.filter = { before, after: after.length, badges: [...new Set(after.map((i) => (i.querySelector('.cwpe-item-badge') || {}).textContent))] };
  const all = fp && fp.querySelector('[data-type=""]');
  all && all.click();
  await new Promise((r) => setTimeout(r, 300));

  // 3) 删除 + 恢复
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  const savedHidden = (cfg.cwpeHidden || []).slice();
  const first = document.querySelector('#cwpe-grid .cwpe-item');
  const firstId = first && first.dataset.id;
  const del = first && first.querySelector('[data-del]');
  del && del.click();
  await new Promise((r) => setTimeout(r, 400));
  const afterDel = [...document.querySelectorAll('#cwpe-grid .cwpe-item')].map((i) => i.dataset.id);
  out.del = { firstId, gone: !afterDel.includes(firstId), hidden: (JSON.parse(localStorage.getItem('cwpe-config-v1')).cwpeHidden || []).length };
  // 还原
  const c2 = JSON.parse(localStorage.getItem('cwpe-config-v1'));
  c2.cwpeHidden = savedHidden;
  localStorage.setItem('cwpe-config-v1', JSON.stringify(c2));
  const rf = Q('[data-act="refresh"]');
  rf && rf.click();
  await new Promise((r) => setTimeout(r, 1500));

  // 4) 模式切换
  const nat = Q('[data-mode="native"]');
  nat && nat.click();
  await new Promise((r) => setTimeout(r, 200));
  out.modeNative = { glass: document.documentElement.classList.contains('cwpe-glass'), layer: !!document.getElementById('cwpe-layer') };
  const liq = Q('[data-mode="liquid"]');
  liq && liq.click();
  await new Promise((r) => setTimeout(r, 600));
  out.modeLiquid = { glass: document.documentElement.classList.contains('cwpe-glass'), layer: !!document.getElementById('cwpe-layer') };

  // 5) 上传入口
  out.upload = { card: !!Q('#cwpe-grid [data-upload]'), input: !!Q('#cwpe-file') };
  out.errs = (window.__ERRS || []).slice(-2);
  out.panelOpen = panel && !panel.hidden;
  return JSON.stringify(out);
})();