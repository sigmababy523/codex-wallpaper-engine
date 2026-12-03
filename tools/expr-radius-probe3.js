(() => {
  const q = (s) => document.querySelector(s);
  const r = (el) => el ? getComputedStyle(el).borderTopLeftRadius : null;
  return JSON.stringify({
    root: r(q('[class*="ComposerLayoutRoot"]')),
    body: r(q('[class*="ComposerLayoutBody"]')),
    aside: q('aside.app-shell-left-panel') ? getComputedStyle(q('aside.app-shell-left-panel')).borderBottomRightRadius : null,
    chatCssHas34: (document.getElementById('cwpe-chat')?.textContent || '').includes('34px'),
  }, null, 1);
})()
