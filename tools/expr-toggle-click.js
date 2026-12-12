(function () {
  var b = document.querySelector('.cwpe-entry');
  var p = document.querySelector('.cwpe-panel');
  var before = p ? p.hidden : null;
  if (b) b.click();
  var mid = p ? p.hidden : null;
  setTimeout(function () { }, 0);
  return JSON.stringify({ entry: !!b, panelExists: !!p, before: before, after: mid, connected: b ? b.isConnected : false });
})()