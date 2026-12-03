(() => {
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  return JSON.stringify({
    hasR: typeof window.__CWPE_ENFORCE_R,
    dbg: window.__CWPE_R || null,
    bodyInline: body ? body.getAttribute('style') : null,
    bodyRadius: body ? getComputedStyle(body).borderTopLeftRadius : null,
  }, null, 1);
})()
