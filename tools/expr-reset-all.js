(() => {
  const rows = Array.from(document.querySelectorAll('.cwpe-reset'));
  const out = [];
  for (const btn of rows) {
    const row = btn.parentElement;
    const input = row.querySelector('input[type="range"]');
    const outEl = row.querySelector('output');
    const key = input.dataset.key;
    const label = row.querySelector('span').textContent;
    input.value = String(Number(input.max));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const hi = outEl.textContent;
    btn.click();
    out.push({ label, key, hi, reset: outEl.textContent, title: btn.title });
  }
  return JSON.stringify(out, null, 1);
})()
