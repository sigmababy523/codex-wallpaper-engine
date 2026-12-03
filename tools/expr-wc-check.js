(() => {
  const b = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  const cs = getComputedStyle(b);
  const parent = b.parentElement;
  const pcs = getComputedStyle(parent);
  return JSON.stringify({
    bodyWillChange: cs.willChange,
    bodyBlur: cs.backdropFilter,
    bodyBg: cs.backgroundColor,
    rootBackdrop: pcs.backdropFilter,
    rootWillChange: pcs.willChange,
    rootFilter: pcs.filter,
    rootOp: pcs.opacity,
  });
})()
