(() => {
  const p = document.getElementById('cwpe-panel');
  if (p) { p.hidden = false; }
  const tabs = Array.from(document.querySelectorAll('[data-tab]')).map(b => b.getAttribute('data-tab') + ':' + b.textContent);
  const panes = Array.from(document.querySelectorAll('[data-pane]')).map(x => x.getAttribute('data-pane'));
  const rows = document.querySelectorAll('#cwpe-lookbox .cwpe-reset').length + ' / ' + document.querySelectorAll('.cwpe-reset').length;
  return JSON.stringify({ tabs, panes, resetButtons: rows });
})()
