(async () => {
  // 模拟真实结构：面板里嵌一层同族类名的分区条
  const card = document.createElement('div');
  card.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  card.style.cssText = 'position:fixed;left:30px;top:30px;width:400px;height:320px;background-color:rgb(57,57,57);z-index:99999';
  const section = document.createElement('div');
  section.className = 'bg-surface-elevated-secondary';
  section.style.cssText = 'width:100%;height:60px;background-color:rgb(40,40,46)';
  const inner = document.createElement('div');
  inner.className = 'bg-surface';
  inner.style.cssText = 'width:100%;height:26px;background-color:rgb(24,24,24)';
  section.appendChild(inner);
  card.appendChild(section);
  document.body.appendChild(card);
  await new Promise((r) => setTimeout(r, 450));
  const read = (el) => ({ bg: getComputedStyle(el).backgroundColor, blur: (getComputedStyle(el).backdropFilter || 'none').slice(0, 16), mark: el.dataset.cwpeGlassPanel || null, sub: el.dataset.cwpeGlassSub || null });
  const out = { card: read(card), section: read(section), inner: read(inner) };
  window.__CWPE_RESTORE_NATIVE__();
  await new Promise((r) => setTimeout(r, 400));
  out.afterNative = { card: read(card), section: read(section), inner: read(inner) };
  window.__CWPE_RESTORE_WALLPAPER__();
  await new Promise((r) => setTimeout(r, 300));
  card.remove();
  return JSON.stringify(out);
})()
