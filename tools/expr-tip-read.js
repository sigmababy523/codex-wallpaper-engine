(() => {
  const t = document.querySelector('.Tooltip-sLfqIo');
  return JSON.stringify({
    present: !!t,
    delay: window.__tipAt === null ? null : Math.round(window.__tipAt - window.__tipT0),
    txt: t ? (t.textContent || '').trim() : null,
    rect: t ? [Math.round(t.getBoundingClientRect().left), Math.round(t.getBoundingClientRect().top), Math.round(t.getBoundingClientRect().width), Math.round(t.getBoundingClientRect().height)] : null,
  });
})()