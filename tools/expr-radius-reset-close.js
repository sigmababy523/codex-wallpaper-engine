(() => {
  const rows = Array.from(document.querySelectorAll('#cwpe-radiusbox .cwpe-reset'));
  rows.forEach(function (b) { b.click(); });
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  const aside = document.querySelector('aside.app-shell-left-panel');
  const p = document.querySelector('.cwpe-panel'); if (p) p.hidden = true;
  return JSON.stringify({
    composer: getComputedStyle(body).borderTopLeftRadius,
    aside: aside ? getComputedStyle(aside).borderBottomRightRadius : null,
  });
})()
