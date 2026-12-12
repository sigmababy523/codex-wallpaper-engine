(function () {
  function info(el) {
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return [el.tagName, el.className && String(el.className).slice(0, 40), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), el.children.length];
  }
  var btn = document.querySelector('button[aria-label="搜索"]') || document.querySelector('button[aria-label="Search"]');
  var out = { btn: info(btn), chain: [] };
  var p = btn;
  for (var i = 0; i < 4 && p; i++) {
    p = p.parentElement;
    if (!p) break;
    var kids = [];
    for (var k = 0; k < p.children.length; k++) kids.push(info(p.children[k]));
    out.chain.push({ node: info(p), kids: kids.slice(0, 8) });
  }
  var nav = document.querySelector('nav');
  out.nav = info(nav);
  var entry = document.querySelector('[data-cwpe-entry]');
  out.entry = info(entry);
  out.entryParentKids = entry && entry.parentElement ? [].map.call(entry.parentElement.children, info) : null;
  return JSON.stringify(out);
})()