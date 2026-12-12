(function () {
  var all = Array.from(document.querySelectorAll('button[aria-label]'));
  var btn = all.find(function (b) { return /侧边栏|sidebar/i.test(b.getAttribute('aria-label')); });
  if (!btn) return JSON.stringify({ err: 'no toggle', labels: all.map(function (b) { return b.getAttribute('aria-label'); }).slice(0, 30) });
  var label = btn.getAttribute('aria-label');
  btn.click();
  var n = 0;
  var t0 = performance.now();
  (function tick() {
    var anims = document.getAnimations();
    n = Math.max(n, anims.length);
    anims.forEach(function (a) { try { a.playbackRate = 0.04; } catch (e) {} });
    if (performance.now() - t0 < 500) requestAnimationFrame(tick);
  })();
  return JSON.stringify({ ok: true, label: label, n: n });
})()