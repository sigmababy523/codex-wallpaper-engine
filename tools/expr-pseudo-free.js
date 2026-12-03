(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no body';
  const b = getComputedStyle(body, '::before');
  const a = getComputedStyle(body, '::after');
  return JSON.stringify({ before: { content: b.content, bg: b.backgroundColor }, after: { content: a.content, bg: a.backgroundColor }, pos: getComputedStyle(body).position });
})()
