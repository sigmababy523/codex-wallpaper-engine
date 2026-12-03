(() => {
  const items = [...document.querySelectorAll('aside a, aside button, aside [role="button"], aside [role="link"]')]
    .map((el) => ({ tag: el.tagName, txt: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 28), href: el.getAttribute('href') || '' }))
    .filter((x) => x.txt);
  return JSON.stringify({ path: location.pathname, items: items.slice(0, 24) });
})()
