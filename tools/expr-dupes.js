(function () {
  var ps = [].map.call(document.querySelectorAll('.cwpe-panel'), function (p) {
    var r = p.getBoundingClientRect();
    return { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], parent: p.parentElement ? String(p.parentElement.tagName) + '.' + String(p.parentElement.className).slice(0, 24) : null, kid: p.children.length, hidden: p.hasAttribute('hidden'), first: (p.firstElementChild ? p.firstElementChild.className : '') };
  });
  return JSON.stringify({ gen: window.__CWPE_GEN__, active: window.__CWPE_ACTIVE__, booted: window.__CWPE_BOOTED__, panels: ps, fab: document.querySelectorAll('.cwpe-fab').length, tip: document.querySelectorAll('#cwpe-tip').length });
})()