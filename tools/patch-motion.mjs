import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');

// 1. 声明几何缓存
const a1 = '  let chromeMoving = false;';
const b1 = '  let chromeMoving = false;\n  let chromeGeom = null;   // 停稳时的标题栏/侧栏几何，动画中直接复用，避免每帧强制重排';
if (!s.includes(a1)) throw new Error('anchor chromeMoving missing');
s = s.replace(a1, b1);

// 2. 动画中走轻量分支：不读布局、不逐帧重算 clip-path
const from = `    const moving = chromeSw > 0 && Math.abs(sw - chromeSw) > 1;
    chromeSw = sw;
    if (moving) {
      chromeMoving = true;
      clearTimeout(chromeSettle);
      chromeSettle = setTimeout(function () { chromeMoving = false; chromeMemo = ''; syncChrome(true); try { ensureNativeEntry(); } catch { /* ignore */ } glassSyncLater(320); }, 160);
    }
    const tb = $('[data-app-shell-titlebar="true"]');
    const menu = $('[class*="ApplicationMenuTopBar"]');
    const bottom = Math.max(tb ? tb.getBoundingClientRect().bottom : 0, menu ? menu.getBoundingClientRect().bottom : 0, 36);
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const blur = (Number(c.glassBlur) || 12) + 10;
    const ch = Math.round(bottom) || 90;
    const asideEl = $('aside.app-shell-left-panel');
    const asideTop = asideEl ? Math.round(asideEl.getBoundingClientRect().top) : ch;
    const rTop = col ? Math.max(0, Math.min(asideTop, h - 1)) : ch;`;
const to = `    const moving = chromeSw > 0 && Math.abs(sw - chromeSw) > 1;
    chromeSw = sw;
    if (moving) { chromeMoving = true; clearTimeout(chromeSettle); }
    // 动画中不读布局：几何用停稳时缓存的那份，省掉每帧 getBoundingClientRect 强制的重排
    if (!moving || !chromeGeom) {
      const tb = $('[data-app-shell-titlebar="true"]');
      const menu = $('[class*="ApplicationMenuTopBar"]');
      const bottom = Math.max(tb ? tb.getBoundingClientRect().bottom : 0, menu ? menu.getBoundingClientRect().bottom : 0, 36);
      const asideEl = $('aside.app-shell-left-panel');
      chromeGeom = {
        bottom: Math.round(bottom) || 90,
        asideTop: asideEl ? Math.round(asideEl.getBoundingClientRect().top) : (Math.round(bottom) || 90),
      };
    }
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const blur = (Number(c.glassBlur) || 12) + 10;
    const ch = chromeGeom.bottom;
    const rTop = col ? Math.max(0, Math.min(chromeGeom.asideTop, h - 1)) : ch;`;
if (!s.includes(from)) throw new Error('anchor applyChrome block missing');
s = s.replace(from, to);

// 3. 动画分支本体
const a3 = `    const memo = [w, h, ch, rTop, sw, r, alpha.toFixed(3), blur, band ? 1 : 0, col ? 1 : 0].join('|');`;
const b3 = `    if (moving) {
      // 拖动中：用 width + 圆角代替逐帧重算的 clip-path，模糊降到 12px（重绘整块成本的七成）；
      // 停稳 160ms 后按最终几何画一次带内凹圆角的整块玻璃。
      chromeSettle = setTimeout(function () { chromeMoving = false; chromeMemo = ''; chromeGeom = null; syncChrome(true); try { ensureNativeEntry(); } catch { /* ignore */ } glassSyncLater(320); }, 160);
      root.style.setProperty('--cwpe-chrome-h', ch + 'px');
      root.style.setProperty('--cwpe-side-w', sw + 'px');
      root.style.setProperty('--cwpe-plate-bg', 'rgba(' + glassRgb() + ', ' + alpha.toFixed(3) + ')');
      root.style.setProperty('--cwpe-plate-blur', Math.min(blur, 12) + 'px');
      const plate0 = document.getElementById('cwpe-plate');
      if (plate0 && c.glass && !state.native) {
        plate0.style.display = '';
        plate0.style.clipPath = 'none';
        plate0.style.webkitClipPath = 'none';
        plate0.style.borderRadius = '0 0 ' + r + 'px 0';
        plate0.style.width = sw + 'px';
        plate0.style.height = h + 'px';
      }
      return;
    }
    const memo = [w, h, ch, rTop, sw, r, alpha.toFixed(3), blur, band ? 1 : 0, col ? 1 : 0].join('|');`;
if (!s.includes(a3)) throw new Error('anchor memo missing');
s = s.replace(a3, b3);

fs.writeFileSync(p, s);
console.log('patched', s.length);