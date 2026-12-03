(() => {
  document.getElementById('cwpe-blur-probe')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const r = body.getBoundingClientRect();

  const probe = document.createElement('div');
  probe.id = 'cwpe-blur-probe';
  probe.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 40) + 'px;width:' + r.width + 'px;height:80px;'
    + 'z-index:1;color:#fff;font:600 22px/26px system-ui;pointer-events:none';
  probe.textContent = 'PROBE LINE ONE 模糊测试 AAABBB';
  document.body.appendChild(probe);

  const glass = document.createElement('div');
  glass.id = 'cwpe-synth-glass';
  glass.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 40) + 'px;width:' + r.width + 'px;height:80px;'
    + 'z-index:2;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(0,0,0,0.05);pointer-events:none';
  document.body.appendChild(glass);
  return JSON.stringify({ synth: true, rect: [Math.round(r.x), Math.round(r.y)] });
})()
