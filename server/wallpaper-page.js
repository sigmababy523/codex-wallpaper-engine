// 注入到 Codex 页面的壁纸客户端（由 injector.mjs 通过 CDP 注入，不依赖 Codex++ 扩展系统）。
(() => {
  'use strict';
  if (window.__CWPE_ACTIVE__) return;
  window.__CWPE_ACTIVE__ = true;
  const GEN = (window.__CWPE_GEN__ || 0) + 1;
  window.__CWPE_GEN__ = GEN;
  const alive = () => window.__CWPE_GEN__ === GEN;
  const every = (fn, ms) => {
    const id = setInterval(() => { if (!alive()) { clearInterval(id); return; } fn(); }, ms);
    return id;
  };
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => root.querySelectorAll(sel);
  const mk = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  const put = (host, ...kids) => { host.append(...kids); return host; };
  const imp = (el, map) => { for (const k in map) el.style.setProperty(k, map[k], 'important'); return el; };
  const PORT = 9327;
  const BASE = 'http://127.0.0.1:' + PORT;
  const API = (p) => BASE + p;
  const LAYER_ID = 'cwpe-layer';
  const STYLE_ID = 'cwpe-style';
  const CHAT_STYLE_ID = 'cwpe-chat';
  const SPEC = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';
  const SPEC5 = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';

  const state = {
    inventory: null, settings: {}, current: null, playing: true, visible: true,
    slides: { timer: 0, index: 0, images: [] },
    panelOpen: false,
    pane: 'wall',     // 面板当前页签：wall / look / radius
    native: false,    // true = 硬撤（CLI 逃生口）：壁纸层/按钮全没了，只留小胶囊
    fpsTarget: 0,     // 壁纸帧率上限（0 = 跟显示器）
    libFilter: 'all', // 壁纸库筛选：'all' | 'fav'
  };

  // ── 配置（本地，可在面板里改） ──────────────────────────────────────────────
  const CFG_KEY = 'cwpe-config-v1';
  const defaults = {
    glass: true, glassAlpha: 62, glassBlur: 12,
    contentDim: 0,    // 主内容区暗色蒙版（0 = 壁纸全透出）
    wallDim: 0,       // 只压壁纸这一层
    volume: 0, fit: 'cover', slidesSeconds: 30,
    pauseOnHidden: true,
    cwpeMsgAlpha: 50, cwpeMsgRadius: 18,
    cwpeBubbleAlpha: 50, cwpeBubbleBlur: 10, cwpeBubbleRadius: 16,
    cwpeParallax: true, cwpeParallaxDepth: 60, cwpeParallaxSmooth: 90,
    cwpeWallpaperFps: 'max',      // 'pause' | '15' | '30' | '60' | 'max'
    cwpeWallpaperMaxWidth: 0,     // 抽帧副本最大宽度（0 = 原分辨率）
    cwpeTutorialDone: false,
    cwpeGlassColor: '#16161a', cwpeGlassFidelity: 100,
    cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
    cwpeGlassCards: true, cwpeGlassBubbles: true,
    cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    cwpeWallpaper: true, cwpeRadius: true,
    cwpeFavs: [],
    cwpeGlassPanels: true, cwpePanelAlpha: 62, cwpeRightPanelAlpha: 0,
  };
  function cfg() {
    try { return Object.assign({}, defaults, JSON.parse(localStorage.getItem(CFG_KEY) || '{}')); }
    catch { return Object.assign({}, defaults); }
  }
  function saveCfg(patch) {
    const next = Object.assign(cfg(), patch);
    try { localStorage.setItem(CFG_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  }

  // ── 一键原生 ────────────────────────────────────────────────────────────
  const NATIVE_KEY = 'cwpe-native';
  const nativeWanted = () => { try { return localStorage.getItem(NATIVE_KEY) === '1'; } catch { return false; } };
  const setNativeFlag = (on) => {
    try { if (on) localStorage.setItem(NATIVE_KEY, '1'); else localStorage.removeItem(NATIVE_KEY); }
    catch { /* ignore */ }
  };

  // ── 样式 ──────────────────────────────────────────────────────────────
  function cssText() {
    const c = cfg();
    const rgb = glassRgb();
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const blur = (Number(c.glassBlur) || 12) + 'px';
    const bg = `rgba(${rgb}, ${alpha.toFixed(3)})`;
    const mainDim = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const mainBgCss = `rgba(8, 8, 12, ${mainDim.toFixed(3)})`;
    const cAlpha = Number(c.cwpeComposerAlpha ?? 78) / 100;
    const cBlur = Number(c.cwpeComposerBlur ?? 26);
    const cBg = `rgba(${rgb}, ${cAlpha.toFixed(3)})`;
    return `#${LAYER_ID}{position: fixed !important;inset: 0 !important;width: 100vw !important;height: 100vh !important;z-index: -1 !important;overflow: hidden !important;pointer-events: none !important;background: transparent !important;}
#${LAYER_ID}[hidden]{display: none !important;}
#${LAYER_ID} > video, #${LAYER_ID} > img, #${LAYER_ID} > iframe, #${LAYER_ID} > .cwpe-slide{position: absolute !important;inset: 0 !important;width: 100% !important;height: 100% !important;border: 0 !important;margin: 0 !important;padding: 0 !important;}
#${LAYER_ID} > .cwpe-slide{transition: opacity 900ms ease !important;opacity: 0 !important;}
#${LAYER_ID} > .cwpe-slide.cwpe-on{opacity: 1 !important;}

#${LAYER_ID}::after{content: "" !important;position: absolute !important;inset: 0 !important;z-index: 2 !important;pointer-events: none !important;background: rgba(0, 0, 0, var(--cwpe-wall-dim, 0)) !important;}
html.cwpe-on, html.cwpe-on body{background: transparent !important;}

#${LAYER_ID} > #cwpe-plate, #${LAYER_ID} > #cwpe-plate-l, #${LAYER_ID} > #cwpe-plate-c{transform: none !important;}
#cwpe-plate{position:absolute !important;left:0 !important;top:0 !important;width:100% !important;height:var(--cwpe-chrome-h, 90px) !important;z-index:3 !important;pointer-events:none !important;background:var(--cwpe-plate-bg, rgba(255,255,255,.14)) !important;backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;-webkit-backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;}
#cwpe-plate-l{position:absolute !important;left:0 !important;top:var(--cwpe-chrome-h, 90px) !important;width:var(--cwpe-side-w, 336px) !important;bottom:0 !important;z-index:3 !important;pointer-events:none !important;background:var(--cwpe-plate-bg, rgba(255,255,255,.14)) !important;backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;-webkit-backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;border-radius:0 0 var(--cwpe-side-r, 18px) 0 !important;}

#cwpe-plate-c{position:absolute !important;left:var(--cwpe-side-w, 336px) !important;top:var(--cwpe-chrome-h, 90px) !important;width:var(--cwpe-side-r, 18px) !important;height:var(--cwpe-side-r, 18px) !important;z-index:3 !important;pointer-events:none !important;background:var(--cwpe-plate-bg, rgba(255,255,255,.14)) !important;backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;-webkit-backdrop-filter:blur(var(--cwpe-plate-blur, 20px)) saturate(140%) !important;-webkit-mask-image:radial-gradient(circle at 100% 100%, transparent calc(var(--cwpe-side-r, 18px) - 1px), #000 var(--cwpe-side-r, 18px)) !important;mask-image:radial-gradient(circle at 100% 100%, transparent calc(var(--cwpe-side-r, 18px) - 1px), #000 var(--cwpe-side-r, 18px)) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([data-app-shell-titlebar="true"], [class*="ApplicationMenuTopBar"], [class*="h-toolbar-sm"], [class*="ActionBar"]){background:transparent !important;background-image:none !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;box-shadow:none !important;border-color:transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel{background:transparent !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border-radius:0 0 var(--cwpe-side-r, 18px) 0 !important;}
html.cwpe-glass body{background: transparent !important;}
${c.cwpeGlassSidebar === false ? '' : `html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel {
  background: ${bg} !important; backdrop-filter: blur(${blur}) saturate(140%) !important;
  -webkit-backdrop-filter: blur(${blur}) saturate(140%) !important;
  border-radius: 0 ${Math.max(0, Math.min(40, Number(c.cwpeRadiusSidebar) || 0))}px ${Math.max(0, Math.min(40, Number(c.cwpeRadiusSidebar) || 0))}px 0 !important;
  overflow: hidden !important;
}`} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class*="ApplicationMenuTopBar"], [class*="ActionBar"] ){background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]){background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutRoot"]{background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;border: 0 !important;box-shadow: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="surface-nr8PSS"]{background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="background-uNUrfY"][class*="fade-"]{background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="overflow-clip"][class*="text-default"], [class*="overflow-clip"][class*="min-w-0"]){background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class*="ComposerRegion"], [class*="ComposerPosition"], [class*="ComposerChrome"], [class*="ComposerFooter"], [class*="home-composer-layout"] ){background-color: transparent !important;background-image: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"]){background-color: transparent !important;background-image: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"])::before, html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"])::after{background-color: transparent !important;background-image: none !important;box-shadow: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ApplicationMenuTopBar"], [class*="ApplicationMenuTopBar"] *, [class*="ActionBar"], [class*="ActionBar"] *){background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main{clip-path: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]{background: ${cBg} !important;background-image: linear-gradient(180deg, rgba(255, 255, 255, .10), rgba(255, 255, 255, .02) 40%, rgba(0, 0, 0, .16)) !important;backdrop-filter: blur(${cBlur}px) saturate(150%) !important;-webkit-backdrop-filter: blur(${cBlur}px) saturate(150%) !important;box-shadow: inset 0 1px 0 rgba(255, 255, 255, .50), inset 0 -1px 0 rgba(255, 255, 255, .08), inset 1px 0 0 rgba(255, 255, 255, .14), inset -1px 0 0 rgba(255, 255, 255, .14), 0 6px 18px rgba(0, 0, 0, .28) !important;border: 1px solid rgba(255, 255, 255, .16) !important;will-change: auto !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]::after{content: "" !important;position: absolute !important;inset: 0 !important;border-radius: inherit !important;pointer-events: none !important;z-index: -1 !important;background: radial-gradient(130% 74% at 50% -28%, rgba(255, 255, 255, .22), rgba(255, 255, 255, 0) 62%), linear-gradient(180deg, rgba(255, 255, 255, .07), rgba(255, 255, 255, 0) 20%) !important;box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .08) !important;}
html.cwpe-switching.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]{box-shadow: inset 0 1px 0 rgba(255, 255, 255, .50), inset 0 -1px 0 rgba(255, 255, 255, .08), inset 1px 0 0 rgba(255, 255, 255, .14), inset -1px 0 0 rgba(255, 255, 255, .14) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main:is(.main-surface,[data-app-shell-main-surface],[class*="MainContentSurface"]){background: ${mainBgCss} !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class~="bg-surface"][class~="rounded-s-xl-base"], [class~="bg-surface"][class~="inset-y-0"][class~="end-0"] ){background: transparent !important;background-color: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::before, html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::after{background: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="app-shell-content-fade"]{background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}

.cwpe-fab, .cwpe-panel, .cwpe-tbtn, .cwpe-item{box-sizing: border-box !important;}
.cwpe-panel{
  --cwpe-bg: #17171b; --cwpe-card: #1e1e24; --cwpe-line: rgba(255,255,255,.07);
  --cwpe-text: #e9e9ee; --cwpe-muted: #9797a2; --cwpe-accent: #5b8cff;
  position: fixed !important;left: 0 !important;top: 36px !important;bottom: 0 !important;z-index: 2147483001 !important;
  width: min(424px, calc(100vw - 72px)) !important;min-width: 320px !important;min-height: 0 !important;max-height: calc(100vh - 36px) !important;
  display: flex !important;flex-direction: column !important;border-radius: 0 14px 14px 0 !important;overflow: hidden !important;border: 0 !important;
  border-right: 1px solid rgba(255,255,255,.09) !important;background: var(--cwpe-bg) !important;color: var(--cwpe-text) !important;
  box-shadow: 20px 0 56px rgba(0,0,0,.5) !important;isolation: isolate !important;
  font-family: "Segoe UI","Microsoft YaHei UI",system-ui,sans-serif !important;font-size: 12.5px !important;line-height: 1.45 !important;
  -webkit-font-smoothing: antialiased !important;animation: cwpe-panel-in 170ms cubic-bezier(.22,.61,.36,1) !important;}
@keyframes cwpe-panel-in{from{opacity: .3;transform: translateX(-18px);}to{opacity: 1;transform: translateX(0);}}
.cwpe-panel[hidden]{display: none !important;}

.cwpe-panel, .cwpe-panel *, .cwpe-fab, .cwpe-tut-wrap{-webkit-app-region: no-drag !important;}

.cwpe-fab{position: fixed !important;left: 16px !important;bottom: 96px !important;z-index: 2147483000 !important;width: 38px !important;height: 38px !important;
  display: flex !important;align-items: center !important;justify-content: center !important;border-radius: 50% !important;cursor: pointer !important;
  border: 1px solid rgba(255,255,255,.12) !important;background: rgba(30,30,36,.86) !important;color: #e6e6ec !important;
  backdrop-filter: blur(14px) !important;-webkit-backdrop-filter: blur(14px) !important;box-shadow: 0 6px 20px rgba(0,0,0,.45) !important;
  opacity: .9 !important;font-size: 16px !important;line-height: 1 !important;user-select: none !important;transition: opacity 140ms ease, transform 140ms ease, background 140ms ease !important;}
.cwpe-fab:hover{opacity: 1 !important;transform: scale(1.05) !important;background: rgba(40,40,48,.92) !important;}

.cwpe-head{display: flex !important;align-items: center !important;gap: 9px !important;height: 48px !important;flex: 0 0 auto !important;
  padding: 0 10px 0 16px !important;border-bottom: 1px solid var(--cwpe-line) !important;background: var(--cwpe-bg) !important;
  font-size: 13px !important;font-weight: 600 !important;letter-spacing: .01em !important;}
.cwpe-head .sp{flex: 1 !important;}
.cwpe-head .cwpe-tbtn{width: 28px !important;height: 28px !important;border-radius: 7px !important;padding: 0 !important;border-color: transparent !important;background: transparent !important;color: #a9aab4 !important;font-size: 13px !important;}
.cwpe-head .cwpe-tbtn:hover{background: rgba(255,255,255,.08) !important;color: #fff !important;}
.cwpe-dot{width: 7px !important;height: 7px !important;border-radius: 50% !important;background: #c95454 !important;box-shadow: 0 0 0 3px rgba(201,84,84,.14) !important;}
.cwpe-dot.ok{background: #3fa76b !important;box-shadow: 0 0 0 3px rgba(63,167,107,.14) !important;}

.cwpe-tabs{display: flex !important;gap: 2px !important;flex: 0 0 auto !important;padding: 0 12px !important;background: var(--cwpe-bg) !important;
  border-bottom: 1px solid var(--cwpe-line) !important;flex-wrap: nowrap !important;}
.cwpe-tab{position: relative !important;padding: 10px 10px 9px !important;border: 0 !important;border-radius: 0 !important;background: transparent !important;
  color: var(--cwpe-muted) !important;font-size: 12.5px !important;font-family: inherit !important;cursor: pointer !important;
  user-select: none !important;transition: color 120ms ease !important;}
.cwpe-tab:hover{background: transparent !important;color: #d6d7de !important;}
.cwpe-tab[data-on="1"]{background: transparent !important;color: #fff !important;}
.cwpe-tab[data-on="1"]::after{content: "" !important;position: absolute !important;left: 9px !important;right: 9px !important;bottom: -1px !important;
  height: 2px !important;border-radius: 2px 2px 0 0 !important;background: var(--cwpe-accent) !important;}

.cwpe-pane{display: flex !important;flex-direction: column !important;gap: 14px !important;padding: 14px 14px 18px !important;
  min-height: 0 !important;overflow-y: auto !important;overscroll-behavior: contain !important;scrollbar-width: thin !important;}
.cwpe-pane::-webkit-scrollbar{width: 10px !important;}
.cwpe-pane::-webkit-scrollbar-thumb{background: rgba(255,255,255,.14) !important;border-radius: 999px !important;border: 3px solid transparent !important;background-clip: content-box !important;}
.cwpe-pane[hidden]{display: none !important;}
.cwpe-pane[data-pane="wall"]{flex: 1 !important;display: block !important;gap: 0 !important;padding: 0 14px 20px !important;overflow-y: auto !important;scrollbar-gutter: stable !important;}

.cwpe-toolbar{display: flex !important;align-items: center !important;gap: 8px !important;padding: 14px 14px 4px !important;flex-wrap: wrap !important;}
.cwpe-transport{display: flex !important;align-items: center !important;gap: 6px !important;}
.cwpe-icon{width: 32px !important;height: 32px !important;display: inline-flex !important;align-items: center !important;justify-content: center !important;
  padding: 0 !important;border-radius: 9px !important;border: 1px solid var(--cwpe-line) !important;background: #212127 !important;color: #cfd0d8 !important;
  cursor: pointer !important;transition: background 120ms ease, color 120ms ease !important;}
.cwpe-icon:hover{background: #2a2a32 !important;color: #fff !important;}
.cwpe-icon svg{width: 14px !important;height: 14px !important;display: block !important;}
.cwpe-icon-main{width: 36px !important;height: 36px !important;border-radius: 50% !important;background: var(--cwpe-accent) !important;
  border-color: transparent !important;color: #fff !important;box-shadow: 0 4px 12px rgba(91,140,255,.35) !important;}
.cwpe-icon-main:hover{background: #6d99ff !important;color: #fff !important;}
.cwpe-tbtn{display: inline-flex !important;align-items: center !important;justify-content: center !important;padding: 6px 10px !important;
  border-radius: 8px !important;border: 1px solid rgba(255,255,255,.09) !important;background: rgba(255,255,255,.07) !important;color: #c3c4ce !important;
  font-size: 12px !important;font-family: inherit !important;cursor: pointer !important;user-select: none !important;white-space: nowrap !important;
  transition: background 120ms ease, color 120ms ease !important;}
.cwpe-tbtn:hover{background: rgba(255,255,255,.1) !important;color: #fff !important;}
.cwpe-actions{margin-left: auto !important;display: flex !important;align-items: center !important;gap: 6px !important;flex-wrap: wrap !important;justify-content: flex-end !important;}

.cwpe-bar{display: flex !important;gap: 6px !important;padding: 0 !important;flex-wrap: wrap !important;background: transparent !important;}

.cwpe-sec, .cwpe-sect{margin: 16px 0 8px !important;padding: 0 !important;border: 0 !important;font-size: 11px !important;font-weight: 600 !important;
  letter-spacing: .07em !important;color: #7d8290 !important;background: transparent !important;}
.cwpe-card + .cwpe-card{margin-top: 8px !important;}
.cwpe-pane > .cwpe-sec:first-child, .cwpe-pane > .cwpe-sect:first-child{margin-top: 10px !important;}
.cwpe-sec:first-child, .cwpe-sect:first-child{margin-top: 6px !important;}
.cwpe-pane > .cwpe-sect:first-child{margin-top: 2px !important;}

.cwpe-card{display: flex !important;flex-direction: column !important;margin: 0 14px !important;padding: 6px 14px !important;
  background: var(--cwpe-card) !important;border: 1px solid var(--cwpe-line) !important;border-radius: 12px !important;}
.cwpe-card + .cwpe-card{margin-top: 8px !important;}
.cwpe-card[hidden]{display: none !important;}

.cwpe-crow{display: grid !important;grid-template-columns: 84px minmax(0,1fr) 42px 20px !important;align-items: center !important;gap: 10px !important;
  min-height: 36px !important;padding: 6px 0 !important;font-size: 12.5px !important;color: #c8c9d2 !important;
  border-top: 1px solid rgba(255,255,255,.055) !important;margin: 0 !important;}
.cwpe-crow:first-child{border-top: 0 !important;}
.cwpe-crow > span:first-child{overflow: hidden !important;text-overflow: ellipsis !important;white-space: nowrap !important;}
.cwpe-pane input[type="range"]{appearance: none !important;-webkit-appearance: none !important;width: 100% !important;height: 16px !important;
  padding: 0 !important;margin: 0 !important;background: transparent !important;cursor: pointer !important;accent-color: var(--cwpe-accent) !important;}
.cwpe-pane input[type="range"]::-webkit-slider-runnable-track{height: 4px !important;border-radius: 999px !important;
  background: linear-gradient(to right, var(--cwpe-accent) 0 var(--p, 0%), rgba(255,255,255,.16) var(--p, 0%) 100%) !important;}
.cwpe-pane input[type="range"]::-webkit-slider-thumb{-webkit-appearance: none !important;width: 12px !important;height: 12px !important;margin-top: -4px !important;
  border-radius: 50% !important;background: #fff !important;border: 0 !important;box-shadow: 0 1px 3px rgba(0,0,0,.5) !important;
  transition: box-shadow 120ms ease !important;}
.cwpe-pane input[type="range"]:hover::-webkit-slider-thumb{box-shadow: 0 0 0 4px rgba(91,140,255,.24), 0 1px 3px rgba(0,0,0,.5) !important;}
.cwpe-pane input[type="range"]:active::-webkit-slider-thumb{box-shadow: 0 0 0 5px rgba(91,140,255,.3), 0 1px 3px rgba(0,0,0,.5) !important;}
.cwpe-crow output{text-align: right !important;font-size: 11.5px !important;color: var(--cwpe-muted) !important;font-variant-numeric: tabular-nums !important;min-width: 0 !important;}
.cwpe-crow-toggle{grid-template-columns: minmax(0,1fr) auto !important;}
.cwpe-reset{width: 20px !important;height: 20px !important;padding: 0 !important;display: inline-flex !important;align-items: center !important;justify-content: center !important;
  border-radius: 6px !important;border: 1px solid transparent !important;background: transparent !important;color: #6f7180 !important;font-size: 12px !important;cursor: pointer !important;}
.cwpe-reset:hover{color: #fff !important;background: rgba(255,255,255,.08) !important;}

.cwpe-pane input[type="checkbox"]{appearance: none !important;-webkit-appearance: none !important;position: relative !important;width: 34px !important;height: 20px !important;
  min-width: 34px !important;border-radius: 999px !important;background: rgba(255,255,255,.16) !important;cursor: pointer !important;margin: 0 !important;
  transition: background 140ms ease !important;}
.cwpe-pane input[type="checkbox"]::after{content: "" !important;position: absolute !important;top: 2px !important;left: 2px !important;width: 16px !important;height: 16px !important;
  border-radius: 50% !important;background: #fff !important;box-shadow: 0 1px 3px rgba(0,0,0,.45) !important;transition: transform 140ms ease !important;}
.cwpe-pane input[type="checkbox"]:checked{background: var(--cwpe-accent) !important;}
.cwpe-pane input[type="checkbox"]:checked::after{transform: translateX(14px) !important;}

.cwpe-srow{display: grid !important;grid-template-columns: 84px minmax(0,1fr) !important;align-items: center !important;gap: 10px !important;
  min-height: 36px !important;padding: 6px 0 !important;font-size: 12.5px !important;color: #c8c9d2 !important;
  border-top: 1px solid rgba(255,255,255,.055) !important;}
.cwpe-srow:first-child{border-top: 0 !important;}
.cwpe-seg{display: flex !important;gap: 2px !important;padding: 2px !important;border-radius: 8px !important;background: rgba(255,255,255,.05) !important;
  justify-self: start !important;max-width: 100% !important;flex-wrap: wrap !important;}
.cwpe-seg button{border: 0 !important;background: transparent !important;border-radius: 6px !important;padding: 4px 8px !important;color: #a9aab5 !important;
  font: 11.5px/1.25 inherit !important;font-family: inherit !important;cursor: pointer !important;white-space: nowrap !important;transition: background 120ms ease, color 120ms ease !important;}
.cwpe-seg button:hover{color: #e9e9ee !important;}
.cwpe-seg button[data-on="1"]{background: #34343e !important;color: #fff !important;box-shadow: 0 1px 2px rgba(0,0,0,.35) !important;}

.cwpe-fps-note{padding: 8px 0 9px !important;border-top: 1px solid rgba(255,255,255,.055) !important;font-size: 11px !important;color: #84858f !important;}
.cwpe-fps-note[hidden]{display: none !important;}

.cwpe-fps{display: flex !important;gap: 6px !important;flex-wrap: wrap !important;align-items: center !important;padding: 8px 0 !important;}
.cwpe-fps > span{font-size: 12px !important;color: #9a9ba5 !important;}
.cwpe-fps-q{font-size: 12px !important;color: #9a9ba5 !important;margin-left: 4px !important;}
.cwpe-chip{padding: 4px 10px !important;border-radius: 7px !important;border: 1px solid transparent !important;background: rgba(255,255,255,.06) !important;
  color: #b7b8c2 !important;font-size: 11.5px !important;line-height: 16px !important;cursor: pointer !important;font-family: inherit !important;transition: background 120ms ease, color 120ms ease !important;}
.cwpe-chip:hover{background: rgba(255,255,255,.11) !important;color: #fff !important;}
.cwpe-chip[data-on="1"]{border-color: rgba(91,140,255,.55) !important;color: #eaf1ff !important;background: rgba(91,140,255,.18) !important;}

.cwpe-props-wrap{flex: 0 0 auto !important;min-height: 0 !important;border-top: 1px solid rgba(255,255,255,.055) !important;margin: 0 14px !important;
  padding: 6px 14px !important;background: var(--cwpe-card) !important;border: 1px solid var(--cwpe-line) !important;border-radius: 12px !important;}
.cwpe-props-wrap[hidden]{display: none !important;}
.cwpe-props-sum{cursor: pointer !important;user-select: none !important;font-size: 12.5px !important;color: #c8c9d2 !important;padding: 11px 0 !important;
  list-style: none !important;display: flex !important;align-items: center !important;gap: 6px !important;}
.cwpe-props-sum::-webkit-details-marker{display: none !important;}
.cwpe-props-sum::after{content: "" !important;margin-left: auto !important;width: 7px !important;height: 7px !important;border-right: 1.5px solid #8b8c96 !important;
  border-bottom: 1.5px solid #8b8c96 !important;transform: rotate(-45deg) !important;transition: transform 140ms ease !important;}
.cwpe-props-wrap[open] .cwpe-props-sum::after{transform: rotate(45deg) !important;}
.cwpe-props-sum:hover{color: #fff !important;}
.cwpe-props-quick{display: flex !important;gap: 6px !important;flex-wrap: wrap !important;padding: 0 0 10px !important;}
.cwpe-props-quick[hidden]{display: none !important;}
.cwpe-props{display: flex !important;flex-direction: column !important;gap: 4px !important;padding: 2px 0 12px !important;max-height: 190px !important;
  overflow-y: auto !important;overscroll-behavior: contain !important;scrollbar-width: thin !important;}
.cwpe-props::-webkit-scrollbar{width: 8px !important;}
.cwpe-props::-webkit-scrollbar-thumb{background: rgba(255,255,255,.18) !important;border-radius: 4px !important;}
.cwpe-props-wrap .cwpe-props{max-height: 200px !important;}
.cwpe-props-tip{font-size: 11px !important;color: #84858f !important;}
.cwpe-prop{display: flex !important;align-items: center !important;gap: 10px !important;min-height: 30px !important;flex-wrap: nowrap !important;}
.cwpe-prop-label{flex: 1 1 auto !important;min-width: 0 !important;overflow: hidden !important;text-overflow: ellipsis !important;white-space: nowrap !important;
  font-size: 12px !important;color: #c0c1cb !important;}
.cwpe-prop select{padding: 3px 7px !important;border-radius: 7px !important;border: 1px solid var(--cwpe-line) !important;background: #26262e !important;
  color: #cfd0d8 !important;font-size: 11.5px !important;max-width: 48% !important;}
.cwpe-prop input[type="range"]{width: 128px !important;}
.cwpe-prop input[type="color"]{width: 34px !important;height: 22px !important;padding: 0 !important;border: 1px solid var(--cwpe-line) !important;border-radius: 6px !important;background: transparent !important;}
.cwpe-prop output{font-size: 11.5px !important;color: var(--cwpe-muted) !important;font-variant-numeric: tabular-nums !important;min-width: 34px !important;text-align: right !important;}

.cwpe-totop{position: absolute !important;right: 20px !important;bottom: 20px !important;z-index: 6 !important;display: grid !important;place-items: center !important;
  width: 34px !important;height: 34px !important;padding: 0 !important;border-radius: 50% !important;cursor: pointer !important;
  color: #fff !important;background: rgba(28,28,34,.82) !important;border: 1px solid rgba(255,255,255,.16) !important;
  box-shadow: 0 6px 18px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.12) !important;
  -webkit-backdrop-filter: blur(14px) saturate(160%) !important;backdrop-filter: blur(14px) saturate(160%) !important;
  opacity: 0 !important;transform: translateY(8px) scale(.94) !important;pointer-events: none !important;
  transition: opacity .18s ease, transform .18s ease, background .12s ease !important;}
.cwpe-totop[data-on="1"]{opacity: 1 !important;transform: translateY(0) scale(1) !important;pointer-events: auto !important;}
.cwpe-totop:hover{background: rgba(44,44,52,.9) !important;}
.cwpe-totop:active{transform: scale(.92) !important;}
.cwpe-lib-head{display: flex !important;align-items: center !important;justify-content: space-between !important;gap: 10px !important;margin: 16px 0 9px !important;min-height: 22px !important;}
.cwpe-lib-title{font-size: 11px !important;font-weight: 600 !important;letter-spacing: .07em !important;text-transform: uppercase !important;color: #c2c3ce !important;}
.cwpe-libtabs{display: inline-flex !important;gap: 2px !important;padding: 2px !important;border-radius: 8px !important;background: rgba(255,255,255,.05) !important;}
.cwpe-libt{display: inline-flex !important;align-items: center !important;justify-content: center !important;gap: 3px !important;white-space: nowrap !important;height: 22px !important;padding: 0 8px !important;border: 0 !important;border-radius: 6px !important;background: transparent !important;color: #9797a2 !important;font-size: 11.5px !important;font-weight: 500 !important;cursor: pointer !important;}
.cwpe-libt:hover{color: #e9e9ee !important;}
.cwpe-libt[data-on="1"]{background: rgba(255,255,255,.14) !important;color: #fff !important;box-shadow: 0 1px 2px rgba(0,0,0,.35) !important;}
.cwpe-libn{font-style: normal !important;font-size: 10.5px !important;line-height: 1 !important;color: inherit !important;opacity: .68 !important;}
.cwpe-libt[data-on="1"] .cwpe-libn{opacity: .9 !important;}
.cwpe-star{position: absolute !important;top: 6px !important;right: 6px !important;z-index: 3 !important;display: grid !important;place-items: center !important;
  width: 22px !important;height: 22px !important;padding: 0 !important;border: 0 !important;border-radius: 5px !important;cursor: pointer !important;
  background: rgba(10,10,12,.56) !important;color: rgba(255,255,255,.62) !important;font-size: 12px !important;line-height: 1 !important;
  -webkit-backdrop-filter: blur(6px) !important;backdrop-filter: blur(6px) !important;transition: transform .12s ease, color .12s ease, background .12s ease !important;}
.cwpe-star:hover{color: #fff !important;background: rgba(10,10,12,.78) !important;transform: scale(1.08) !important;}
.cwpe-star.on{color: #ffcf5c !important;background: rgba(20,16,8,.72) !important;box-shadow: 0 0 0 1px rgba(255,207,92,.45) inset, 0 2px 6px rgba(0,0,0,.35) !important;}
.cwpe-star.on:hover{background: rgba(255,209,102,.28) !important;}
.cwpe-grid{display: grid !important;grid-template-columns: repeat(2, minmax(0,1fr)) !important;gap: 8px !important;padding: 0 0 4px !important;
  margin-top: 8px !important;align-content: start !important;background: transparent !important;min-height: 0 !important;}
.cwpe-item{position: relative !important;border-radius: 10px !important;overflow: hidden !important;border: 1px solid rgba(255,255,255,.08) !important;
  aspect-ratio: 16 / 9 !important;
  cursor: pointer !important;background-color: #26262e !important;background-size: cover !important;background-position: center !important;
  user-select: none !important;transition: border-color 120ms ease, transform 120ms ease !important;}
.cwpe-item:hover{border-color: rgba(255,255,255,.3) !important;transform: translateY(-1px) !important;}
.cwpe-item.cur{border-color: #3fa76b !important;box-shadow: 0 0 0 2px rgba(63,167,107,.28) !important;}
/* 对话框毛玻璃：只加背景模糊和内描边，不动尺寸/排布（边框走 inset 阴影，避免撑开布局） */
html.cwpe-glass [data-local-conversation-final-assistant="true"]{backdrop-filter: blur(14px) saturate(1.45) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.45) !important;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.12), 0 10px 26px rgba(0,0,0,.18) !important;}
html.cwpe-glass [data-user-message-bubble]{backdrop-filter: blur(14px) saturate(1.5) !important;
  -webkit-backdrop-filter: blur(14px) saturate(1.5) !important;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.16), 0 6px 18px rgba(0,0,0,.16) !important;}
.cwpe-item .meta{position: absolute !important;left: 0 !important;right: 0 !important;bottom: 0 !important;padding: 14px 7px 6px !important;
  font-size: 10.5px !important;line-height: 1.35 !important;background: linear-gradient(to bottom, rgba(10,10,12,0), rgba(10,10,12,.9)) !important;}
.cwpe-item .nm{display: -webkit-box !important;-webkit-line-clamp: 2 !important;-webkit-box-orient: vertical !important;overflow: hidden !important;word-break: break-all !important;color: #f0f0f2 !important;}
.cwpe-item .bd{position: absolute !important;top: 6px !important;left: 6px !important;padding: 1px 6px !important;border-radius: 5px !important;
  font-size: 10px !important;background: rgba(10,10,12,.72) !important;color: #fff !important;backdrop-filter: blur(6px) !important;}
.cwpe-empty{grid-column: 1 / -1 !important;padding: 28px 16px !important;text-align: center !important;font-size: 12px !important;color: #8b8c96 !important;
  border: 1px dashed rgba(255,255,255,.12) !important;border-radius: 12px !important;}

.cwpe-glassbox, .cwpe-radiusbox, .cwpe-chatbox, .cwpe-lookbox{display: flex !important;flex-direction: column !important;gap: 0 !important;margin: 0 !important;padding: 0 !important;}
.cwpe-wallbox{display: block !important;padding: 0 14px !important;}
.cwpe-hint{font-size: 11.5px !important;color: #84858f !important;padding: 8px 2px 2px !important;line-height: 1.5 !important;}
.cwpe-wallbox{display: block !important;padding: 0 !important;}
.cwpe-swatches{display: flex !important;gap: 10px !important;align-items: center !important;flex-wrap: wrap !important;padding: 12px 2px 14px !important;}
.cwpe-swatch{width: 26px !important;height: 26px !important;border-radius: 50% !important;cursor: pointer !important;padding: 0 !important;border: 0 !important;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.20), 0 1px 2px rgba(0,0,0,.35) !important;
  transition: transform 120ms ease, box-shadow 120ms ease !important;}
.cwpe-swatch:hover{transform: scale(1.09) !important;}
.cwpe-swatch[data-on="1"]{box-shadow: inset 0 0 0 1px rgba(0,0,0,.22), 0 0 0 2px rgba(12,12,17,.92), 0 0 0 3.5px #fff !important;}
.cwpe-swatch-pick{position: relative !important;box-sizing: border-box !important;width: 26px !important;height: 26px !important;border-radius: 50% !important;
  cursor: pointer !important;display: grid !important;place-items: center !important;background: transparent !important;
  border: 1px dashed rgba(255,255,255,.30) !important;transition: border-color 120ms ease, transform 120ms ease !important;}
.cwpe-swatch-pick:hover{border-color: rgba(255,255,255,.55) !important;transform: scale(1.06) !important;}
.cwpe-swatch-pick::before{content: "" !important;position: absolute !important;inset: 3px !important;border-radius: 50% !important;
  background: var(--pick, transparent) !important;display: none !important;}
.cwpe-swatch-pick[data-on="1"]::before{display: block !important;}
.cwpe-swatch-pick[data-on="1"]{box-shadow: 0 0 0 2px rgba(12,12,17,.92), 0 0 0 3.5px #fff !important;border-color: transparent !important;}
.cwpe-swatch-pick::after{content: "＋" !important;position: absolute !important;font-size: 13px !important;line-height: 1 !important;
  color: #cdced8 !important;font-weight: 600 !important;}
.cwpe-swatch-input{position: absolute !important;inset: 0 !important;width: 100% !important;height: 100% !important;opacity: 0 !important;
  border: 0 !important;padding: 0 !important;cursor: pointer !important;}
.cwpe-seg + .cwpe-seg{margin-top: 6px !important;}
.cwpe-glassbox input[type="text"], .cwpe-radiusbox input[type="text"]{font: 12px/1.3 inherit !important;padding: 6px 8px !important;border-radius: 8px !important;
  border: 1px solid var(--cwpe-line) !important;background: rgba(0,0,0,.28) !important;color: #e9e9ee !important;width: 100% !important;box-sizing: border-box !important;}
.cwpe-ext{display: flex !important;font-size: 11px !important;color: #d8a24a !important;border-top: 1px solid var(--cwpe-line) !important;background: #1f1f26 !important;}
.cwpe-warn{padding: 10px 14px !important;font-size: 11.5px !important;color: #ffb4a8 !important;background: rgba(200,60,40,.12) !important;
  border-top: 1px solid rgba(255,120,100,.2) !important;}
.cwpe-warn[hidden]{display: none !important;}

.cwpe-panel{background: linear-gradient(180deg, rgba(255,255,255,.06) 0%, rgba(255,255,255,.015) 36%, rgba(255,255,255,.02) 100%), rgba(11,11,16,.74) !important;
  backdrop-filter: blur(34px) saturate(165%) !important;-webkit-backdrop-filter: blur(34px) saturate(165%) !important;
  border-right: 1px solid rgba(255,255,255,.13) !important;
  box-shadow: 24px 0 60px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.10) !important;}
.cwpe-head, .cwpe-tabs{background: transparent !important;}
.cwpe-head{border-bottom-color: rgba(255,255,255,.09) !important;}
.cwpe-card, .cwpe-props-wrap{background: rgba(8,8,12,.42) !important;border-color: rgba(255,255,255,.12) !important;box-shadow: 0 1px 0 rgba(255,255,255,.06) inset !important;}
.cwpe-card:hover{border-color: rgba(255,255,255,.14) !important;}
.cwpe-sec, .cwpe-sect{color: #c2c3ce !important;}
.cwpe-hint{color: #a8a9b4 !important;}
.cwpe-tbtn{background: rgba(255,255,255,.08) !important;border-color: rgba(255,255,255,.12) !important;}
.cwpe-tbtn:hover{background: rgba(255,255,255,.14) !important;}

.cwpe-pane{padding: 2px 14px 16px !important;}
.cwpe-lookbox, .cwpe-glassbox, .cwpe-radiusbox, .cwpe-chatbox{margin: 0 !important;padding: 0 !important;border: 0 !important;background: none !important;}
.cwpe-card{margin: 0 !important;padding: 6px 14px !important;}
.cwpe-wallbox{padding: 0 !important;}
#cwpe-grid{padding: 0 !important;}
.cwpe-sec, .cwpe-sect{margin-left: 0 !important;margin-right: 0 !important;}

#cwpe-tut-wrap{position: fixed !important;inset: 0 !important;z-index: 2147483000 !important;font-family: inherit !important;}
.cwpe-tut-mask{position: absolute !important;inset: 0 !important;background: rgba(0,0,0,.58) !important;backdrop-filter: blur(3px) !important;}
.cwpe-tut{position: absolute !important;left: 50% !important;top: 50% !important;transform: translate(-50%, -50%) !important;width: 460px !important;
  max-width: calc(100vw - 48px) !important;background: #1a1a1f !important;color: #e9e9ee !important;border: 1px solid rgba(255,255,255,.1) !important;
  border-radius: 16px !important;box-shadow: 0 32px 80px rgba(0,0,0,.6) !important;padding: 22px 24px 18px !important;font-size: 13px !important;line-height: 1.7 !important;}
.cwpe-tut-title{font-size: 15px !important;font-weight: 600 !important;margin-bottom: 10px !important;}
.cwpe-tut-steps{margin: 0 0 16px !important;padding-left: 20px !important;color: #c3c4cd !important;}
.cwpe-tut-steps li{margin: 5px 0 !important;}
.cwpe-tut-actions{display: flex !important;gap: 8px !important;flex-wrap: wrap !important;}
.cwpe-tut-btn{padding: 8px 14px !important;border-radius: 9px !important;cursor: pointer !important;border: 1px solid rgba(255,255,255,.14) !important;
  background: #26262e !important;color: #e9e9ee !important;font-size: 12.5px !important;font-family: inherit !important;}
.cwpe-tut-btn:hover{background: #30303a !important;}
.cwpe-tut-btn:disabled{opacity: .6 !important;cursor: default !important;}
.cwpe-tut-primary{background: #2f6fe0 !important;border-color: #4f8cff !important;color: #fff !important;}
.cwpe-tut-primary:hover{background: #3a7cf0 !important;}
.cwpe-tut-note{margin-top: 14px !important;font-size: 12px !important;color: #8e8f9a !important;}
`;
  }

  const CHAT_SELECTORS = {
    assistant: '[data-local-conversation-final-assistant="true"]',
    user: '[data-user-message-bubble]',
  };
  const clampNum = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

  function glassRgb() {
    const hex = String(cfg().cwpeGlassColor || '#ffffff').replace('#', '');
    const full = hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex.padEnd(6, 'f').slice(0, 6);
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return '22, 22, 26';
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(', ');
  }
  const glassSat = () => (0.6 + clampNum(cfg().cwpeGlassFidelity, 0, 100, 100) / 100 * 0.9).toFixed(2);

  function glassSurfacesCss() {
    const c = cfg();
    if (c.cwpeGlassComposer === false) return '';
    const S = SPEC;
    const r = clampNum(c.cwpeRadiusComposer, 0, 40, 22);
    return [
      S + '[class*="ComposerLayoutRoot"] { border-radius: ' + r + 'px !important; }',
      S + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"] { border-radius: ' + r + 'px !important; }',
      S + '[class*="surface-nr8PSS"] { background-color: transparent !important; background-image: none !important; border-radius: ' + r + 'px !important; }',
      S + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) :is([class*="ComposerLayoutFooter"], [class*="ComposerLayoutAttachments"], [class*="AnimatedAdaptiveFooter"]) { background-color: transparent !important; background-image: none !important; }',
      S + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }',
    ].join('\n');
  }

  function radiusCss() {
    const c = cfg();
    if (c.cwpeRadius === false) return '';
    const S = 'html.cwpe-radius.cwpe-radius.cwpe-radius ';
    const rs = clampNum(c.cwpeRadiusSidebar, 0, 60, 18);
    const rc = clampNum(c.cwpeRadiusComposer, 0, 60, 22);
    const rm = clampNum(c.cwpeMsgRadius, 0, 60, 18);
    const rb = clampNum(c.cwpeBubbleRadius, 0, 60, 16);
    const out = [];
    if (rs > 0) out.push(S + 'aside.app-shell-left-panel { border-radius: 0 ' + rs + 'px ' + rs + 'px 0 !important; }');
    if (rc > 0) {
      out.push(S + '[class*="ComposerLayoutRoot"] { border-radius: ' + rc + 'px !important; }');
      out.push(S + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }');
      out.push(S + '[class*="ComposerLayoutBody"], ' + S + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"] { border-radius: ' + rc + 'px !important; }');
    }
    if (rm > 0) out.push(S + CHAT_SELECTORS.assistant + ' { border-radius: ' + rm + 'px !important; }');
    if (rb > 0) out.push(S + CHAT_SELECTORS.user + ' { border-radius: ' + rb + 'px !important; }');
    return out.join('\n');
  }

  function panelCss() {
    const c = cfg();
    if (c.glass === false || c.cwpeGlassPanels === false) return '';
    const S = SPEC;
    return [
      S + '[data-cwpe-glass-panel] :is(header, [class*="sticky"])::before,' + S + '[data-cwpe-glass-panel] :is(header, [class*="sticky"])::after { background-color: transparent !important; background-image: none !important; box-shadow: none !important; }',
      S + '[data-cwpe-glass-panel] [class*="before:bg-"]::before,' + S + '[data-cwpe-glass-panel] [class*="after:bg-"]::after { background-color: transparent !important; background-image: none !important; }',
    ].join('\n');
  }

  function chatCss() {
    const c = cfg();
    const a1 = (clampNum(c.cwpeMsgAlpha, 0, 90, 50) / 100).toFixed(3);
    const r1 = clampNum(c.cwpeMsgRadius, 0, 40, 18);
    const a2 = (clampNum(c.cwpeBubbleAlpha, 0, 90, 50) / 100).toFixed(3);
    const b2 = clampNum(c.cwpeBubbleBlur, 0, 20, 10);
    const r2 = clampNum(c.cwpeBubbleRadius, 0, 40, 16);
    return [
      (c.cwpeGlassCards === false ? '' : CHAT_SELECTORS.assistant + ' { background: rgba(' + glassRgb() + ', ' + a1 + ') !important;'
        + ' backdrop-filter: none !important; -webkit-backdrop-filter: none !important;'
        + ' border: 1px solid rgba(200, 221, 240, .14) !important;'
        + ' border-radius: ' + r1 + 'px !important; padding: 18px !important; }'),
      (c.cwpeGlassBubbles === false ? '' : CHAT_SELECTORS.user + ' { background: rgba(' + glassRgb() + ', ' + a2 + ') !important;'
        + ' backdrop-filter: blur(' + b2 + 'px) saturate(' + glassSat() + ') !important;'
        + ' -webkit-backdrop-filter: blur(' + b2 + 'px) saturate(' + glassSat() + ') !important;'
        + ' border-radius: ' + r2 + 'px !important; }'),
      '#' + LAYER_ID + ' > * { transform: translate3d(var(--cwpe-px, 0px), var(--cwpe-py, 0px), 0) !important; will-change: transform !important; }',
      glassSurfacesCss(), radiusCss(), panelCss(),
      '#' + LAYER_ID + '.cwpe-return > * { transition: transform var(--cwpe-return-ms, 320ms) cubic-bezier(.22,.61,.36,1) !important; }',
    ].join('\n');
  }

  function ensureChat() {
    let el = document.getElementById(CHAT_STYLE_ID);
    if (!el) {
      el = mk('style'); el.id = CHAT_STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    ensurePlates();
    const next = chatCss();
    if (el.textContent !== next) el.textContent = next;
    enforceRadius();
  }

  // ── 视差：状态挂在 window 上 + 缓动收敛 + 真离开才回正 ─────────────────────
  const PAR = window.__CWPE_PAR__ || (window.__CWPE_PAR__ = { x: 0, y: 0, tx: 0, ty: 0, ease: 0.1 });
  const easeOf = (smooth) => Math.max(0.02, Math.min(0.5, (100 - clampNum(smooth, 0, 98, 90)) / 100));
  const EPS = 0.05;
  let easeRaf = 0, easeTimer = 0, lastEaseAt = 0;
  let pointerActive = false;

  function ensurePlates() {
    if (!localStorage.getItem('cwpe-merge-v1')) {
      try { if (cfg().cwpeGlassTitlebar === false) saveCfg({ cwpeGlassTitlebar: true }); localStorage.setItem('cwpe-merge-v1', '1'); } catch { /* ignore */ }
    }
    const layer = document.getElementById(LAYER_ID);
    if (!layer) return;
    const c = cfg();
    const on = !!c.glass && c.cwpeGlassTitlebar !== false;
    let top = document.getElementById('cwpe-plate');
    let side = document.getElementById('cwpe-plate-l');
    let corner = document.getElementById('cwpe-plate-c');
    if (!on) { for (const el of [top, side, corner]) if (el) el.remove(); return; }
    if (!top || top.parentElement !== layer) { top = mk('div'); top.id = 'cwpe-plate'; layer.appendChild(top); }
    if (!side || side.parentElement !== layer) { side = mk('div'); side.id = 'cwpe-plate-l'; layer.appendChild(side); }
    const prNow = c.cwpeRadiusSidebar === undefined || c.cwpeRadiusSidebar === null ? 18 : Number(c.cwpeRadiusSidebar) || 0;
    if (prNow > 0) {
      if (!corner || corner.parentElement !== layer) { corner = mk('div'); corner.id = 'cwpe-plate-c'; layer.appendChild(corner); }
    } else if (corner) corner.remove();
    if (!layer.__cwpePlateObs) {
      layer.__cwpePlateObs = new MutationObserver(function () {
        if (top && top.parentElement === layer && side && side.parentElement === layer && document.getElementById('cwpe-plate-c')) return;
        ensurePlates();
      });
      layer.__cwpePlateObs.observe(layer, { childList: true });
    }
    syncChrome();
    for (const t of [120, 300, 600, 1200, 2400, 4000]) setTimeout(syncChrome, t);
  }

  for (const t of [300, 1000, 2500, 5000]) setTimeout(function () { try { syncChrome(); } catch { /* ignore */ } }, t);
  function syncChrome() {
    const root = document.documentElement;
    const tb = $('[data-app-shell-titlebar="true"]');
    const menu = $('[class*="ApplicationMenuTopBar"]');
    const side = $('aside.app-shell-left-panel');
    const bottom = Math.max(tb ? tb.getBoundingClientRect().bottom : 0, menu ? menu.getBoundingClientRect().bottom : 0, 36);
    const c = cfg();
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const blur = (Number(c.glassBlur) || 12) + 10;
    root.style.setProperty('--cwpe-chrome-h', (Math.round(bottom) || 90) + 'px');
    root.style.setProperty('--cwpe-side-w', (side ? Math.round(side.getBoundingClientRect().width) : 336) + 'px');
    root.style.setProperty('--cwpe-side-r', (c.cwpeRadiusSidebar === undefined || c.cwpeRadiusSidebar === null ? 18 : Math.max(0, Math.min(60, Number(c.cwpeRadiusSidebar) || 0))) + 'px');
    root.style.setProperty('--cwpe-plate-bg', 'rgba(' + glassRgb() + ', ' + alpha.toFixed(3) + ')');
    root.style.setProperty('--cwpe-plate-blur', blur + 'px');
  }

  const parallaxHost = () => document.getElementById(LAYER_ID);
  const parallaxEnabled = () => cfg().cwpeParallax !== false;
  function writeOffset(host) {
    host.style.setProperty('--cwpe-px', PAR.x.toFixed(2) + 'px');
    host.style.setProperty('--cwpe-py', PAR.y.toFixed(2) + 'px');
  }
  function reapplyParallax() {
    const host = parallaxHost();
    if (host && parallaxEnabled()) writeOffset(host);
  }
  function easeStep() {
    const host = parallaxHost();
    if (!host) { PAR.x = PAR.tx; PAR.y = PAR.ty; return false; }
    PAR.x += (PAR.tx - PAR.x) * PAR.ease; PAR.y += (PAR.ty - PAR.y) * PAR.ease;
    if (Math.abs(PAR.tx - PAR.x) < EPS) PAR.x = PAR.tx;
    if (Math.abs(PAR.ty - PAR.y) < EPS) PAR.y = PAR.ty;
    writeOffset(host);
    return PAR.x !== PAR.tx || PAR.y !== PAR.ty;
  }
  function stopEase() {
    if (easeRaf) { cancelAnimationFrame(easeRaf); easeRaf = 0; }
    if (easeTimer) { clearInterval(easeTimer); easeTimer = 0; }
  }
  /** 缓动循环的步进间隔：按帧率档位算，0 = 跟显示器（16ms 一帧）。 */
  const easeIntervalMs = () => (Number(state.fpsTarget) || 0) > 0 ? Math.max(16, Math.round(1000 / state.fpsTarget)) : 16;
  /** 帧率节流：rAF 每帧都来，这里按档位把多余的帧直接跳过（不写 CSS 变量 = 不触发合成）。 */
  function easeTick(ts) {
    const gap = easeIntervalMs();
    const now = ts || 0;
    if (now && lastEaseAt && now - lastEaseAt < gap - 1) { easeRaf = requestAnimationFrame(easeTick); return; }
    lastEaseAt = now; easeRaf = 0;
    if (!easeStep()) { if (!easeTimer) stopEase(); return; }
    easeRaf = requestAnimationFrame(easeTick);
  }
  function easeKick() {
    if (!easeRaf) { lastEaseAt = 0; easeRaf = requestAnimationFrame(easeTick); }
    if (!easeTimer) easeTimer = setInterval(() => { if (!easeStep()) stopEase(); }, easeIntervalMs());
  }
  function startParallax() {
    PAR.ease = easeOf(cfg().cwpeParallaxSmooth);
    reapplyParallax();   // 重注入后先把上次的位移补进 DOM，避免交接时闪一下
    let lastPX = null, lastPY = null;
    document.addEventListener('pointermove', (e) => {
      if (!parallaxEnabled()) return;
      pointerActive = true;
      const depth = clampNum(cfg().cwpeParallaxDepth, 0, 120, 60);
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      if (lastPX === null) { lastPX = e.clientX; lastPY = e.clientY; return; }
      const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
      lastPX = e.clientX; lastPY = e.clientY;
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;   // 死区：原地小幅抖动不推位移
      PAR.tx = clampNum(PAR.tx - dx * depth / w, -depth, depth);
      PAR.ty = clampNum(PAR.ty - dy * depth / h, -depth, depth);
      easeKick();
    }, { passive: true });
    const detach = () => { pointerActive = false; lastPX = null; lastPY = null; };
    document.addEventListener('pointerleave', detach, { passive: true });
    document.addEventListener('mouseleave', detach, { passive: true });
    window.addEventListener('blur', detach, { passive: true });
  }

  // ── 面板行：滑杆/开关的数据表 + 建块与同步 ────────────────────────────────
  const WALL_ROWS = [['cwpeParallaxDepth', '视差幅度', 0, 120, 'px'], ['cwpeParallaxSmooth', '视差平滑', 0, 95, '%']];
  const CHAT_ROWS = [['cwpeMsgAlpha', '卡片透明度', 0, 90, '%'], ['cwpeBubbleAlpha', '气泡透明度', 0, 90, '%'], ['cwpeBubbleBlur', '气泡模糊', 0, 20, 'px']];
  const BOX_OF = { wall: '#cwpe-wallbox', look: '#cwpe-lookbox', glass: '#cwpe-glassbox', chat: '#cwpe-chatbox', radius: '#cwpe-radiusbox' };
  const boxHost = (name) => (panel ? $(BOX_OF[name], panel) : null);

  /** 建块：同一个 host 只建一次，fill 里只管往里塞行。 */
  function box(name, fill) {
    const host = boxHost(name);
    if (!host || host.dataset.ready === '1') return null;
    host.dataset.ready = '1'; host.innerHTML = ''; fill(host);
    return host;
  }
  const addRangeRows = (host, rows, onChange) => { for (const [key, name, min, max, unit] of rows) addRangeRow(host, key, name, min, max, unit, onChange); };

  /** 通用同步：range / checkbox（含 invert）/ color / text 四类，值全从 cfg() 读。 */
  function syncBox(name) {
    const host = boxHost(name);
    if (!host) return null;
    const c = cfg();
    for (const el of $$('[data-key]', host)) {
      const k = el.dataset.key;
      if (el.type === 'checkbox') { el.checked = el.dataset.invert === '1' ? c[k] === false : c[k] !== false; continue; }
      if (el.type === 'color') { el.value = c[k] || '#ffffff'; continue; }
      if (document.activeElement !== el) el.value = el.type === 'text' ? (c[k] || '') : String(c[k]);
      if (el.type === 'range') {
        paintRange(el);
        const out = el.parentElement.querySelector('output');
        if (out) out.textContent = String(c[k]) + (el.dataset.unit || '');
      }
    }
    const cur = c.cwpeGlassColor || '#ffffff';
    for (const b of $$('[data-color]', host)) b.dataset.on = b.dataset.color === cur ? '1' : '0';
    for (const p of $$('.cwpe-swatch-pick', host)) {
      p.style.setProperty('--pick', cur);
      p.dataset.on = GLASS_SWATCHES.includes(cur) ? '0' : '1';
    }
    return host;
  }
  const syncChatBox = () => syncBox('chat');
  function buildChatBox() { box('chat', (host) => addRangeRows(card(host), CHAT_ROWS, () => ensureChat())); }
// ── 玻璃页：颜色 / 透明度 / 雾化 / 保真度 / 逐面开关 ────────────────────────────
  const GLASS_SWATCHES = ['#ffffff', '#d9e6f5', '#a8d8ff', '#ffd6e7', '#ffe0b2', '#c8f7d4', '#d8c8ff'];
  const GLASS_ROWS = [
    ['glassAlpha', '玻璃透明度', 0, 100, '%'], ['glassBlur', '雾化', 0, 40, 'px'],
    ['cwpeGlassFidelity', '玻璃保真度', 0, 100, '%'], ['cwpeComposerAlpha', '输入框不透明度', 0, 100, '%'],
    ['cwpeComposerBlur', '输入框雾化', 0, 60, 'px'], ['cwpePanelAlpha', '浮层不透明度', 0, 100, '%'],
    ['cwpeRightPanelAlpha', '右栏不透明度', 0, 100, '%'],
  ];
  const GLASS_TOGGLES = [
    ['cwpeGlassSidebar', '左侧栏液态玻璃'], ['cwpeGlassTitlebar', '标题栏液态玻璃'],
    ['cwpeGlassComposer', '输入框液态玻璃'], ['cwpeGlassCards', '对话卡片玻璃'],
    ['cwpeGlassBubbles', '消息气泡玻璃'], ['cwpeGlassPanels', '浮层面板玻璃'],
  ];

  function buildGlassBox() {
    box('glass', (host) => {
      sect(host, '颜色');
      const sw = mk('div', 'cwpe-swatches');
      for (const color of GLASS_SWATCHES) {
        const b = mk('button', 'cwpe-swatch');
        b.type = 'button'; b.dataset.color = color; b.style.background = color;
        b.addEventListener('click', () => { saveCfg({ cwpeGlassColor: color }); s(); });
        sw.appendChild(b);
      }
      const pick = mk('label', 'cwpe-swatch-pick'); pick.title = '自定义颜色';
      const custom = mk('input', 'cwpe-swatch-input');
      custom.type = 'color'; custom.dataset.key = 'cwpeGlassColor';
      custom.addEventListener('input', () => { saveCfg({ cwpeGlassColor: custom.value }); syncGlassBox(); ensureChat(); });
      pick.appendChild(custom); sw.appendChild(pick); card(host).appendChild(sw);
      sect(host, '效果');
      addRangeRows(card(host), GLASS_ROWS, () => { ensureChat(); ensureStyle(); });
      sect(host, '逐面开关');
      const face = card(host);
      for (const [key, name] of GLASS_TOGGLES) addToggleRow(face, key, name, () => { ensureChat(); ensureStyle(); });
    });
    syncGlassBox();
  }
  const syncGlassBox = () => syncBox('glass');
  const s = () => { ensureChat(); syncGlassBox(); };

  // ── 圆角页：只有四个数值，主开关在「外观」页 ────────────────────────────────
  const RADIUS_ROWS = [
    ['cwpeRadiusSidebar', '侧栏圆角', 0, 60, 'px'], ['cwpeRadiusComposer', '输入框圆角', 0, 60, 'px'],
    ['cwpeMsgRadius', '对话卡片圆角', 0, 60, 'px'], ['cwpeBubbleRadius', '气泡圆角', 0, 60, 'px'],
  ];
  /** 我自己的推荐值：每一项「↺」回到这里，不是回 0、也不是回出厂值。 */
  const BEST = {
    glassAlpha: 62, glassBlur: 14, cwpeGlassFidelity: 90, cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    cwpePanelAlpha: 68, cwpeRightPanelAlpha: 24, cwpeMsgAlpha: 50, cwpeMsgRadius: 18,
    cwpeBubbleAlpha: 52, cwpeBubbleBlur: 12, cwpeBubbleRadius: 18,
    cwpeParallaxDepth: 24, cwpeParallaxSmooth: 90, cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    contentDim: 0, wallDim: 25,
  };
  /** 滑杆填充：当前值换算成百分比写进 --p，轨道左半段用强调色画出来。 */
  function paintRange(el) {
    if (!el || el.type !== 'range') return;
    const min = Number(el.min) || 0, max = Number(el.max) || 100, v = Number(el.value) || 0;
    el.style.setProperty('--p', (max > min ? Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)) : 0).toFixed(2) + '%');
  }
  /** 通用滑杆行：三个页签共用同一种行结构。 */
  function addRangeRow(host, key, name, min, max, unit, onChange) {
    const row = mk('label', 'cwpe-crow');
    const input = mk('input');
    input.type = 'range'; input.min = String(min); input.max = String(max); input.value = String(cfg()[key]);
    input.dataset.key = key; input.dataset.unit = unit || '';
    paintRange(input);
    const out = mk('output', null, String(cfg()[key]) + unit);
    const reset = mk('button', 'cwpe-reset', '↺');
    reset.type = 'button'; reset.title = '重置为推荐值 ' + (BEST[key] ?? '') + unit;
    reset.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = BEST[key] ?? Math.round((min + max) / 2);
      input.value = String(v); out.textContent = v + unit; paintRange(input); saveCfg({ [key]: v });
      if (onChange) onChange(key, v);
    });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = v + unit; paintRange(input); saveCfg({ [key]: v });
      if (onChange) onChange(key, v);
    });
    row.append(mk('span', null, name), input, out, reset); host.appendChild(row);
  }
  /** 通用开关行。 */
  function addToggleRow(host, key, name, onToggle, { invert = false } = {}) {
    const row = mk('label', 'cwpe-crow cwpe-crow-toggle');
    const boxEl = mk('input');
    boxEl.type = 'checkbox'; boxEl.checked = invert ? cfg()[key] === false : cfg()[key] !== false;
    boxEl.dataset.key = key; boxEl.dataset.invert = invert ? '1' : '0';
    boxEl.addEventListener('change', () => {
      const value = invert ? !boxEl.checked : boxEl.checked;
      saveCfg({ [key]: value });
      if (onToggle) onToggle(key, value);
    });
    row.append(mk('span', null, name), boxEl); host.appendChild(row);
  }
  function buildRadiusBox() {
    box('radius', (host) => addRangeRows(card(host), RADIUS_ROWS, () => ensureChat()));
    syncRadiusBox();
  }
  const syncRadiusBox = () => syncBox('radius');

  // ── 壁纸页：帧率 + 播放控制 + 视差 + 清单 ──────────────────────────────────
  const FPS_OPTIONS = [['pause', '暂停'], ['15', '15'], ['30', '30'], ['60', '60'], ['max', '显示器']];
  const QUALITY_OPTIONS = [['0', '原画'], ['2560', '1440p'], ['1920', '1080p'], ['1280', '720p']];
  /** 配置里的值 → 我们自己的帧率上限（0 = 不限，跟显示器刷新）。 */
  function fpsTargetFrom(v) {
    if (!v || v === 'pause' || v === 'max') return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  /** 播放/暂停：能就地停就地停，别整层重建 —— 重建会把播放位置清零。 */
  function setPlaying(next) {
    state.playing = !!next;
    const layerEl = document.getElementById(LAYER_ID);
    const v = layerEl && layerEl.querySelector('video');
    const w = state.current;
    if (v) { if (state.playing) v.play().catch(() => {}); else { try { v.pause(); } catch { /* ignore */ } } }
    if ((w && (w.type === 'scene' || w.type === 'web')) || (!v && w)) render();
    syncPlayBtn(); syncFpsRow();
  }
  function applyWallpaperFps(v) {
    const prevTarget = Number(state.fpsTarget) || 0;
    saveCfg({ cwpeWallpaperFps: v }); state.fpsTarget = fpsTargetFrom(v);
    if (v === 'pause') { PAR.tx = PAR.x; PAR.ty = PAR.y; setPlaying(false); return; }
    const n = v === 'max' ? 0 : Number(v);
    persist({ fpsCap: n, sceneLiveFps: n || 60 }); setPlaying(true);
    if (state.current && state.current.type === 'video' && n !== prevTarget) render();
  }
  function buildFpsRow(host) {
    segRow(host, '帧率', FPS_OPTIONS, 'fps', (val) => applyWallpaperFps(val));
    segRow(host, '画质', QUALITY_OPTIONS, 'quality', (val) => applyWallpaperQuality(val));
    const note = mk('div', 'cwpe-fps-note');
    note.id = 'cwpe-fps-note'; note.hidden = true;
    host.appendChild(note);
  }
  /** 画质档：只对视频壁纸生效（抽帧副本按最大宽度缩一次）。 */
  function applyWallpaperQuality(val) {
    saveCfg({ cwpeWallpaperMaxWidth: Number(val) || 0 });
    const w = state.current;
    if (w && w.type === 'video') render();
    syncFpsRow();
  }
  const maxWidthCfg = () => Number(cfg().cwpeWallpaperMaxWidth) || 0;

  // ── 场景壁纸画质：抗锯齿 + 渲染倍率（引擎默认 off/1×，桌面上就是硬锯齿边）────────
  const SCENE_AA_OPTIONS = [['off', '关'], ['fxaa', 'FXAA'], ['msaa2', 'MSAA 2×'], ['msaa4', 'MSAA 4×']];
  const SCENE_DPR_OPTIONS = [['0', '原生'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×']];
  const SCENE_POST_OPTIONS = [['high', '高'], ['medium', '中'], ['low', '低'], ['off', '关']];
  const SCENE_TEX_OPTIONS = [['0', '自动'], ['1', '全'], ['0.5', '半']];
  function sceneAA() {
    const v = String(cfg().cwpeSceneAA || 'msaa4');
    return ['off', 'fxaa', 'msaa2', 'msaa4'].includes(v) ? v : 'msaa4';
  }
  function sceneDpr() {
    const n = Number(cfg().cwpeSceneDpr);
    return [1.25, 1.5, 2].includes(n) ? n : 0;
  }
  function scenePost() {
    const v = String(cfg().cwpeScenePost || 'high');
    return ['off', 'low', 'medium', 'high'].includes(v) ? v : 'high';
  }
  /** 场景内视频贴图分辨率：0 = 引擎自适应，1 = 全分辨率，0.5 = 半分辨率。 */
  function sceneTex() {
    const n = Number(cfg().cwpeSceneTex);
    return [1, 0.5].includes(n) ? n : 0;
  }
  function applySceneQuality(kind, val) {
    if (kind === 'aa') saveCfg({ cwpeSceneAA: val });
    else if (kind === 'post') saveCfg({ cwpeScenePost: val });
    else if (kind === 'tex') saveCfg({ cwpeSceneTex: Number(val) || 0 });
    else saveCfg({ cwpeSceneDpr: Number(val) || 0 });
    const w = state.current;
    if (w && (w.type === 'scene' || w.type === 'web') && state.playing) render();
    syncSceneRow();
  }
  function buildSceneRow(host) {
    segRow(host, '抗锯齿', SCENE_AA_OPTIONS, 'aa', (val) => applySceneQuality('aa', val));
    segRow(host, '渲染倍率', SCENE_DPR_OPTIONS, 'sdpr', (val) => applySceneQuality('dpr', val));
    segRow(host, '后处理', SCENE_POST_OPTIONS, 'post', (val) => applySceneQuality('post', val));
    segRow(host, '纹理', SCENE_TEX_OPTIONS, 'tex', (val) => applySceneQuality('tex', val));
  }
  function syncSceneRow() {
    const scene = panel && panel.querySelector('#cwpe-scene-card');
    if (!scene) return;
    const w = state.current;
    const live = !!(w && (w.type === 'scene' || w.type === 'web'));
    scene.hidden = !live;
    const title = panel.querySelector('#cwpe-scene-sect');
    if (title) title.hidden = !live;
    for (const b of scene.querySelectorAll('[data-aa]')) b.dataset.on = b.dataset.aa === sceneAA() ? '1' : '0';
    for (const b of scene.querySelectorAll('[data-sdpr]')) b.dataset.on = Number(b.dataset.sdpr) === sceneDpr() ? '1' : '0';
    for (const b of scene.querySelectorAll('[data-post]')) b.dataset.on = b.dataset.post === scenePost() ? '1' : '0';
    for (const b of scene.querySelectorAll('[data-tex]')) b.dataset.on = Number(b.dataset.tex) === sceneTex() ? '1' : '0';
  }

  // ── 壁纸属性：壁纸自己在 project.json 里声明的开关（时钟 / 日期 / 颜色…）────────
  let propsState = { token: '', props: [], loading: false, overrides: {} };
  /** 属性 token：propsUrl 末段（同时是设置里 userProps 的键）。 */
  function propsToken() {
    const url = String((state.current && state.current.propsUrl) || '');
    const i = url.lastIndexOf('/');
    return i >= 0 ? url.slice(i + 1) : '';
  }
  /** 正在跑的渲染 iframe。跨源拿不到 contentWindow.__wp，热更新走 postMessage。 */
  function liveFrameEl() {
    const l = document.getElementById(LAYER_ID);
    const f = l && l.querySelector('iframe');
    return f && f.contentWindow ? f : null;
  }
  /** 当前壁纸的属性覆盖值 → 渲染页 URL 参数（开播时一次性带上，省一次往返）。 */
  function propsParam() {
    const token = propsToken();
    const own = token && (state.settings.userProps || {})[token];
    if (!own || !Object.keys(own).length) return '';
    try { return encodeURIComponent(JSON.stringify(own)); } catch { return ''; }
  }
  /** 读属性定义 + 当前值（生效值 = 已有覆盖 ?? 默认值，全由宿主算好）。 */
  async function loadProps(force) {
    const token = propsToken();
    if (!token) { propsState = { token: '', props: [], loading: false, overrides: {} }; syncPropsRow(); return; }
    if (!force && propsState.token === token) return;
    propsState = { token, props: propsState.token === token ? propsState.props : [], loading: true, overrides: {} };
    syncPropsRow();
    try {
      const d = await getJson('/wallpaper-engine/props/' + encodeURIComponent(token));
      if (propsState.token !== token) return;
      propsState = { token, loading: false, overrides: (d && d.overrides) || {}, props: (d && d.props) || [] };
    } catch { propsState = { token, props: [], loading: false, overrides: {} }; }
    syncPropsRow();
  }
  /** 热更新到正在跑的壁纸：渲染页收到 postMessage → applyUserProperties。 */
  function applyProp(name, value) {
    try {
      const f = liveFrameEl();
      if (f) f.contentWindow.postMessage({ __cwpeProps: 1, props: { [name]: value } }, '*');
    } catch { /* 没就绪：值已落盘，下次加载由 props 参数补上 */ }
  }
  /** 重开渲染 iframe：保留原有查询参数，只换 props。 */
  function reloadLiveFrame() {
    const f = liveFrameEl();
    if (!f) return;
    const src = f.getAttribute('src') || '';
    const i = src.indexOf('?');
    if (i < 0) return;
    const parts = src.slice(i + 1).split('&').filter((x) => x && !x.startsWith('props='));
    const p = propsParam();
    if (p) parts.push('props=' + p);
    f.setAttribute('src', src.slice(0, i) + '?' + parts.join('&'));
  }
  /** 写覆盖值：等于默认值就删掉这条（WE 语义），随设置一起落盘。 */
  function saveProp(def, value) {
    const token = propsState.token;
    if (!token) return;
    const all = Object.assign({}, state.settings.userProps || {});
    const cur = Object.assign({}, all[token] || {});
    if (value === def.default) delete cur[def.name]; else cur[def.name] = value;
    if (Object.keys(cur).length) all[token] = cur; else delete all[token];
    state.settings.userProps = all;
    persist({ userProps: all });
    def.value = value; def.overridden = value !== def.default;
    applyProp(def.name, value);
    if (def.ptype !== 'slider' && def.ptype !== 'color') reloadLiveFrame();
  }
  /** WE 颜色是 "r g b"（0–1 浮点）；<input type=color> 只吃 #rrggbb。 */
  function weColorToCss(v) {
    const raw = String(v == null ? '' : v).trim();
    if (raw.charAt(0) === '#') return raw.length === 7 ? raw : '#ffffff';
    const parts = raw.split(/\s+/).map(Number);
    if (parts.length < 3 || parts.some((n) => !isFinite(n))) return '#ffffff';
    return '#' + parts.slice(0, 3).map((n) => {
      const b = Math.max(0, Math.min(255, Math.round(n * 255)));
      return (b < 16 ? '0' : '') + b.toString(16);
    }).join('');
  }
  function cssToWeColor(hex) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return '1 1 1';
    return [0, 2, 4].map((i) => String(Math.round(parseInt(h.slice(i, i + 2), 16) / 255 * 10000) / 10000)).join(' ');
  }
  const PROP_KINDS = { bool: 1, combo: 1, slider: 1, color: 1 };
  const TIME_RE = /time|date|clock|时间|日期|时钟/i;

  function buildPropsRow(host) {
    const det = mk('details', 'cwpe-props-wrap'); det.id = 'cwpe-props-wrap';
    const sum = mk('summary', 'cwpe-props-sum', '壁纸属性'); sum.id = 'cwpe-props-sum';
    det.appendChild(sum);
    const quick = mk('div', 'cwpe-props-quick'); quick.id = 'cwpe-props-quick'; quick.hidden = true;
    const quickCard = mk('div', 'cwpe-card'); quickCard.id = 'cwpe-quick-card'; quickCard.hidden = true;
    quickCard.appendChild(quick); host.appendChild(quickCard);
    const boxEl = mk('div', 'cwpe-props'); boxEl.id = 'cwpe-props';
    det.appendChild(boxEl); host.appendChild(det);
  }
  function propLine(def) {
    const row = mk('div', 'cwpe-fps cwpe-prop');
    const lab = mk('span', 'cwpe-prop-label', def.text || def.name);
    lab.title = def.name; row.appendChild(lab);
    const v = def.value;
    if (def.ptype === 'bool' || typeof v === 'boolean') {
      const on = v === true;
      const b = mk('button', 'cwpe-chip', on ? '开' : '关');
      b.type = 'button'; b.dataset.on = on ? '1' : '0';
      b.addEventListener('click', () => { saveProp(def, !on); syncPropsRow(); });
      row.appendChild(b);
    } else if (def.ptype === 'combo' && Array.isArray(def.options) && def.options.length) {
      const sel = mk('select');
      def.options.forEach((o, i) => {
        const op = mk('option', null, o.label || String(o.value));
        op.value = String(i); sel.appendChild(op);
      });
      let idx = def.options.findIndex((o) => String(o.value) === String(v));
      if (idx < 0) idx = 0;
      sel.value = String(idx);
      sel.addEventListener('change', () => {
        const o = def.options[Number(sel.value)];
        if (o) saveProp(def, o.value);
      });
      row.appendChild(sel);
    } else if (def.ptype === 'slider') {
      const min = Number.isFinite(def.min) ? def.min : 0;
      const max = Number.isFinite(def.max) ? def.max : 100;
      const step = Number.isFinite(def.step) && def.step > 0 ? def.step : 1;
      const rng = mk('input');
      rng.type = 'range'; rng.min = String(min); rng.max = String(max); rng.step = String(step);
      rng.value = String(Number(v) || min); paintRange(rng);
      const out = mk('output', null, String(rng.value));
      rng.addEventListener('input', () => { out.textContent = rng.value; paintRange(rng); saveProp(def, Number(rng.value)); });
      row.append(rng, out);
    } else if (def.ptype === 'color') {
      const inp = mk('input');
      inp.type = 'color'; inp.value = weColorToCss(v);
      inp.addEventListener('change', () => saveProp(def, cssToWeColor(inp.value)));
      row.appendChild(inp);
    } else return null;
    return row;
  }
  /** 属性区：只有场景/网页壁纸有属性表；条数随壁纸变，整块重建。默认收起，避免把壁纸网格挤没。 */
  function syncPropsRow() {
    const wrap = panel && panel.querySelector('#cwpe-props-wrap');
    const boxEl = panel && panel.querySelector('#cwpe-props');
    const sum = panel && panel.querySelector('#cwpe-props-sum');
    if (!boxEl || !wrap) return;
    const w = state.current;
    const usable = !!(w && (w.type === 'scene' || w.type === 'web'));
    wrap.hidden = !usable;
    if (!usable) { boxEl.replaceChildren(); return; }
    const list = propsState.token === propsToken() ? propsState.props.filter((p) => PROP_KINDS[p.ptype]) : [];
    boxEl.replaceChildren();
    const quick = panel.querySelector('#cwpe-props-quick');
    if (quick) {
      quick.replaceChildren();
      const hot = [];
      let grp = '';
      for (const d of propsState.props || []) {
        if (d.ptype === 'group') { grp = String(d.text || d.name || ''); continue; }
        if (!(d.ptype === 'bool' || typeof d.value === 'boolean')) continue;
        const own = TIME_RE.test(String(d.text || '') + ' ' + d.name);
        if (!own && !(grp && TIME_RE.test(grp))) continue;
        const label = own ? (d.text || d.name) : (grp.split('/')[0].replace(/组件|component/i, '').trim() || d.text || d.name);
        hot.push({ def: d, label });
      }
      for (const h of hot) {
        const on = h.def.value === true;
        const b = mk('button', 'cwpe-chip', h.label + (on ? '：开' : '：关'));
        b.type = 'button'; b.dataset.on = on ? '1' : '0'; b.title = h.def.name;
        b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); saveProp(h.def, !on); syncPropsRow(); });
        quick.appendChild(b);
      }
      quick.hidden = hot.length === 0;
      const qc = panel.querySelector('#cwpe-quick-card');
      if (qc) qc.hidden = hot.length === 0;
    }
    if (!list.length) {
      boxEl.appendChild(mk('div', 'cwpe-props-tip', propsState.loading ? '读取壁纸属性…' : '这张壁纸没有可调属性'));
      if (sum) sum.textContent = '壁纸属性';
      return;
    }
    for (const def of list) {
      const line = propLine(def);
      if (line) boxEl.appendChild(line);
    }
    if (sum) sum.textContent = '壁纸属性 · ' + list.length + ' 项';
  }

  function syncFpsRow() {
    const row = panel && panel.querySelector('#cwpe-fps');
    if (!row) return;
    const cur = state.playing ? String(cfg().cwpeWallpaperFps || 'max') : 'pause';
    for (const b of row.querySelectorAll('[data-fps]')) b.dataset.on = b.dataset.fps === cur ? '1' : '0';
    const qcur = String(maxWidthCfg());
    for (const b of row.querySelectorAll('[data-quality]')) b.dataset.on = b.dataset.quality === qcur ? '1' : '0';
    const note = row.querySelector('#cwpe-fps-note');
    if (note) { note.textContent = state.fpsNote || ''; note.hidden = !state.fpsNote; }
    syncSceneRow();
  }

  /** 分组标题 + 卡片：所有页签共用同一套「标题—卡片—行」结构。 */
  function sect(host, text) {
    const el = mk('div', 'cwpe-sec', text);
    host.appendChild(el); return el;
  }
  function card(host) {
    const el = mk('div', 'cwpe-card');
    host.appendChild(el); return el;
  }
  /** 分段行：按钮上带 data-<attr> 供同步函数点灯。 */
  function segRow(host, label, options, attr, onPick) {
    const row = mk('div', 'cwpe-srow');
    const seg = mk('div', 'cwpe-seg');
    for (const [val, text] of options) {
      const b = mk('button', null, text);
      b.type = 'button'; b.dataset[attr] = val;
      b.addEventListener('click', () => onPick(val));
      seg.appendChild(b);
    }
    row.append(mk('span', null, label), seg); host.appendChild(row); return row;
  }

  function buildWallBox() {
    box('wall', (host) => {
      sect(host, '画面');
      const view = card(host);
      view.id = 'cwpe-fps';
      addRangeRows(view, [['wallDim', '壁纸变暗', 0, 100, '%']], () => applyWallDim());
      buildFpsRow(view);
      const sceneSect = sect(host, '场景画质'); sceneSect.id = 'cwpe-scene-sect';
      const scene = card(host); scene.id = 'cwpe-scene-card';
      buildSceneRow(scene);
      buildPropsRow(host);
      sect(host, '视差');
      const par = card(host);
      addToggleRow(par, 'cwpeParallax', '跟随指针', (key, on) => {
        if (!on) {
          PAR.tx = 0; PAR.ty = 0; PAR.x = 0; PAR.y = 0;
          const l = document.getElementById(LAYER_ID);
          if (l) { l.style.setProperty('--cwpe-px', '0px'); l.style.setProperty('--cwpe-py', '0px'); }
        }
        resizeLayerMedia();
      });
      addRangeRows(par, WALL_ROWS, (k, v) => {
        if (k === 'cwpeParallaxSmooth') PAR.ease = easeOf(v);
        if (k === 'cwpeParallaxDepth') resizeLayerMedia();
      });
    });
    syncWallBox();
  }
  function syncWallBox() {
    if (syncBox('wall')) syncFpsRow();
    syncPropsRow();
  }

  // ── 外观页：三个总开关 + 两个整体动作 ─────────────────────────────────────
  const LOOK_TOGGLES = [['cwpeWallpaper', '铺壁纸'], ['glass', '玻璃填充'], ['cwpeRadius', '改圆角']];
  function buildLookBox() {
    box('look', (host) => {
      sect(host, '总开关');
      const main = card(host);
      for (const [key, name] of LOOK_TOGGLES) {
        addToggleRow(main, key, name, (k) => { if (k === 'cwpeWallpaper') refreshAll(); else ensureStyle(); });
      }
      sect(host, '动作');
      const acts = card(host);
      const bar = mk('div', 'cwpe-bar');
      bar.style.padding = '8px 0';
      bar.innerHTML = '<button class="cwpe-tbtn" data-act="allon">全部开启</button>'
        + '<button class="cwpe-tbtn" data-act="native">一键原生</button>';
      acts.appendChild(bar);
      host.appendChild(mk('div', 'cwpe-hint', '三项互不影响：关掉壁纸也能单独改圆角或玻璃'));
    });
    syncLookBox();
  }
  function syncLookBox() {
    const host = syncBox('look');
    if (!host) return;
    const c = cfg();
    const on = c.cwpeWallpaper !== false && c.glass !== false && c.cwpeRadius !== false;
    const btn = host.querySelector('[data-act="native"]');
    if (btn) { btn.textContent = on ? '一键原生' : '全部关闭中'; btn.dataset.state = on ? 'on' : 'off'; }
  }
  function dropObsoleteKeys() {
    try {
      const raw = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      let dirty = false;
      for (const key of ['cwpeThinkingMode', 'cwpeGlassExtraSelectors']) {
        if (key in raw) { delete raw[key]; dirty = true; }
      }
      if (dirty) localStorage.setItem(CFG_KEY, JSON.stringify(raw));
    } catch { /* ignore */ }
  }
  function applyWallDim() {
    document.documentElement.style.setProperty('--cwpe-wall-dim', (clampNum(cfg().wallDim, 0, 100, 0) / 100).toFixed(3));
  }
  function ensureStyle() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = mk('style'); el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = cssText(); ensureChat(); applyWallDim(); ensurePlates();
    const c = cfg();
    document.documentElement.classList.toggle('cwpe-glass', !!c.glass);
    document.documentElement.classList.toggle('cwpe-radius', c.cwpeRadius !== false);
    document.documentElement.classList.toggle('cwpe-on', !!state.current);
    enforceGlass(); glassifyPanels(); enforceRadius();
  }

  // ── 圆角的 inline 强制 ───────────────────────────────────────────────────
  const RADIUS_TARGETS = [
    { sel: 'aside.app-shell-left-panel', key: 'cwpeRadiusSidebar', def: 18, mk: (v) => '0 ' + v + 'px ' + v + 'px 0' },
    { sel: '[class*="ComposerLayoutRoot"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: '[class*="ComposerLayoutBody"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: '[data-local-conversation-final-assistant="true"]', key: 'cwpeMsgRadius', def: 18, mk: (v) => v + 'px' },
    { sel: '[data-user-message-bubble]', key: 'cwpeBubbleRadius', def: 18, mk: (v) => v + 'px' },
  ];
  function enforceRadius() {
    if (state.native) return;
    const c = cfg();
    const on = c.cwpeRadius !== false;
    window.__CWPE_R = { on, composer: c.cwpeRadiusComposer, sidebar: c.cwpeRadiusSidebar };
    for (const t of RADIUS_TARGETS) {
      const v = clampNum(c[t.key], 0, 60, t.def);
      const apply = on && v > 0;
      for (const el of document.querySelectorAll(t.sel)) {
        if (apply) el.style.setProperty('border-radius', t.mk(v), 'important');
        else if (el.style.getPropertyValue('border-radius')) el.style.removeProperty('border-radius');
      }
    }
    window.__CWPE_ENFORCE_R = enforceRadius;
  }

  // ── 玻璃的 inline 覆盖（Codex 自己的 !important 比样式表更靠后） ─────────────────
  const glassTouched = new Map();
  function restoreGlass(el) {
    const orig = glassTouched.get(el);
    if (!orig) return;
    el.style.setProperty('background', orig.bg, orig.bgp); el.style.removeProperty('backdrop-filter');
    el.style.removeProperty('-webkit-backdrop-filter'); el.__cwpeGlassBg = ''; el.__cwpeGlassBdf = ''; glassTouched.delete(el);
  }
  function applyGlassTo(el, background, bdf) {
    const live = el.style.getPropertyValue('background');
    if (el.__cwpeGlassBg === background && el.__cwpeGlassBdf === (bdf || '') && live === background) return;
    if (!glassTouched.has(el)) glassTouched.set(el, { bg: live, bgp: el.style.getPropertyPriority('background') });
    el.style.setProperty('background', background, 'important');
    if (bdf) {
      el.style.setProperty('backdrop-filter', bdf, 'important'); el.style.setProperty('-webkit-backdrop-filter', bdf, 'important');
    } else {
      el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
    }
    el.__cwpeGlassBg = background; el.__cwpeGlassBdf = bdf || '';
  }

  // ── 浮层面板玻璃化 ───────────────────────────────────────────────────────
  const PANEL_SELECTOR = '[class*="summary-panel"], [class*="bg-surface-elevated-secondary"], [class*="app-shell-panel-background"]';
  const RIGHT_PANEL_SELECTOR = '[class*="app-shell-panel-background"]';
  const PANEL_SKIP = '#cwpe-panel, #cwpe-layer, .cwpe-fab, .cwpe-native-chip';
  const MIN_PANEL_AREA = 9000;   // 小芯片不铺模糊，省性能
  function isDarkSolid(color) {
    const m = /rgba?\(([\d.]+), ?([\d.]+), ?([\d.]+)(?:, ?([\d.]+))?\)/.exec(color || '');
    if (m) {
      const a = m[4] === undefined ? 1 : Number(m[4]);
      return a > 0.55 && (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 90;
    }
    const o = /oklab\(([\d.]+)/.exec(color || '');   // oklab(0.2…) 这类：L 越小越暗
    return o ? Number(o[1]) < 0.62 : false;
  }
  function applyPanelGlass(el, fill) {
    if (!el.__cwpePanelPrev) {
      el.__cwpePanelPrev = {
        bg: el.style.getPropertyValue('background-color'), bgi: el.style.getPropertyValue('background-image'),
        bdf: el.style.getPropertyValue('backdrop-filter'), border: el.style.getPropertyValue('border'),
        borderColor: el.style.getPropertyValue('border-color'),
      };
    }
    el.style.setProperty('background-color', fill.bg, 'important'); el.style.setProperty('background-image', 'none', 'important');
    if (fill.blur) {
      el.style.setProperty('backdrop-filter', fill.blur, 'important');
      el.style.setProperty('-webkit-backdrop-filter', fill.blur, 'important');
    }
    if (fill.border) {
      el.style.setProperty('border', fill.border, 'important');
      el.style.setProperty('border-color', fill.border.includes('transparent') ? 'transparent' : 'rgba(255, 255, 255, .12)', 'important');
    }
    el.dataset.cwpeGlassPanel = '1'; el.dataset.cwpeGlassSig = fill.sig || (fill.bg + '|' + (fill.blur || ''));
  }
  function restorePanelGlass(el) {
    const prev = el.__cwpePanelPrev;
    if (prev) {
      const put = (prop, v) => (v ? el.style.setProperty(prop, v, '') : el.style.removeProperty(prop));
      put('background-color', prev.bg); put('background-image', prev.bgi); put('border', prev.border); put('border-color', prev.borderColor);
      if (prev.bdf) el.style.setProperty('backdrop-filter', prev.bdf, '');
      else { el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter'); }
      delete el.__cwpePanelPrev;
    }
    delete el.dataset.cwpeGlassPanel; delete el.dataset.cwpeGlassSig; delete el.dataset.cwpeGlassSub;
  }
  /** 还原被改亮的边框颜色。 */
  function restorePanelBorder(el) {
    if (el.__cwpeBorderPrev !== undefined) {
      el.style.removeProperty('border-color');
      if (el.__cwpeBorderPrev) el.style.setProperty('border-color', el.__cwpeBorderPrev, 'important');
      delete el.__cwpeBorderPrev;
    }
    delete el.dataset.cwpeGlassBorder;
  }
  function restoreAllPanelGlass() {
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-panel]'))) restorePanelGlass(el);
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-border]'))) restorePanelBorder(el);
  }
  function glassifyPanels() {
    const c = cfg();
    if (state.native || c.glass === false || c.cwpeGlassPanels === false) { restoreAllPanelGlass(); return; }
    const rgb = glassRgb();
    const blurPx = clampNum(c.glassBlur, 0, 40, 12);
    const mkFill = (pct) => {
      const a = clampNum(pct, 0, 100, 62);
      if (a <= 0) return { bg: 'transparent', blur: '', border: '1px solid transparent', sig: 'transparent' };
      const bg = 'rgba(' + rgb + ', ' + (a / 100).toFixed(3) + ')';
      return { bg, blur: 'blur(' + blurPx + 'px) saturate(' + glassSat() + ')', border: '1px solid rgba(255, 255, 255, .12)', sig: bg + '|blur(' + blurPx + ')' };
    };
    const fillPanel = mkFill(c.cwpePanelAlpha), fillRight = mkFill(c.cwpeRightPanelAlpha);
    const rightContainers = Array.from(document.querySelectorAll(RIGHT_PANEL_SELECTOR));
    /** 给一个元素上玻璃（含内部清底、换边线）；不满足面积/底色条件就跳过。 */
    const glaze = (el, fill, skipWhenSame) => {
      if (el.dataset.cwpeGlassPanel === '1' && el.dataset.cwpeGlassSig === fill.sig) {
        if (skipWhenSame) return;
        const kids = String(el.querySelectorAll('*').length);
        if (el.dataset.cwpeGlassKids === kids) return;
        clearInnerFills(el); softenPanelBorders(el); el.dataset.cwpeGlassKids = kids;
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width * r.height < MIN_PANEL_AREA) return;
      if (!isDarkSolid(getComputedStyle(el).backgroundColor)) return;
      applyPanelGlass(el, fill);
      clearInnerFills(el);      // 面板内部的实色底衬/深色分隔条让出来，玻璃才透得过去
      softenPanelBorders(el);   // 内部深色 border/divide 换成浅线，免得看着像黑线
      el.dataset.cwpeGlassKids = String(el.querySelectorAll('*').length);
    };
    for (const el of document.querySelectorAll(PANEL_SELECTOR)) {
      if (el.closest(PANEL_SKIP)) continue;
      if (el.parentElement && el.parentElement.closest('[data-cwpe-glass-panel]')) continue;   // 已在玻璃面板里了
      if (el.dataset.cwpeGlassPanel === '1' && !el.__cwpePanelPrev) {
        el.__cwpePanelPrev = { bg: '', bgi: '', bdf: '', border: '', borderColor: '' };
      }
      const inRight = rightContainers.some((rc) => rc === el || rc.contains(el));
      glaze(el, inRight ? fillRight : fillPanel, false);
    }
    for (const rc of rightContainers) {
      if (rc.closest(PANEL_SKIP)) continue;
      for (const el of rc.querySelectorAll('*')) {
        if (el.closest(PANEL_SKIP)) continue;
        glaze(el, fillRight, true);
      }
    }
  }
  /** 把面板内部「宽条状」的实色底 / 渐变清掉：那些就是玻璃面板上的一道道黑带。 */
  function clearInnerFills(rootEl) {
    const pw = rootEl.getBoundingClientRect().width || 1;
    let n = 0;
    for (const el of rootEl.querySelectorAll('*')) {
      if (n >= 150) break;
      if (el.dataset.cwpeGlassSub === '1' || el.closest('#cwpe-panel, .cwpe-fab, .cwpe-layer')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < pw * 0.55 || r.height < 10) continue;   // 只处理接近整宽的条状元素，图标/缩略图保持原样
      const cs = getComputedStyle(el);
      if (!isDarkSolid(cs.backgroundColor) && cs.backgroundImage === 'none') continue;
      applyPanelGlass(el, { bg: 'transparent', blur: '', border: '', sig: 'transparent' }); el.dataset.cwpeGlassSub = '1'; n++;
    }
  }
  /** 把面板内部的深色边框换成浅色（只改颜色，不动宽度和布局）。 */
  function softenPanelBorders(rootEl) {
    const LIGHT = 'rgba(255, 255, 255, .10)';
    let touched = 0;
    for (const el of [rootEl, ...rootEl.querySelectorAll('*')]) {
      if (touched > 120) break;
      const cs = getComputedStyle(el);
      if ([cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].every((w) => parseFloat(w) === 0)) continue;
      if (![cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor].some(isDarkSolid)) continue;
      if (!el.__cwpeBorderPrev) el.__cwpeBorderPrev = el.style.getPropertyValue('border-color');
      el.style.setProperty('border-color', LIGHT, 'important'); el.dataset.cwpeGlassBorder = '1'; touched++;
    }
  }

  /** 面板是点开才有的，用 MutationObserver 在绘制前补上，避免「先实色后玻璃」的闪。 */
  let panelObserver = null;
  /** 路由切换窗口：给根节点挂 0.5 秒的 cwpe-switching，并立刻补一次 inline 玻璃。 */
  let switchTimer = 0;
  function markSwitch() {
    const rootEl = document.documentElement;
    rootEl.classList.add('cwpe-switching'); clearTimeout(switchTimer);
    switchTimer = setTimeout(() => { try { rootEl.classList.remove('cwpe-switching'); } catch { /* ignore */ } }, 520);
    requestAnimationFrame(() => { try { enforceGlass(); } catch { /* ignore */ } try { enforceRadius(); } catch { /* ignore */ } });
  }
  function hookRouteChanges() {
    if (window.__CWPE_ROUTE_HOOKED__) return;
    window.__CWPE_ROUTE_HOOKED__ = true;
    const wrap = (name) => {
      const orig = history[name];
      if (typeof orig !== 'function') return;
      history[name] = function patched(...args) {
        const out = orig.apply(this, args);
        try { markSwitch(); } catch { /* ignore */ }
        return out;
      };
    };
    wrap('pushState'); wrap('replaceState');
    window.addEventListener('popstate', () => { try { markSwitch(); } catch { /* ignore */ } });
  }
  function startPanelObserver() {
    if (!document.body) return;
    try { window.__CWPE_PANEL_OBSERVER__?.disconnect(); } catch { /* ignore */ }
    let queued = false, composerQueued = false, markSwitchTimer = 0;
    const has = (n, sel) => n.nodeType === 1 && ((n.matches && n.matches(sel)) || (n.querySelector && n.querySelector(sel)));
    panelObserver = new MutationObserver((muts) => {
      if (!alive()) { try { panelObserver.disconnect(); } catch { /* ignore */ } return; }
      if (!composerQueued && muts.some((m) => m.type === 'childList' && [...m.addedNodes].some((n) => has(n, '[class*="ComposerLayoutBody"]')))) {
        composerQueued = true;
        requestAnimationFrame(() => {
          composerQueued = false;
          const rootEl = document.documentElement;
          rootEl.classList.add('cwpe-switching'); clearTimeout(markSwitchTimer);
          markSwitchTimer = setTimeout(() => { try { rootEl.classList.remove('cwpe-switching'); } catch { /* ignore */ } }, 520);
          try { enforceGlass(); } catch { /* ignore */ }
          try { enforceRadius(); } catch { /* ignore */ }
        });
      }
      if (queued) return;
      const hit = muts.some((m) => (m.type === 'childList'
        ? [...m.addedNodes].some((n) => has(n, PANEL_SELECTOR))
        : m.type === 'attributes' && !!(m.target.matches && m.target.matches(PANEL_SELECTOR)) && m.target.dataset.cwpeGlassPanel !== '1'));
      if (!hit) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; glassifyPanels(); });   // rAF 在绘制之前，样式不闪
    });
    panelObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.__CWPE_PANEL_OBSERVER__ = panelObserver;
  }

  const GLASS_TARGETS = [
    ['main', 'dim', null, null],
    ['aside.app-shell-left-panel', 'sidebar', 'sidebar', null],
    ['[class*="app-shell-left-panel-width"]', 'clear', null, null],
    ['[class~="bg-surface"]', 'clear', null, (el) => el.classList.contains('rounded-s-xl-base') || (el.classList.contains('inset-y-0') && el.classList.contains('end-0'))],
    ['[class*="app-shell-content-fade"]', 'clear', null, null],
    ['[class*="surface-nr8PSS"], [class*="background-uNUrfY"][class*="surface-"]', 'clear', null, null],
    ['[class*="background-uNUrfY"][class*="fade-"]', 'clear', null, null],
    ['[class*="ComposerLayoutBody"]', 'composer', 'composer', null],
  ];
  const FADE_SELECTOR = '[class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]';
  const GLASS_SELECTORS = GLASS_TARGETS.map((t) => t[0]).concat(FADE_SELECTOR.split(', '), '[class*="background-uNUrfY"]');
  function enforceGlass() {
    if (state.native) return;   // 一键原生期间别再往页面写任何 inline 覆盖
    const c = cfg();
    const want = !!c.glass && c.cwpeGlassSidebar !== false && !!document.getElementById(LAYER_ID);
    const rgb = glassRgb();
    const dim = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const paint = {
      dim: [`rgba(8, 8, 12, ${dim.toFixed(3)})`, null],
      sidebar: [`rgba(${rgb}, ${((Number(c.glassAlpha) || 62) / 100).toFixed(3)})`, `blur(${Number(c.glassBlur) || 12}px) saturate(140%)`],
      composer: [`rgba(${rgb}, ${(clampNum(c.cwpeComposerAlpha, 0, 100, 78) / 100).toFixed(3)})`, `blur(${clampNum(c.cwpeComposerBlur, 0, 60, 26)}px) saturate(150%)`],
      clear: ['transparent', null],
    };
    for (const [sel, bgKey, blurKey, ok] of GLASS_TARGETS) {
      for (const el of document.querySelectorAll(sel)) {
        if (ok && !ok(el)) continue;
        if (want) applyGlassTo(el, paint[bgKey][0], blurKey ? paint[blurKey][1] : null);
        else restoreGlass(el);
      }
    }
    if (want && c.cwpeGlassTitlebar !== false) {
      const clearSel = '[data-app-shell-titlebar="true"], [class*="ApplicationMenuTopBar"], [class*="h-toolbar-sm"], [class*="ActionBar"], aside.app-shell-left-panel';
      for (const el of document.querySelectorAll(clearSel)) {
        el.style.setProperty('background', 'transparent', 'important');
        el.style.setProperty('background-image', 'none', 'important');
        el.style.setProperty('backdrop-filter', 'none', 'important');
        el.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
      }
      const pr = (c.cwpeRadiusSidebar === undefined || c.cwpeRadiusSidebar === null ? 18 : Math.max(0, Math.min(60, Number(c.cwpeRadiusSidebar) || 0)));
      for (const el of document.querySelectorAll('aside.app-shell-left-panel')) el.style.setProperty('border-radius', '0 0 ' + pr + 'px 0', 'important');
    }
    for (const el of document.querySelectorAll(FADE_SELECTOR)) {
      if (want) {
        el.style.setProperty('background', 'transparent', 'important'); el.style.setProperty('background-image', 'none', 'important');
      } else {
        el.style.removeProperty('background'); el.style.removeProperty('background-image');
      }
    }
    if (want) {
      for (const el of document.querySelectorAll('main *, [class*="ComposerLayoutRoot"] *')) {
        const g = getComputedStyle(el).backgroundColor;
        if (g === 'rgb(40, 40, 40)' || g === 'rgb(24, 24, 24)') el.style.setProperty('background', 'transparent', 'important');
      }
    }
    const body = document.body;
    if (body) {
      if (want) {
        if (body.__cwpeBgForced !== 'set') {
          body.__cwpeBgOrig = body.style.getPropertyPriority('background'); body.__cwpeBgForced = 'set';
        }
        body.style.setProperty('background', 'transparent', 'important'); body.style.setProperty('background-image', 'none', 'important');
      } else if (body.__cwpeBgForced === 'set') {
        body.style.removeProperty('background'); body.style.removeProperty('background-image'); body.__cwpeBgForced = '';
      }
    }
  }
  every(() => { enforceGlass(); glassifyPanels(); }, 2500);

  let hostWasDown = false;
  every(async () => {
    if (state.native) return;
    try {
      const res = await fetch(API('/wallpaper-engine/inventory'), { cache: 'no-store' });
      if (!res.ok) throw new Error('http ' + res.status);
      hideCspChip();   // 连得上宿主 = CSP 没挡，胶囊该撤了
      if (hostWasDown) {
        hostWasDown = false;
        const warn = panel && panel.querySelector('#cwpe-warn');
        if (warn) warn.hidden = true;
        await refreshAll();
      }
    } catch {
      if (!hostWasDown) {
        hostWasDown = true;
        const warn = panel && panel.querySelector('#cwpe-warn');
        if (warn) { warn.hidden = false; warn.textContent = '壁纸服务暂时不可达，正在等待恢复…'; }
      }
    }
  }, 12000);

  // ── 宿主 API ──────────────────────────────────────────────────────────
  async function getJson(path) {
    const res = await fetch(API(path), { cache: 'no-store' });
    if (!res.ok) throw new Error('http ' + res.status);
    return res.json();
  }
  function layer() {
    let el = document.getElementById(LAYER_ID);
    if (!el) {
      el = document.createElement('div'); el.id = LAYER_ID; el.style.zIndex = '0';
      document.body.insertBefore(el, document.body.firstChild);
    }
    return el;
  }

  function stopSlides() {
    if (state.slides.timer) { clearInterval(state.slides.timer); state.slides.timer = 0; }
    state.slides.images = []; state.slides.index = 0;
  }

  function fitCss() {
    const f = cfg().fit;
    return f === 'fill' ? 'fill' : f === 'contain' ? 'contain' : 'cover';
  }

/** 视差位移最多 ±depth px，媒体只需要这么大余量：关视差就是 100%，一点不做多余放大。 */
  function layerHeadroom() {
    if (!parallaxEnabled()) return 0;
    return Math.round(clampNum(cfg().cwpeParallaxDepth, 0, 120, 60));
  }

  /** 铺满视口的媒体节点（Tailwind preflight 的 max-width:100% 要压掉）。 */
  function mediaEl(node) {
    const d = layerHeadroom();
    const size = d ? 'calc(100% + ' + d * 2 + 'px)' : '100%';
    const off = d ? '-' + d + 'px' : '0px';
    for (const [k, v] of [['width', size], ['height', size], ['left', off], ['top', off],
      ['right', 'auto'], ['bottom', 'auto'], ['max-width', 'none'], ['max-height', 'none']]) {
      node.style.setProperty(k, v, 'important');
    }
    return node;
  }

  /** 视差开关/幅度变了：只改在场节点的尺寸，不重建（重建会打断视频播放位置）。 */
  function resizeLayerMedia() {
    const d = layerHeadroom();
    PAR.x = clampNum(PAR.x, -Math.max(d, 0), Math.max(d, 0));
    PAR.y = clampNum(PAR.y, -Math.max(d, 0), Math.max(d, 0));
    PAR.tx = clampNum(PAR.tx, -Math.max(d, 0), Math.max(d, 0));
    PAR.ty = clampNum(PAR.ty, -Math.max(d, 0), Math.max(d, 0));
    const el = document.getElementById(LAYER_ID);
    if (!el) return;
    for (const node of el.children) mediaEl(node);
    reapplyParallax();
  }

  function stillEl(src) {
    const img = document.createElement('img');
    img.src = BASE + src; img.style.objectFit = fitCss();
    return img;
  }

  function render() {
    if (cfg().cwpeWallpaper === false) {
      const old = document.getElementById(LAYER_ID);
      if (old) old.remove();
      document.documentElement.classList.remove('cwpe-on');
      return;
    }
    const el = layer();
    el.replaceChildren(); stopSlides();
    const w = state.current;
    document.documentElement.classList.toggle('cwpe-on', !!w);
    if (!w) { el.style.display = 'none'; return; }
    el.style.display = 'block';

    const cap = Number(state.fpsTarget) || 0;
    const maxw = maxWidthCfg();
    if (w.type === 'video' && w.media) {
      const ready = cap ? transcodeUrl(w, cap, maxw) : '';
      const v = document.createElement('video');
      v.src = ready || (BASE + w.media);
      v.autoplay = false;   // 开着的话一挂上去就自己播，暂停档等于没生效
      v.loop = true; v.playsInline = true; v.preload = 'auto'; v.muted = cfg().volume === 0;
      v.volume = Math.min(1, (Number(cfg().volume) || 0) / 100); v.style.objectFit = fitCss(); el.appendChild(v);
      const kick = () => {
        if (!v.isConnected) return;
        if (state.playing) v.play().catch(() => {});
        else { try { v.pause(); } catch { /* ignore */ } }
      };
      kick(); v.addEventListener('loadeddata', kick, { once: true });
      if (cap && !ready) maybeUpgradeToTranscoded(w, cap, maxw, v, 0);
    } else if (w.slides) {
      renderSlides(el, w);
    } else if ((w.type === 'scene' || w.type === 'web') && state.playing && (w.sceneLiveSrc || w.webLiveSrc)) {
      const frame = liveFrame(w); el.appendChild(frame); frame.addEventListener('load', () => loadProps(true), { once: true });
    } else if (w.type === 'image' && w.media) {
      el.appendChild(stillEl(w.media));
    } else if (w.preview) {
      el.appendChild(stillEl(w.preview));   // 暂停/无 live 源时退到静态预览
    }
    for (const node of el.children) mediaEl(node);
    reapplyParallax();
    enforceGlass(); glassifyPanels();
  }

  function transcodeKey(w, cap, maxw) { return String(w.id) + ':' + String(cap) + ':' + String(maxw || 0); }

  function transcodeUrl(w, cap, maxw) {
    const map = state.transcodeReady || (state.transcodeReady = {});
    return map[transcodeKey(w, cap, maxw)] || '';
  }
  async function maybeUpgradeToTranscoded(w, cap, maxw, video, attempt) {
    if (attempt > 40) return;                       // 约两分钟还不成就算了
    if (!video || !video.isConnected || !w.media) return;
    try {
      const q = '/cwpe/transcode?fps=' + cap + (maxw ? '&maxw=' + maxw : '') + '&url=' + encodeURIComponent(w.media);
      const res = await fetch(API(q), { cache: 'no-store' });
      const st = await res.json();
      if (st && st.state === 'skipped') {
        state.fpsNote = '源 ' + (st.sourceFps || '?') + 'fps'
          + (st.sourceWidth ? ' / ' + st.sourceWidth + 'w' : '') + '，不用转码，直接用原片';
        syncFpsRow();
        return;
      }
      if (st && st.ready && st.url) {
        const url = BASE + st.url;
        const map = state.transcodeReady || (state.transcodeReady = {});
        map[transcodeKey(w, cap, maxw)] = url;
        state.fpsNote = '已切到 ' + cap + 'fps' + (maxw ? ' / ' + maxw + 'w' : '') + ' 副本'; syncFpsRow();
        const t = Number(video.currentTime) || 0;
        const wasPlaying = !video.paused && state.playing;
        video.src = url;
        video.addEventListener('loadedmetadata', () => {
          try { video.currentTime = t > 0.4 ? t : 0.2; } catch { /* ignore */ }
          if (wasPlaying) video.play().catch(() => {});
        }, { once: true });
        if (state.playing) video.play().catch(() => {});
        return;
      }
      if (st && st.state === 'failed') {
        state.fpsNote = '抽帧失败（' + String(st.error || '').slice(0, 40) + '），继续用原片'; syncFpsRow();
        return;
      }
      const secs = Math.round((st && st.elapsedMs ? st.elapsedMs : 0) / 1000);
      state.fpsNote = (st && st.queued ? '排队中… ' : '正在生成 ' + cap + 'fps 副本… ') + (secs ? secs + 's' : ''); syncFpsRow();
      setTimeout(() => { if (video.isConnected) maybeUpgradeToTranscoded(w, cap, maxw, video, attempt + 1); }, 2500);
    } catch {
      setTimeout(() => { if (video.isConnected) maybeUpgradeToTranscoded(w, cap, maxw, video, attempt + 1); }, 4000);
    }
  }

  function renderSlides(el, w) {
    getJson(w.slides).then((d) => {
      const list = (d.images || []).map((e) => BASE + e.url);
      if (!list.length) return;
      state.slides.images = list;
      const a = document.createElement('img');
      const b = document.createElement('img');
      a.className = 'cwpe-slide cwpe-on'; b.className = 'cwpe-slide'; a.style.objectFit = b.style.objectFit = fitCss(); a.src = list[0];
      if (list[1]) b.src = list[1];
      el.append(a, b);
      const imgs = [a, b];
      state.slides.timer = every(() => {
        const s = state.slides;
        if (!s.images.length || !state.playing) return;
        s.index = (s.index + 1) % s.images.length;
        const show = s.index % 2, hide = (s.index + 1) % 2;
        imgs[show].src = s.images[s.index]; imgs[hide].src = s.images[(s.index + 1) % s.images.length];
        imgs[show].classList.add('cwpe-on'); imgs[hide].classList.remove('cwpe-on');
      }, Math.max(5, Number(cfg().slidesSeconds) || 30) * 1000);
    }).catch(() => {});
  }

  function liveFrame(w) {
    const isWeb = w.type === 'web';
    const inv = state.inventory || {};
    const mediaBase = (isWeb ? BASE : (inv.sceneMediaBase || BASE)) + '/wallpaper-engine/scene-files';
    const src = isWeb ? w.webLiveSrc : w.sceneLiveSrc;
    const fps = [15, 30, 60].includes(Number(state.settings.sceneLiveFps)) ? Number(state.settings.sceneLiveFps) : 30;
    const q = [
      'type=' + (isWeb ? 'web' : 'scene'),
      isWeb ? 'webSandbox=strict' : '',
      'fit=' + ({ cover: 'cover', contain: 'contain', fill: 'stretch' }[cfg().fit] || 'cover'),
      'sceneFps=' + fps,
      'aa=' + sceneAA(),
      'post=' + scenePost(),
      'vidscale=' + sceneTex(),
      'renderDpr=' + sceneDpr(),
      'muted=' + (Number(cfg().volume) > 0 ? 'false' : 'true'),
      'src=' + encodeURIComponent(src),
      'mediaBase=' + encodeURIComponent(mediaBase),
      propsParam() ? 'props=' + propsParam() : '',
    ].filter(Boolean).join('&');
    const f = document.createElement('iframe');
    f.allow = 'autoplay; fullscreen'; f.src = API('/wallpaper-engine/scene-live/index.html?' + q);
    return f;
  }

// ── UI ──────────────────────────────────────────────────────────────
  let fab = null, panel = null, grid = null, dot = null, toTop = null;

  const ICON = {
    prev: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="3.2" width="1.8" height="9.6" rx=".4"/><path d="M12.6 3.6v8.8L6.3 8z"/></svg>',
    next: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="11.2" y="3.2" width="1.8" height="9.6" rx=".4"/><path d="M3.4 3.6v8.8L9.7 8z"/></svg>',
    play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.2 3.1a.7.7 0 0 1 1.06-.6l6.2 4.3a.7.7 0 0 1 0 1.16l-6.2 4.34a.7.7 0 0 1-1.06-.6z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4.4" y="3.1" width="2.5" height="9.8" rx=".7"/><rect x="9.1" y="3.1" width="2.5" height="9.8" rx=".7"/></svg>',
    star: '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.7l1.86 3.9 4.14.6-3 3 .71 4.24L8 11.44l-3.71 1.99L5 9.19l-3-3 4.14-.6z"/></svg>',
  };
  const wallPane = () => panel && panel.querySelector('.cwpe-pane[data-pane="wall"]');

  function buildUi() {
    if (fab && fab.isConnected) return;
    fab = mk('div', 'cwpe-fab');
    fab.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
    fab.title = '壁纸引擎';
    fab.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.body.appendChild(fab);
    panel = mk('div', 'cwpe-panel');
    panel.hidden = !state.panelOpen;
    panel.innerHTML = `
      <div class="cwpe-head"><span class="cwpe-dot" id="cwpe-dot"></span><span id="cwpe-name">壁纸引擎</span><span class="sp"></span>
        <button class="cwpe-tbtn" data-act="close">✕</button></div>
      <div class="cwpe-tabs">
        <button class="cwpe-tab" data-tab="wall">壁纸</button>
        <button class="cwpe-tab" data-tab="look">外观</button>
        <button class="cwpe-tab" data-tab="radius">圆角</button>
      </div>
      <div class="cwpe-pane" data-pane="wall">
        <div class="cwpe-toolbar">
          <div class="cwpe-transport">
            <button class="cwpe-icon" data-act="prev" title="上一个">${ICON.prev}</button>
            <button class="cwpe-icon cwpe-icon-main" data-act="play" id="cwpe-play" title="播放 / 暂停">${ICON.pause}</button>
            <button class="cwpe-icon" data-act="next" title="下一个">${ICON.next}</button>
          </div>
          <div class="cwpe-actions">
            <button class="cwpe-tbtn" data-act="hide">清除</button>
            <label class="cwpe-tbtn">上传<input type="file" id="cwpe-file" accept="video/mp4,image/jpeg,image/png" style="display:none"></label>
            <button class="cwpe-tbtn" data-act="refresh">刷新</button>
            <button class="cwpe-tbtn" data-act="connlib">连接库</button>
          </div>
        </div>
        <div class="cwpe-wallbox" id="cwpe-wallbox"></div>
        <div class="cwpe-lib-head" id="cwpe-lib-sect">
          <span class="cwpe-lib-title">壁纸库</span>
          <div class="cwpe-libtabs">
            <button class="cwpe-libt" data-lib="all">全部</button>
            <button class="cwpe-libt" data-lib="fav">收藏<i class="cwpe-libn" id="cwpe-favn">0</i></button>
          </div>
        </div>
        <div class="cwpe-grid" id="cwpe-grid"></div>
      </div>
      <div class="cwpe-pane" data-pane="look" hidden>
        <div class="cwpe-lookbox" id="cwpe-lookbox"></div>
        <div class="cwpe-glassbox" id="cwpe-glassbox"></div>
        <div class="cwpe-sect">对话</div>
        <div class="cwpe-chatbox" id="cwpe-chatbox"></div>
      </div>
      <div class="cwpe-pane" data-pane="radius" hidden><div class="cwpe-radiusbox" id="cwpe-radiusbox"></div></div>
      <div class="cwpe-warn" id="cwpe-warn" hidden></div>`;
    document.body.appendChild(panel);
    dot = panel.querySelector('#cwpe-dot');
    grid = panel.querySelector('#cwpe-grid');
    buildWallBox(); buildLookBox(); buildChatBox(); buildGlassBox(); buildRadiusBox();
    showPane(state.pane || 'wall');
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('input', (e) => { if (e.target && e.target.type === 'range') paintRange(e.target); });
    panel.addEventListener('click', (e) => {
      const b = e.target && e.target.closest && e.target.closest('.cwpe-libt');
      if (!b) return;
      state.libFilter = b.dataset.lib === 'fav' ? 'fav' : 'all';
      refreshGrid(); syncLibTabs(); syncToTop();
    });
    panel.querySelector('#cwpe-file').addEventListener('change', onUpload);
    toTop = mk('button', 'cwpe-totop');
    toTop.type = 'button'; toTop.setAttribute('aria-label', '回到顶部'); toTop.title = '回到顶部';
    toTop.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.6"/><path d="M3.9 7.4L8 3.3l4.1 4.1"/></svg>';
    panel.appendChild(toTop);
    toTop.addEventListener('click', () => scrollPanelToTop());
    const scroller = wallPane();
    if (scroller) scroller.addEventListener('scroll', syncToTop);
    syncLibTabs();
  }

  /** 切页签：一次只显示一页，杜绝「同一项在两处各出现一遍」。 */
  function showPane(name) {
    if (!panel) return;
    if (name && !panel.querySelector('[data-pane="' + name + '"]')) name = 'look';
    state.pane = name;
    for (const b of panel.querySelectorAll('[data-tab]')) b.dataset.on = b.getAttribute('data-tab') === name ? '1' : '0';
    for (const p of panel.querySelectorAll('[data-pane]')) p.hidden = p.getAttribute('data-pane') !== name;
    syncPane(name);
  }
  function syncPane(name) {
    if (name === 'wall') { syncWallBox(); refreshGrid(); }
    else if (name === 'look') { syncLookBox(); syncGlassBox(); syncChatBox(); }
    else if (name === 'radius') syncRadiusBox();
  }
  function syncAllPanes() { syncWallBox(); syncLookBox(); syncGlassBox(); syncRadiusBox(); syncChatBox(); }
  function togglePanel() {
    if (!panel) return;
    panel.hidden = !panel.hidden; state.panelOpen = !panel.hidden;
    if (state.panelOpen) { showPane(state.pane || 'wall'); syncAllPanes(); }
  }
  function onPanelClick(e) {
    const tab = e.target.closest('[data-tab]');
    if (tab) { showPane(tab.getAttribute('data-tab')); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    if (act === 'close') { panel.hidden = true; state.panelOpen = false; }
    else if (act === 'refresh') refreshAll();
    else if (act === 'connlib') connectLibrary();
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'play') {
      const next = !state.playing;
      if (next && cfg().cwpeWallpaperFps === 'pause') saveCfg({ cwpeWallpaperFps: 'max' });
      setPlaying(next);
    }
    else if (act === 'hide') { state.current = null; render(); refreshGrid(); }
    else if (act === 'allon') { if (!e.isTrusted) return; exitNative(); syncAllPanes(); }
    else if (act === 'native') { if (!e.isTrusted) return; enterNative(); syncAllPanes(); }
  }
  function syncPlayBtn() {
    const b = panel && panel.querySelector('#cwpe-play');
    if (b) { b.innerHTML = state.playing ? ICON.pause : ICON.play; b.title = state.playing ? '暂停' : '播放'; }
  }
  const typeBadge = (t) => ({ scene: '场景', web: '网页', video: '视频', image: '图片' }[t] || t || '');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function syncToTop() {
    if (!toTop) return;
    const el = wallPane();
    toTop.dataset.on = el && el.scrollTop > 320 ? '1' : '0';
  }
  function scrollPanelToTop() {
    const el = wallPane();
    if (!el) return;
    const start = el.scrollTop;
    if (start < 1) return;
    const dur = Math.max(260, Math.min(620, 240 + start * 0.28));
    const t0 = performance.now();
    let raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('wheel', stop);
      el.removeEventListener('touchstart', stop);
    };
    el.addEventListener('wheel', stop, { passive: true });
    el.addEventListener('touchstart', stop, { passive: true });
    const stepFn = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4);
      el.scrollTop = start * (1 - e);
      syncToTop();
      if (p < 1) raf = requestAnimationFrame(stepFn); else stop();
    };
    raf = requestAnimationFrame(stepFn);
  }

  const favList = () => Array.isArray(cfg().cwpeFavs) ? cfg().cwpeFavs : [];
  const isFav = (id) => favList().includes(id);
  function toggleFav(id) {
    const cur = favList();
    saveCfg({ cwpeFavs: cur.includes(id) ? cur.filter((x) => x !== id) : cur.concat(id) });
    refreshGrid(); syncLibTabs();
  }
  function syncLibTabs() {
    if (!panel) return;
    const cnt = panel.querySelector('#cwpe-favn');
    if (cnt) cnt.textContent = String(favList().length);
    panel.querySelectorAll('.cwpe-libt').forEach((b) => {
      if (b.dataset.lib === state.libFilter) b.dataset.on = '1'; else delete b.dataset.on;
    });
  }

  function refreshGrid() {
    if (!grid) return;
    if (dot) dot.className = 'cwpe-dot' + (state.inventory ? ' ok' : '');
    const all = (state.inventory && state.inventory.wallpapers) || [];
    const favs = favList();
    const list = state.libFilter === 'fav' ? all.filter((w) => favs.includes(w.id)) : all;
    if (!list.length) {
      const empty = !state.inventory ? '还没连上壁纸服务'
        : state.libFilter === 'fav' ? '还没有收藏的壁纸，点缩略图右上角的星标试试' : '没有可用壁纸';
      grid.innerHTML = '<div class="cwpe-empty">' + empty + '</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    const curId = state.current && state.current.id;
    for (const w of list) {
      const it = mk('div', 'cwpe-item' + (w.id === curId ? ' cur' : ''));
      it.dataset.wid = w.id;
      imp(it, { 'aspect-ratio': '16/9', 'background-color': '#2a2a31' });
      if (w.preview) {
        imp(it, {
          'background-image': 'url("' + BASE + w.preview + '")', 'background-size': 'cover',
          'background-position': 'center', 'background-repeat': 'no-repeat',
        });
      }
      it.innerHTML = '<span class="bd" style="position:absolute;top:6px;left:6px;padding:1px 6px;border-radius:5px;font-size:10px;background:rgba(10,10,12,.8);color:#fff;">'
        + esc(typeBadge(w.type)) + '</span>'
        + '<div class="meta" style="position:absolute;left:0;right:0;bottom:0;padding:12px 7px 5px;font-size:11px;line-height:1.3;background:linear-gradient(to bottom,rgba(10,10,12,0),rgba(10,10,12,.86));">'
        + '<div class="nm" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all;color:#f0f0f2;">'
        + esc(w.title || w.id) + '</div></div>';
      const on = favs.includes(w.id);
      it.insertAdjacentHTML('beforeend', '<button class="cwpe-star' + (on ? ' on' : '') + '"'
        + ' title="' + (on ? '取消收藏' : '收藏') + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + ICON.star + '</button>');
      it.addEventListener('click', () => selectWallpaper(w.id));
      const star = it.querySelector('.cwpe-star');
      if (star) star.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); toggleFav(w.id); });
      frag.appendChild(it);
    }
    grid.replaceChildren(frag);
  }

  function selectWallpaper(id) {
    const list = (state.inventory && state.inventory.wallpapers) || [];
    const w = list.find((x) => x.id === id);
    if (!w) return;
    state.current = w; state.playing = true; render(); syncPlayBtn(); refreshGrid(); syncTitle(); loadProps(true); persist({ id });
  }
  function syncTitle() {
    const nm = panel && panel.querySelector('#cwpe-name');
    if (nm) nm.textContent = '壁纸引擎' + (state.current ? ' · ' + (state.current.title || state.current.id) : '');
  }
  function step(delta) {
    const list = (state.inventory && state.inventory.wallpapers) || [];
    if (!list.length) return;
    let idx = list.findIndex((w) => w.id === (state.current && state.current.id));
    if (idx < 0) idx = delta > 0 ? -1 : 0;
    idx = (idx + delta + list.length) % list.length; selectWallpaper(list[idx].id);
  }
  function persist(patch) {
    try {
      if (patch.id !== undefined) state.settings.id = patch.id;
      fetch(API('/wallpaper-engine/settings'), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      }).catch(() => {});
    } catch { /* ignore */ }
  }
  async function onUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const warn = panel && panel.querySelector('#cwpe-warn');
    try {
      const res = await fetch(API('/wallpaper-engine/upload?title=' + encodeURIComponent(file.name.slice(0, 60))), {
        method: 'POST', headers: { 'Content-Type': file.type }, body: file,
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const entry = await res.json();
      await refreshAll();
      if (entry && entry.id) selectWallpaper(String(entry.id));
    } catch (err) {
      if (warn) { warn.hidden = false; warn.textContent = '上传失败：' + err.message; }
    }
  }
  async function refreshAll() {
    const warn = panel && panel.querySelector('#cwpe-warn');
    try {
      const inv = await getJson('/wallpaper-engine/inventory');
      state.inventory = inv;
      try {
        const s = await getJson('/wallpaper-engine/settings');
        state.settings = (s && s.settings) || {};
      } catch { state.settings = {}; }
      if (warn) warn.hidden = true;
      if (!state.current) {
        const list = inv.wallpapers || [];
        const wanted = state.settings.id;
        const found = wanted ? list.find((x) => x.id === wanted) : null;
        if (found) state.current = found;
        else if (list.length) state.current = list[0];
      }
      render(); syncPlayBtn(); refreshGrid(); syncTitle();
    } catch (err) {
      if (warn) { warn.hidden = false; warn.textContent = '连接壁纸服务失败（127.0.0.1:' + PORT + '）：' + err.message; }
      if (typeof showCspChip === 'function') showCspChip();
    }
  }

  // ── 生命周期 ────────────────────────────────────────────────────────────
  function onVisibility() {
    if (!cfg().pauseOnHidden) return;
    const el = document.getElementById(LAYER_ID);
    const v = el && el.querySelector('video');
    if (document.hidden) { if (v) v.pause(); }
    else if (v && state.playing) v.play().catch(() => {});
  }

  // ── 一键原生：撤外观 / 回来 ───────────────────────────────────────────────────
  /** 把 enforceGlass 写进元素的 inline !important 还回去（它记着原值）。 */
  function restoreInlineOverrides() {
    restoreAllPanelGlass();
    for (const el of Array.from(glassTouched.keys())) {
      try { restoreGlass(el); } catch { /* ignore */ }
    }
    if (document.body && document.body.__cwpeBgForced === 'set') {
      document.body.style.removeProperty('background');
      document.body.style.removeProperty('background-image');
      document.body.__cwpeBgForced = '';
    }
    const root = document.documentElement;
    root.style.removeProperty('--cwpe-px'); root.style.removeProperty('--cwpe-py');
    root.style.removeProperty('--cwpe-wall-dim');
    document.querySelectorAll('#' + LAYER_ID + ',[class*="ComposerLayoutRoot"],[class*="ComposerLayoutBody"]').forEach((el) => {
      el.style.removeProperty('--cwpe-px'); el.style.removeProperty('--cwpe-py');
    });
  }
  function purgeInlineGlass() {
    for (const sel of GLASS_SELECTORS) {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.removeProperty('background'); el.style.removeProperty('background-image');
        el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
      });
    }
    document.querySelectorAll('main *, [class*="ComposerLayoutRoot"] *').forEach((el) => {
      if (el.style.getPropertyValue('background') === 'transparent') el.style.removeProperty('background');
    });
  }
  /** 页面侧的全部痕迹：顺序是先还原 inline（还读得到原值），再删样式表和节点。 */
  function teardownVisuals() {
    try { stopSlides(); } catch { /* ignore */ }
    state.current = null; state.slides.images = []; restoreInlineOverrides(); purgeInlineGlass();
    document.documentElement.classList.remove('cwpe-glass', 'cwpe-on');
    for (const sel of ['#' + LAYER_ID, '#cwpe-chat', '#cwpe-style', '.cwpe-panel', '.cwpe-fab']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    fab = null; panel = null; grid = null; dot = null; state.panelOpen = false;
  }

  /** 壁纸被页面 CSP 挡住的提示胶囊。点它 = 让注入器「先开 bypass 再重载」（裸 reload 是白重载）。 */
  let cspChip = null;
  function showCspChip() {
    window.__CWPE_CSP_BLOCKED__ = true;
    if (cspChip && cspChip.isConnected) return;
    if (!document.body || state.native) return;   // 等守护循环下次调；一键原生下壁纸本来就不该出现
    const b = mk('div', 'cwpe-csp-chip', '壁纸未加载 · 点此修复');
    b.title = '页面在注入之前就加载完了，CSP 挡住了壁纸。点一下重载页面（正在生成的回复会中断）。';
    b.style.cssText = ['position:fixed', 'left:10px', 'bottom:14px', 'z-index:2147483000', 'padding:4px 10px',
      'border-radius:999px', 'cursor:pointer', 'background:rgba(120,60,20,.72)', 'color:#ffe9d6',
      'font:11px/16px system-ui,"Segoe UI",sans-serif', 'border:1px solid rgba(255,190,120,.45)',
      'box-shadow:0 2px 8px rgba(0,0,0,.35)', 'user-select:none'].join(';');
    b.addEventListener('click', (e) => {
      e.stopPropagation(); b.textContent = '正在修复…';
      try {
        if (typeof window.__cwpeHost === 'function') {
          window.__cwpeHost(JSON.stringify({ t: 'repair' }));
          setTimeout(() => { if (b.isConnected && window.__CWPE_CSP_BLOCKED__) b.textContent = '修复请求已发出…'; }, 2500);
          return;
        }
      } catch { /* ignore */ }
      b.textContent = '正在重载…'; location.reload();
    });
    document.body.appendChild(b);
    cspChip = b;
    autoRepair();   // 不等用户点：自己把「bypass + 重载」发出去
  }
  const AUTO_REPAIR_KEY = 'cwpe.autoRepairAt';
  /** 被 CSP 挡住时自动请求注入器修复一次；30 秒内只发一次，避免重载循环。 */
  function autoRepair() {
    if (state.native) return;
    if (typeof window.__cwpeHost !== 'function') return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(AUTO_REPAIR_KEY) || 0); } catch { last = 0; }
    if (last && Date.now() - last < 30000) return;
    try { sessionStorage.setItem(AUTO_REPAIR_KEY, String(Date.now())); } catch { /* ignore */ }
    if (cspChip) cspChip.textContent = '壁纸未加载 · 自动修复中…';
    try { window.__cwpeHost(JSON.stringify({ t: 'repair' })); } catch { /* ignore */ }
  }
  function hideCspChip() {
    window.__CWPE_CSP_BLOCKED__ = false;
    if (cspChip) { cspChip.remove(); cspChip = null; }
  }
  /** 原生模式下唯一的入口：左下角一枚半透明小胶囊，inline 样式，不依赖被删掉的样式表。 */
  function buildNativeChip() {
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    if (!document.body) return;
    const b = mk('div', 'cwpe-native-chip', '壁纸');
    b.title = '当前是原生界面 · 点一下恢复壁纸引擎';
    b.style.cssText = ['position:fixed', 'left:10px', 'bottom:56px', 'z-index:2147483000', 'padding:3px 9px',
      'border-radius:999px', 'background:rgba(20,20,24,.55)', 'color:#e6e6ea',
      'font:11px/16px system-ui,"Segoe UI",sans-serif', 'border:1px solid rgba(255,255,255,.18)',
      'cursor:pointer', 'opacity:.3', 'transition:opacity .15s', 'user-select:none',
      'backdrop-filter:none', 'box-shadow:none'].join(';');
    b.onmouseenter = () => { b.style.opacity = '.95'; };
    b.onmouseleave = () => { b.style.opacity = '.32'; };
    b.addEventListener('click', (e) => { e.stopPropagation(); exitNative(); });
    document.body.appendChild(b);
  }
  /** 一键原生（软）：三个外观层全关，但 🖼 按钮和面板留着 —— 调东西不能有前置条件。 */
  function enterNative() {
    if (cfg().cwpeWallpaper === false && cfg().glass === false && cfg().cwpeRadius === false) return 'already-native';
    saveCfg({ cwpeWallpaper: false, glass: false, cwpeRadius: false });
    state.native = false;      // 不做「拆 UI」那套，面板必须一直在
    setNativeFlag(false);      // 清掉旧版留下的硬撤标记
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    restoreInlineOverrides();  // 立刻还原 inline 覆盖，不等 enforceGlass 的 2.5 秒轮询
    purgeInlineGlass();
    const layerEl = document.getElementById(LAYER_ID);   // refreshAll 是异步的，等它会有 1-2 秒延迟感
    if (layerEl) layerEl.remove();
    document.documentElement.classList.remove('cwpe-on');
    ensureStyle(); ensureChat(); refreshAll(); syncAllPanes(); window.__CWPE_NATIVE__ = true;
    return 'native';
  }
  /** 回到完整外观：壁纸 + 玻璃 + 圆角全开（幂等，重复调用不报错）。 */
  function exitNative() {
    const wasFull = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false && !state.native;
    saveCfg({ cwpeWallpaper: true, glass: true, cwpeRadius: true }); state.native = false; setNativeFlag(false);
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    ensureStyle(); buildUi(); refreshAll(); startParallax(); window.__CWPE_BOOTED__ = true; window.__CWPE_NATIVE__ = false;
    return wasFull ? 'already-wallpaper' : 'wallpaper';
  }
  /** 硬撤（逃生口，只在 CLI 用）：把客户端自己从页面里拆干净，连 🖼 按钮都不留。 */
  function hardTeardown() {
    state.native = true; setNativeFlag(true); teardownVisuals(); buildNativeChip(); window.__CWPE_NATIVE__ = true;
    return 'hard-native';
  }

  // ── 连接壁纸库 / 首次教程 ──────────────────────────────────────────────
  function setWarn(text) {
    const w = panel && panel.querySelector('#cwpe-warn');
    if (!w) return;
    w.hidden = !text; w.textContent = text || '';
  }
  async function fetchPreflight() {
    try {
      const res = await fetch(API('/cwpe/preflight'), { cache: 'no-store' });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }
  /** 壁纸服务会因为连接/重启短暂下线，这里等它回来。 */
  async function waitForHost(ms) {
    const until = Date.now() + (ms || 20000);
    while (Date.now() < until) {
      const p = await fetchPreflight();
      if (p && p.ok) return p;
      await new Promise((r) => setTimeout(r, 800));
    }
    return null;
  }
  async function markTutorialDone() {
    saveCfg({ cwpeTutorialDone: true });
    try { await fetch(API('/cwpe/tutorial-done'), { method: 'POST' }); } catch { /* ignore */ }
  }
  async function connectLibrary() {
    setWarn('正在打开目录选择框…');
    let picked;
    try {
      picked = await (await fetch(API('/cwpe/pick-folder'), { method: 'POST' })).json();
    } catch (err) {
      setWarn('打不开选择框：' + err.message + '（也可以把路径填进 data/connect.json）');
      return;
    }
    if (!picked || !picked.ok) {
      setWarn(picked && picked.error === 'cancelled' ? '已取消选择' : '没有选中目录');
      return;
    }
    setWarn('正在连接：' + picked.path);
    let out;
    try {
      out = await (await fetch(API('/cwpe/connect'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: picked.path }),
      })).json();
    } catch {
      out = { ok: true, restart: true };   // 连上后 host 会主动重启，fetch 断在这里不算失败
    }
    if (out && out.ok === false) { setWarn('这个目录用不了：' + (out.hint || out.error)); return; }
    setWarn('已连接' + (out.workshopCount ? '（' + out.workshopCount + ' 张壁纸）' : '') + '，壁纸服务重启中…');
    const p = await waitForHost(25000);
    await refreshAll(); await markTutorialDone(); hideTutorial(true);
    setWarn(p && p.connected ? '壁纸库已连接，点任意一张就能用' : '服务已回来，但库里还是没有壁纸 —— 检查一下 Steam 里是否装了 Wallpaper Engine');
    setTimeout(() => setWarn(''), 4000);
  }

  const TUTORIAL_HTML = `
    <div class="cwpe-tut-mask" id="cwpe-tut-mask"></div>
    <div class="cwpe-tut" id="cwpe-tut" role="dialog" aria-label="使用教程">
      <div class="cwpe-tut-title">第一次用：先把壁纸接上</div>
      <ol class="cwpe-tut-steps">
        <li><b>打开 Steam</b>，确认 Wallpaper Engine 已安装，并订阅几张想要的壁纸。</li>
        <li>点下面的「选择 Steam 目录」，选到<b>含有 steamapps 文件夹</b>的那个目录。</li>
        <li>连上后壁纸服务会自己重启（约 5 秒），回到「壁纸」页点一张就能用。</li>
      </ol>
      <div class="cwpe-tut-actions">
        <button class="cwpe-tut-btn cwpe-tut-primary" data-tut="connect">选择 Steam 目录</button>
        <button class="cwpe-tut-btn" data-tut="upload">上传自己的图片 / 视频</button>
        <button class="cwpe-tut-btn" data-tut="skip">知道了</button>
      </div>
      <div class="cwpe-tut-note">没有 Wallpaper Engine 也能用：上传自己的图片或视频，玻璃、圆角、视差一样生效。</div>
    </div>`;

  function buildTutorial() {
    if (document.getElementById('cwpe-tut')) return;
    const wrap = mk('div'); wrap.id = 'cwpe-tut-wrap'; wrap.innerHTML = TUTORIAL_HTML;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-tut]');
      if (!btn) return;
      const act = btn.getAttribute('data-tut');
      if (act === 'skip') { await markTutorialDone(); hideTutorial(true); return; }
      if (act === 'upload') {
        await markTutorialDone(); hideTutorial(true);
        if (panel) {
          panel.hidden = false; state.panelOpen = true; showPane('wall');
          const file = panel.querySelector('#cwpe-file');
          if (file) file.click();
        }
        return;
      }
      if (act === 'connect') {
        btn.disabled = true; btn.textContent = '连接中…';
        await connectLibrary(); btn.disabled = false; btn.textContent = '选择 Steam 目录';
      }
    });
  }
  function hideTutorial() {
    const w = document.getElementById('cwpe-tut-wrap');
    if (w) w.remove();
  }
  let tutorialChecked = false;
  async function maybeShowTutorial(force) {
    if (tutorialChecked && !force) return;
    tutorialChecked = true;
    if (cfg().cwpeTutorialDone === true && !force) return;
    const p = await fetchPreflight();
    if (!p) return;                        // 服务还没起来，下次再说
    if (p.tutorialDone && !force) return;   // 用户点过「知道了」
    buildTutorial();
    const info = document.getElementById('cwpe-tut-info');
    if (info && p.libraries && p.libraries.length) {
      const lib = p.libraries.find((l) => l.hasWorkshop || l.hasWallpaperEngine);
      info.textContent = lib ? ('已发现：' + lib.steamRoot + (lib.workshopCount ? '（' + lib.workshopCount + ' 张）' : '')) : '';
    }
  }

  function boot() {
    if (document.readyState !== 'complete' || !document.body) { setTimeout(boot, 300); return; }
    const leftover = document.getElementById('cwpe-probe');   // 旧版调试注入的探针残留
    if (leftover) leftover.remove();
    dropObsoleteKeys();
    window.__CWPE_RESTORE_NATIVE__ = enterNative; window.__CWPE_RESTORE_WALLPAPER__ = exitNative;
    window.__CWPE_HARD_TEARDOWN__ = hardTeardown;
    window.__CWPE_CSP_CHIP__ = (on) => { if (on) { showCspChip(); return 'shown'; } hideCspChip(); return 'hidden'; };
    window.__CWPE_DEBUG__ = {
      panels: () => ({ marked: document.querySelectorAll('[data-cwpe-glass-panel]').length, native: state.native, glass: cfg().glass }),
      glassify: () => { glassifyPanels(); return 'ran'; },
      restorePanels: () => { restoreAllPanelGlass(); return 'restored'; },
      connect: () => connectLibrary(),
      tutorial: () => { tutorialChecked = false; maybeShowTutorial(true); return 'shown'; },
      preflight: () => fetchPreflight(),
      ancestors: () => {
        const body = document.querySelector('[class*="ComposerLayoutBody"]');
        if (!body) return 'no-composer';
        const out = [];
        let p = body;
        for (let i = 0; i < 12 && p; i++, p = p.parentElement) {
          const cs = getComputedStyle(p), before = getComputedStyle(p, '::before');
          out.push({
            cls: String(p.className).slice(0, 40), bg: cs.backgroundColor,
            img: cs.backgroundImage === 'none' ? '' : 'has-img',
            shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 40),
            pbg: before.backgroundColor, pimg: before.backgroundImage === 'none' ? '' : 'has-img',
          });
        }
        return out;
      },
    };
    window.addEventListener('resize', () => { try { syncChrome(); } catch { /* ignore */ } });
    window.__CWPE_APPLY_CONFIG__ = () => {
      const c = cfg();
      window.__CWPE_NATIVE__ = c.cwpeWallpaper === false && c.glass === false && c.cwpeRadius === false;
      ensureStyle(); ensureChat(); refreshAll();
      return 'applied';
    };
    if (nativeWanted()) setNativeFlag(false);   // 旧版「硬撤」的标记：现在原生只是三个开关全关
    window.__CWPE_NATIVE__ = cfg().cwpeWallpaper === false && cfg().glass === false && cfg().cwpeRadius === false;
    state.fpsTarget = fpsTargetFrom(cfg().cwpeWallpaperFps); ensureStyle(); buildUi(); refreshAll(); startParallax();
    document.addEventListener('visibilitychange', onVisibility);
    window.__CWPE_BOOTED__ = true; startDomGuard(); startPanelObserver(); hookRouteChanges(); setTimeout(maybeShowTutorial, 1200);
  }

  let guardStarted = false;
  function startDomGuard() {
    if (guardStarted) return;
    guardStarted = true;
    every(() => {
      if (!document.body || state.native) return;   // 一键原生：别把刚撤掉的按钮和壁纸层补回来
      if (window.__CWPE_CSP_BLOCKED__ && !document.querySelector('.cwpe-csp-chip')) showCspChip();
      if (!document.querySelector('.cwpe-fab') || !document.querySelector('.cwpe-panel')) {
        fab = null; panel = null; grid = null; dot = null; buildUi(); syncPlayBtn(); syncTitle(); refreshGrid();
      }
      if (state.current && !document.getElementById(LAYER_ID)) render();
    }, 3000);
  }

  if (document.readyState === 'complete') {
    boot();
  } else {
    window.addEventListener('load', () => boot(), { once: true });
    setTimeout(boot, 800);
  }
})();