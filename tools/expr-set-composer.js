(() => {
  const KEY = 'cwpe-config-v1';
  const c = JSON.parse(localStorage.getItem(KEY) || '{}');
  c.cwpeComposerAlpha = 52;   // 看得见后面的模糊色块，读不出字
  c.cwpeComposerBlur = 26;
  localStorage.setItem(KEY, JSON.stringify(c));
  return JSON.stringify({ alpha: c.cwpeComposerAlpha, blur: c.cwpeComposerBlur });
})()
