(() => {
  const set = (key, v) => {
    const i = document.querySelector('#cwpe-radiusbox input[data-key="' + key + '"]');
    if (!i) return false;
    i.value = String(v);
    i.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  const val = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).borderTopLeftRadius : 'none'; };
  set('cwpeRadiusSidebar', 30); set('cwpeRadiusComposer', 40); set('cwpeMsgRadius', 28); set('cwpeBubbleRadius', 8);
  const after = {
    asideBR: (() => { const a = document.querySelector('aside.app-shell-left-panel'); return a ? getComputedStyle(a).borderBottomRightRadius : 'none'; })(),
    composer: val('[class*="ComposerLayoutBody"]'),
    card: val('[data-local-conversation-final-assistant="true"]'),
    bubble: val('[data-user-message-bubble]'),
  };
  document.querySelectorAll('#cwpe-radiusbox .cwpe-reset').forEach(function (b) { b.click(); });
  const reset = {
    asideBR: (() => { const a = document.querySelector('aside.app-shell-left-panel'); return a ? getComputedStyle(a).borderBottomRightRadius : 'none'; })(),
    composer: val('[class*="ComposerLayoutBody"]'),
  };
  return JSON.stringify({ after, reset }, null, 1);
})()
