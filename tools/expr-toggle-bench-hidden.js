(function () {
  var p = document.getElementById('cwpe-plate');
  if (p) p.style.display = 'none';
  var lt = [];
  var obs = new PerformanceObserver(function (l) { for (var e of l.getEntries()) lt.push(Math.round(e.duration)); });
  obs.observe({ entryTypes: ['longtask'] });
  return new Promise(function (res) {
    var btn = document.querySelector('button[aria-label*="侧边栏"]') || document.querySelector('button[aria-label*="sidebar" i]');
    function clickIt() {
      var b = Array.from(document.querySelectorAll('button')).find(function (x) { return /侧边栏|sidebar/i.test(x.getAttribute('aria-label') || ''); });
      if (b) b.click();
    }
    var t0 = performance.now();
    clickIt();
    setTimeout(function () {
      clickIt();
      setTimeout(function () {
        obs.disconnect();
        if (p) p.style.display = '';
        res(JSON.stringify({ plate: 'hidden', lt: lt, total: lt.reduce(function (a, b) { return a + b; }, 0), span: Math.round(performance.now() - t0) }));
      }, 900);
    }, 900);
  });
})()