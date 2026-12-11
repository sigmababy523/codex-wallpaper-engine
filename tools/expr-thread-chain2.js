(() => {
  const want = '继续整理项目并补充敲定内容交接';
  const leaf = [...document.querySelectorAll('*')].filter((e) => (e.innerText || '').trim() === want).pop();
  if (!leaf) return 'not-found';
  const chain = [];
  let p = leaf;
  for (let i = 0; i < 14 && p && p !== document.body; i++) {
    chain.push({ i, tag: p.tagName, role: p.getAttribute('role'), cls: String(p.className || '').slice(0, 70), tab: p.getAttribute('tabindex'), hasClick: p.onclick ? 1 : 0, rect: (() => { const r = p.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })() });
    p = p.parentElement;
  }
  return JSON.stringify(chain);
})()