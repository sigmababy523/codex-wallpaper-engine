(() => {
  const KEY = 'cwpe-config-v1';
  const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
  const before = {
    composerRoot: getComputedStyle(document.querySelector('[class*="ComposerLayoutRoot"]')).borderTopLeftRadius,
    composerBody: getComputedStyle(document.querySelector('[class*="ComposerLayoutBody"]')).borderTopLeftRadius,
    aside: getComputedStyle(document.querySelector('aside.app-shell-left-panel')).borderBottomRightRadius,
  };
  const card = document.querySelector('[data-local-conversation-final-assistant="true"]');
  const bubble = document.querySelector('[data-user-message-bubble]');
  before.card = card ? getComputedStyle(card).borderTopLeftRadius : 'no-card';
  before.bubble = bubble ? getComputedStyle(bubble).borderTopLeftRadius : 'no-bubble';
  // 把四个圆角都写成极端值，看哪些面真的跟着变
  const probe = Object.assign({}, raw, { cwpeRadiusSidebar: 8, cwpeRadiusComposer: 34, cwpeMsgRadius: 34, cwpeBubbleRadius: 34, cwpeRadius: true });
  localStorage.setItem(KEY, JSON.stringify(probe));
  return JSON.stringify({ before }, null, 1);
})()
