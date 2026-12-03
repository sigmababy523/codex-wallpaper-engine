(() => {
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  if (!body) return JSON.stringify({ err: 'no composer' });
  const chain = [];
  let el = body;
  for (let i = 0; i < 5 && el; i++) {
    const cs = getComputedStyle(el);
    chain.push({
      i,
      cls: String(el.className).slice(0, 60),
      radius: cs.borderTopLeftRadius,
      bg: cs.backgroundColor,
      bdf: cs.backdropFilter,
      overflow: cs.overflow,
      inline: (el.getAttribute('style') || '').slice(0, 90),
    });
    el = el.parentElement;
  }
  // body 的子孙里谁在画底色
  const kids = Array.from(body.querySelectorAll('*')).slice(0, 6).map(function (k) {
    const c = getComputedStyle(k);
    return { cls: String(k.className).slice(0, 50), radius: c.borderTopLeftRadius, bg: c.backgroundColor };
  });
  return JSON.stringify({ chain, kids }, null, 1);
})()
