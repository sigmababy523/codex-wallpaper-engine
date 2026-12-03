(() => {
  const key = 'cwpe-config-v1';
  return JSON.stringify({ stored: JSON.parse(localStorage.getItem(key) || '{}') });
})()
