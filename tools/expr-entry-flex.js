(() => {
  const out = {};
  const e = document.querySelector('[data-cwpe-entry]');
  const s = document.querySelector('button[aria-label="Search"]');
  const pick = (el) => { if (!el) return null; const cs = getComputedStyle(el); return { display: cs.display, justify: cs.justifyContent, align: cs.alignItems, pad: cs.padding, gap: cs.gap, grid: cs.gridTemplateColumns, w: el.getBoundingClientRect().width }; };
  out.entryBtn = pick(e);
  out.searchBtn = pick(s);
  out.entryKids = e ? [...e.children].map((k) => k.tagName + '|' + (k.getAttribute('style') || '').slice(0, 80) + '|' + (k.className || '')) : null;
  out.searchKids = s ? [...s.children].map((k) => k.tagName + '|' + (k.getAttribute('style') || '').slice(0, 80) + '|' + (k.className || '')) : null;
  out.searchHtml = s ? s.outerHTML.slice(0, 700) : null;
  const at = (x, y) => { const el = document.elementFromPoint(x, y); return el ? el.tagName + '#' + (el.id || '') + '.' + (el.className || '').toString().slice(0, 50) : null; };
  out.atToggle = at(20, 18);
  return JSON.stringify(out, null, 1);
})()