(() => {
  const s = document.querySelector('button[aria-label="Search"]');
  const e = document.querySelector('[data-cwpe-entry]');
  const fab = document.querySelector('.cwpe-fab');
  return JSON.stringify({
    booted: !!window.__CWPE_BOOTED__,
    err: window.__CWPE_INJECT_ERROR__ || '',
    ready: document.readyState,
    nativeFlag: !!window.__CWPE_NATIVE__,
    search: s ? s.getBoundingClientRect().toJSON() : null,
    entry: e ? { rect: e.getBoundingClientRect().toJSON(), radius: getComputedStyle(e).borderRadius, cls: e.className.slice(0, 50), svg: !!e.querySelector('svg') } : null,
    fabDisplay: fab ? getComputedStyle(fab).display : 'missing',
    panel: !!document.querySelector('.cwpe-panel'),
  });
})()