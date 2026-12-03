// 浮层面板玻璃化的只读体检：颜色来源 + 已处理元素 + 关键面板的计算样式。
(() => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  const pick = (sel, minW) => [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().width > (minW || 200));
  const info = (e) => {
    if (!e) return null;
    const cs = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return {
      cls: String(e.className).slice(0, 60),
      bg: cs.backgroundColor,
      blur: (cs.backdropFilter || 'none').slice(0, 34),
      border: cs.borderTopWidth + ' ' + cs.borderTopColor,
      rect: [Math.round(r.width), Math.round(r.height)],
      mark: e.dataset.cwpeGlassPanel || null,
    };
  };
  return JSON.stringify({
    color: c.cwpeGlassColor,
    alpha: c.glassAlpha,
    blurCfg: c.glassBlur,
    fidelity: c.cwpeGlassFidelity,
    marked: document.querySelectorAll('[data-cwpe-glass-panel]').length,
    card: info(pick('[class*="summary-panel"]')),
    rightPanel: info(pick('[class*="app-shell-panel-background"]')),
    sidebar: info(document.querySelector('aside.app-shell-left-panel'), 0),
  });
})()