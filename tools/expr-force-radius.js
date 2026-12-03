(() => {
  const pick = () => document.querySelector('[class*="ComposerLayoutBody"]');
  const el = pick();
  el.style.setProperty('border-radius', '40px', 'important');
  const immediate = getComputedStyle(el).borderTopLeftRadius;
  const inlineNow = el.getAttribute('style');
  window.__CWPE_R();
  const afterFn = getComputedStyle(pick()).borderTopLeftRadius;
  const inlineAfterFn = pick().getAttribute('style');
  return JSON.stringify({ immediate, inlineNow, afterFn, inlineAfterFn, sameNode: el === pick() }, null, 1);
})()
