(function () {
  var scopes = [].map.call(document.querySelectorAll('[class*="navigation-header"]'), function (s) {
    var r = s.getBoundingClientRect();
    var bs = [].map.call(s.querySelectorAll('button'), function (b) {
      var q = b.getBoundingClientRect();
      return { label: (b.getAttribute('aria-label') || '').slice(0, 8), rect: [Math.round(q.left), Math.round(q.top), Math.round(q.width), Math.round(q.height)], inPanel: !!b.closest('.cwpe-panel'), ours: b.hasAttribute('data-cwpe-entry') };
    });
    return { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], cls: String(s.className).slice(0, 50), btns: bs.slice(0, 6) };
  });
  var e = document.querySelector('[data-cwpe-entry]');
  var chain = [];
  var n = e;
  while (n && chain.length < 7) { var r = n.getBoundingClientRect(); chain.push(String(n.tagName) + '.' + String(n.className || '').split(' ').slice(0, 2).join('.') + ' [' + [Math.round(r.left), Math.round(r.top)].join(',') + ']'); n = n.parentElement; }
  return JSON.stringify({ entry: e ? [Math.round(e.getBoundingClientRect().left), Math.round(e.getBoundingClientRect().top)] : null, inPanel: e ? !!e.closest('.cwpe-panel') : null, chain: chain, scopes: scopes, navs: [].map.call(document.querySelectorAll('nav'), function (v) { var r = v.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width)]; }) });
})()