(() => {
  const body = document.querySelector('[class*="ComposerLayoutBody"]');
  return JSON.stringify({ after5s: getComputedStyle(body).borderTopLeftRadius, inline: body.getAttribute('style').slice(0, 60) });
})()
