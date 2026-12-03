// 假面板 × 「玻璃填充」开关：看关掉玻璃时浮层是否还原。
(async () => {
  const fake = document.createElement('div');
  fake.className = 'rounded-2xl bg-surface-elevated-secondary group/summary-panel';
  fake.style.cssText = 'position:fixed;left:20px;top:20px;width:400px;height:300px;background-color:rgb(57,57,57);z-index:99999';
  document.body.appendChild(fake);
  await new Promise((r) => setTimeout(r, 250));

  const read = () => {
    const cs = getComputedStyle(fake);
    return { bg: cs.backgroundColor, mark: fake.dataset.cwpeGlassPanel || null };
  };
  const glassed = read();

  // 走面板里的「玻璃填充」开关（外观页）
  const box = document.querySelector('#cwpe-lookbox input[data-key="glass"]');
  let viaPanel = 'no checkbox';
  if (box) {
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    viaPanel = 'checked=' + box.checked;
    await new Promise((r) => setTimeout(r, 500));
  }
  const afterOff = read();
  const cfgAfter = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').glass;

  if (box) {
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
  }
  const afterOn = read();

  fake.remove();
  return JSON.stringify({ glassed, viaPanel, cfgAfter, afterOff, afterOn });
})()