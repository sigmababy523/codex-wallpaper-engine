(function () {
  window.__FR__ = { on: true, gaps: [] };
  var last = performance.now();
  function tick(now) {
    if (!window.__FR__.on) return;
    window.__FR__.gaps.push(+(now - last).toFixed(2));
    last = now;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  return 'rec';
})()