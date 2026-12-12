(function () {
  var f = window.__FR__ || { gaps: [] };
  f.on = false;
  var g = f.gaps.filter(function (v) { return v > 0 && v < 2000; });
  if (!g.length) return JSON.stringify({ frames: 0 });
  var sorted = g.slice().sort(function (a, b) { return a - b; });
  var sum = g.reduce(function (a, b) { return a + b; }, 0);
  function q(p) { return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]; }
  return JSON.stringify({
    frames: g.length,
    avg: +(sum / g.length).toFixed(1),
    p50: q(0.5), p90: q(0.9), p99: q(0.99), max: sorted[sorted.length - 1],
    slow: g.filter(function (v) { return v > 33; }).length
  });
})()