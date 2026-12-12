(async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const p = document.querySelector('.cwpe-panel');
  if (p && !p.hidden) document.querySelector('.cwpe-fab').click();
  await wait(300);
  // 侧栏里第一条会话
  const rows = Array.from(document.querySelectorAll('a[href*="/c/"], [data-thread-id], nav a'));
  const target = rows.find((r) => (r.textContent || '').trim().length > 3);
  if (!target) return 'no-row';
  target.click();
  await wait(3500);
  const a = document.querySelector('[data-local-conversation-final-assistant="true"]');
  const u = document.querySelector('[data-user-message-bubble]');
  const c = document.querySelector('[class*="ComposerLayoutBody"]');
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const A = cs(a), U = cs(u), C = cs(c);
  return JSON.stringify({
    a: a ? { bdf: A.backdropFilter, bg: A.backgroundColor } : null,
    u: u ? { bdf: U.backdropFilter, bg: U.backgroundColor } : null,
    c: c ? { bg: C.backgroundColor, bdf: C.backdropFilter } : null,
  });
})()