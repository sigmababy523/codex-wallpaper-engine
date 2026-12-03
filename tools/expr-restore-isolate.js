(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no composer';
  // 把上一轮为测试加的 isolation:auto 撤掉，只保留 will-change:auto，看模糊是否还在
  let p = body.parentElement;
  const reverted = [];
  while (p && p !== document.documentElement) {
    if (p.style.getPropertyValue('isolation')) { p.style.removeProperty('isolation'); reverted.push(String(p.className).slice(0, 24)); }
    if (p.style.getPropertyValue('filter')) p.style.removeProperty('filter');
    p = p.parentElement;
  }
  return JSON.stringify({ reverted, blur: getComputedStyle(body).backdropFilter, willChange: getComputedStyle(body).willChange });
})()
