(function () {
  const els = document.querySelectorAll('[class*="ComposerLayoutBody"]');
  const out = [].map.call(els, function (e) {
    const cs = getComputedStyle(e);
    return {
      cls: String(e.className).slice(0, 50),
      inlineBg: e.style.getPropertyValue('background'),
      inlinePrio: e.style.getPropertyPriority('background'),
      bdf: e.style.getPropertyValue('backdrop-filter'),
      compBg: cs.backgroundColor,
      compBdf: cs.backdropFilter,
      touched: e.__cwpeGlassBg || '',
    };
  });
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  return JSON.stringify({ n: els.length, out: out, composerOn: cfg.cwpeGlassComposer, glass: cfg.glass, alpha: cfg.cwpeComposerAlpha, blur: cfg.cwpeComposerBlur, color: cfg.cwpeGlassColor });
})();