(() => {
  const els = Array.from(document.querySelectorAll('[class*="cwpe-"]')).slice(0, 10);
  return JSON.stringify(els.map(function (e) {
    return { tag: e.tagName, cls: String(e.className).slice(0, 40), id: e.id };
  }), null, 1);
})()
