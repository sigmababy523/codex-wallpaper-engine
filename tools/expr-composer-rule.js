(() => {
  const root = [...document.querySelectorAll('[class*="ComposerLayoutRoot"]')].find((n) => n.getBoundingClientRect().width > 0);
  const chat = document.getElementById('cwpe-chat');
  const css = chat ? chat.textContent : '';
  const idx = css.indexOf('ComposerLayoutRoot');
  return JSON.stringify({
    inline: root ? root.getAttribute('style') : null,
    computedBg: root ? getComputedStyle(root).backgroundColor : null,
    computedBlur: root ? (getComputedStyle(root).backdropFilter || 'none').slice(0, 30) : null,
    rule: idx >= 0 ? css.slice(idx - 60, idx + 260) : 'no rule',
    styleEls: [...document.querySelectorAll('style')].map((s) => s.id || '(no id)'),
  });
})()
