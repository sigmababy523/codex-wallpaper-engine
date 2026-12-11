(async () => {
  const fab = document.querySelector('.cwpe-fab');
  if (fab) fab.click();
  await new Promise((r) => setTimeout(r, 350));
  const p = document.querySelector('.cwpe-panel');
  if (!p) return 'nopanel';
  const t = p.querySelectorAll('.cwpe-tab')[0];
  t.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 600));
  const it = p.querySelector('.cwpe-item');
  const g = p.querySelector('.cwpe-grid');
  const a = document.querySelector('[data-local-conversation-final-assistant="true"]');
  const u = document.querySelector('[data-user-message-bubble]');
  const cs = (el) => (el ? getComputedStyle(el) : null);
  return JSON.stringify({
    cols: g ? getComputedStyle(g).gridTemplateColumns : null,
    item: it ? it.getBoundingClientRect().toJSON() : null,
    abdf: a ? cs(a).backdropFilter : null,
    ubdf: u ? cs(u).backdropFilter : null,
    glassy: document.documentElement.classList.contains('cwpe-glass'),
    layer: !!document.getElementById('cwpe-layer'),
    playing: !!(window.__CWPE_DEBUG__ && 1),
  });
})()