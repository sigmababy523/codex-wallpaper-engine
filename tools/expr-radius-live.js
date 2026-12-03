(() => {
  const css = document.getElementById('cwpe-style')?.textContent || '';
  const hasRootRule = css.includes('ComposerLayoutRoot');
  const root = document.querySelector('[class*="ComposerLayoutRoot"]');
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  const aside = document.querySelector('aside');
  return JSON.stringify({
    cssLen: css.length,
    hasRootRule,
    rootRadius: root ? getComputedStyle(root).borderTopLeftRadius : null,
    bodyRadius: body ? getComputedStyle(body).borderTopLeftRadius : null,
    asideCls: aside ? aside.className.slice(0, 60) : null,
    asideRadius: aside ? getComputedStyle(aside).borderTopLeftRadius : null,
    cssHead: css.slice(0, 160),
    radiusSnippet: (css.match(/html\.cwpe-radius[\s\S]{0,200}/) || ['无'])[0].slice(0, 200),
  }, null, 1);
})()
