(() => {
  const out = { gen: window.__CWPE_GEN__ };
  const nat = document.querySelector('[data-mode="native"]');
  const gl = document.querySelector('[data-mode="glass"]');
  nat && nat.click();
  out.native = {
    flag: !!window.__CWPE_NATIVE__,
    layer: !!document.getElementById('cwpe-layer'),
    plate: (() => { const p = document.getElementById('cwpe-plate'); return p ? getComputedStyle(p).display : 'none'; })(),
  };
  gl && gl.click();
  out.glass = {
    flag: !!window.__CWPE_NATIVE__,
    layer: !!document.getElementById('cwpe-layer'),
    plate: (() => { const p = document.getElementById('cwpe-plate'); return p ? getComputedStyle(p).display : 'none'; })(),
  };
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  cfg.cwpeHidden = [];
  localStorage.setItem('cwpe-config-v1', JSON.stringify(cfg));
  out.cleanedHidden = true;
  return JSON.stringify(out);
})();