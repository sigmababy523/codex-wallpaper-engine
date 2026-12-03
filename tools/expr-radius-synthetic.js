(() => {
  const mk = (attr) => {
    const d = document.createElement('div');
    d.setAttribute(attr, attr === 'bubble' ? '' : 'true');
    if (attr === 'bubble') { d.setAttribute('data-user-message-bubble', ''); }
    d.style.cssText = 'position:fixed;left:-9999px;top:0;width:8px;height:8px';
    document.body.appendChild(d);
    return d;
  };
  const card = mk('data-local-conversation-final-assistant');
  const bubble = document.createElement('div');
  bubble.setAttribute('data-user-message-bubble', '');
  bubble.style.cssText = 'position:fixed;left:-9999px;top:0;width:8px;height:8px';
  document.body.appendChild(bubble);
  if (window.__CWPE_ENFORCE_R) window.__CWPE_ENFORCE_R();
  const out = {
    card: getComputedStyle(card).borderTopLeftRadius,
    bubble: getComputedStyle(bubble).borderTopLeftRadius,
  };
  card.remove(); bubble.remove();
  return JSON.stringify(out);
})()
