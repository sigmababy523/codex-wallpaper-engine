(async () => {
  document.getElementById('cwpe-blur-probe')?.remove();
  document.getElementById('cwpe-synth-glass')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (body) body.style.removeProperty('background-color');

  // 点 60 档，看 host 是否收到 fpsCap
  const chip = document.querySelector('#cwpe-fps [data-fps="60"]');
  if (!chip) return JSON.stringify({ err: 'no chip' });
  chip.click();
  await new Promise((r) => setTimeout(r, 1200));
  const s1 = await (await fetch('http://127.0.0.1:9327/wallpaper-engine/settings')).json();
  const cfg1 = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaperFps;

  // 回到显示器档
  document.querySelector('#cwpe-fps [data-fps="max"]').click();
  await new Promise((r) => setTimeout(r, 1200));
  const s2 = await (await fetch('http://127.0.0.1:9327/wallpaper-engine/settings')).json();
  const cfg2 = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeWallpaperFps;

  return JSON.stringify({
    after60: { hostFpsCap: s1.settings && s1.settings.fpsCap, hostSceneFps: s1.settings && s1.settings.sceneLiveFps, cfg: cfg1 },
    afterMax: { hostFpsCap: s2.settings && s2.settings.fpsCap, hostSceneFps: s2.settings && s2.settings.sceneLiveFps, cfg: cfg2 },
    chips: [...document.querySelectorAll('#cwpe-fps [data-fps]')].map((b) => b.dataset.fps + ':' + b.dataset.on),
  });
})()
