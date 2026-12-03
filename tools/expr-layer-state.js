(async () => {
  const layer = document.getElementById('cwpe-layer');
  const settings = await (await fetch('http://127.0.0.1:9327/wallpaper-engine/settings')).json();
  return JSON.stringify({
    layerExists: !!layer,
    children: layer ? [...layer.children].map((c) => c.tagName + ':' + String(c.className).slice(0, 20)) : null,
    settingsId: settings.settings && settings.settings.id,
    playing: (function(){ try { return document.querySelector('#cwpe-play') ? document.querySelector('#cwpe-play').textContent : null; } catch(e){ return 'n/a'; } })(),
    cfgWallpaper: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaper,
    inv: (function(){ try { return (window.__CWPE_LAST_INV__ || null); } catch(e){ return null; } })(),
  });
})()
