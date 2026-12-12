(function () {
  const p = document.querySelector('.cwpe-panel');
  if (p && p.hidden) { const e = document.querySelector('[data-cwpe-entry]'); if (e) e.click(); }
  const tab = Array.from(document.querySelectorAll('.cwpe-tabs button')).find((b) => (b.textContent || '').trim() === '壁纸');
  if (!tab) return 'no-tab';
  tab.click();
  return JSON.stringify({ hiddenAfter: document.querySelector('.cwpe-panel').hidden, paneOn: tab.dataset.on, wallHidden: document.querySelector('.cwpe-pane[data-pane="wall"]').hidden });
})()
