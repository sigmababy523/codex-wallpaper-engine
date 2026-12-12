(function () {
  var panels = document.querySelectorAll('.cwpe-panel');
  var scripts = [];
  [].forEach.call(document.scripts, function (s) {
    var t = s.textContent || '';
    if (t.indexOf('cwpe') >= 0) scripts.push({ len: t.length, strict: t.indexOf('navigation-header') >= 0, bodyFallback: /navigation-header"\]\)\s*\|\|\s*document\.body/.test(t), finder: t.indexOf('findSearchLikeButton') >= 0 });
  });
  var entries = [].map.call(document.querySelectorAll('[data-cwpe-entry]'), function (e) {
    var r = e.getBoundingClientRect();
    return { rect: [Math.round(r.left), Math.round(r.top)], parent: e.parentElement ? String(e.parentElement.className).slice(0, 30) : null };
  });
  return JSON.stringify({ panels: panels.length, hidden: [].map.call(panels, function (p) { return p.hasAttribute('hidden'); }), scripts: scripts, entries: entries });
})()