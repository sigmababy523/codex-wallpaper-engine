(() => {
  const out = { bubbles: [], grid: null, composer: null, main: [] };
  const pick = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      cls: String(el.className || '').slice(0, 90),
      tag: el.tagName,
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? '' : 'has',
      bdf: cs.backdropFilter, radius: cs.borderRadius, shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 40),
    };
  };
  document.querySelectorAll('[data-user-message-bubble]').forEach((el) => out.bubbles.push(Object.assign({ kind: 'user' }, pick(el))));
  document.querySelectorAll('[data-local-conversation-final-assistant="true"]').forEach((el) => out.bubbles.push(Object.assign({ kind: 'assistant' }, pick(el))));
  const grid = document.querySelector('.cwpe-grid');
  if (grid) {
    const cs = getComputedStyle(grid);
    out.grid = { cls: grid.className, cols: cs.gridTemplateColumns, gap: cs.gap, rect: pick(grid).rect };
    const it = grid.querySelector('.cwpe-item');
    if (it) out.grid.item = pick(it);
    out.grid.count = grid.children.length;
  }
  const cb = document.querySelector('[class*="ComposerLayoutBody"]');
  if (cb) out.composer = pick(cb);
  const main = document.querySelector('main');
  if (main) {
    out.main.push({ self: pick(main) });
    let p = main;
    for (let i = 0; i < 4 && p.parentElement; i++) { p = p.parentElement; out.main.push(pick(p)); }
  }
  return JSON.stringify(out);
})()