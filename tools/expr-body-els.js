(() => {
  const els = Array.from(document.querySelectorAll('[class*="ComposerLayoutBody"]'));
  return JSON.stringify(els.map((el, i) => ({
    i,
    cls: el.className.slice(0, 70),
    inline: el.getAttribute('style'),
    radius: getComputedStyle(el).borderTopLeftRadius,
    w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height,
  })), null, 1);
})()
