(() => {
  const aside = document.querySelector('aside.app-shell-left-panel');
  const cs = aside ? getComputedStyle(aside) : null;
  const matched = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules || [])) {
      if (!r.selectorText || !r.style) continue;
      if (!/app-shell-left-panel/.test(r.selectorText)) continue;
      let hit = false;
      try { hit = aside ? aside.matches(r.selectorText) : false } catch { hit = false }
      matched.push({ sel: r.selectorText.slice(0, 80), radius: r.style.borderRadius || r.style.borderTopLeftRadius || '-', important: r.style.getPropertyPriority('border-radius') || r.style.getPropertyPriority('border-top-left-radius') || '', matches: hit });
    }
  }
  return JSON.stringify({
    inline: aside ? aside.getAttribute('style') : null,
    computed: cs ? { tl: cs.borderTopLeftRadius, br: cs.borderBottomRightRadius } : null,
    matched,
  }, null, 1).slice(0, 1800);
})()
