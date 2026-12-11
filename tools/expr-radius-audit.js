(async () => {
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const rad = (cs) => [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(num);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const label = (el) => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return (el.tagName.toLowerCase()) + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
  };
  const capsule = (el, cs) => {
    const r = rad(cs); const b = el.getBoundingClientRect(); const half = Math.min(b.width, b.height) / 2;
    return half > 0 && Math.max(...r) >= half - 0.5;
  };

  const rows = [];
  const seen = new Set();
  function audit(root, scope) {
    const all = [...root.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const b = el.getBoundingClientRect();
      return b.width > 6 && b.height > 6 && Math.max(...rad(cs)) > 0;
    });
    for (const child of all) {
      const ccs = getComputedStyle(child);
      if (capsule(child, ccs)) continue;
      let parent = child.parentElement;
      while (parent && parent !== root.parentElement) {
        const pcs = getComputedStyle(parent);
        if (Math.max(...rad(pcs)) > 0 && !capsule(parent, pcs)) break;
        parent = parent.parentElement;
      }
      if (!parent || parent === root.parentElement) continue;
      const pcs = getComputedStyle(parent);
      const pr = rad(pcs); const cr = rad(ccs);
      const p = parent.getBoundingClientRect();
      const c = child.getBoundingClientRect();
      const strokeT = num(pcs.borderTopWidth); const strokeB = num(pcs.borderBottomWidth);
      const strokeL = num(pcs.borderLeftWidth); const strokeR = num(pcs.borderRightWidth);
      const top = c.top - p.top - strokeT;
      const bottom = p.bottom - c.bottom - strokeB;
      const left = c.left - p.left - strokeL;
      const right = p.right - c.right - strokeR;
      const eqX = Math.abs(left - right) < 0.6;
      const eqY = Math.abs(top - bottom) < 0.6;
      const corners = ['tl', 'tr', 'br', 'bl'];
      const sidesOf = { tl: [left, top], tr: [right, top], br: [right, bottom], bl: [left, bottom] };
      for (const cn of corners) {
        const [sx, sy] = sidesOf[cn];
        if (Math.abs(sx - sy) > 0.6) continue;           // 该角两侧不等距：形状约束，不动
        const idx = corners.indexOf(cn);
        const R = pr[idx]; const B = cr[idx];
        if (R <= 0) continue;
        const pad = sy;
        const stroke = cn === 'tl' || cn === 'tr' ? num(pcs.borderTopWidth) : num(pcs.borderBottomWidth);
        const d = stroke + pad;
        const cap = Math.min(c.width, c.height) / 2;
        let r; let branch;
        if (d <= 0.5 * R) { r = R - d; branch = 'A d<=0.5R'; }
        else if (d <= 1.25 * R) { r = 0.5 * R; branch = 'B 0.5R<d<=1.25R'; }
        else if (d < 2 * R) { const t = (d - 1.25 * R) / (0.75 * R); r = (1 - t) * 0.5 * R + t * B; branch = 'C 1.25R<d<2R'; }
        else { r = B; branch = 'D d>=2R'; }
        const final = Math.min(r, cap);
        const key = scope + '|' + label(parent) + '>' + label(child) + '|' + cn;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          scope, pair: label(parent) + ' > ' + label(child), corner: cn,
          R: +R.toFixed(2), stroke: +stroke.toFixed(2), pad: +pad.toFixed(2), d: +d.toFixed(2),
          B: +B.toFixed(2), branch, r: +final.toFixed(2), delta: +(final - B).toFixed(2),
          size: [Math.round(c.width), Math.round(c.height)],
        });
      }
    }
  }

  const fab = document.querySelector('.cwpe-fab');
  let panels = [...document.querySelectorAll('.cwpe-panel')];
  const visible = () => panels.find((p) => getComputedStyle(p).display !== 'none');
  if (!visible() && fab) { fab.dispatchEvent(new MouseEvent('click', { bubbles: true })); await sleep(500); }
  panels = [...document.querySelectorAll('.cwpe-panel')];
  const panel = visible();
  if (panel) {
    const tabs = [...panel.querySelectorAll('.cwpe-tab')];
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await sleep(220);
      audit(panel, 'panel:' + (tabs[i].textContent || '').trim());
    }
  }
  // 外壳：助手侧栏与输入区（这两处才是“嵌套圆角”最容易露馅的地方）
  for (const [sel, name] of [['aside.app-shell-left-panel', 'shell:aside'], ['[class*="ComposerLayout"]', 'shell:composer']]) {
    const el = document.querySelector(sel);
    if (el) audit(el, name);
  }
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.size[0] * b.size[1] - a.size[0] * a.size[1]);
  return JSON.stringify({ total: rows.length, rows: rows.slice(0, 48) }, null, 1);
})()