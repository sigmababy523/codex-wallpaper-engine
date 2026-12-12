(function () {
  const read = () => {
    const c = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
    const cs = (sel, prop) => { const el = document.querySelector(sel); return el ? getComputedStyle(el)[prop] : null; };
    return {
      glass: c.glass, panels: c.cwpeGlassPanels, msgs: c.cwpeGlassMsgs, composer: c.cwpeGlassComposer,
      side: c.cwpeGlassSidebar, title: c.cwpeGlassTitlebar, wall: c.cwpeWallpaper, radius: c.cwpeRadius,
      plate: !!document.getElementById('cwpe-plate'),
      asideBg: cs('aside.app-shell-left-panel', 'backgroundColor'),
      msgBg: cs('[data-local-conversation-final-assistant="true"]', 'backgroundColor'),
      msgBdf: cs('[data-local-conversation-final-assistant="true"]', 'backdropFilter'),
      composerBg: cs('[class*="ComposerLayoutBody"]', 'backgroundColor'),
      panelBg: cs('.cwpe-panel', 'backgroundColor'),
      htmlCls: document.documentElement.className,
    };
  };
  const click = (sel) => { const el = document.querySelector(sel); if (!el) return 'no:' + sel; el.click(); return 'ok'; };
  const out = { before: read() };
  const steps = [];
  const q = (sel) => document.querySelector(sel);
  // 展开三个组
  for (const d of document.querySelectorAll('.cwpe-lookbox .cwpe-group')) d.open = true;
  // 对话 → 消息玻璃
  const msgRow = [...document.querySelectorAll('.cwpe-lookbox .cwpe-opt')].find((r) => r.textContent.includes('消息玻璃'));
  const msgSw = msgRow && msgRow.querySelector('input[data-key]');
  steps.push(['msgOff', msgSw && msgSw.dataset.key]); if (msgSw) msgSw.click();
  steps.push(['afterMsgOff', read()]);
  if (msgSw) msgSw.click();
  const compRow = [...document.querySelectorAll('.cwpe-lookbox .cwpe-opt')].find((r) => r.textContent.includes('输入框'));
  const compSw = compRow && compRow.querySelector('input[data-key]');
  steps.push(['compKey', compSw && compSw.dataset.key]); if (compSw) compSw.click();
  steps.push(['afterCompOff', read()]);
  if (compSw) compSw.click();
  const sideRow = [...document.querySelectorAll('.cwpe-lookbox .cwpe-opt')].find((r) => r.textContent.includes('侧边栏'));
  const sideSw = sideRow && sideRow.querySelector('input[data-key]');
  steps.push(['sideKey', sideSw && sideSw.dataset.key]); if (sideSw) sideSw.click();
  steps.push(['afterSideOff', read()]);
  if (sideSw) sideSw.click();
  const titleRow = [...document.querySelectorAll('.cwpe-lookbox .cwpe-opt')].find((r) => r.textContent.includes('标题栏'));
  const titleSw = titleRow && titleRow.querySelector('input[data-key]');
  steps.push(['titleKey', titleSw && titleSw.dataset.key]); if (titleSw) titleSw.click();
  steps.push(['afterTitleOff', read()]);
  if (titleSw) titleSw.click();
  const panelRow = [...document.querySelectorAll('.cwpe-lookbox .cwpe-opt')].find((r) => r.textContent.includes('本面板'));
  const panelSw = panelRow && panelRow.querySelector('input[data-key]');
  steps.push(['panelKey', panelSw && panelSw.dataset.key]); if (panelSw) panelSw.click();
  steps.push(['afterPanelOff', read()]);
  if (panelSw) panelSw.click();
  out.steps = steps;
  out.afterAll = read();
  out.errs = window.__ERRS || null;
  return JSON.stringify(out);
})();