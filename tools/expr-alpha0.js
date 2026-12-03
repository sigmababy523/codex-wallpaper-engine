(() => {
  const b = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].find((n) => n.getBoundingClientRect().width > 0);
  b.style.setProperty('background-color', 'rgba(0,0,0,0.02)', 'important');
  const r = b.getBoundingClientRect();
  return JSON.stringify({ rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] });
})()
