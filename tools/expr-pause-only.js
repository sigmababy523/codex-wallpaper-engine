(async () => {
  document.querySelector('#cwpe-fps [data-fps="pause"]').click();
  await new Promise((r) => setTimeout(r, 1500));
  const v = document.querySelector('#cwpe-layer video');
  return JSON.stringify({ paused: v ? v.paused : null });
})()
