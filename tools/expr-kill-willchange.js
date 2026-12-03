(() => {
  const body = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  if (!body) return 'no composer';
  body.style.setProperty('will-change', 'auto', 'important');
  body.style.setProperty('backdrop-filter', 'blur(30px) saturate(150%)', 'important');
  body.style.setProperty('-webkit-backdrop-filter', 'blur(30px) saturate(150%)', 'important');
  return JSON.stringify({ willChange: getComputedStyle(body).willChange, blur: getComputedStyle(body).backdropFilter });
})()
