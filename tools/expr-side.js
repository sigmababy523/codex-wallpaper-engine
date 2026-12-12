(function () {
  function b(el) { if (!el) return null; var r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }
  var out = { nav: b(document.querySelector('nav')), leftPanel: b(document.querySelector('[class*="left-panel"]')), asides: [] };
  document.querySelectorAll('aside').forEach(function (a) { out.asides.push([String(a.className).slice(0, 40), b(a)]); });
  var e = document.querySelector('.cwpe-entry');
  out.entry = b(e);
  out.anchorGuess = (function () {
    var nav = document.querySelector('nav'); if (!nav) return null;
    var best = null, bestTop = -1;
    nav.querySelectorAll('button').forEach(function (x) {
      var r = x.getBoundingClientRect();
      if (r.left < 80 && r.bottom > innerHeight - 120 && r.bottom < innerHeight - 4 && r.top > bestTop) { bestTop = r.top; best = [x.getAttribute('aria-label'), b(x)]; }
    });
    return best;
  })();
  return JSON.stringify(out);
})()