(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const want = '继续整理项目并补充敲定内容交接';
  const els = [...document.querySelectorAll('a,button,[role="link"],[role="button"],div[class*="cursor"]')];
  const hit = els.find((e) => (e.innerText || '').trim() === want) || els.find((e) => (e.innerText || '').includes(want));
  if (!hit) return 'thread-not-found';
  hit.click();
  await sleep(1500);
  const a = document.querySelector('[data-local-conversation-final-assistant="true"]');
  const u = document.querySelector('[data-user-message-bubble]');
  const cs = (el) => (el ? getComputedStyle(el) : null);
  return JSON.stringify({
    clicked: want,
    aCount: document.querySelectorAll('[data-local-conversation-final-assistant="true"]').length,
    uCount: document.querySelectorAll('[data-user-message-bubble]').length,
    abdf: a ? cs(a).backdropFilter : null,
    ubdf: u ? cs(u).backdropFilter : null,
    aRect: a ? a.getBoundingClientRect().toJSON() : null,
  });
})()