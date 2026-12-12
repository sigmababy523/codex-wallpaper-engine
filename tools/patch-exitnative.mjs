import fs from 'node:fs';

const p = 'src/wallpaper-page.src.js';
let s = fs.readFileSync(p, 'utf8');

const from = `  function exitNative() {
    const wasFull = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false && !state.native;
    saveCfg({
      cwpeWallpaper: true, glass: true, cwpeRadius: true, cwpeGlassPanels: true,
      cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
    }); state.native = false; setNativeFlag(false);
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    ensureStyle(); buildUi(); refreshAll(); startParallax(); window.__CWPE_BOOTED__ = true; window.__CWPE_NATIVE__ = false;
    return wasFull ? 'already-wallpaper' : 'wallpaper';
  }`;
const to = `  function exitNative() {
    const wasFull = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false && !state.native;
    saveCfg({
      cwpeWallpaper: true, glass: true, cwpeRadius: true, cwpeGlassPanels: true,
      cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
    }); state.native = false; setNativeFlag(false);
    // 状态先落地，再重建：任一步抛错都不能把「已回到液态玻璃」的标记留在半路
    window.__CWPE_NATIVE__ = false; window.__CWPE_BOOTED__ = true;
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    try { ensureStyle(); } catch { /* ignore */ }
    try { buildUi(); } catch { /* ignore */ }
    try { refreshAll(); } catch { /* ignore */ }
    try { startParallax(); } catch { /* ignore */ }
    try { ensurePlates(); syncChrome(true); glassSyncLater(120); } catch { /* ignore */ }
    return wasFull ? 'already-wallpaper' : 'wallpaper';
  }`;
if (!s.includes(from)) throw new Error('anchor exitNative missing');
s = s.replace(from, to);

const a2 = `    ensureStyle(); ensureChat(); refreshAll(); syncAllPanes(); window.__CWPE_NATIVE__ = true;`;
const b2 = `    ensureStyle(); ensureChat(); refreshAll(); syncAllPanes(); window.__CWPE_NATIVE__ = true;
    try { syncChrome(true); } catch { /* ignore */ }`;
if (!s.includes(a2)) throw new Error('anchor enterNative missing');
s = s.replace(a2, b2);

fs.writeFileSync(p, s);
console.log('patched', s.length);