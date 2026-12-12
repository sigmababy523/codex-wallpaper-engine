(function () {
  const out = [];
  for (const b of document.querySelectorAll('button, [role="button"]')) {
    const r = b.getBoundingClientRect();
    if (r.top < 80 && r.left < 160 && r.width > 10) {
      out.push({
        label: b.getAttribute('aria-label') || '',
        title: b.getAttribute('title') || '',
        cls: String(b.className).slice(0, 50),
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      });
    }
  }
  return JSON.stringify(out);
})()