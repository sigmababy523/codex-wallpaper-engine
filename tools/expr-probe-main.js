(() => {
  document.getElementById('cwpe-blur-probe')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const r = body.getBoundingClientRect();
  const main = document.querySelector('main');
  const probe = document.createElement('div');
  probe.id = 'cwpe-blur-probe';
  probe.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 4) + 'px;width:' + r.width + 'px;height:' + (r.height + 8) + 'px;'
    + 'z-index:0;color:#fff;font:600 22px/26px system-ui;pointer-events:none;padding:4px 10px;box-sizing:border-box';
  probe.textContent = 'IN-MAIN PROBE 模糊测试：看得清=没糊。';
  main.appendChild(probe);
  return JSON.stringify({ inMain: true, mainClip: getComputedStyle(main).clipPath.slice(0, 40) });
})()
