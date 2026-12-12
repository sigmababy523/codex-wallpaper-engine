(() => {
  const panel = document.querySelector('.cwpe-panel');
  if (!panel) return 'no-panel';
  const wasHidden = panel.hidden;
  if (wasHidden) panel.hidden = false;
  const play = panel.querySelector('[data-act="play"]');
  if (play) play.click();
  panel.hidden = wasHidden;
  return JSON.stringify({ toggledPlay: !!play, prevHidden: wasHidden });
})()