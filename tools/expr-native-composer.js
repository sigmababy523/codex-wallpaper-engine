(function () {
  const get = () => {
    const el = document.querySelector('[class*="ComposerLayoutBody"]');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, bgi: cs.backgroundImage.slice(0, 40), bdf: cs.backdropFilter, cls: String(el.className).slice(0, 90) };
  };
  const before = get();
  const nat = window.__CWPE_RESTORE_NATIVE__ && window.__CWPE_RESTORE_NATIVE__();
  const nativeBg = get();
  const back = window.__CWPE_RESTORE_WALLPAPER__ && window.__CWPE_RESTORE_WALLPAPER__();
  const after = get();
  return JSON.stringify({ nat: nat, back: back, before: before, native: nativeBg, after: after });
})();