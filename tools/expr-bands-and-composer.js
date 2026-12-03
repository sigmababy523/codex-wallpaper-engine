// 一次把两件事量清楚：
//  1) 输入框现在的不透明度/雾化（和 DSH 差在哪）
//  2) 摘要卡里那几条深色横带到底是什么元素/伪元素画的
(() => {
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const composer = body ? {
    bg: getComputedStyle(body).backgroundColor,
    blur: (getComputedStyle(body).backdropFilter || 'none').slice(0, 40),
    inline: body.style.getPropertyValue('background-color'),
  } : null;

  const card = [...document.querySelectorAll('[class*="summary-panel"]')].find((e) => e.getBoundingClientRect().width > 200);
  const bands = [];
  if (card) {
    const r = card.getBoundingClientRect();
    const xs = r.x + r.width * 0.5;
    // 沿竖直方向每 8px 取一个点，看该点最上层的元素/伪元素有没有深色底
    for (let y = r.y + 6; y < r.y + r.height - 4; y += 8) {
      const el = document.elementFromPoint(xs, y);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const before = getComputedStyle(el, '::before');
      const after = getComputedStyle(el, '::after');
      const dark = (c) => {
        const m = /rgba?\(([\d.]+), ?([\d.]+), ?([\d.]+)(?:, ?([\d.]+))?\)/.exec(c || '');
        if (m) return (m[4] === undefined ? 1 : +m[4]) > 0.2 && (+m[1] + +m[2] + +m[3]) / 3 < 90;
        const o = /oklab\(([\d.]+)/.exec(c || '');
        return o ? +o[1] < 0.62 : false;
      };
      if (dark(cs.backgroundColor) || cs.backgroundImage !== 'none') {
        bands.push({ y: Math.round(y), tag: el.tagName, cls: String(el.className).slice(0, 46), bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? '' : 'has-img', mark: el.dataset.cwpeGlassPanel || null, sub: el.dataset.cwpeGlassSub || null });
      }
      for (const [n, ps] of [['::before', before], ['::after', after]]) {
        if (dark(ps.backgroundColor) || (ps.backgroundImage && ps.backgroundImage !== 'none')) {
          bands.push({ y: Math.round(y), pseudo: n, host: String(el.className).slice(0, 40), bg: ps.backgroundColor, img: ps.backgroundImage === 'none' ? '' : 'has-img' });
        }
      }
    }
  }
  return JSON.stringify({ cfg: { composerAlpha: cfg.cwpeComposerAlpha, composerBlur: cfg.cwpeComposerBlur, glassAlpha: cfg.glassAlpha, panelAlpha: cfg.cwpePanelAlpha }, composer, bands: bands.slice(0, 14) });
})()