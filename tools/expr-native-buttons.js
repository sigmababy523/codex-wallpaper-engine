(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight; };
  const cls = (el) => String(el.className || '').slice(0, 120);
  const btns = [...document.querySelectorAll('button,[role="button"]')].filter(vis);
  const top = btns.filter((b) => b.getBoundingClientRect().top < 60).map((b) => {
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), label: (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').slice(0, 24), cls: cls(b) };
  });
  const composer = btns.filter((b) => b.getBoundingClientRect().top > 820).map((b) => {
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), label: (b.getAttribute('aria-label') || b.innerText || '').replace(/\s+/g, ' ').slice(0, 20), cls: cls(b) };
  });
  const header = document.querySelector('header');
  return JSON.stringify({ top, composer, headerRect: header ? header.getBoundingClientRect().toJSON() : null });
})()