(function () {
  var p = document.querySelector('.cwpe-panel');
  var d = p && p.querySelector('.cwpe-del');
  if (!d) return 'no-del';
  var id = d.getAttribute('data-del');
  d.click();
  var cfg = {};
  try { cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}'); } catch (e) {}
  return JSON.stringify({
    clicked: id,
    hidden: cfg.cwpeHidden,
    still: !!p.querySelector('[data-del="' + id + '"]'),
    items: p.querySelectorAll('#cwpe-grid .cwpe-item').length,
  });
})()