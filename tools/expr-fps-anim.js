(function () {
  return new Promise(function (res) {
    var el = document.elementFromPoint(20, 18);
    if (el && el.closest) el = el.closest('button') || el;
    if (!el) { res('no toggle'); return; }
    var n = 0, last = 0, ints = [], t0 = performance.now();
    function f(t) {
      if (last) ints.push(t - last);
      last = t; n++;
      if (t - t0 < 1400) { requestAnimationFrame(f); return; }
      ints.sort(function (a, b) { return a - b; });
      var sum = ints.reduce(function (a, b) { return a + b; }, 0);
      res(JSON.stringify({
        frames: n,
        avg: +(sum / ints.length).toFixed(2),
        p50: +ints[Math.floor(ints.length * 0.5)].toFixed(2),
        p95: +ints[Math.floor(ints.length * 0.95)].toFixed(2),
        max: +ints[ints.length - 1].toFixed(2),
        slow: ints.filter(function (v) { return v > 33; }).length,
        long: ints.filter(function (v) { return v > 16; }).length
      }));
    }
    requestAnimationFrame(f);
    if (el.click) el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
})()