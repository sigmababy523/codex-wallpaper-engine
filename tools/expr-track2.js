(function () {
  return new Promise(function (res) {
    var el = document.elementFromPoint(20, 18);
    if (el && el.closest) el = el.closest('button') || el;
    if (!el) { res('no toggle'); return; }
    var out = [], t0 = performance.now();
    function snap() {
      var a = document.querySelector('aside.app-shell-left-panel');
      var p = document.getElementById('cwpe-plate');
      var b = document.getElementById('cwpe-plate-band');
      out.push({
        t: Math.round(performance.now() - t0),
        aside: a ? Math.round(a.getBoundingClientRect().width) : null,
        plateW: p ? (p.style.getPropertyValue('width') || null) : null,
        plateClip: p ? (p.style.clipPath || null) : null,
        band: b ? b.style.display || 'shown' : null,
        bandH: b ? b.style.height || null : null
      });
    }
    snap();
    el.click();
    var i = 0;
    var iv = setInterval(function () {
      snap();
      if (++i >= 9) { clearInterval(iv); res(JSON.stringify(out)); }
    }, 55);
  });
})()