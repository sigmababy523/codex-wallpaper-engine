(() => {
  const card = [...document.querySelectorAll('[class*="summary-panel"]')].find((e) => e.getBoundingClientRect().height > 60);
  const head = card ? card.querySelector('header, [class*="sticky"]') : null;
  const pseudo = head ? getComputedStyle(head, '::before') : null;
  const bodies = [...document.querySelectorAll('[class*="ComposerLayoutBody"]')].map((n) => {
    const cs = getComputedStyle(n);
    return { w: Math.round(n.getBoundingClientRect().width), bg: cs.backgroundColor, blur: (cs.backdropFilter || 'none').slice(0, 30) };
  });
  return JSON.stringify({
    url: location.pathname,
    card: card ? { w: Math.round(card.getBoundingClientRect().width), h: Math.round(card.getBoundingClientRect().height), mark: card.dataset.cwpeGlassPanel || null } : null,
    headerPseudoBg: pseudo ? pseudo.backgroundColor : null,
    headerPseudoImg: pseudo ? (pseudo.backgroundImage === 'none' ? 'none' : 'has-img') : null,
    bodies,
  });
})()
