(() => {
  const el = document.querySelector('[class*="ComposerLayoutBody"]');
  el.style.setProperty('border-radius', '40px', 'important');
  const t0 = getComputedStyle(el).borderTopLeftRadius;
  const val0 = el.getAttribute('style');
  window.__CWPE_WATCH = { t0, val0 };
  return JSON.stringify({ t0, val0 });
})()
