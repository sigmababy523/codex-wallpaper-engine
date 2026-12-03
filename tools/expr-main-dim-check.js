(async () => {
  const KEY = 'cwpe-config-v1';
  const before = JSON.parse(localStorage.getItem(KEY) || '{}');
  const c = Object.assign({}, before, { contentDim: 30 });
  localStorage.setItem(KEY, JSON.stringify(c));
  window.__CWPE_APPLY_CONFIG__();
  await new Promise((r) => setTimeout(r, 900));
  const m = document.querySelector('main');
  const withDim = m ? getComputedStyle(m).backgroundColor : null;
  localStorage.setItem(KEY, JSON.stringify(before));
  window.__CWPE_APPLY_CONFIG__();
  await new Promise((r) => setTimeout(r, 600));
  const restored = m ? getComputedStyle(m).backgroundColor : null;
  return JSON.stringify({ withDim, restored });
})()
