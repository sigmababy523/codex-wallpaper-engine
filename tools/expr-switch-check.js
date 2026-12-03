(async () => {
  const pick = (t) => {
    const n = [...document.querySelectorAll('aside div')].find((x) => ((x.innerText || '').trim().replace(/\s+/g, ' ').startsWith(t)));
    if (n) { n.click(); return true; }
    return false;
  };
  const newChat = () => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === '新聊天');
    if (b) { b.click(); return true; }
    return false;
  };
  newChat();
  await new Promise((r) => setTimeout(r, 600));
  const before = document.documentElement.classList.contains('cwpe-switching');
  pick('采风');
  // 每 60ms 采一次，看切换窗口里标记有没有真的加上
  const seen = [];
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 60));
    seen.push(document.documentElement.classList.contains('cwpe-switching') ? 1 : 0);
  }
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  const cs = body ? getComputedStyle(body) : null;
  const chrome = document.querySelector('[class*="ComposerChrome"]');
  const chromeCs = chrome ? getComputedStyle(chrome) : null;
  return JSON.stringify({
    before,
    switchingFrames: seen.join(''),
    composerShadow: cs ? cs.boxShadow.slice(0, 90) : null,
    chromeBg: chromeCs ? chromeCs.backgroundColor : null,
    chromeImg: chromeCs ? (chromeCs.backgroundImage === 'none' ? 'none' : 'has-img') : null,
  });
})()
