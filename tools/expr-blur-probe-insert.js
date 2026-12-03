(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no composer';
  const r = body.getBoundingClientRect();
  const region = body.closest('[class*="ComposerRegion"]') || body.parentElement.parentElement;
  const probe = document.createElement('div');
  probe.id = 'cwpe-blur-probe';
  probe.style.cssText = 'position:fixed;left:' + r.x + 'px;top:' + (r.y - 2) + 'px;width:' + r.width + 'px;height:' + (r.height + 4) + 'px;'
    + 'z-index:0;color:#fff;font:600 22px/28px system-ui;letter-spacing:0;pointer-events:none;padding:6px 10px;box-sizing:border-box';
  probe.textContent = 'BLUR TEST 12345 — 模糊测试：这段文字如果看得清就是没糊上，糊开就是生效了。';
  (region.parentElement || document.body).insertBefore(probe, region);
  return JSON.stringify({ inserted: true, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
})()
