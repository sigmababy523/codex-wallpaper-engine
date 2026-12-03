(async () => {
  await new Promise((r) => setTimeout(r, 900));
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  const cs = body ? getComputedStyle(body) : null;
  return JSON.stringify({
    switching: document.documentElement.classList.contains('cwpe-switching'),
    shadow: cs ? cs.boxShadow : null,
    bg: cs ? cs.backgroundColor : null,
    radius: cs ? cs.borderTopLeftRadius : null,
  });
})()
