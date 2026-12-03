// 面板调档验证：右栏默认 0%（完全透明）、摘要卡按浮层档、深色分隔线变浅。
(async () => {
  const CFG = 'cwpe-config-v1';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const read = (el) => {
    const cs = getComputedStyle(el);
    return {
      bg: cs.backgroundColor,
      blur: (cs.backdropFilter || 'none').slice(0, 22),
      borderTop: cs.borderTopWidth + ' ' + cs.borderTopColor,
      mark: el.dataset.cwpeGlassPanel || null,
    };
  };

  // 假「右栏容器 + 内部实色面板」
  const rightWrap = document.createElement('div');
  rightWrap.className = 'app-shell-panel-background pointer-events-auto';
  rightWrap.style.cssText = 'position:fixed;left:600px;top:20px;width:340px;height:600px;z-index:99998';
  const rightInner = document.createElement('div');
  rightInner.className = 'bg-surface h-full w-full';
  rightInner.style.cssText = 'background-color:rgb(24,24,24)';
  rightWrap.appendChild(rightInner);
  document.body.appendChild(rightWrap);

  // 假「摘要卡」：带一条深色分隔线的行
  const card = document.createElement('div');
  card.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  card.style.cssText = 'position:fixed;left:20px;top:20px;width:400px;height:300px;background-color:rgb(57,57,57);border:1px solid rgb(30,30,30);z-index:99999';
  const row = document.createElement('div');
  row.style.cssText = 'height:60px;border-bottom:1px solid rgb(18,18,18)';
  card.appendChild(row);
  document.body.appendChild(card);

  await sleep(400);
  const a = { right: read(rightInner), card: read(card), row: read(row) };

  // 把浮层档拉到 30%，看是否重刷
  const c0 = JSON.parse(localStorage.getItem(CFG) || '{}');
  c0.cwpePanelAlpha = 30;
  localStorage.setItem(CFG, JSON.stringify(c0));
  window.__CWPE_APPLY_CONFIG__();
  await sleep(500);
  const b = { card: read(card), row: read(row) };

  // 复原
  localStorage.setItem(CFG, JSON.stringify(Object.assign({}, c0, { cwpePanelAlpha: 62 })));
  window.__CWPE_APPLY_CONFIG__();
  await sleep(300);

  rightWrap.remove();
  card.remove();
  return JSON.stringify({ default: a, afterPanelAlpha30: b });
})()