(() => {
  const chat = document.getElementById('cwpe-chat');
  const all = chat ? chat.textContent : '';
  const rules = (all.match(/[^{}]+\{[^}]*\}/g) || []).map(s => s.trim().slice(0, 110));
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  const out = { chatRuleCount: rules.length, rules;
    bodyCls: body ? body.className.slice(0, 90) : null,
    bodyRadius: body ? getComputedStyle(body).borderTopLeftRadius : null,
    bodyMatchesRadiusRule: body ? body.matches('html.cwpe-radius.cwpe-radius.cwpe-radius [class*="ComposerLayoutBody"]') : null,
  };
  return JSON.stringify(out, null, 1).slice(0, 2200);
})()
