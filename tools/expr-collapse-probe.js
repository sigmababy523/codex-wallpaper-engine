(async function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const p = document.querySelector('.cwpe-panel');
  if (p && !p.hidden) document.querySelector('.cwpe-fab').click();
  await wait(300);
  const btn = Array.from(document.querySelectorAll('button')).find((b) => { const r = b.getBoundingClientRect(); return r.left < 60 && r.top > 25 && r.top < 80 && r.width > 20 && r.width < 60; });
  if (!btn) return 'no-collapse-btn';
  const series = [];
  const sample = (t) => {
    const plate = document.getElementById('cwpe-plate');
    const flat = document.getElementById('cwpe-plate-flat');
    const pc = plate ? getComputedStyle(plate) : null;
    const fc = flat ? getComputedStyle(flat) : null;
    series.push({
      t,
      plate: pc ? pc.display : 'absent',
      plateW: plate ? Math.round(plate.getBoundingClientRect().width) : 0,
      clip: plate ? (plate.style.clipPath || 'none').slice(0, 24) : '',
      flat: fc ? fc.display : 'absent',
      flatW: flat ? Math.round(flat.getBoundingClientRect().width) : 0,
      blur: pc ? pc.backdropFilter : '',
    });
  };
  btn.click();
  const t0 = performance.now();
  for (let i = 0; i < 26; i++) { sample(Math.round(performance.now() - t0)); await wait(30); }
  await wait(400);
  sample(Math.round(performance.now() - t0));
  const sw = (() => { const a = document.querySelector('aside.app-shell-left-panel'); return a ? Math.round(a.getBoundingClientRect().width) : -1; })();
  btn.click();
  await wait(600);
  return JSON.stringify({ sidebarWidthAfter: sw, series });
})()