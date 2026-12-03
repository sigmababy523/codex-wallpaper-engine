(() => {
  document.querySelector('[data-tab="look"]').click();
  const pane = document.querySelector('[data-pane="look"]');
  pane.scrollTop = pane.scrollHeight;
  const labels = Array.from(document.querySelectorAll('[data-pane="look"] .cwpe-crow span')).map(s => s.textContent);
  const sects = Array.from(document.querySelectorAll('[data-pane="look"] .cwpe-sect')).map(s => s.textContent);
  return JSON.stringify({ sects, labels });
})()
