(() => {
  // 连续切换侧栏 8 次，记录每次点击后的展开状态，找偶发失败。
  const btn = () => [...document.querySelectorAll('button')].find((b) => /(Hide|Show) sidebar/.test(b.getAttribute('aria-label') || ''));
  const state = () => ({
    nav: !!document.querySelector('nav'),
    label: (btn() && btn().getAttribute('aria-label')) || null,
  });
  const log = [];
  let i = 0;
  const tick = () => {
    if (i >= 8) { window.__cwCycle = log; return; }
    const b = btn();
    if (!b) { log.push('no button'); window.__cwCycle = log; return; }
    const before = state();
    b.click();
    i++;
    setTimeout(() => {
      const after = state();
      log.push({ i, before: before.nav, after: after.nav, label: before.label, ok: before.nav !== after.nav });
      tick();
    }, 700);
  };
  window.__cwCycle = null;
  tick();
  return 'running';
})()