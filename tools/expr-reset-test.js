(() => {
  const p = document.getElementById('cwpe-panel');
  if (p) p.hidden = false;
  // 切到圆角页
  const tab = document.querySelector('[data-tab="radius"]');
  if (tab) tab.click();
  const input = document.querySelector('#cwpe-radiusbox input[data-key="cwpeRadiusComposer"]');
  if (!input) return JSON.stringify({ err: 'no input' });
  input.value = '45';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const before = {
    slider: input.value,
    out: input.parentElement.querySelector('output').textContent,
    body: getComputedStyle(document.querySelector('[class*="ComposerLayoutBody"]')).borderTopLeftRadius,
  };
  const reset = input.parentElement.querySelector('.cwpe-reset');
  reset.click();
  const after = {
    slider: input.value,
    out: input.parentElement.querySelector('output').textContent,
    body: getComputedStyle(document.querySelector('[class*="ComposerLayoutBody"]')).borderTopLeftRadius,
    title: reset.title,
  };
  return JSON.stringify({ before, after }, null, 1);
})()
