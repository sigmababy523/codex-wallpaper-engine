// 逐帧记录「新对话 → 对话」切换瞬间输入框四周有什么东西在画实色底。
// 用法：先 start，再切路由，再 read。
window.__FLASH__ = window.__FLASH__ || {
  running: false,
  frames: [],
};

(() => {
  const F = window.__FLASH__;
  if (F.running) return 'already running';
  F.running = true;
  F.frames = [];

  const alphaOf = (c) => {
    const m = /rgba?\(([\d.]+), ?([\d.]+), ?([\d.]+)(?:, ?([\d.]+))?\)/.exec(c || '');
    if (m) return { a: m[4] === undefined ? 1 : +m[4], l: (+m[1] + +m[2] + +m[3]) / 3 };
    const o = /oklab\(([\d.]+)/.exec(c || '');
    if (o) return { a: 1, l: +o[1] * 255 * 0.9 };
    return { a: 0, l: 0 };
  };

  const t0 = performance.now();
  const tick = () => {
    if (!F.running) return;
    const now = Math.round(performance.now() - t0);
    const body = document.querySelector('[class*="ComposerLayoutBody"]');
    if (!body) {
      F.frames.push({ t: now, noComposer: true });
      if (now < 2600) requestAnimationFrame(tick); else F.running = false;
      return;
    }
    const r = body.getBoundingClientRect();
    const cs = getComputedStyle(body);
    const self = { bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopColor, radius: cs.borderTopLeftRadius };
    const sa = alphaOf(self.bg);

    // 四角外侧 3px 取点：那里如果冒出实色元素，就是"黑框"
    const pts = [
      ['tl', r.x - 3, r.y - 3], ['tr', r.right + 3, r.y - 3],
      ['bl', r.x - 3, r.bottom + 3], ['br', r.right + 3, r.bottom + 3],
    ];
    const around = pts.map(([k, x, y]) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return { k, el: 'none' };
      const ecs = getComputedStyle(el);
      const ea = alphaOf(ecs.backgroundColor);
      return { k, cls: String(el.className).slice(0, 40), bg: ecs.backgroundColor, dark: ea.a > 0.35 && ea.l < 110, img: ecs.backgroundImage !== 'none' };
    });

    // 祖先链里谁是实色（这层一定会以方角覆盖输入框）
    const chain = [];
    let p = body.parentElement;
    for (let i = 0; i < 8 && p; i++, p = p.parentElement) {
      const pcs = getComputedStyle(p);
      const pa = alphaOf(pcs.backgroundColor);
      if ((pa.a > 0.35 && pa.l < 140) || pcs.backgroundImage !== 'none') {
        chain.push({ cls: String(p.className).slice(0, 44), bg: pcs.backgroundColor, img: pcs.backgroundImage !== 'none', radius: pcs.borderTopLeftRadius });
      }
    }

    const bad = (sa.a > 0.85) || around.some((a) => a.dark) || chain.length;
    if (bad) F.frames.push({ t: now, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], self, around, chain });

    if (now < 2600) requestAnimationFrame(tick);
    else F.running = false;
  };
  requestAnimationFrame(tick);
  return 'started';
})()