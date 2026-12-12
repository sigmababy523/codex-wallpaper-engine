(() => {
  const p = document.getElementById('cwpe-plate');
  const m = document.querySelector('[data-local-conversation-final-assistant="true"]');
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  return JSON.stringify({
    errs: (window.__ERRS || []).slice(-6),
    native: window.__CWPE_NATIVE__,
    stateNative: typeof window.__CWPE_DEBUG_PANEL__ === 'function' ? window.__CWPE_DEBUG_PANEL__().native : 'na',
    plate: p ? getComputedStyle(p).display : 'none',
    msgBdf: m ? getComputedStyle(m).backdropFilter : 'no-msg',
    cfg: { wall: cfg.cwpeWallpaper, glass: cfg.glass, panels: cfg.cwpeGlassPanels, msgs: cfg.cwpeGlassMsgs, side: cfg.cwpeGlassSidebar, title: cfg.cwpeGlassTitlebar, comp: cfg.cwpeGlassComposer },
    html: document.documentElement.className,
  });
})();