// 壁纸播放状态体检：当前壁纸类型、video 元素是否在播、host 的 fps 设置、有没有转码副本。
(async () => {
  const layer = document.getElementById('cwpe-layer');
  const media = layer ? [...layer.querySelectorAll('video, img, iframe')].map((el) => ({
    tag: el.tagName,
    src: String(el.currentSrc || el.src || '').slice(-60),
    paused: el.tagName === 'VIDEO' ? el.paused : null,
    ended: el.tagName === 'VIDEO' ? el.ended : null,
    loop: el.tagName === 'VIDEO' ? el.loop : null,
    autoplay: el.tagName === 'VIDEO' ? el.autoplay : null,
    t: el.tagName === 'VIDEO' ? +el.currentTime.toFixed(2) : null,
  })) : null;

  let settings = null;
  try {
    const r = await fetch('http://127.0.0.1:9327/wallpaper-engine/settings', { cache: 'no-store' });
    const j = await r.json();
    settings = j && j.settings ? {
      id: j.settings.id, fpsCap: j.settings.fpsCap, sceneLiveFps: j.settings.sceneLiveFps,
      rotationEnabled: j.settings.rotationEnabled, playbackRate: j.settings.playbackRate,
      transcodeState: j.settings.transcodeState,
    } : j;
  } catch (err) { settings = 'ERR ' + err.message; }

  let inventory = null;
  try {
    const r = await fetch('http://127.0.0.1:9327/wallpaper-engine/inventory', { cache: 'no-store' });
    const j = await r.json();
    const cur = (j.wallpapers || []).find((w) => w.id === (settings && settings.id));
    inventory = cur ? { id: cur.id, type: cur.type, title: cur.title, media: String(cur.media || '').slice(-50), hasScene: !!cur.sceneLiveSrc } : 'none';
  } catch (err) { inventory = 'ERR ' + err.message; }

  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  return JSON.stringify({
    cfgFps: cfg.cwpeWallpaperFps,
    layerChildren: layer ? layer.children.length : 0,
    media,
    settings,
    current: inventory,
    chips: [...document.querySelectorAll('#cwpe-fps [data-fps]')].map((b) => b.dataset.fps + ':' + b.dataset.on),
    playing: (() => { try { return window.__CWPE_PLAYING__; } catch { return 'n/a'; } })(),
  }, null, 1);
})()