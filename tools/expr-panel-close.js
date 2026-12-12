(function () {
  var p = document.querySelector('.cwpe-panel');
  if (!p) return JSON.stringify({ panel: false });
  var b = p.querySelector('[data-act="close"]') || p.querySelector('.cwpe-close') || p.querySelector('.cwpe-head button:last-child');
  if (!b) return JSON.stringify({ panel: true, close: null, head: p.querySelector('.cwpe-head') ? p.querySelector('.cwpe-head').innerHTML.slice(0, 200) : null });
  var r = b.getBoundingClientRect();
  return JSON.stringify({ panel: true, close: [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), Math.round(r.width), Math.round(r.height)], cls: String(b.className).slice(0, 30) });
})()