(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const snap = (tag) => ({
    tag,
    glass: document.documentElement.classList.contains('cwpe-glass'),
    on: document.documentElement.classList.contains('cwpe-on'),
    panels: document.documentElement.classList.contains('cwpe-glasspanels'),
    layer: !!document.getElementById('cwpe-layer'),
    panel: !!document.querySelector('.cwpe-panel') && !document.querySelector('.cwpe-panel').hidden,
    styleLen: (document.getElementById('cwpe-style') || {}).textContent ? document.getElementById('cwpe-style').textContent.length : 0,
    cfgGlass: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').glass,
    nativeFlag: localStorage.getItem('cwpe-native'),
  });
  const out = [snap('start')];
  let seg = document.querySelector('#cwpe-mode-seg [data-mode="native"]');
  seg && seg.click(); await wait(900);
  out.push(snap('after-native'));
  seg = document.querySelector('#cwpe-mode-seg [data-mode="liquid"]');
  out.push({ liquidBtn: !!seg });
  seg && seg.click(); await wait(1500);
  out.push(snap('after-liquid'));
  out.push({ errs: (window.__ERRS || []).slice(-3) });
  return JSON.stringify(out);
})();