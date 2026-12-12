(() => {
  const entries = [...document.querySelectorAll('[data-cwpe-entry]')].map((n) => ({
    cls: n.className, inBody: n.isConnected, rect: (() => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; })(),
    hasOnclick: typeof n.onclick === 'function', parent: n.parentElement && n.parentElement.className,
  }));
  const panels = [...document.querySelectorAll('.cwpe-panel')].map((p) => ({ hidden: p.hidden, connected: p.isConnected, tabs: p.querySelectorAll('[data-tab]').length }));
  const styles = [...document.querySelectorAll('style')].filter((s) => s.id && s.id.indexOf('cwpe') === 0).map((s) => s.id + ':' + s.textContent.length);
  return JSON.stringify({ active: window.__CWPE_ACTIVE__, entries, panels, styles, booted: window.__CWPE_BOOTED__, gen: window.__CWPE_GEN });
})();