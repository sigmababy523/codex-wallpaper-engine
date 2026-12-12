(function () {
  var a = document.querySelector('aside.app-shell-left-panel');
  var out = { aside: null, chain: [] };
  function b(el) { var r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.width)]; }
  if (a) { out.aside = b(a); }
  var el = a;
  for (var i = 0; el && i < 8; i++) {
    el = el.parentElement;
    if (!el) break;
    out.chain.push([String(el.tagName) + '.' + String(el.className || '').split(' ').slice(0, 2).join('.'), b(el), getComputedStyle(el).overflow]);
  }
  var nav = document.querySelector('nav');
  out.nav = nav ? b(nav) : null;
  out.root = document.documentElement.getBoundingClientRect().width;
  return JSON.stringify(out);
})()