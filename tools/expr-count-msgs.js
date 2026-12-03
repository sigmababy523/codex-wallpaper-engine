(() => {
  return JSON.stringify({
    cards: document.querySelectorAll('[data-local-conversation-final-assistant="true"]').length,
    bubbles: document.querySelectorAll('[data-user-message-bubble]').length,
    aside: !!document.querySelector('aside.app-shell-left-panel'),
  });
})()
