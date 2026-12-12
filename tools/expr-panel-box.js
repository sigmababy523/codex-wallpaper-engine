(function () {
  var p = document.querySelector('.cwpe-panel');
  if (!p) return JSON.stringify({ panel: null });
  var r = p.getBoundingClientRect();
  var cs = getComputedStyle(p);
  return JSON.stringify({
    rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
    hidden: p.hidden, display: cs.display, opacity: cs.opacity, visibility: cs.visibility,
    zIndex: cs.zIndex, transform: cs.transform, background: cs.backgroundColor,
    parent: p.parentElement ? p.parentElement.tagName : null,
    panes: p.querySelectorAll('.cwpe-pane').length,
    items: p.querySelectorAll('.cwpe-item').length,
    layerZ: (function () { var l = document.getElementById('cwpe-layer'); return l ? getComputedStyle(l).zIndex : null; })()
  });
})()