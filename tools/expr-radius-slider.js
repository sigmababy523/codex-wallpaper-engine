(() => {
  const openPanel = () => {
    const p = document.getElementById('cwpe-panel');
    if (p && p.hidden) p.hidden = false;
  };
  openPanel();
  const inp = document.querySelector('#cwpe-radiusbox input[data-key="cwpeRadiusComposer"]');
  if (!inp) return JSON.stringify({ err: 'no slider', panelExists: !!document.getElementById('cwpe-panel'), panes: Array.from(document.querySelectorAll('[data-tab]')).map(b => b.getAttribute('data-tab')) });
  inp.value = '34';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  const chat = document.getElementById('cwpe-chat')?.textContent || '';
  const r = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).borderTopLeftRadius : null; };
  return JSON.stringify({
    sliderValue: inp.value,
    chatHas34: chat.includes('34px'),
    root: r('[class*="ComposerLayoutRoot"]'),
    body: r('[class*="ComposerLayoutBody"]'),
  }, null, 1);
})()
