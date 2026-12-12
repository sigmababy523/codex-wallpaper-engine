(function () {
  var raw = {};
  try { raw = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'); } catch (e) {}
  var onTab = document.querySelector(".cwpe-tab[data-on='1']");
  return JSON.stringify({
    wall: raw.cwpeWallpaper, glass: raw.glass, radius: raw.cwpeRadius,
    layer: !!document.getElementById('cwpe-layer'),
    native: window.__CWPE_NATIVE__, tab: onTab ? onTab.textContent : '',
    panelHidden: (document.querySelector('.cwpe-panel') || {}).hidden,
  });
})()