(() => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  window.__CWPE_PROBE_SAVED__ = { a: c.cwpeComposerAlpha, b: c.cwpeComposerBlur };
  c.cwpeComposerAlpha = 8; c.cwpeComposerBlur = 30;
  localStorage.setItem(KEY, JSON.stringify(c));
  window.__CWPE_APPLY_CONFIG__();
  return JSON.stringify({ probe: 'alpha 8, blur 30' });
})()
