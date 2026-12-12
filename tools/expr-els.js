(function () {
  const has = (s) => !!document.querySelector(s);
  const plate = document.getElementById('cwpe-plate');
  return JSON.stringify({
    assistant: has('[data-local-conversation-final-assistant="true"]'),
    userBubble: has('[data-user-message-bubble]'),
    composer: has('[class*="ComposerLayoutBody"]'),
    layer: !!document.getElementById('cwpe-layer'),
    plate: plate ? getComputedStyle(plate).display : 'absent',
    flat: !!document.getElementById('cwpe-plate-flat'),
    main: !!document.querySelector('main'),
    url: location.href,
  });
})()