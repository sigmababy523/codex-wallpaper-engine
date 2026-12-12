(() => {
  const st = {
    nav: !!document.querySelector('nav'),
    search: !!document.querySelector('button[aria-label="Search"]'),
    entry: !!document.querySelector('[data-cwpe-entry]'),
    show: [...document.querySelectorAll('button')].some((b) => (b.getAttribute('aria-label') || '') === 'Show sidebar'),
  };
  return JSON.stringify({ st, errs: (window.__cwErr || []).slice(-5) });
})()