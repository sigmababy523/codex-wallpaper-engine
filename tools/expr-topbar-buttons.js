(() => {
  const out = [];
  document.querySelectorAll('button,[role="button"]').forEach((b) => {
    const r = b.getBoundingClientRect();
    if (r.top > 70 || r.width === 0) return;
    out.push({
      label: b.getAttribute('aria-label') || '',
      title: b.getAttribute('title') || '',
      rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      cls: (b.className || '').toString().slice(0, 60),
    });
  });
  return JSON.stringify(out, null, 1);
})()