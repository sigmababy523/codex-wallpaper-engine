(() => {
  const chat = document.getElementById('cwpe-chat');
  const css = chat ? chat.textContent : '';
  return JSON.stringify({
    hasChatStyle: !!chat,
    len: css.length,
    radiusRules: (css.match(/html\.cwpe-radius[^{]*\{[^}]*\}/g) || []).slice(0, 4),
  }, null, 1);
})()
