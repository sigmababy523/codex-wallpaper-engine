(() => {
  const want = '继续整理项目并补充敲定内容交接';
  const all = [...document.querySelectorAll('*')].filter((e) => (e.innerText || '').trim() === want);
  const leaf = all[all.length - 1];
  if (!leaf) return 'not-found';
  const chain = [];
  let p = leaf;
  for (let i = 0; i < 6 && p; i++) {
    chain.push({ tag: p.tagName, role: p.getAttribute('role'), href: p.getAttribute('href') || '', cls: String(p.className || '').slice(0, 60), draggable: p.getAttribute('draggable') || '' });
    p = p.parentElement;
  }
  return JSON.stringify({ chain, leafHtml: leaf.outerHTML.slice(0, 200) });
})()