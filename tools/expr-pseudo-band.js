(async () => {
  const st = document.createElement('style');
  st.textContent = '.bg-surface-elevated-secondary { background-color: rgb(57,57,57) !important; } .test-hdr::before { content:""; position:absolute; inset:0; background-color: rgb(40,40,46) !important; }';
  document.head.appendChild(st);

  const card = document.createElement('div');
  card.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  card.style.cssText = 'position:fixed;left:30px;top:30px;width:400px;height:260px;z-index:99999';
  const hdr = document.createElement('header');
  hdr.className = 'sticky top-2 test-hdr';
  hdr.style.cssText = 'position:relative;height:28px;width:100%';
  const txt = document.createElement('span'); txt.textContent = '输出内容'; hdr.appendChild(txt);
  card.appendChild(hdr);
  document.body.appendChild(card);
  await new Promise((r) => setTimeout(r, 450));

  const ps = getComputedStyle(hdr, '::before');
  const out = { card: getComputedStyle(card).backgroundColor, hdr: getComputedStyle(hdr).backgroundColor, pseudoBg: ps.backgroundColor, pseudoImg: ps.backgroundImage === 'none' ? 'none' : 'has-img' };
  window.__CWPE_RESTORE_NATIVE__();
  await new Promise((r) => setTimeout(r, 350));
  out.afterNative = { pseudoBg: getComputedStyle(hdr, '::before').backgroundColor };
  window.__CWPE_RESTORE_WALLPAPER__();
  await new Promise((r) => setTimeout(r, 250));
  card.remove(); st.remove();
  return JSON.stringify(out);
})()
