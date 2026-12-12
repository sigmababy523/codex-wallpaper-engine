(function () {
  function box(el) { if (!el) return null; var r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }
  var e = document.querySelector('.cwpe-entry');
  var side = document.querySelector('aside.app-shell-left-panel');
  var plateL = document.getElementById('cwpe-plate-l');
  var corner = document.getElementById('cwpe-plate-c');
  var hit = document.elementFromPoint(26, 897);
  return JSON.stringify({
    entry: box(e),
    entrySvg: e ? box(e.querySelector('svg')) : null,
    aside: box(side),
    plateL: box(plateL),
    corner: corner ? { display: getComputedStyle(corner).display, rect: box(corner) } : null,
    hitAtEntry: hit ? [hit.tagName, String(hit.className || '').slice(0, 20)] : null,
    panel: document.querySelector('.cwpe-panel') ? !document.querySelector('.cwpe-panel').hidden : null
  });
})()