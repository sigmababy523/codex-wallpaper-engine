(() => {
  const id = 'cwpe-entry-hover-test';
  let st = document.getElementById(id);
  if (st) { st.remove(); return 'removed'; }
  st = document.createElement('style');
  st.id = id;
  st.textContent = '[data-cwpe-entry]:hover, [data-cwpe-entry]:focus-visible { background: transparent !important; }';
  document.head.appendChild(st);
  return 'added';
})()