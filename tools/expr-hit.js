(function () {
  function box(el) { if (!el) return null; var r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }
  var e = document.querySelector('[data-cwpe-entry]');
  var hits = [[20, 18], [272, 60], [270, 59], [268, 58]].map(function (p) {
    var n = document.elementFromPoint(p[0], p[1]);
    return { at: p, tag: n ? n.tagName : null, cls: n && n.className ? String(n.className).slice(0, 30) : null, aria: n ? (n.getAttribute && n.getAttribute('aria-label')) : null };
  });
  var top = [].slice.call(document.querySelectorAll('button')).filter(function (b) { var r = b.getBoundingClientRect(); return r.width > 0 && r.top < 40; }).map(function (b) { return [box(b), b.getAttribute('aria-label') || b.title || '?']; });
  return JSON.stringify({ entry: box(e), hits: hits, top: top.slice(0, 6), panelTop: box(document.querySelector('.cwpe-panel')) });
})()