(() => {
  window.__cwErr = window.__cwErr || [];
  if (!window.__cwErrHooked) {
    window.__cwErrHooked = 1;
    window.addEventListener('error', (e) => window.__cwErr.push('error: ' + (e.message || '') + ' @' + (e.filename || '') + ':' + (e.lineno || '')));
    window.addEventListener('unhandledrejection', (e) => window.__cwErr.push('reject: ' + String((e.reason && e.reason.message) || e.reason)));
    const ce = console.error.bind(console);
    console.error = (...a) => { window.__cwErr.push('console.error: ' + a.map(String).join(' ').slice(0, 200)); ce(...a); };
  }
  return 'hooked';
})()