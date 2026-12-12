(() => {
  const p = document.querySelector('.cwpe-panel');
  if (!p) return 'no-panel';
  if (!p.hidden) {
    const c = p.querySelector('[data-act="close"]');
    if (c) c.click();
  }
  return JSON.stringify({ hidden: p.hidden });
})()