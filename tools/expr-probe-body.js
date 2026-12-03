(() => {
  document.getElementById('cwpe-blur-probe')?.remove();
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no composer';
  const r = body.getBoundingClientRect();
  const probe = document.createElement('div');
  probe.id = 'cwpe-blur-probe';
  probe.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 2) + 'px;width:' + r.width + 'px;height:' + (r.height + 4) + 'px;'
    + 'z-index:1;color:#fff;font:600 22px/28px system-ui;pointer-events:none;padding:6px 10px;box-sizing:border-box';
  probe.textContent = 'BODY-LEVEL PROBE 12345 模糊测试 —— 看得清就是没糊。';
  document.body.appendChild(probe);
  return JSON.stringify({ insertedAtBody: true, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
})()
