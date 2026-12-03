(() => {
  document.getElementById('cwpe-blur-probe')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const r = body.getBoundingClientRect();
  const main = document.querySelector('main');

  const probe = document.createElement('div');
  probe.id = 'cwpe-blur-probe';
  probe.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 44) + 'px;width:' + r.width + 'px;height:86px;'
    + 'z-index:0;color:#fff;font:600 22px/26px system-ui;pointer-events:none';
  probe.textContent = 'IN-MAIN SYNTH PROBE AAA BBB';
  main.appendChild(probe);

  const glass = document.createElement('div');
  glass.id = 'cwpe-synth-glass';
  glass.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 44) + 'px;width:' + r.width + 'px;height:86px;'
    + 'z-index:1;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(0,0,0,0.05);pointer-events:none';
  main.appendChild(glass);
  return 'ok';
})()
