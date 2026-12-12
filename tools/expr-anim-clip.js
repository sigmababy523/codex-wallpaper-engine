(function () {
  return new Promise(function (res) {
    var el = document.elementFromPoint(20, 18);
    if (el && el.closest) el = el.closest('button') || el;
    if (!el) { res('no toggle'); return; }
    var out = [], t0 = performance.now();
    function snap(tag) {
      var a = document.querySelector('aside.app-shell-left-panel');
      var p = document.getElementById('cwpe-plate');
      out.push({
        t: Math.round(performance.now() - t0),
        aside: a ? Math.round(a.getBoundingClientRect().width) : null,
        clip: p ? p.style.clipPath : null
      });
    }
    snap('before');
    if (el.click) el.click(); else el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    [40, 80, 120, 180, 260, 420, 700].forEach(function (ms) {
      setTimeout(function () { snap(ms); if (ms === 700) res(JSON.stringify(out)); }, ms);
    });
  });
})()