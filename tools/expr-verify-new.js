(() => {
  const booted = !!window.__CWPE_BOOTED__;
  const fps = [...document.querySelectorAll('#cwpe-fps [data-fps]')].map((b) => b.dataset.fps + ':' + b.dataset.on);
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const cs = body ? getComputedStyle(body) : null;
  return JSON.stringify({
    booted,
    fps,
    composer: cs ? { bg: cs.backgroundColor, blur: (cs.backdropFilter || 'none').slice(0, 26), shadow: cs.boxShadow.slice(0, 60) } : null,
    layer: !!document.getElementById('cwpe-layer'),
  });
})()
