(function () {
  window.__CWPE_LT = [];
  try {
    window.__CWPE_LTO = new PerformanceObserver(function (list) {
      for (const e of list.getEntries()) window.__CWPE_LT.push({ s: Math.round(e.startTime), d: Math.round(e.duration) });
    });
    window.__CWPE_LTO.observe({ entryTypes: ['longtask'] });
  } catch (err) { return 'no-longtask'; }
  return 'ok';
})()