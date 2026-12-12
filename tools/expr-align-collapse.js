(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  const e = document.querySelector('[data-cwpe-entry]');
  const s = document.querySelector('button[aria-label="Search"]');
  const es = e && e.querySelector('svg');
  const ss = s && s.querySelector('svg');
  const pb = (el) => {
    if (!el) return null;
    const p = getComputedStyle(el, '::before');
    return { w: p.width, h: p.height, inset: p.inset, top: p.top, left: p.left, right: p.right, bottom: p.bottom, bg: p.backgroundColor, radius: p.borderRadius, pos: p.position, content: p.content, display: p.display };
  };
  const collapse = [...document.querySelectorAll('button,[role="button"]')]
    .map((b) => ({ b, label: (b.getAttribute('aria-label') || '') + '|' + (b.getAttribute('title') || '') + '|' + (b.textContent || '').trim().slice(0, 12) }))
    .filter((x) => /收起|折叠|collapse|sidebar|侧栏/i.test(x.label))
    .map((x) => ({ label: x.label, rect: r(x.b), cls: (x.b.className || '').toString().slice(0, 80), visible: x.b.offsetParent !== null }));
  return JSON.stringify({
    entry: r(e),
    entryHtml: e ? e.outerHTML.slice(0, 400) : null,
    entryKids: e ? [...e.children].map((k) => k.tagName + '.' + (k.className || '').toString().slice(0, 40)) : null,
    entrySvg: r(es),
    entryBefore: pb(e),
    search: r(s),
    searchSvg: r(ss),
    searchBefore: pb(s),
    collapse,
  }, null, 1);
})()