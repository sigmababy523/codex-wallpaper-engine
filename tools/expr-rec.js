(function () {
  if (window.__REC) return 'already';
  const rec = (window.__REC = []);
  const t0 = performance.now();
  function sample() {
    const pl = document.getElementById('cwpe-plate');
    const fl = document.getElementById('cwpe-plate-flat');
    const cs = pl ? getComputedStyle(pl) : null;
    rec.push([
      Math.round(performance.now() - t0),
      pl ? cs.display : 'x',
      pl ? cs.clipPath.slice(0, 26) : '',
      fl ? getComputedStyle(fl).display : 'x',
      pl ? Math.round(pl.getBoundingClientRect().height) : 0,
    ]);
    if (performance.now() - t0 < 1200) requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
  return 'rec';
})()