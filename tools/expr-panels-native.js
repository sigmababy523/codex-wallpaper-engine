// 一键原生 × 两块面板：确认透明右栏和摘要卡都回到实色。
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const read = (el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, blur: (cs.backdropFilter || 'none').slice(0, 18), mark: el.dataset.cwpeGlassPanel || null };
  };

  const rightWrap = document.createElement('div');
  rightWrap.className = 'app-shell-panel-background';
  rightWrap.style.cssText = 'position:fixed;left:600px;top:20px;width:340px;height:600px;z-index:99998';
  const rightInner = document.createElement('div');
  rightInner.className = 'bg-surface h-full w-full';
  rightInner.style.cssText = 'background-color:rgb(24,24,24)';
  rightWrap.appendChild(rightInner);
  document.body.appendChild(rightWrap);

  const card = document.createElement('div');
  card.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  card.style.cssText = 'position:fixed;left:20px;top:20px;width:400px;height:300px;background-color:rgb(57,57,57);z-index:99999';
  document.body.appendChild(card);

  await sleep(450);
  const glassed = { right: read(rightInner), card: read(card) };

  window.__CWPE_RESTORE_NATIVE__();
  await sleep(500);
  const native = { right: read(rightInner), card: read(card) };

  window.__CWPE_RESTORE_WALLPAPER__();
  await sleep(500);
  const back = { right: read(rightInner), card: read(card) };

  rightWrap.remove();
  card.remove();
  return JSON.stringify({ glassed, native, back });
})()