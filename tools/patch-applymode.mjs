import fs from 'node:fs';

const p = 'src/wallpaper-page.src.js';
let s = fs.readFileSync(p, 'utf8');

const from = `  function applyMode(mode) {
    if (mode === 'glass') {
      if (state.native) { exitNative(); }
      else {
        saveCfg({
          glass: true, cwpeWallpaper: true, cwpeRadius: true, cwpeGlassPanels: true,
          cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
        });
        ensureStyle(); ensureChat(); refreshAll();
      }
    } else {
      enterNative();
    }
    ensureStyle(); syncModeSeg(); syncBadges();
  }`;
const to = `  function applyMode(mode) {
    const empty = cfg().cwpeWallpaper === false || window.__CWPE_NATIVE__ === true;
    if (mode === 'glass') {
      if (empty) exitNative();
      else {
        saveCfg({
          glass: true, cwpeWallpaper: true, cwpeRadius: true, cwpeGlassPanels: true,
          cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
        });
        ensureStyle(); ensureChat(); refreshAll();
      }
      try { ensurePlates(); syncChrome(true); glassSyncLater(120); } catch { /* ignore */ }
    } else {
      enterNative();
    }
    ensureStyle(); syncModeSeg(); syncBadges();
  }`;
if (!s.includes(from)) throw new Error('anchor applyMode missing');
s = s.replace(from, to);

fs.writeFileSync(p, s);
console.log('patched', s.length);