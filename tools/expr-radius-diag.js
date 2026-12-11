(async () => {
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const rad = (cs) => [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(num);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lbl = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const fab = document.querySelector('.cwpe-fab');
  const vis = () => [...document.querySelectorAll('.cwpe-panel')].find((p) => getComputedStyle(p).display !== 'none');
  if (!vis() && fab) { fab.dispatchEvent(new MouseEvent('click', { bubbles: true })); await sleep(400); }
  const panel = vis();
  const out = [];
  const tabs = [...panel.querySelectorAll('.cwpe-tab')];
  for (let i = 0; i < tabs.length; i++) {
    tabs[i].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(200);
    const tab = (tabs[i].textContent || '').trim();
    for (const el of panel.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = rad(cs);
      if (!Math.max(...r)) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 6 || b.height < 6) continue;
      let p = el.parentElement; let found = null;
      while (p && p !== panel.parentElement) {
        const pcs = getComputedStyle(p);
        if (Math.max(...rad(pcs)) > 0) { found = [p, pcs]; break; }
        p = p.parentElement;
      }
      if (!found) continue;
      const [pe, pcs] = found;
      const pr = rad(pcs);
      const pb = pe.getBoundingClientRect();
      const stroke = num(pcs.borderTopWidth);
      const top = b.top - pb.top - num(pcs.borderTopWidth);
      const bottom = pb.bottom - b.bottom - num(pcs.borderBottomWidth);
      const left = b.left - pb.left - num(pcs.borderLeftWidth);
      const right = pb.right - b.right - num(pcs.borderRightWidth);
      const half = Math.min(b.width, b.height) / 2;
      out.push({
        tab, child: lbl(el), parent: lbl(pe),
        R: pr[0], B: r[0], stroke, pads: { top: +top.toFixed(1), right: +right.toFixed(1), bottom: +bottom.toFixed(1), left: +left.toFixed(1) },
        capsule: Math.max(...r) >= half - 0.5, half: +half.toFixed(1),
        size: [Math.round(b.width), Math.round(b.height)],
      });
    }
  }
  return JSON.stringify(out, null, 1);
})()