(() => {
  const inp = document.querySelector('#cwpe-radiusbox input[data-key="cwpeRadiusComposer"]');
  inp.value = '40';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  return JSON.stringify({ now: getComputedStyle(body).borderTopLeftRadius, inline: body.getAttribute('style').slice(0, 60) });
})()
