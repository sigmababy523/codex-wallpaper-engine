(() => {
  const panels = [...document.querySelectorAll('[class*="summary-panel"]')].map((e) => {
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return {
      w: Math.round(r.width), h: Math.round(r.height),
      bg: cs.backgroundColor,
      mark: e.dataset.cwpeGlassPanel || null,
      subs: e.querySelectorAll('[data-cwpe-glass-sub]').length,
      total: e.querySelectorAll('*').length,
    };
  });
  const dark = [...document.querySelectorAll('[data-cwpe-glass-panel]')].length;
  return JSON.stringify({ panels, marked: dark });
})()
