// 量一下输入框这一摞的底色/模糊，看看背景文字是从哪一层透进来的。
(() => {
  const out = [];
  const push = (el, tag) => {
    if (!el) return;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    out.push({
      tag,
      cls: String(el.className).slice(0, 46),
      bg: cs.backgroundColor,
      img: cs.backgroundImage === 'none' ? '' : cs.backgroundImage.slice(0, 46),
      blur: (cs.backdropFilter || cs.webkitBackdropFilter || 'none').slice(0, 40),
      opacity: cs.opacity,
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
    });
  };
  const root = [...document.querySelectorAll('[class*="ComposerLayoutRoot"]')].find((n) => n.getBoundingClientRect().width > 0);
  push(root, 'root');
  if (root) {
    for (const ch of root.querySelectorAll(':scope > *')) push(ch, 'child');
    const body = root.querySelector('[class*="ComposerLayoutBody"]');
    if (body) {
      push(body, 'body');
      for (const ch of body.querySelectorAll(':scope > *')) push(ch, 'body-child');
    }
  }
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  return JSON.stringify({ cfg: { alpha: cfg.cwpeComposerAlpha, blur: cfg.glassBlur, dim: cfg.contentDim }, stack: out });
})()