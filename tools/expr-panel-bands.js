// 摘要卡里的「黑带」验证：整宽实色条 / 整宽渐变条 应被清掉，小图标应保留。
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const card = document.createElement('div');
  card.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  card.style.cssText = 'position:fixed;left:30px;top:30px;width:400px;height:320px;background-color:rgb(57,57,57);z-index:99999';

  const strip1 = document.createElement('div');            // 整宽实色带
  strip1.style.cssText = 'width:100%;height:40px;background-color:rgb(28,28,32)';
  const strip2 = document.createElement('div');            // 整宽渐变带
  strip2.style.cssText = 'width:100%;height:36px;background-image:linear-gradient(rgb(20,20,24), rgba(20,20,24,0))';
  const icon = document.createElement('div');              // 小图标，应该原样留着
  icon.style.cssText = 'width:24px;height:24px;background-color:rgb(30,80,200);background-image:linear-gradient(red,blue)';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;height:44px;border-top:1px solid rgb(12,12,12)';
  row.appendChild(icon);

  card.append(strip1, strip2, row);
  document.body.appendChild(card);
  await sleep(450);

  const read = (el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, img: cs.backgroundImage === 'none' ? 'none' : 'has-image' };
  };
  const out = { strip1: read(strip1), strip2: read(strip2), icon: read(icon), row: read(row) };

  window.__CWPE_RESTORE_NATIVE__();
  await sleep(400);
  out.afterNative = { strip1: read(strip1), strip2: read(strip2), icon: read(icon) };
  window.__CWPE_RESTORE_WALLPAPER__();
  await sleep(300);

  card.remove();
  return JSON.stringify(out);
})()