(() => {
  const el = document.querySelector('[class*="ComposerLayoutBody"]');
  const hits = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules || [])) {
      if (!r.style || !r.selectorText) continue;
      const v = r.style.borderRadius || r.style.borderTopLeftRadius;
      if (!v) continue;
      let m = false; try { m = el.matches(r.selectorText); } catch { m = false; }
      if (!m) continue;
      hits.push({ sel: r.selectorText.slice(0, 90), v, imp: r.style.getPropertyPriority('border-radius') || r.style.getPropertyPriority('border-top-left-radius') || '' });
    }
  }
  return JSON.stringify({ hits, inline: el.getAttribute('style') }, null, 1);
})()
