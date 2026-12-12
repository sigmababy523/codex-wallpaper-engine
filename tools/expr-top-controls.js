(() => {
  const out = [...document.querySelectorAll('button,[role="button"],[aria-label]')]
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { tag: el.tagName, label: el.getAttribute('aria-label') || '', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    })
    .filter((o) => o.y < 90 && o.w > 0);
  return JSON.stringify({ sidebarWidth: (() => { const s = document.querySelector('[class*="sidebar"]'); return s ? Math.round(s.getBoundingClientRect().width) : null; })(), top: out });
})()