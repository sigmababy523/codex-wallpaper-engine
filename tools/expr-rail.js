(function () {
  var rail = document.querySelector('nav[aria-label="应用导航"]') || document.querySelector('nav');
  var items = [].map.call(document.querySelectorAll('nav button, nav a'), function (b) {
    var r = b.getBoundingClientRect();
    return { label: (b.getAttribute('aria-label') || b.title || '').slice(0, 12), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
  }).filter(function (o) { return o.rect[0] < 60 && o.rect[2] > 0; });
  var prof = document.querySelector('button[aria-label="打开个人资料菜单"]');
  var pr = prof ? prof.getBoundingClientRect() : null;
  var aside = document.querySelector('aside.app-shell-left-panel');
  var ar = aside ? aside.getBoundingClientRect() : null;
  var plates = ['cwpe-plate', 'cwpe-plate-l', 'cwpe-plate-c'].map(function (id) {
    var el = document.getElementById(id); if (!el) return { id: id, missing: true };
    var r = el.getBoundingClientRect();
    return { id: id, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
  });
  var rootStyle = getComputedStyle(document.documentElement);
  return JSON.stringify({
    railItems: items.slice(-8), profile: pr ? [Math.round(pr.left), Math.round(pr.top), Math.round(pr.width), Math.round(pr.height)] : null,
    aside: ar ? [Math.round(ar.left), Math.round(ar.width)] : null,
    sidebarVar: rootStyle.getPropertyValue('--cwpe-side-w'), chromeVar: rootStyle.getPropertyValue('--cwpe-chrome-h'),
    plates: plates,
    rootCls: document.documentElement.className,
    cfg: (function () { try { return JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'); } catch (e) { return String(e); } })()
  });
})()