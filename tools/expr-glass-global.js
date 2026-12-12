(async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const p = document.querySelector('.cwpe-panel');
  if (!p) return 'no-panel';
  if (p.hidden) document.querySelector('.cwpe-fab').click();
  p.querySelector('.cwpe-tab[data-tab=look]').click();
  await wait(200);
  const toggle = p.querySelector('[data-key="glass"]');
  if (!toggle) return 'no-toggle';
  const snap = () => {
    const msg = document.querySelector('[data-local-conversation-final-assistant="true"]');
    const cmp = document.querySelector('[class*="ComposerLayoutBody"]');
    const plate = document.getElementById('cwpe-plate');
    const cs = (el) => (el ? getComputedStyle(el) : null);
    const m = cs(msg), c = cs(cmp), pl = cs(plate);
    return {
      msgBdf: m ? m.backdropFilter : 'none-el',
      msgBg: m ? m.backgroundColor : '',
      cmpBdf: c ? c.backdropFilter : 'none-el',
      cmpBg: c ? c.backgroundColor : '',
      plate: pl ? pl.display : 'absent',
      html: document.documentElement.className.split(' ').filter((x) => x.startsWith('cwpe')).join(','),
    };
  };
  const onState = snap();
  toggle.click();
  await wait(500);
  const offState = snap();
  toggle.click();
  await wait(500);
  const backState = snap();
  return JSON.stringify({ onState, offState, backState });
})()