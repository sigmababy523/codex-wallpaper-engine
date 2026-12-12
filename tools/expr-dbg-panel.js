(function () {
  var p = document.querySelector('.cwpe-panel');
  if (!p) return 'no panel';
  window.__cwpeDbg = [];
  var mo = new MutationObserver(function (ms) {
    ms.forEach(function (m) {
      if (m.attributeName === 'hidden' || m.attributeName === 'style' || m.attributeName === 'class') {
        window.__cwpeDbg.push([Math.round(performance.now()), m.attributeName, p.hasAttribute('hidden'), document.querySelectorAll('[data-cwpe-entry]').length]);
      }
    });
  });
  mo.observe(p, { attributes: true });
  var e = document.querySelector('[data-cwpe-entry]');
  var chain = [];
  var n = e;
  while (n && chain.length < 6) { chain.push(n.tagName + '.' + String(n.className || '').split(' ').slice(0, 2).join('.')); n = n.parentElement; }
  return JSON.stringify({ chain: chain, entries: document.querySelectorAll('[data-cwpe-entry]').length, panelHidden: p.hasAttribute('hidden') });
})()