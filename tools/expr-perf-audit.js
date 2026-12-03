// 体检：毛玻璃面数量、周期性任务耗时、两张样式表的重复规则。
(() => {
  const t0 = performance.now();
  window.__CWPE_DEBUG__.glassify();
  const glassifyMs = +(performance.now() - t0).toFixed(2);

  const blurred = [...document.querySelectorAll('*')].filter((el) => {
    const cs = getComputedStyle(el);
    return (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none');
  }).length;

  const cssStyle = document.getElementById('cwpe-style');
  const cssChat = document.getElementById('cwpe-chat');
  const sel = (t) => (t || '').split('}').map((r) => (r.split('{')[0] || '').trim()).filter((s) => s && !s.startsWith('@'));
  const a = sel(cssStyle && cssStyle.textContent);
  const b = sel(cssChat && cssChat.textContent);
  const dup = a.filter((s) => b.includes(s));

  return JSON.stringify({
    nodes: document.querySelectorAll('*').length,
    blurred,
    glassifyMs,
    styleRules: a.length,
    chatRules: b.length,
    duplicatedSelectors: dup.length,
    dupSample: dup.slice(0, 6),
    config: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'),
  });
})()