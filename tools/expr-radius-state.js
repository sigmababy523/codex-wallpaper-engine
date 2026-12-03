(() => {
  const KEY = 'cwpe-config-v1';
  const cfg = JSON.parse(localStorage.getItem(KEY) || '{}');
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const composer = document.querySelector('[class*="ComposerLayoutBody"]');
  const side = document.querySelector('[class*="sidebar"], aside, nav');
  return JSON.stringify({
    classes: html.className,
    radiusCfg: { on: cfg.cwpeRadius, main: cfg.radiusMain, side: cfg.radiusSide, composer: cfg.radiusComposer, panel: cfg.radiusPanel, chat: cfg.radiusChat },
    vars: {
      main: cs.getPropertyValue('--cwpe-r-main'),
      side: cs.getPropertyValue('--cwpe-r-side'),
      composer: cs.getPropertyValue('--cwpe-r-composer'),
      panel: cs.getPropertyValue('--cwpe-r-panel'),
    },
    styleTag: !!document.getElementById('cwpe-style'),
    composerRadius: composer ? getComputedStyle(composer).borderTopLeftRadius : null,
    sideRadius: side ? getComputedStyle(side).borderTopLeftRadius : null,
  }, null, 1);
})()
