(async () => {
  const pick = (v) => document.querySelector('#cwpe-fps [data-fps="' + v + '"]').click();
  pick('max');
  await new Promise((r) => setTimeout(r, 1500));
  const vA = document.querySelector('#cwpe-layer video');
  const a = { paused: vA && vA.paused, t: vA && +vA.currentTime.toFixed(2) };
  await new Promise((r) => setTimeout(r, 800));
  const a2 = { t: (document.querySelector('#cwpe-layer video') || {}).currentTime };

  pick('pause');
  await new Promise((r) => setTimeout(r, 300));
  const vB = document.querySelector('#cwpe-layer video');
  const b1 = { paused: vB && vB.paused, t: vB && +vB.currentTime.toFixed(2) };
  await new Promise((r) => setTimeout(r, 1200));
  const b2 = { t: (document.querySelector('#cwpe-layer video') || {}).currentTime };

  pick('max');
  await new Promise((r) => setTimeout(r, 600));
  const vC = document.querySelector('#cwpe-layer video');
  const c = { paused: vC && vC.paused, t: vC && +vC.currentTime.toFixed(2) };

  return JSON.stringify({
    play: a, playAdvancedTo: a2.t && +a2.t.toFixed(2),
    paused: b1, pausedFrozenAt: b2.t && +b2.t.toFixed(2),
    resumed: c,
    chips: [...document.querySelectorAll('#cwpe-fps [data-fps]')].map((x) => x.dataset.fps + ':' + x.dataset.on),
  });
})()
