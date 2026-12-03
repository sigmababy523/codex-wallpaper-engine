(() => {
  const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}');
  const st = document.getElementById('cwpe-style');
  const css = st ? st.textContent : '';
  const radiusRules = (css.match(/cwpe-radius[^{]*\{[^}]*\}/g) || []).slice(0, 6);
  return JSON.stringify({ cfg, radiusRuleCount: (css.match(/cwpe-radius/g) || []).length, sample: radiusRules }, null, 1).slice(0, 2000);
})()
