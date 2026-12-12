(() => {
  window.__tipAt = null;
  window.__tipT0 = performance.now();
  if (window.__tipObs) window.__tipObs.disconnect();
  window.__tipObs = new MutationObserver(() => {
    const t = document.querySelector('.Tooltip-sLfqIo');
    if (t && window.__tipAt === null) {
      window.__tipAt = performance.now();
    }
  });
  window.__tipObs.observe(document.body, { childList: true, subtree: true });
  return 'armed at ' + Math.round(window.__tipT0);
})()