(function () {
  function at(x, y) {
    var n = document.elementFromPoint(x, y);
    if (!n) return null;
    var r = n.getBoundingClientRect();
    return { tag: n.tagName, cls: String(n.className || '').slice(0, 40), label: (n.getAttribute && (n.getAttribute('aria-label') || n.getAttribute('title'))) || '', rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], closestBtn: n.closest('button') ? String(n.closest('button').getAttribute('aria-label') || n.closest('button').className).slice(0, 30) : null };
  }
  var pts = [[12, 951], [26, 940], [26, 920], [26, 900], [40, 940], [70, 940], [12, 860]];
  var composer = document.querySelector('[class*="ComposerLayoutBody"]');
  var cs = composer ? getComputedStyle(composer) : null;
  return JSON.stringify({
    pts: pts.map(function (p) { return { p: p, hit: at(p[0], p[1]) }; }),
    composer: composer ? { cls: String(composer.className).slice(0, 60), bg: cs.backgroundColor, blur: cs.backdropFilter, shadow: cs.boxShadow.slice(0, 50) } : null,
    cfg: (function () { try { return JSON.parse(localStorage.getItem('cwpe:cfg') || '{}'); } catch (e) { return String(e); } })(),
    bottomLeftBtns: [].slice.call(document.querySelectorAll('button')).filter(function (b) { var r = b.getBoundingClientRect(); return r.width > 0 && r.left < 90 && r.bottom > 860; }).map(function (b) { var r = b.getBoundingClientRect(); return [(b.getAttribute('aria-label') || b.title || '?').slice(0, 10), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })
  });
})()