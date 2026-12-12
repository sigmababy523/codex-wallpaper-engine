(() => {
  const out = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    const walk = (list) => {
      for (const r of list) {
        if (r.cssRules) { walk(r.cssRules); continue; }
        const sel = r.selectorText || '';
        if (sel.includes('Button-') && sel.includes('hover')) out.push(sel + ' { ' + r.style.cssText.slice(0, 220) + ' }');
      }
    };
    walk(rules);
    if (out.length > 12) break;
  }
  return JSON.stringify(out.slice(0, 12));
})()