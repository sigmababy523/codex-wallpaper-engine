// 注入到 Codex 页面的壁纸客户端（由 injector.mjs 通过 CDP 注入，不依赖 Codex++ 扩展系统）。
(() => {
  'use strict';
  if (window.__CWPE_ACTIVE__) return;
  window.__CWPE_ACTIVE__ = true;
  const KEY = String(window.__CWPE_ASSET_KEY__ || '');
  const lifetime = new AbortController();
  const life = lifetime.signal;
  const GEN = (window.__CWPE_GEN__ || 0) + 1;
  window.__CWPE_GEN__ = GEN;
  const alive = () => !life.aborted && window.__CWPE_GEN__ === GEN;
  window.__CWPE_CLIENT_LIVE__ = true;
  const timers = new Set();
  const every = (fn, ms) => {
    const id = setInterval(() => { if (!alive()) { clearInterval(id); return; } fn(); }, ms);
    timers.add(id);
    return id;
  };
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => root.querySelectorAll(sel);
  const mk = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text != null) el.textContent = text; return el; };
  const imp = (el, map) => { for (const k in map) el.style.setProperty(k, map[k], 'important'); return el; };
  const PORT = 9327;
  const BASE = 'http://127.0.0.1:' + PORT;
  const API = (p) => BASE + p;
  const LAYER_ID = 'cwpe-layer';
  const STYLE_ID = 'cwpe-style';
  const CHAT_STYLE_ID = 'cwpe-chat';
  const SPEC = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';
  // 界面语言由服务端注入时写入 window.__CWPE_LANG__（'en' | 'zh'，缺省按中文）
  const LANG_EN = window.__CWPE_LANG__ === 'en';
  if (document.documentElement) document.documentElement.classList.toggle('cwpe-lang-en', LANG_EN);
  /** 界面文案：zh 为中文原文，en 为英文。 */
  const T = (zh, en) => (LANG_EN ? en : zh);
  const TYPE_LABEL = { scene: T('场景', 'Scene'), video: T('视频', 'Video'), image: T('图片', 'Image'), web: T('网页', 'Web'), gif: 'GIF' };

  const state = {
    inventory: null, settings: {}, current: null, playing: true, visible: true,
    slides: { timer: 0, index: 0, images: [] },
    panelOpen: false,
    pane: 'wall',     // 面板当前页签：wall / look / radius
    native: false,    // true = 硬撤（CLI 逃生口）：壁纸层/按钮全没了，只留小胶囊
    fpsTarget: 0,     // 壁纸帧率上限（0 = 跟显示器）
    fpsBusy: false,   // 转码/取帧任务是否仍在等待（用于回前台续轮询，避免依赖提示文案）
    libFilter: 'all', // 壁纸库筛选：'all' | 'fav'（收藏+我的） | 'online' | 'workshop'
    filterType: '',   // 'scene' | 'video' | 'image' | 'web' | ''
    filterRating: '', // 'Everyone' | 'Questionable' | 'Mature' | ''
    query: '',        // 标题搜索
    palette: null,    // 当前壁纸取色结果 { id, glass, accent }
    paletteId: '',    // palette 对应的壁纸 id
    online: { items: [], page: 1, lastPage: 1, q: '', loading: false, error: '', loaded: false },
  };

  // ── 配置（本地，可在面板里改） ──────────────────────────────────────────────
  const CFG_KEY = 'cwpe-config-v1';
  const defaults = {
    glass: true, glassAlpha: 62, glassBlur: 12,
    contentDim: 0,    // 主内容区暗色蒙版（0 = 壁纸全透出）
    wallDim: 0,       // 只压壁纸这一层
    volume: 0, fit: 'cover', slidesSeconds: 30,
    pauseOnHidden: true,
    cwpeMsgAlpha: 50, cwpeMsgRadius: 18, cwpeMsgBlur: 10,
    cwpeGlassMsgs: true,
    cwpeParallax: true, cwpeParallaxDepth: 60, cwpeParallaxSmooth: 90,
    cwpeWallpaperFps: 'max',      // 'pause' | '15' | '30' | '60' | 'max'
    cwpeWallpaperMaxWidth: 0,     // 抽帧副本最大宽度（0 = 原分辨率）
    cwpeTutorialDone: false,
    cwpeGlassColor: '#16161a', cwpeAutoColor: true, cwpeGlassFidelity: 100,
    cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
    cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    cwpeWallpaper: true, cwpeRadius: true,
    cwpeFavs: [], cwpeHidden: [], cwpeUploaded: [], cwpeCrops: {},
    cwpeFilterType: '', cwpeFilterRating: '', cwpeFilterQuery: '', cwpeLibTab: 'all',
    cwpeGlassPanels: true, cwpePanelAlpha: 62, cwpeRightPanelAlpha: 0, cwpeMode: 'glass',
    cwpeSideAlpha: null, cwpeTitleAlpha: null,   // null = 跟随 glassAlpha
    cwpeOfficialTheme: '',        // '' = 跟随 App 官方亮暗；'light' | 'dark' = 面板按钮覆盖
    cwpeOfficialThemeBase: '',    // 选覆盖时 App 官方自己的亮暗；官方后来换了，覆盖作废
  };
  // ── 官方亮暗背景：面板按钮一键切（写 html[data-theme]），选择记在本地配置 ──
  const OFFICIAL_THEMES = new Set(['light', 'dark']);
  let themeWatchArmed = false;
  let themeObserver = null;
  const officialThemeNow = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const officialThemeRaw = () => {
    const t = document.documentElement.dataset.theme;
    return OFFICIAL_THEMES.has(t) ? t : '';
  };
  function syncOfficialThemeUI() {
    const btns = panel && panel.isConnected ? panel.querySelectorAll('[data-act="theme"]') : null;
    if (!btns) return;
    const cur = officialThemeNow();
    for (const b of btns) {
      const on = b.getAttribute('data-theme') === cur;
      const val = on ? '1' : '0';
      if (b.dataset.on !== val) b.dataset.on = val;
      const pressed = String(on);
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    }
  }
  function setOfficialThemeDom(mode) {
    if (!OFFICIAL_THEMES.has(mode)) return;
    const root = document.documentElement;
    if (root.dataset.theme !== mode) root.dataset.theme = mode;
  }
  // 通过 App 的 app-host RPC 写官方外观设置：主进程 nativeTheme 跟着变，
  // 右上角原生窗口按钮（最小化 / 最大化 / 关闭）的符号色才跟页面亮暗一致。
  // 只在读到的原生亮暗和要设置的不一致时才写，避免无谓地改官方设置。
  function syncNativeAppearance(mode) {
    if (!OFFICIAL_THEMES.has(mode)) return;
    try {
      if (matchMedia('(prefers-color-scheme: dark)').matches === (mode === 'dark')) return;
    } catch { return; }
    try {
      const ch = new MessageChannel();
      const port = ch.port1;
      let settled = false;
      let peerPush = 0;
      let timer = 0;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { port.close(); } catch { /* ignore */ }
        // 官方外观已经等于面板选择：基准跟着更新，之后官方真的改了才会作废覆盖。
        if (ok && cfg().cwpeOfficialThemeBase !== mode) saveCfg({ cwpeOfficialThemeBase: mode });
      };
      port.onmessage = (ev) => {
        const m = ev.data;
        if (!Array.isArray(m)) return;
        if (m[0] === 'push') {
          peerPush += 1;
          try { port.postMessage(['resolve', peerPush, null]); } catch { /* ignore */ }
        } else if (m[0] === 'resolve' || m[0] === 'reject' || m[0] === 'abort') {
          done(m[0] === 'resolve');
        }
      };
      port.start();
      window.postMessage({ type: 'connect-app-host', port: ch.port2 }, location.origin, [ch.port2]);
      port.postMessage(['push', ['pipeline', 0, ['services', 'settings', 'write'], ['appearanceTheme', mode]]]);
      port.postMessage(['pull', 1]);
      timer = setTimeout(() => done(false), 1500);
    } catch { /* ignore */ }
  }
  function applyOfficialTheme(mode) {
    if (!OFFICIAL_THEMES.has(mode)) return;
    // 记下 App 官方自己的亮暗：官方之后换了，面板覆盖就作废（见 startOfficialThemeWatch）。
    let base = cfg().cwpeOfficialThemeBase;
    if (!OFFICIAL_THEMES.has(cfg().cwpeOfficialTheme) || !OFFICIAL_THEMES.has(base)) base = officialThemeRaw();
    saveCfg({ cwpeOfficialTheme: mode, cwpeOfficialThemeBase: base });
    setOfficialThemeDom(mode);
    syncOfficialThemeUI();
    syncNativeAppearance(mode);
    try { ensureStyle(); } catch { /* ignore */ }
  }
  function startOfficialThemeWatch() {
    const appTheme = officialThemeRaw();
    let mode = cfg().cwpeOfficialTheme;
    // 官方在启动早期就写了自己的亮暗：和覆盖记录时的基准不一致（官方改过，
    // 或老配置没有基准）→ 覆盖已经过期，以官方为准；一致才继续维持面板里的选择。
    if (OFFICIAL_THEMES.has(mode) && appTheme && appTheme !== cfg().cwpeOfficialThemeBase) {
      saveCfg({ cwpeOfficialTheme: '', cwpeOfficialThemeBase: '' });
      mode = '';
    }
    if (OFFICIAL_THEMES.has(mode)) { setOfficialThemeDom(mode); syncNativeAppearance(mode); }
    syncOfficialThemeUI();
    if (themeWatchArmed || !document.documentElement) return;
    themeWatchArmed = true;
    // App 自己（设置 → 外观）改了亮暗要尊重官方，清掉面板里的覆盖；
    // App 启动时重写自己没变过的亮暗（更新 / 重载后常见），继续维持面板里的选择。
    themeObserver = new MutationObserver(() => {
      const cur = officialThemeNow();
      const want = cfg().cwpeOfficialTheme;
      const base = cfg().cwpeOfficialThemeBase;
      if (!OFFICIAL_THEMES.has(want) || cur === want) {
        syncOfficialThemeUI();
      } else if (OFFICIAL_THEMES.has(base) && cur === base) {
        setOfficialThemeDom(want);
        syncNativeAppearance(want);
      } else {
        saveCfg({ cwpeOfficialTheme: '', cwpeOfficialThemeBase: '' });
        syncOfficialThemeUI();
      }
      // 主题一变，玻璃层的墨色 / 边线 / 高光变量要跟着重算。
      try { ensureStyle(); } catch { /* ignore */ }
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  // 悬停侧栏覆盖在正文上方，不参与常驻侧栏的 L 形裁剪。
  // 样式表里不用 :has()：Chrome 每次样式重算都要拿 :has 匹配整棵树，滚动时实测掉 2~3 倍帧率。
  // 这里由 markFlags() 在 DOM 变化时给元素打标记类，CSS 只认类名。
  const PEEK_ASIDE = 'aside:not(.app-shell-left-panel):not(.app-shell-left-panel aside)';
  const PEEK_NAV = ':is(.sidebar-navigation, nav.sidebar-foreground)';
  const PEEK_GLASS = ':is(.cwpe-peek, .cwpe-peek-motion)';
  let cfgRaw, cfgSnapshot;
  /** 显式丢弃内存快照（外部直接改了 localStorage 时用）。 */
  function cfgReload() { cfgSnapshot = undefined; }
  function cfg() {
    if (cfgSnapshot) return cfgSnapshot;
    try {
      cfgRaw = localStorage.getItem(CFG_KEY) || '{}';
      cfgSnapshot = Object.assign({}, defaults, JSON.parse(cfgRaw));
    } catch {
      cfgSnapshot = Object.assign({}, defaults);
    }
    return cfgSnapshot;
  }
  let cfgWriteTimer = 0;
  function flushCfgWrite() {
    if (cfgWriteTimer) { clearTimeout(cfgWriteTimer); cfgWriteTimer = 0; }
    if (!cfgSnapshot) return;
    try { cfgRaw = JSON.stringify(cfgSnapshot); localStorage.setItem(CFG_KEY, cfgRaw); } catch { /* ignore */ }
  }
  function saveCfg(patch, defer) {
    cfgSnapshot = Object.assign({}, cfg(), patch);
    if (defer) { if (!cfgWriteTimer) cfgWriteTimer = setTimeout(flushCfgWrite, 160); }
    else flushCfgWrite();
    return cfgSnapshot;
  }

  // ── 一键原生 ────────────────────────────────────────────────────────────
  const NATIVE_KEY = 'cwpe-native';
  const nativeWanted = () => { try { return localStorage.getItem(NATIVE_KEY) === '1'; } catch { return false; } };
  const setNativeFlag = (on) => {
    try { if (on) localStorage.setItem(NATIVE_KEY, '1'); else localStorage.removeItem(NATIVE_KEY); }
    catch { /* ignore */ }
  };

  // ── 样式 ──────────────────────────────────────────────────────────────
  let cssCacheSig = '', cssCacheOut = '';
  function cssText() {
    const c = cfg();
    const cssSig = JSON.stringify(c) + '|' + officialThemeNow() + '|' + (state.native ? 1 : 0)
      + '|' + (autoPalette() ? autoPalette().glass + autoPalette().accent : '');
    if (cssSig === cssCacheSig && cssCacheOut) return cssCacheOut;
    const rgb = glassRgb();
    const mainDim = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const mainBgCss = `rgba(8, 8, 12, ${mainDim.toFixed(3)})`;
    const cAlpha = glassClear() ? 0 : Number(c.cwpeComposerAlpha ?? 78) / 100;
    const cBlur = Number(c.cwpeComposerBlur ?? 26);
    const cBg = `rgba(${rgb}, ${cAlpha.toFixed(3)})`;
    const pAlpha = glassClear() ? 0 : clampNum(c.cwpePanelAlpha, 0, 100, 62) / 100;
    const pBlur = clampNum(c.glassBlur, 0, 40, 12);
    const pSat = glassSat();
    // 深/浅主题统一：玻璃色按透明度叠到主题底色上算有效亮度，亮底用墨字、暗底用浅字。
    // 文字 / 边线 / 高光 / 阴影全走下面几组变量，不再按玻璃色硬编码。
    const rgbSum = rgb.split(/[ ,]+/).slice(0, 3).reduce((a, n) => a + Number(n || 0), 0);
    const themeBase = officialThemeNow() === 'light' ? 255 : 24;
    const lightBg = (rgbSum / 3) * pAlpha + themeBase * (1 - pAlpha) > 150;
    const ink = lightBg ? '#1f1f1f' : '#f5f5f7';
    const inkDim = lightBg ? 'rgba(31,31,31,.62)' : 'rgba(245,245,247,.62)';
    const hair = lightBg ? 'rgba(31,31,31,.14)' : 'rgba(255,255,255,.14)';
    const hairSoft = lightBg ? 'rgba(31,31,31,.08)' : 'rgba(255,255,255,.08)';
    const shine = lightBg ? 'rgba(255,255,255,.72)' : 'rgba(255,255,255,.45)';
    const shineSoft = lightBg ? 'rgba(255,255,255,.42)' : 'rgba(255,255,255,.22)';
    const shadow = lightBg ? 'rgba(0,0,0,.10)' : 'rgba(0,0,0,.16)';
    const shadowDeep = lightBg ? 'rgba(0,0,0,.16)' : 'rgba(0,0,0,.28)';
    const inkCss = `html.cwpe-glass{--cwpe-ink:${ink};--cwpe-ink-dim:${inkDim};--cwpe-hair:${hair};--cwpe-hair-soft:${hairSoft};--cwpe-shine:${shine};--cwpe-shine-soft:${shineSoft};}`;
    const pickerGlassCss = (c.glass === false || c.cwpeGlassPanels === false) ? '' : `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-rail{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-search{background: rgba(${rgb}, ${pAlpha.toFixed(3)}) !important; backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important; -webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;}
${lightBg ? `html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-search-input{color:var(--cwpe-ink) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-search-input::placeholder{color:var(--cwpe-ink-dim) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-search-icon{color:var(--cwpe-ink-dim) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-model-search>.codex-plus-model-view-controls{color:rgba(31,31,31,.6) !important;}` : ''}
`;
    // 顶栏「聊天 / 工作」模式开关：深色胶囊指示块与轨道换成玻璃。
    const toggleGlassCss = (c.glass === false || c.cwpeGlassPanels === false) ? '' : `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="group"] > span[class*="bg-background-mode-toggle-track"]{background: rgba(${rgb}, ${(pAlpha * 0.3).toFixed(3)}) !important; backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important; -webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="group"] > span[class*="indicator-"]{background: rgba(${rgb}, ${pAlpha.toFixed(3)}) !important; backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important; -webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important; box-shadow: inset 0 1px 0 var(--cwpe-shine), 0 2px 8px ${shadow} !important;}
${lightBg ? `html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="group"] > button[class*="text-mode-toggle-primary"]{color:var(--cwpe-ink) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="group"] > button[class*="text-mode-toggle-inactive"]{color:var(--cwpe-ink-dim) !important;}` : ''}
`;
    // 左上角 ChatGPT / Codex 模式切换下拉菜单：实色深底换玻璃（与通用 [role="menu"] 规则同款），浅玻璃时文字转深色。
    const modeMenuCss = (c.glass === false || c.cwpeGlassPanels === false) ? '' : `
${lightBg ? `html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="menu"] [role="menuitem"]{color:var(--cwpe-ink) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="menu"] [class*="text-codex-description"]{color:var(--cwpe-ink-dim) !important;} html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="menu"] svg{color:var(--cwpe-ink) !important;}` : ''}
`;
    // 任务面板透明、固定栏玻璃、工具条整条玻璃、Codex++ 侧栏条目只在激活时高亮。
    const qAlpha = (a) => (glassClear() ? 0 : a).toFixed(3);
    const codexPlusGlassCss = (c.glass === false || c.cwpeGlassPanels === false) ? '' : `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(.codex-plus-task-sidebar, .codex-plus-task-list-pane, .codex-plus-task-status, .codex-plus-task-pane-bar){background: transparent !important;background-color: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-task-detail{background: transparent !important;background-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-task-pane-bar{position: sticky !important; top: 0 !important; z-index: 3 !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-task-search{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass .codex-plus-task-nav[aria-current="true"]{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div[class*="catalogTopInset-"]{background: transparent !important; background-color: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; position: relative !important; top: auto !important; flex: 0 0 auto !important; margin-left: 0 !important; margin-right: 0 !important; padding-left: 0 !important; padding-right: 0 !important; transition: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main.cwpe-cat-main{border-left-width:0 !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div.cwpe-cat-scroll{overflow: hidden !important; scrollbar-gutter: auto !important; scrollbar-width: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div.cwpe-cat-scroll::-webkit-scrollbar{width:0 !important;height:0 !important;display:none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div.cwpe-cat-scroll > div:first-child{height: 100% !important; min-height: 0 !important; overflow: hidden !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div.cwpe-cat-scroll > div:first-child > :not([class*="catalogTopInset-"]){min-height: 0 !important; flex: 1 1 auto !important; overflow-y: auto !important; scrollbar-width: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass div.cwpe-cat-scroll > div:first-child > :not([class*="catalogTopInset-"])::-webkit-scrollbar{width: 0 !important; height: 0 !important; display: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-codex-plus-sidebar-entry][data-active="false"]{background-color: transparent !important; color: var(--cwpe-ink-dim) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-codex-plus-sidebar-entry][data-active="false"]:hover{background-color: rgba(${rgb}, ${qAlpha(pAlpha * 0.35)}) !important; color: var(--cwpe-ink) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-codex-plus-sidebar-entry][data-active="true"]{background-color: rgba(${rgb}, ${qAlpha(pAlpha)}) !important; color: var(--cwpe-ink) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-utility-rail]{background: rgba(${rgb}, ${qAlpha(pAlpha)}) !important; backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important; -webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-utility-rail] button{background: transparent !important; background-color: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-utility-rail] button:hover{background: rgba(${rgb}, ${qAlpha(pAlpha * 0.35)}) !important;}
`;
    // 悬停提示气泡、插件页的示例提示词卡与预览遮罩：实色底换玻璃，浅玻璃时文字转深色。
    const tooltipAndPluginCss = (c.glass === false || c.cwpeGlassPanels === false) ? '' : `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass{--cwpe-tip-bg: rgba(${rgb}, ${pAlpha.toFixed(3)}); --cwpe-tip-bf: blur(${pBlur}px) saturate(${pSat});}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([role="tooltip"], [role="menu"], [role="listbox"]){background: rgba(${rgb}, ${pAlpha.toFixed(3)}) !important;backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;-webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(button[class*="prompt-"], [class*="preview-"] > [class*="overlay-"]){background: rgba(${rgb}, ${qAlpha(pAlpha)}) !important;backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;-webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-pluginpage button[class*="bg-primary-solid"]{background: rgba(${rgb}, ${qAlpha(pAlpha)}) !important;backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;-webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;border-color: var(--cwpe-hair) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-pluginpage button[class*="bg-primary-solid"]:hover{background: rgba(${rgb}, ${qAlpha(pAlpha * 0.75 + 0.25)}) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-pluginpage span[class*="size-9"][class*="bg-surface"]{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [role="tooltip"], html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass button[class*="prompt-"], html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-pluginpage button[class*="bg-primary-solid"]{color:var(--cwpe-ink) !important;}
`;
    // 输入框玻璃整块在这里：关掉时连「清底」一起撤，原生表面才回得来。
    const composerCss = c.cwpeGlassComposer === false ? '' : `
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutRoot"]{background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;border: 0 !important;box-shadow: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="surface-nr8PSS"]{background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="overflow-clip"][class*="text-default"], [class*="overflow-clip"][class*="min-w-0"]){background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class*="ComposerRegion"], [class*="ComposerPosition"], [class*="ComposerChrome"], [class*="ComposerFooter"], [class*="home-composer-layout"] ){background-color: transparent !important;background-image: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form).cwpe-ca{background-color: transparent !important;background-image: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form).cwpe-ca::before, html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form).cwpe-ca::after{background-color: transparent !important;background-image: none !important;box-shadow: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]{background: ${cBg} !important;background-image: linear-gradient(180deg, var(--cwpe-shine-soft), rgba(255, 255, 255, .02) 40%, ${shadow}) !important;backdrop-filter: blur(${cBlur}px) saturate(150%) !important;-webkit-backdrop-filter: blur(${cBlur}px) saturate(150%) !important;box-shadow: inset 0 1px 0 var(--cwpe-shine), inset 0 -1px 0 var(--cwpe-hair-soft), inset 1px 0 0 var(--cwpe-hair), inset -1px 0 0 var(--cwpe-hair), 0 6px 18px ${shadowDeep} !important;border: 1px solid var(--cwpe-hair) !important;will-change: auto !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]::after{content: "" !important;position: absolute !important;inset: 0 !important;border-radius: inherit !important;pointer-events: none !important;z-index: -1 !important;background: radial-gradient(130% 74% at 50% -28%, var(--cwpe-shine-soft), rgba(255, 255, 255, 0) 62%), linear-gradient(180deg, var(--cwpe-hair-soft), rgba(255, 255, 255, 0) 20%) !important;box-shadow: inset 0 0 0 1px var(--cwpe-hair-soft) !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-trailing-controls]{background: rgba(${rgb}, ${qAlpha(pAlpha)}) !important;backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;-webkit-backdrop-filter: blur(${pBlur}px) saturate(${pSat}) !important;border-radius: 9999px !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-trailing-controls] :is(button, [role="button"]):not([class*="bg-composer-primary"]){background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-composer-trailing-controls] :is(button, [role="button"]):not([class*="bg-composer-primary"]):hover{background: rgba(${rgb}, ${qAlpha(pAlpha * 0.35)}) !important;}
`;
    const out = `#${LAYER_ID}{position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;z-index:-1 !important;overflow:hidden !important;pointer-events:none !important;background:transparent !important}#${LAYER_ID}[hidden]{display:none !important}#${LAYER_ID}>video,#${LAYER_ID}>img,#${LAYER_ID}>canvas,#${LAYER_ID}>iframe,#${LAYER_ID}>.cwpe-slide{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;border:0 !important;margin:0 !important;padding:0 !important}#${LAYER_ID}>.cwpe-slide{transition:opacity 900ms ease !important;opacity:0 !important}#${LAYER_ID}>.cwpe-slide.cwpe-on{opacity:1 !important}#${LAYER_ID}::after{content:"" !important;position:absolute !important;inset:0 !important;z-index:2 !important;pointer-events:none !important;background:rgba(0,0,0,var(--cwpe-wall-dim,0)) !important}html.cwpe-on,html.cwpe-on body{background:transparent !important}#${LAYER_ID}>#cwpe-plate{transform:none !important}#cwpe-plate{position:absolute !important;left:0 !important;top:0 !important;width:100% !important;height:100% !important;z-index:3 !important;pointer-events:none !important;background:var(--cwpe-plate-bg,rgba(255,255,255,.14)) !important;backdrop-filter:blur(var(--cwpe-plate-blur,20px)) saturate(140%) !important;-webkit-backdrop-filter:blur(var(--cwpe-plate-blur,20px)) saturate(140%) !important;transition:opacity .18s linear !important}html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass:is([data-app-shell-titlebar="true"],[class*="ApplicationMenuTopBar"],[class*="h-toolbar-sm"],[class*="ActionBar"]){background:transparent !important;background-image:none !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;box-shadow:none !important;border-color:transparent !important}${c.cwpeGlassSidebar === false ? '':`html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel{background:transparent !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;border-radius:0 0 var(--cwpe-side-r,18px) 0 !important}`}
${inkCss}
html.cwpe-glass body{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class*="ApplicationMenuTopBar"], [class*="ActionBar"] ){background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]){background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="background-uNUrfY"][class*="fade-"]{background: transparent !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ApplicationMenuTopBar"], [class*="ApplicationMenuTopBar"] *, [class*="ActionBar"], [class*="ActionBar"] *){background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;box-shadow: none !important;border-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main{clip-path: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main:is(.main-surface,[data-app-shell-main-surface],[class*="MainContentSurface"]){background: ${mainBgCss} !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class~="bg-surface"][class~="rounded-s-xl-base"], [class~="bg-surface"][class~="inset-y-0"][class~="end-0"] ){background: transparent !important;background-color: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is( [class~="bg-surface"][class~="rounded-s-xl-base"], [class~="bg-surface"][class~="inset-y-0"][class~="end-0"] )::after{display: none !important;box-shadow: none !important;background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-app-shell-surface-backing], html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-app-shell-surface-backing]::before, html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-app-shell-surface-backing]::after{background: transparent !important;background-color: transparent !important;background-image: none !important;box-shadow: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]{scrollbar-width: auto !important;scrollbar-color: auto !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar{width: 10px !important;height: 10px !important;background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar-track{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar-thumb{background: rgba(255,255,255,.26) !important;border-radius: 99px !important;border: 3px solid transparent !important;background-clip: content-box !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar-thumb:hover{background: rgba(255,255,255,.42) !important;border: 3px solid transparent !important;background-clip: content-box !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar-button{display: none !important;width: 0 !important;height: 0 !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel [class*="threadScroller-"]::-webkit-scrollbar-corner{background: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::before, html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::after{background: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="app-shell-content-fade"]{background: transparent !important;background-image: none !important;backdrop-filter: none !important;-webkit-backdrop-filter: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [data-sticky]::before{background: transparent !important;background-image: none !important;box-shadow: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(.codex-plus-page-overlay, .codex-plus-modal-content){background: transparent !important;background-color: transparent !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="electron:bg-surface"]{background: transparent !important;background-color: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="group/settings"] .sticky.bg-surface{background: transparent !important;background-color: transparent !important;background-image: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="group/settings"] .sticky.bg-surface::after{display: none !important;}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="group/settings"] [style*="--color-background-panel"]{background-color: transparent !important;}
${pickerGlassCss}
${toggleGlassCss}
${modeMenuCss}
${codexPlusGlassCss}
${tooltipAndPluginCss}
${c.cwpeGlassSidebar === false ? '' : `
html.cwpe-glass ${PEEK_GLASS}{
  background:var(--cwpe-plate-bg,rgba(22,22,26,.62)) !important;
  backdrop-filter:blur(var(--cwpe-plate-blur,22px)) saturate(140%) !important;
  border-radius:0 var(--cwpe-side-r,18px) var(--cwpe-side-r,18px) 0 !important;
}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){
  html.cwpe-glass ${PEEK_GLASS}{background:Canvas !important;backdrop-filter:none !important;}
}
html.cwpe-glass .cwpe-peek-motion > .contents > .cwpe-peek{
  background:transparent !important;backdrop-filter:none !important;
}`}
.cwpe-panel, .cwpe-tbtn, .cwpe-item{box-sizing: border-box !important;}
.cwpe-panel{
  --cwpe-bg: #17171b; --cwpe-card: #1e1e24; --cwpe-line: rgba(255,255,255,.07);
  --cwpe-text: #f5f5f7; --cwpe-muted: #c0c1c9; --cwpe-accent: #3085ed;
  --cwpe-gutter: 18px; --cwpe-r8: 8px; --cwpe-r10: 10px; --cwpe-r12: 12px; --cwpe-r14: 14px;
  position: fixed !important;left: 0 !important;top: var(--cwpe-chrome-h,36px) !important;bottom: 0 !important;z-index: 2147483001 !important;
  width: min(424px, 100vw) !important;min-width: 0 !important;min-height: 0 !important;
  display: flex !important;flex-direction: column !important;border-radius: 0 14px 14px 0 !important;overflow: hidden !important;border: 0 !important;
  border-right: 1px solid rgba(255,255,255,.09) !important;background: var(--cwpe-bg) !important;color: var(--cwpe-text) !important;
  box-shadow: 20px 0 56px rgba(0,0,0,.5) !important;isolation: isolate !important;
  font-family: "Segoe UI","Microsoft YaHei UI",system-ui,sans-serif !important;font-size: 12.5px !important;line-height: 1.45 !important;
  -webkit-font-smoothing: antialiased !important;animation: cwpe-panel-in 170ms cubic-bezier(.22,.61,.36,1) !important;}
.cwpe-lib-head{display: flex !important;flex-direction: column !important;gap: 8px !important;margin: 16px 0 10px !important;min-height: 22px !important;}
.cwpe-lh1{display: flex !important;align-items: center !important;gap: 8px !important;min-height: 22px !important;}
.cwpe-lh1 .cwpe-sec{flex: 1 !important;min-width: 0 !important;margin: 0 !important;}
.cwpe-lhtabs{margin-left: auto !important;display: flex !important;align-items: center !important;gap: 1px !important;padding: 1px !important;border-radius: 8px !important;background: rgba(255,255,255,.03) !important;}
.cwpe-lhtabs .cwpe-libt{min-height: 24px !important;height: 24px !important;padding: 0 6px !important;font-size: 11px !important;}
.cwpe-lh2{display: flex !important;align-items: center !important;gap: 6px !important;}
.cwpe-search{flex: 1 !important;min-width: 0 !important;display: flex !important;align-items: center !important;gap: 7px !important;height: 28px !important;padding: 0 8px !important;border-radius: 8px !important;border: 1px solid rgba(255,255,255,.10) !important;background: rgba(255,255,255,.05) !important;}
.cwpe-search svg{width: 11px !important;height: 11px !important;color: var(--cwpe-muted) !important;flex: none !important;}
.cwpe-search input{flex: 1 !important;min-width: 0 !important;height: 100% !important;border: 0 !important;background: transparent !important;color: var(--cwpe-text) !important;font-size: 12px !important;font-weight: 550 !important;outline: none !important;padding: 0 !important;font-family: inherit !important;}
.cwpe-search input::placeholder{color: #7d7e89 !important;}
.cwpe-filtertxt{height: 24px !important;display: inline-flex !important;align-items: center !important;gap: 4px !important;padding: 0 2px !important;border: 0 !important;background: transparent !important;color: var(--cwpe-muted) !important;font-size: 11.5px !important;font-weight: 500 !important;cursor: pointer !important;}
.cwpe-filtertxt:hover{color: #e8e9ee !important;}
.cwpe-filtertxt[data-open="1"]{color: #fff !important;}
.cwpe-filtertxt svg{width: 10px !important;height: 10px !important;opacity: .7 !important;}
.cwpe-fpop{position: fixed !important;left: var(--cwpe-fx, 0px) !important;top: var(--cwpe-fy, 0px) !important;z-index: 2147483002 !important;width: 178px !important;padding: 6px !important;border-radius: 12px !important;background: rgba(28,28,34,.97) !important;border: 1px solid rgba(255,255,255,.10) !important;box-shadow: 0 18px 44px rgba(0,0,0,.5) !important;display: flex !important;flex-direction: column !important;gap: 8px !important;}
.cwpe-fpop .grp{font-size: 10.5px !important;color: var(--cwpe-muted) !important;padding: 7px 8px 3px !important;}
.cwpe-fpop .sep{height: 1px !important;margin: 5px 7px !important;background: rgba(255,255,255,.07) !important;}
.cwpe-fpop .opt{display: flex !important;align-items: center !important;justify-content: space-between !important;width: 100% !important;height: 26px !important;padding: 0 8px !important;border: 0 !important;background: transparent !important;border-radius: 7px !important;color: #d6d7df !important;font-size: 11.5px !important;cursor: pointer !important;}
.cwpe-fpop .opt:hover{background: rgba(255,255,255,.06) !important;color: #fff !important;}
.cwpe-fpop .opt[data-on="1"]{color: #fff !important;}
.cwpe-fpop .opt[data-on="1"]::after{content: "✓" !important;font-size: 10px !important;opacity: .9 !important;}
.cwpe-group{border: 1px solid rgba(255,255,255,.075) !important;border-radius: 14px !important;background: rgba(12,12,16,.42) !important;overflow: hidden !important;}
.cwpe-group .cwpe-crow, .cwpe-group .cwpe-crow-toggle{padding-left: 14px !important;padding-right: 14px !important;}
.cwpe-ghead{display: flex !important;align-items: center !important;gap: 8px !important;height: 44px !important;padding: 0 16px !important;font-size: 12.5px !important;font-weight: 600 !important;color: var(--cwpe-text) !important;background: rgba(255,255,255,.022) !important;}
.cwpe-ghead .badge{margin-left: auto !important;font-size: 11px !important;color: var(--cwpe-muted) !important;font-weight: 500 !important;}
.cwpe-nowrow{display: flex !important;align-items: center !important;gap: 10px !important;margin: 10px 0 0 !important;padding: 0 14px !important;}
.cwpe-nowrow .cwpe-actions .cwpe-tbtn{padding: 6px 9px !important;white-space: nowrap !important;}
.cwpe-nowrow .cwpe-icon{width: 30px !important;height: 30px !important;}
.cwpe-hero{position: relative !important;flex: 0 1 104px !important;aspect-ratio: 16 / 9 !important;height: auto !important;border-radius: 8px !important;overflow: hidden !important;background: #101014 !important;border: 1px solid rgba(255,255,255,.08) !important;margin: 0 !important;display: flex !important;align-items: flex-end !important;}
.cwpe-hero img{position: absolute !important;inset: 0 !important;width: 100% !important;height: 100% !important;object-fit: cover !important;}
.cwpe-hero .sh{position: absolute !important;inset: 0 !important;background: linear-gradient(180deg, rgba(0,0,0,0) 38%, rgba(0,0,0,.66) 100%) !important;}
.cwpe-hero .cap{position: relative !important;padding: 4px 7px !important;display: flex !important;flex-direction: row !important;align-items: baseline !important;gap: 6px !important;color: #fff !important;min-width: 0 !important;width: 100% !important;background: linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,.72) 100%) !important;}
.cwpe-hero .cap .nm{font-size: 10.5px !important;font-weight: 600 !important;white-space: nowrap !important;overflow: hidden !important;text-overflow: ellipsis !important;flex: 0 1 auto !important;min-width: 0 !important;}
.cwpe-hero .cap .cwpe-ren{font:600 10px/16px "Segoe UI","Microsoft YaHei UI",sans-serif;color:#fff;background:rgba(255,255,255,.14);border:0;border-radius:4px;padding:0 5px;cursor:pointer;flex:0 0 auto;pointer-events:auto;}
.cwpe-hero .cap .cwpe-ren:hover{background:rgba(255,255,255,.28);}
.cwpe-hero .cap .sub{display: none !important;}
.cwpe-hero[data-empty="1"]{display: grid !important;place-items: center !important;height: auto !important;color: #8a8b96 !important;font-size: 12px !important;margin-top: 10px !important;}
.cwpe-del{position: absolute !important;right: 6px !important;bottom: 6px !important;z-index: 4 !important;width: 22px !important;height: 22px !important;padding: 0 !important;border: 0 !important;border-radius: 6px !important;display: grid !important;place-items: center !important;background: rgba(8,8,12,.52) !important;color: #fff !important;cursor: pointer !important;opacity: .62 !important;transition: opacity 120ms ease, background 120ms ease !important;}
.cwpe-item:hover .cwpe-del{opacity: 1 !important;}
.cwpe-del:hover{background: rgba(30,30,34,.9) !important;}
.cwpe-upempty{grid-column: 1 / -1 !important;padding: 26px 8px !important;text-align: center !important;font-size: 12px !important;color: #8a8b96 !important;}
.cwpe-upcard{aspect-ratio: 16/9 !important;display: flex !important;flex-direction: column !important;align-items: center !important;justify-content: center !important;gap: 6px !important;border: 1px dashed rgba(255,255,255,.18) !important;border-radius: 10px !important;background: rgba(255,255,255,.035) !important;color: var(--cwpe-muted) !important;font-size: 11.5px !important;cursor: pointer !important;font-family: inherit !important;}
.cwpe-upcard svg{width: 15px !important;height: 15px !important;}
.cwpe-upcard:hover{background: rgba(255,255,255,.07) !important;color: #fff !important;border-color: rgba(255,255,255,.3) !important;}
.cwpe-upcard small{font-size: 10px !important;line-height: 1.25 !important;opacity: .72 !important;padding: 0 8px !important;text-align: center !important;}
.cwpe-updir{grid-column: 1 / -1 !important;display: flex !important;align-items: center !important;gap: 8px !important;min-width: 0 !important;padding: 8px 10px !important;border-radius: 8px !important;background: rgba(255,255,255,.04) !important;font-size: 11px !important;color: var(--cwpe-muted) !important;}
.cwpe-updir .cwpe-updir-label{flex: none !important;color: var(--cwpe-text) !important;font-weight: 500 !important;}
.cwpe-updir .cwpe-updir-path{flex: 1 1 auto !important;min-width: 0 !important;overflow: hidden !important;text-overflow: ellipsis !important;white-space: nowrap !important;}
.cwpe-updir .cwpe-tbtn{flex: none !important;padding: 4px 8px !important;font-size: 11px !important;}
@keyframes cwpe-panel-in{from{opacity: .3;transform: translateX(-18px);}to{opacity: 1;transform: translateX(0);}}
.cwpe-panel[hidden]{display: none !important;}

.cwpe-panel, .cwpe-panel *, .cwpe-tut-wrap{-webkit-app-region: no-drag !important;}

/* 入口按钮的悬停提示：参数对齐原生 Tooltip（#1f1f1f 底、16px 圆角、5/12 内边距、14/18 字、430 字重）。 */
#cwpe-tip{position: fixed !important;left: var(--cwpe-tip-x, 0px) !important;top: var(--cwpe-tip-y, 0px) !important;z-index: 2147483000 !important;pointer-events: none !important;
  background: var(--cwpe-tip-bg, rgb(31, 31, 31)) !important;backdrop-filter: var(--cwpe-tip-bf, none) !important;-webkit-backdrop-filter: var(--cwpe-tip-bf, none) !important;color: #fff !important;border-radius: 16px !important;padding: 6px 12px !important;
  font-size: 14px !important;line-height: 18px !important;font-weight: 430 !important;white-space: nowrap !important;
  box-shadow: 0 8px 18px rgba(15, 23, 42, .2) !important;opacity: 0 !important;transform: translateY(-2px) !important;
  transition: opacity 120ms ease, transform 120ms ease !important;}
#cwpe-tip[data-on="1"]{opacity: 1 !important;transform: none !important;}


/* 左下角入口：钉在侧栏最底部那颗按钮上方，36×36，与侧栏图标同尺寸 */
.cwpe-entry{position: fixed !important;z-index: 2147483000 !important;width: 36px !important;height: 36px !important;margin: 0 !important;padding: 0 !important;border: 0 !important;border-radius: 8px !important;display: grid !important;place-items: center !important;background: transparent !important;color: inherit !important;cursor: pointer !important;outline: none !important;isolation: isolate !important;-webkit-app-region: no-drag !important;}
.cwpe-entry::before{content: "" !important;position: absolute !important;inset: 0 !important;border-radius: 8px !important;background: transparent !important;transition: background 100ms ease !important;}
.cwpe-entry:hover::before{background: rgba(31, 31, 31, .08) !important;}
.cwpe-entry[data-selected="1"]::before{background: rgba(31, 31, 31, .14) !important;}
.cwpe-entry svg{position: relative !important;z-index: 1 !important;width: 16px !important;height: 16px !important;display: block !important;}
/* 入口是侧栏底部工具条上方的一个真实槽位：参与 nav 的竖向排版，
   占 44px 高、不覆盖任何内容；侧栏收放、窗口缩放、面板开关都跟着走，不靠视口坐标。 */
.cwpe-entry--rail{z-index: 2147483000 !important;}
/* 给入口留位，长标题由原生 flex 区域截断。 */
[data-app-shell-titlebar="true"] [class*="Toolbar-"] > .ms-auto.cwpe-tbpad{
  padding-inline-start:44px !important;
}

.cwpe-head{display: flex !important;align-items: center !important;gap: 9px !important;height: 48px !important;flex: 0 0 auto !important;
  padding: 0 10px 0 16px !important;border-bottom: 1px solid var(--cwpe-line) !important;background: var(--cwpe-bg) !important;
  font-size: 13px !important;font-weight: 600 !important;letter-spacing: .01em !important;}
.cwpe-head .sp{flex: 1 !important;}
.cwpe-check{font:500 12px/28px "Segoe UI","Microsoft YaHei UI",sans-serif;color:var(--cwpe-muted);background:transparent;border:0;padding:0 4px;cursor:pointer;}
.cwpe-check:hover{color:var(--cwpe-text);}
/* English labels are wider than the Chinese originals: keep header controls on one line and give row labels room. */
html.cwpe-lang-en #cwpe-name,html.cwpe-lang-en .cwpe-head .cwpe-check,html.cwpe-lang-en .cwpe-lh1 .cwpe-sec{white-space:nowrap !important;}
html.cwpe-lang-en #cwpe-name,html.cwpe-lang-en .cwpe-head .cwpe-check{flex:none !important;}
html.cwpe-lang-en .cwpe-crow:not(.cwpe-crow-toggle):not(.cwpe-crow-seg){grid-template-columns:124px minmax(0,1fr) 44px 20px !important;}
.cwpe-ver{font:500 11px/28px "Segoe UI","Microsoft YaHei UI",sans-serif;color:var(--cwpe-muted);font-variant-numeric:tabular-nums;white-space:nowrap;flex:0 0 auto;}
.cwpe-dl svg{width:15px !important;height:15px !important;display:block !important;}
.cwpe-dl[hidden]{display:none !important;}
.cwpe-entry--update{background:#0969da !important;border-radius:50% !important;color:#fff !important;box-shadow:0 2px 8px rgba(0,0,0,.4) !important;}
.cwpe-entry--update::before{border-radius:50% !important;background:transparent !important;}
.cwpe-entry--update:hover::before{background:rgba(255,255,255,.16) !important;}
.cwpe-head .cwpe-tbtn{width: 28px !important;height: 28px !important;border-radius: 7px !important;padding: 0 !important;border-color: transparent !important;background: transparent !important;color: #a9aab4 !important;font-size: 13px !important;}
.cwpe-head .cwpe-tbtn:hover{background: rgba(255,255,255,.08) !important;color: #fff !important;}
.cwpe-dot{width: 7px !important;height: 7px !important;border-radius: 50% !important;background: #c95454 !important;box-shadow: 0 0 0 3px rgba(201,84,84,.14) !important;}
.cwpe-dot.ok{background: #3fa76b !important;box-shadow: 0 0 0 3px rgba(63,167,107,.14) !important;}

.cwpe-tabs{display:flex !important;gap:2px !important;flex:none !important;margin:4px var(--cwpe-gutter) 12px !important;
  padding:3px !important;border-radius:10px !important;background:rgba(255,255,255,.09) !important;}
.cwpe-tab{flex:1 !important;min-height:30px !important;padding:4px !important;border:0 !important;border-radius:7px !important;background: transparent !important;
  color: var(--cwpe-muted) !important;font-size: 12.5px !important;font-family: inherit !important;cursor: pointer !important;
  user-select: none !important;transition: color 120ms ease !important;}
.cwpe-tab:hover{background: rgba(255,255,255,.06) !important;color: #fff !important;}
.cwpe-panel button:focus-visible, .cwpe-panel input:focus-visible, .cwpe-panel select:focus-visible{outline: 2px solid rgba(255,255,255,.62) !important;outline-offset: 2px !important;}
.cwpe-tab[data-on="1"]{background:rgba(255,255,255,.18) !important;color:#fff !important;font-weight:600 !important;box-shadow:0 1px 4px #0003 !important;}

.cwpe-pane{scrollbar-color: rgba(255,255,255,.22) transparent !important;display: flex !important;flex-direction: column !important;gap: 16px !important;padding: 14px var(--cwpe-gutter) 18px !important;
  min-height: 0 !important;overflow-y: auto !important;overscroll-behavior: contain !important;scrollbar-width: thin !important;}
.cwpe-pane[data-pane="wall"]{scrollbar-gutter:stable;}
.cwpe-pane::-webkit-scrollbar{width: 10px !important;}
.cwpe-pane::-webkit-scrollbar-thumb{background: rgba(255,255,255,.14) !important;border-radius: 999px !important;border: 3px solid transparent !important;background-clip: content-box !important;}
.cwpe-panel .cwpe-pane[hidden], #cwpe-fpop[hidden]{display:none !important;}
.cwpe-pane[data-pane="wall"]:not([hidden]){flex: 1 !important;display: block !important;gap: 0 !important;padding: 0 var(--cwpe-gutter) 20px !important;overflow-y: auto !important;scrollbar-color: rgba(255,255,255,.22) transparent !important;}

.cwpe-toolbar{display: flex !important;align-items: center !important;gap: 8px !important;padding: 0 !important;flex: 1 1 auto !important;min-width: 0 !important;flex-wrap: nowrap !important;}
.cwpe-transport{display: flex !important;align-items: center !important;gap: 5px !important;flex: 0 0 auto !important;}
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
.cwpe-actions{margin-left: auto !important;display: flex !important;align-items: center !important;gap: 5px !important;flex-wrap: nowrap !important;justify-content: flex-end !important;flex: 0 0 auto !important;}


.cwpe-sec{margin: 16px 0 8px !important;padding: 0 !important;border: 0 !important;font-size: 11px !important;font-weight: 600 !important;
  letter-spacing: .07em !important;color: #7d8290 !important;background: transparent !important;}
.cwpe-pane > .cwpe-sec:first-child{margin-top: 10px !important;}
.cwpe-sec:first-child{margin-top: 6px !important;}

.cwpe-card{display: flex !important;flex-direction: column !important;margin: 0 !important;padding: 10px 16px !important;
  background: var(--cwpe-card) !important;border: 1px solid var(--cwpe-line) !important;border-radius: 12px !important;}
.cwpe-card + .cwpe-card{margin-top: 8px !important;}
.cwpe-card[hidden]{display: none !important;}

.cwpe-crow{display: grid !important;grid-template-columns: 96px minmax(0,1fr) 44px 20px !important;align-items: center !important;gap: 12px !important;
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
.cwpe-seg{position: relative !important;display: flex !important;gap: 2px !important;padding: 2px !important;border-radius: 8px !important;background: rgba(255,255,255,.05) !important;
  justify-self: start !important;max-width: 100% !important;flex-wrap: wrap !important;}
.cwpe-seg-thumb{position: absolute !important;top: 2px !important;height: calc(100% - 4px) !important;left: 2px !important;width: 0 !important;border-radius: 6px !important;
  background: #34343e !important;box-shadow: 0 1px 2px rgba(0,0,0,.35) !important;pointer-events: none !important;z-index: 0 !important;opacity: 0;
  transition: left 220ms cubic-bezier(.2,.7,.2,1), width 220ms cubic-bezier(.2,.7,.2,1), opacity 120ms linear !important;}
.cwpe-seg button{position: relative !important;z-index: 1 !important;border: 0 !important;background: transparent !important;border-radius: 6px !important;padding: 5px 8px !important;min-height: 26px !important;color: #a9aab5 !important;
  font: 11.5px/1.25 inherit !important;font-family: inherit !important;cursor: pointer !important;white-space: nowrap !important;transition: color 140ms ease !important;}
.cwpe-seg button:hover{color: #e9e9ee !important;}
.cwpe-seg button[data-on="1"]{background: transparent !important;color: #fff !important;box-shadow: none !important;}

.cwpe-fps-note{padding: 8px 0 9px !important;border-top: 1px solid rgba(255,255,255,.055) !important;font-size: 11px !important;color: #84858f !important;}
.cwpe-fps-note[hidden]{display: none !important;}

.cwpe-fps{display: flex !important;gap: 6px !important;flex-wrap: wrap !important;align-items: center !important;padding: 8px 0 !important;}
.cwpe-fps > span{font-size: 12px !important;color: #9a9ba5 !important;}
.cwpe-chip{min-height: 28px !important;padding: 5px 10px !important;border-radius: 7px !important;border: 1px solid transparent !important;background: rgba(255,255,255,.06) !important;
  color: #b7b8c2 !important;font-size: 11.5px !important;line-height: 16px !important;cursor: pointer !important;font-family: inherit !important;transition: background 120ms ease, color 120ms ease !important;}
.cwpe-chip:hover{background: rgba(255,255,255,.11) !important;color: #fff !important;}
.cwpe-chip[data-on="1"]{border-color: rgba(91,140,255,.55) !important;color: #eaf1ff !important;background: rgba(91,140,255,.18) !important;}

.cwpe-props-wrap{flex: 0 0 auto !important;min-height: 0 !important;border-top: 1px solid rgba(255,255,255,.055) !important;margin: 0 !important;
  padding: 6px 14px !important;background: var(--cwpe-card) !important;border: 1px solid var(--cwpe-line) !important;border-radius: 12px !important;}
.cwpe-props-wrap[hidden]{display: none !important;}
.cwpe-props-sum{cursor: pointer !important;user-select: none !important;font-size: 12.5px !important;color: #c8c9d2 !important;padding: 11px 0 !important;
  list-style: none !important;display: flex !important;align-items: center !important;gap: 6px !important;}
.cwpe-props-sum::-webkit-details-marker{display: none !important;}
.cwpe-props-sum::after{content: "" !important;margin-left: auto !important;width: 7px !important;height: 7px !important;border-right: 1.5px solid #8b8c96 !important;
  border-bottom: 1.5px solid #8b8c96 !important;transform: rotate(-45deg) !important;transition: transform 140ms ease !important;}
.cwpe-props-sum{cursor: default !important;}
.cwpe-props-sum::after{display: none !important;}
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

.cwpe-totop{position: absolute !important;right: 20px !important;bottom: 104px !important;z-index: 6 !important;display: grid !important;place-items: center !important;
  width: 34px !important;height: 34px !important;padding: 0 !important;border-radius: 10px !important;cursor: pointer !important;
  color: #fff !important;background: rgba(28,28,34,.82) !important;border: 1px solid rgba(255,255,255,.16) !important;
  box-shadow: 0 6px 18px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.12) !important;
  -webkit-backdrop-filter: blur(14px) saturate(160%) !important;backdrop-filter: blur(14px) saturate(160%) !important;
  opacity: 0 !important;transform: translateY(8px) scale(.94) !important;pointer-events: none !important;
  transition: opacity .18s ease, transform .18s ease, background .12s ease !important;}
.cwpe-totop[data-on="1"]{opacity: 1 !important;transform: translateY(0) scale(1) !important;pointer-events: auto !important;}
.cwpe-totop:hover{background: rgba(44,44,52,.9) !important;}
.cwpe-totop:active{transform: scale(.92) !important;}
.cwpe-lib-head{align-items:stretch !important;}
@media (prefers-reduced-motion: reduce){.cwpe-panel *, .cwpe-entry, .cwpe-tip, #cwpe-layer *{transition-duration: 1ms !important;animation-duration: 1ms !important;}}
.cwpe-libt{min-height: 24px !important;display: inline-flex !important;align-items: center !important;justify-content: center !important;gap: 3px !important;white-space: nowrap !important;height: 22px !important;padding: 0 8px !important;border: 0 !important;border-radius: 6px !important;background: transparent !important;color: #9797a2 !important;font-size: 11.5px !important;font-weight: 500 !important;cursor: pointer !important;}
.cwpe-libt:hover{color: #e9e9ee !important;}
.cwpe-libt[data-on="1"]{background: rgba(255,255,255,.14) !important;color: #fff !important;box-shadow: 0 1px 2px rgba(0,0,0,.35) !important;}
.cwpe-libn{display: inline-block !important;font-style: normal !important;font-size: 10.5px !important;line-height: 1 !important;font-variant-numeric: tabular-nums !important;color: inherit !important;opacity: .6 !important;transform: translateY(0) !important;}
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
.cwpe-item{position: relative !important;border-radius: 10px !important;overflow: hidden !important;border: 0 !important;
  aspect-ratio: 16 / 9 !important;
  cursor: pointer !important;background-color: #26262e !important;background-size: cover !important;background-position: center !important;
  user-select: none !important;transition: transform 120ms ease !important;}
.cwpe-item::before{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;border-radius:inherit;
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);transition:box-shadow 120ms ease;}
.cwpe-item:hover{transform: translateY(-1px) !important;}
.cwpe-item:hover::before{box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);}
.cwpe-item.cur::before{box-shadow:inset 0 0 0 1px var(--cwpe-accent);}
.cwpe-item.cur{box-shadow:0 0 0 1px var(--cwpe-accent) !important;}
.cwpe-item.cur::after{content:"✓";position:absolute;left:6px;top:6px;background:#0965cc;color:white;border-radius:50%;width:20px;height:20px;display:grid;place-items:center;pointer-events:none;}
.cwpe-item .meta{position: absolute !important;left: 0 !important;right: 0 !important;bottom: 0 !important;padding: 14px 34px 6px 7px !important;
  font-size: 10.5px !important;line-height: 1.35 !important;background: linear-gradient(to bottom, rgba(10,10,12,0), rgba(10,10,12,.9)) !important;}
.cwpe-item .nm{display: -webkit-box !important;-webkit-line-clamp: 2 !important;-webkit-box-orient: vertical !important;overflow: hidden !important;word-break: break-all !important;color: #f0f0f2 !important;}
.cwpe-empty{grid-column: 1 / -1 !important;padding: 28px 16px !important;text-align: center !important;font-size: 12px !important;color: #8b8c96 !important;
  border: 1px dashed rgba(255,255,255,.12) !important;border-radius: 12px !important;}
.cwpe-onbar{grid-column: 1 / -1 !important;display: flex !important;align-items: center !important;gap: 6px !important;min-height: 28px !important;font-size: 11.5px !important;color: var(--cwpe-muted) !important;}
.cwpe-oninfo{flex: 1 !important;min-width: 0 !important;overflow: hidden !important;text-overflow: ellipsis !important;white-space: nowrap !important;}
.cwpe-onfoot{justify-content: center !important;flex-wrap: wrap !important;padding: 2px 0 10px !important;}
.cwpe-onpages{flex: none !important;white-space: nowrap !important;}
.cwpe-pagein{width: 54px !important;height: 24px !important;padding: 0 4px !important;border-radius: 6px !important;border: 1px solid rgba(255,255,255,.16) !important;background: rgba(255,255,255,.06) !important;color: inherit !important;font: inherit !important;text-align: center !important;}
.cwpe-paltip{margin: -4px 0 6px !important;font-size: 11px !important;line-height: 1.5 !important;color: var(--cwpe-muted) !important;opacity: .85 !important;}
.cwpe-onadd{position: absolute !important;right: 6px !important;top: 6px !important;z-index: 3 !important;height: 24px !important;padding: 0 8px !important;border: 0 !important;border-radius: 6px !important;
  background: rgba(10,10,12,.62) !important;color: #fff !important;font-size: 11px !important;font-family: inherit !important;cursor: pointer !important;
  -webkit-backdrop-filter: blur(6px) !important;backdrop-filter: blur(6px) !important;}
.cwpe-onadd:hover{background: rgba(10,10,12,.86) !important;}
.cwpe-onadd:disabled{opacity: .6 !important;cursor: default !important;}

.cwpe-glassbox, .cwpe-radiusbox, .cwpe-lookbox{display: flex !important;flex-direction: column !important;gap: 0 !important;margin: 0 !important;padding: 0 !important;}
.cwpe-wallbox{display: block !important;padding: 0 14px !important;}
.cwpe-wallbox{display: block !important;padding: 0 !important;}
.cwpe-swatches{display: flex !important;gap: 10px !important;align-items: center !important;justify-content: center !important;flex-wrap: wrap !important;padding: 12px 6px 14px !important;}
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
.cwpe-warn{padding: 10px 14px !important;font-size: 11.5px !important;color: #ffb4a8 !important;background: rgba(200,60,40,.12) !important;
  border-top: 1px solid rgba(255,120,100,.2) !important;}
.cwpe-warn[hidden]{display: none !important;}
.cwpe-hint{display:flex !important;align-items:center !important;gap:8px !important;flex-wrap:wrap !important;
  margin:0 0 12px !important;padding:8px 10px !important;border-radius:10px !important;
  border:1px solid rgba(255,255,255,.14) !important;background:rgba(255,255,255,.06) !important;
  font-size:11.5px !important;line-height:1.55 !important;color:#e6e6ec !important;text-align:left !important;}
.cwpe-hint-txt{flex:1 1 150px !important;min-width:0 !important;}
.cwpe-hint-btns{display:flex !important;gap:6px !important;flex:none !important;}
.cwpe-hint .cwpe-tbtn{padding:4px 9px !important;font-size:11px !important;white-space:nowrap !important;}
.cwpe-hint .cwpe-tbtn[data-on="1"]{background:rgba(255,255,255,.22) !important;border-color:rgba(255,255,255,.45) !important;color:#fff !important;}
.cwpe-unote{flex:none !important;display:flex !important;flex-direction:column !important;gap:8px !important;margin:0 var(--cwpe-gutter) 12px !important;
  padding:10px 12px !important;border-radius:10px !important;border:1px solid rgba(110,160,255,.30) !important;background:rgba(48,120,220,.14) !important;text-align:left !important;}
.cwpe-unote[hidden]{display:none !important;}
.cwpe-unote-head{display:flex !important;align-items:center !important;gap:8px !important;}
.cwpe-unote-title{flex:1 !important;min-width:0 !important;font-size:12px !important;font-weight:600 !important;color:#e8efff !important;}
.cwpe-unote-body{font:11.5px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif !important;color:#d3d9e6 !important;white-space:pre-wrap !important;word-break:break-word !important;
  max-height:150px !important;overflow-y:auto !important;overscroll-behavior:contain !important;scrollbar-width:thin !important;}
.cwpe-unote-btn{padding:4px 9px !important;font-size:11px !important;flex:none !important;}
.cwpe-unote-btn[hidden]{display:none !important;}
#cwpe-relpop{position:fixed !important;inset:0 !important;z-index:2147483001 !important;font-family:inherit !important;}
.cwpe-rel-mask{position:absolute !important;inset:0 !important;background:rgba(0,0,0,.58) !important;backdrop-filter:blur(3px) !important;}
.cwpe-rel{position:absolute !important;left:50% !important;top:50% !important;transform:translate(-50%,-50%) !important;width:460px !important;max-width:calc(100vw - 48px) !important;max-height:calc(100vh - 80px) !important;display:flex !important;flex-direction:column !important;background:#1a1a1f !important;color:#e9e9ee !important;border:1px solid rgba(255,255,255,.1) !important;border-radius:16px !important;box-shadow:0 32px 80px rgba(0,0,0,.6) !important;padding:22px 24px 18px !important;font-size:13px !important;line-height:1.7 !important;box-sizing:border-box !important;}
.cwpe-rel-title{font-size:15px !important;font-weight:600 !important;margin-bottom:10px !important;}
.cwpe-rel-body{margin:0 0 16px !important;color:#c3c4cd !important;white-space:pre-wrap !important;word-break:break-word !important;overflow-y:auto !important;overscroll-behavior:contain !important;scrollbar-width:thin !important;}
.cwpe-rel-actions{display:flex !important;justify-content:flex-end !important;}
.cwpe-rel-btn{padding:8px 16px !important;border-radius:9px !important;cursor:pointer !important;border:1px solid #4f8cff !important;background:#2f6fe0 !important;color:#fff !important;font-size:12.5px !important;font-family:inherit !important;}
.cwpe-rel-btn:hover{background:#3a7cf0 !important;}

html.cwpe-glasspanels .cwpe-panel{background: linear-gradient(180deg, rgba(255,255,255,.06) 0%, rgba(255,255,255,.015) 36%, rgba(255,255,255,.02) 100%), rgba(11,11,16,.74) !important;
  backdrop-filter: blur(26px) saturate(1.6) !important;-webkit-backdrop-filter: blur(26px) saturate(1.6) !important;
  border-right: 1px solid rgba(255,255,255,.13) !important;
  box-shadow: 24px 0 60px rgba(0,0,0,.42), inset 0 1px 0 rgba(255,255,255,.10) !important;}
.cwpe-panel .cwpe-head{background:transparent !important;border:0 !important;font-size:15px !important;}
.cwpe-panel .cwpe-nowrow{margin:0 0 12px !important;padding:0 !important;}
.cwpe-panel .cwpe-toolbar,.cwpe-lh1{flex-wrap:wrap !important;}
.cwpe-panel .cwpe-crow-seg{grid-template-columns:auto minmax(0,1fr) !important;}
.cwpe-panel .cwpe-crow-seg .cwpe-seg{justify-self:end !important;}
.cwpe-panel .cwpe-swatch-pick:focus-within{outline:2px solid white !important;outline-offset:3px !important;}
.cwpe-panel .cwpe-totop:not([data-on="1"]){visibility:hidden !important;}
.cwpe-panel .cwpe-group + .cwpe-group{margin-top:10px !important;}
.cwpe-panel .cwpe-libt,.cwpe-panel .cwpe-reset{color:var(--cwpe-muted) !important;min-height:28px !important;}
.cwpe-panel .cwpe-libn{opacity:.9 !important;}
.cwpe-panel .cwpe-libt[data-on="1"]{color:white !important;}
.cwpe-panel .cwpe-sec{letter-spacing:0 !important;font-size:13px !important;}
.cwpe-adjust{border-block:1px solid var(--cwpe-line) !important;padding:4px 0 !important;}
.cwpe-adjust summary{cursor:pointer !important;font-size:13px !important;padding:8px 2px !important;}
.cwpe-adjust[open]{padding-bottom:12px !important;}
.cwpe-item:focus-within .cwpe-del{opacity:1 !important;}
.cwpe-pick{position:absolute !important;inset:0 !important;background:none !important;border:0 !important;cursor:pointer !important;}
.cwpe-panel .cwpe-pick:focus-visible{outline-offset:-3px !important;}
#cwpe-fpop{--cwpe-muted:#c0c1c9;color:#f5f5f7 !important;gap:1px !important;max-height:calc(100vh - 16px) !important;overflow:auto !important;box-sizing:border-box !important;}
#cwpe-fpop .opt{min-height:28px !important;}
@media(max-width:390px){
  .cwpe-panel{--cwpe-gutter:12px;}
  .cwpe-panel .cwpe-srow{grid-template-columns:1fr !important;gap:4px !important;}
  .cwpe-panel .cwpe-crow:not(.cwpe-crow-toggle,.cwpe-crow-seg){grid-template-columns:82px minmax(0,1fr) 42px 20px !important;gap:6px !important;}
}
@media(prefers-reduced-motion:reduce){.cwpe-panel{animation:none !important;}}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){
  html.cwpe-glasspanels .cwpe-panel,#cwpe-fpop{background:#17171b !important;backdrop-filter:none !important;}
  #cwpe-layer #cwpe-plate{background:#202024 !important;backdrop-filter:none !important;}
}
.cwpe-card, .cwpe-props-wrap{background: rgba(8,8,12,.42) !important;border-color: rgba(255,255,255,.12) !important;box-shadow: 0 1px 0 rgba(255,255,255,.06) inset !important;}
.cwpe-card:hover{border-color: rgba(255,255,255,.14) !important;}
.cwpe-sec{color: #c2c3ce !important;}
.cwpe-tbtn{background: rgba(255,255,255,.08) !important;border-color: rgba(255,255,255,.12) !important;}
.cwpe-tbtn:hover{background: rgba(255,255,255,.14) !important;}

.cwpe-pane{padding: 2px var(--cwpe-gutter) 16px !important;}
.cwpe-lookbox, .cwpe-glassbox, .cwpe-radiusbox{margin: 0 !important;padding: 0 !important;border: 0 !important;background: none !important;}
.cwpe-card{margin: 0 !important;padding: 10px 16px !important;}
.cwpe-wallbox{padding: 0 !important;}
#cwpe-grid{padding: 0 !important;}
.cwpe-sec{margin-left: 4px !important;margin-right: 4px !important;}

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
/* ── 壁纸库懒加载图 & Steam 创意工坊 ─────────────────────────── */
.cwpe-item .cwpe-pic{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;object-fit:cover !important;display:block !important;z-index:0 !important;pointer-events:none !important;border:0 !important;margin:0 !important;padding:0 !important;background:transparent !important;}
#cwpe-grid[hidden], .cwpe-lh2[hidden]{display:none !important;}
.cwpe-ws{display:flex !important;flex-direction:column !important;gap:9px !important;margin-top:8px !important;min-width:0 !important;}
.cwpe-ws[hidden], .cwpe-ws-dl[hidden], .cwpe-ws-dialog[hidden], .cwpe-ws-notice[hidden], .cwpe-ws-prog[hidden], #cwpe-ws-qr[hidden], .cwpe-ws-qrw[hidden], .cwpe-ws-pww[hidden], #cwpe-ws-loginerr[hidden]{display:none !important;}
.cwpe-ws-acct{display:flex !important;flex-direction:column !important;gap:6px !important;padding:8px 10px !important;border-radius:10px !important;background:rgba(255,255,255,.035) !important;border:1px solid rgba(255,255,255,.07) !important;}
.cwpe-ws-acctrow{display:flex !important;align-items:center !important;flex-wrap:wrap !important;gap:6px !important;min-height:24px !important;min-width:0 !important;}
.cwpe-ws-txt{flex:1 1 auto !important;min-width:0 !important;font-size:11.5px !important;line-height:1.4 !important;color:#c8c9d2 !important;overflow-wrap:anywhere !important;}
.cwpe-ws-txt.ok{color:#7fd4a0 !important;}
.cwpe-ws-txt.warn{color:#e8b96a !important;}
.cwpe-ws-txt.err{color:#f08a8a !important;}
.cwpe-ws-txt.pending{color:#9fb6da !important;}
.cwpe-ws-acctbtn{flex:none !important;padding:4px 9px !important;font-size:11px !important;line-height:1.3 !important;border-radius:7px !important;border:1px solid rgba(255,255,255,.12) !important;background:rgba(255,255,255,.07) !important;color:#d5d6df !important;font-family:inherit !important;cursor:pointer !important;white-space:nowrap !important;}
.cwpe-ws-acctbtn:hover{background:rgba(255,255,255,.14) !important;color:#fff !important;}
.cwpe-ws-acctrow .cwpe-ws-taskbar{flex:1 1 100% !important;}
.cwpe-ws-filters{display:flex !important;align-items:center !important;gap:6px !important;flex-wrap:wrap !important;}
.cwpe-ws-select{flex:1 1 80px !important;min-width:0 !important;height:27px !important;padding:0 6px !important;border-radius:8px !important;border:1px solid rgba(255,255,255,.10) !important;background:#22222a !important;color:#d8d9e2 !important;font-size:11px !important;font-family:inherit !important;cursor:pointer !important;box-sizing:border-box !important;}
.cwpe-ws-select:disabled{opacity:.45 !important;cursor:default !important;}
.cwpe-ws-tags{display:flex !important;flex-wrap:wrap !important;gap:4px !important;}
.cwpe-ws-chip{height:22px !important;padding:0 8px !important;border-radius:999px !important;border:1px solid rgba(255,255,255,.10) !important;background:rgba(255,255,255,.05) !important;color:#b9bac5 !important;font-size:10.5px !important;line-height:1 !important;font-family:inherit !important;cursor:pointer !important;white-space:nowrap !important;}
.cwpe-ws-chip:hover{background:rgba(255,255,255,.1) !important;color:#fff !important;}
.cwpe-ws-chip[data-on="1"]{background:rgba(48,133,237,.32) !important;border-color:rgba(90,160,255,.6) !important;color:#fff !important;}
.cwpe-ws-chip--clear{color:#f0a0a0 !important;}
.cwpe-ws-notice{padding:6px 9px !important;border-radius:8px !important;font-size:11px !important;line-height:1.45 !important;color:#c9cad4 !important;background:rgba(255,255,255,.05) !important;overflow-wrap:anywhere !important;}
.cwpe-ws-notice--ok{color:#8fd9ac !important;background:rgba(60,170,110,.12) !important;}
.cwpe-ws-notice--error{color:#f3a0a0 !important;background:rgba(210,80,80,.12) !important;}
.cwpe-ws-notice--warn{color:#ecc37a !important;background:rgba(210,160,60,.12) !important;}
.cwpe-ws-meta{display:flex !important;align-items:center !important;gap:8px !important;flex-wrap:wrap !important;min-height:18px !important;font-size:11px !important;color:#9a9ba6 !important;}
.cwpe-ws-metatxt{flex:1 1 auto !important;min-width:0 !important;overflow-wrap:anywhere !important;}
.cwpe-ws-retry{padding:2px 8px !important;font-size:10.5px !important;}
.cwpe-ws-grid{margin-top:0 !important;}
.cwpe-ws-card{display:flex !important;flex-direction:column !important;min-width:0 !important;border-radius:10px !important;overflow:hidden !important;background:#22222a !important;border:1px solid rgba(255,255,255,.07) !important;}
.cwpe-ws-thumb{position:relative !important;aspect-ratio:16/9 !important;background:#1a1a20 !important;overflow:hidden !important;display:block !important;}
.cwpe-ws-thumb .cwpe-pic{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;object-fit:cover !important;display:block !important;z-index:0 !important;pointer-events:none !important;border:0 !important;margin:0 !important;padding:0 !important;}
.cwpe-ws-nophoto{position:absolute !important;inset:0 !important;display:flex !important;align-items:center !important;justify-content:center !important;font-size:10.5px !important;color:#6f7079 !important;z-index:0 !important;}
.cwpe-ws-type{position:absolute !important;left:6px !important;top:6px !important;z-index:2 !important;padding:1px 6px !important;border-radius:5px !important;background:rgba(8,8,12,.66) !important;color:#f0f0f4 !important;font-size:10px !important;line-height:1.5 !important;}
.cwpe-ws-prog{position:absolute !important;left:0 !important;right:0 !important;bottom:0 !important;z-index:2 !important;display:flex !important;flex-direction:column !important;gap:3px !important;padding:5px 6px 6px !important;background:linear-gradient(to top,rgba(6,6,10,.88),rgba(6,6,10,0)) !important;}
.cwpe-ws-prog-bar{height:4px !important;border-radius:999px !important;background:rgba(255,255,255,.18) !important;overflow:hidden !important;position:relative !important;}
.cwpe-ws-prog-fill{height:100% !important;width:0% !important;border-radius:999px !important;background:#4b93ff !important;transition:width .25s ease !important;}
.cwpe-ws-prog--indet .cwpe-ws-prog-fill{animation:cwpe-ws-slide 1.1s ease-in-out infinite !important;}
.cwpe-ws-prog-label{font-size:10px !important;color:#e9eaf2 !important;line-height:1.2 !important;white-space:nowrap !important;overflow:hidden !important;text-overflow:ellipsis !important;}
@keyframes cwpe-ws-slide{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
.cwpe-ws-info{display:flex !important;flex-direction:column !important;gap:4px !important;padding:7px 9px 9px !important;min-width:0 !important;}
.cwpe-ws-title{font-size:11.5px !important;font-weight:600 !important;line-height:1.35 !important;color:#f0f0f4 !important;display:-webkit-box !important;-webkit-line-clamp:2 !important;-webkit-box-orient:vertical !important;overflow:hidden !important;overflow-wrap:anywhere !important;}
.cwpe-ws-stats{font-size:10.5px !important;color:#9798a3 !important;line-height:1.3 !important;white-space:nowrap !important;overflow:hidden !important;text-overflow:ellipsis !important;}
.cwpe-ws-foot{display:flex !important;align-items:center !important;margin-top:2px !important;}
.cwpe-ws-dlbtn{padding:4px 12px !important;font-size:11px !important;border-radius:7px !important;}
.cwpe-ws-dlbtn[data-state="pending"]{background:rgba(48,133,237,.22) !important;border-color:rgba(90,160,255,.5) !important;color:#cfe2ff !important;}
.cwpe-ws-dlbtn[data-state="done"]{background:rgba(60,170,110,.14) !important;border-color:rgba(90,200,140,.35) !important;color:#8fd9ac !important;}
.cwpe-ws-dlbtn:disabled{cursor:default !important;}
.cwpe-ws-more{grid-column:1/-1 !important;padding:7px 10px !important;}
.cwpe-ws-more:disabled{opacity:.6 !important;cursor:default !important;}
.cwpe-ws-dl{display:flex !important;flex-direction:column !important;gap:6px !important;padding:8px 10px 10px !important;border-radius:10px !important;background:rgba(255,255,255,.035) !important;border:1px solid rgba(255,255,255,.07) !important;}
.cwpe-ws-dlhead{display:flex !important;align-items:center !important;gap:6px !important;}
.cwpe-ws-dlsec{margin:0 !important;}
.cwpe-ws-task{display:flex !important;flex-direction:column !important;gap:5px !important;padding:6px 8px !important;border-radius:8px !important;background:rgba(255,255,255,.04) !important;}
.cwpe-ws-tasktop{display:flex !important;align-items:center !important;gap:6px !important;min-width:0 !important;}
.cwpe-ws-tasktitle{flex:1 1 auto !important;min-width:0 !important;font-size:11.5px !important;color:#e7e8ee !important;white-space:nowrap !important;overflow:hidden !important;text-overflow:ellipsis !important;}
.cwpe-ws-taskstatus{flex:none !important;font-size:10.5px !important;color:#a9b6cc !important;white-space:nowrap !important;}
.cwpe-ws-taskbar{height:4px !important;border-radius:999px !important;background:rgba(255,255,255,.14) !important;overflow:hidden !important;position:relative !important;}
.cwpe-ws-taskfill{height:100% !important;width:0% !important;border-radius:999px !important;background:#4b93ff !important;transition:width .25s ease !important;}
.cwpe-ws-taskbar--indet .cwpe-ws-taskfill{animation:cwpe-ws-slide 1.1s ease-in-out infinite !important;}
.cwpe-ws-error{font-size:10.5px !important;line-height:1.45 !important;color:#f09a9a !important;overflow-wrap:anywhere !important;}
.cwpe-ws-guard{display:flex !important;flex-wrap:wrap !important;gap:5px !important;align-items:center !important;}
.cwpe-ws-guardmsg{flex:1 1 100% !important;font-size:10.5px !important;color:#e8c07a !important;}
.cwpe-ws-taskact{display:flex !important;gap:5px !important;flex-wrap:wrap !important;}
.cwpe-ws-taskact .cwpe-tbtn{padding:3px 9px !important;font-size:10.5px !important;}
.cwpe-ws-input{height:26px !important;padding:0 7px !important;border-radius:7px !important;border:1px solid rgba(255,255,255,.12) !important;background:#1b1b21 !important;color:#f0f0f4 !important;font-size:11.5px !important;font-family:inherit !important;outline:none !important;min-width:0 !important;flex:1 1 100px !important;box-sizing:border-box !important;}
.cwpe-ws-input::placeholder{color:#777884 !important;}
.cwpe-ws-dialog{position:absolute !important;inset:0 !important;z-index:20 !important;display:flex !important;align-items:center !important;justify-content:center !important;padding:18px !important;background:rgba(6,6,10,.74) !important;box-sizing:border-box !important;}
.cwpe-ws-dialog-card{width:100% !important;max-width:360px !important;max-height:100% !important;overflow:auto !important;display:flex !important;flex-direction:column !important;gap:10px !important;padding:14px !important;border-radius:14px !important;background:#1c1c22 !important;border:1px solid rgba(255,255,255,.12) !important;box-shadow:0 18px 50px rgba(0,0,0,.55) !important;box-sizing:border-box !important;}
.cwpe-ws-dlgtop{display:flex !important;align-items:center !important;gap:8px !important;}
.cwpe-ws-dlgtabs{display:flex !important;gap:2px !important;padding:2px !important;border-radius:9px !important;background:rgba(255,255,255,.07) !important;flex:1 1 auto !important;}
.cwpe-ws-dlgtab{flex:1 !important;height:28px !important;padding:0 8px !important;border:0 !important;border-radius:7px !important;background:transparent !important;color:#9d9eaa !important;font-size:12px !important;font-family:inherit !important;cursor:pointer !important;}
.cwpe-ws-dlgtab[data-on="1"]{background:rgba(255,255,255,.16) !important;color:#fff !important;font-weight:600 !important;}
.cwpe-ws-close{width:28px !important;height:28px !important;padding:0 !important;border:0 !important;border-radius:7px !important;background:transparent !important;color:#a9aab4 !important;font-size:13px !important;cursor:pointer !important;flex:none !important;}
.cwpe-ws-close:hover{background:rgba(255,255,255,.08) !important;color:#fff !important;}
.cwpe-ws-qrw, .cwpe-ws-pww{display:flex !important;flex-direction:column !important;gap:8px !important;min-width:0 !important;}
.cwpe-ws-dlgtip{font-size:11.5px !important;color:#c3c4cd !important;line-height:1.5 !important;}
.cwpe-ws-qr{display:block !important;margin:0 auto !important;width:min(240px,100%) !important;height:auto !important;image-rendering:pixelated !important;background:#fff !important;border-radius:8px !important;box-sizing:border-box !important;}
.cwpe-ws-qrstatus{font-size:11px !important;color:#b9c6dc !important;line-height:1.45 !important;min-height:16px !important;overflow-wrap:anywhere !important;}
.cwpe-ws-dlgbtns{display:flex !important;gap:6px !important;flex-wrap:wrap !important;align-items:center !important;}
.cwpe-ws-dlgbtns .cwpe-tbtn{padding:5px 11px !important;font-size:11.5px !important;}
.cwpe-ws-primary{background:#2f6fe0 !important;border-color:#4f8cff !important;color:#fff !important;}
.cwpe-ws-primary:hover{background:#3a7cf0 !important;}
${composerCss}
${SPEC}[data-slot="popover-content"] [cmdk-list] [class*="scrollSection-"]{max-height:none !important;}
.cwpe-tut-note{margin-top: 14px !important;font-size: 12px !important;color: #8e8f9a !important;}
`;
    cssCacheSig = cssSig; cssCacheOut = out;
    return out;
  }

  const CHAT_SELECTORS = {
    assistant: '[data-local-conversation-final-assistant="true"]',
    user: '[data-user-message-bubble]',
  };
  const clampNum = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

  // 透明玻璃只在「手动选颜色」时生效；开启「跟随壁纸取色」后玻璃色由壁纸主色接管。
  const glassClear = () => !autoColorOn() && String(cfg().cwpeGlassColor || '').toLowerCase() === 'transparent';
  function glassRgb() {
    const raw = glassClear() ? '#16161a' : String(effectiveGlassColorHex() || '#16161a');
    const hex = raw.replace('#', '');
    const full = hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex.padEnd(6, 'f').slice(0, 6);
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return '22, 22, 26';
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(', ');
  }
  const glassSat = () => (0.6 + clampNum(cfg().cwpeGlassFidelity, 0, 100, 100) / 100 * 0.9).toFixed(2);

  // ── 壁纸取色：按当前壁纸主色算玻璃色 + 强调色 ─────────────────────────────
  const PALETTE_KEY = 'cwpe-palette-v1';
  const DEFAULT_ACCENT = '#3085ed';
  const hexOk = (v) => /^#[0-9a-f]{6}$/i.test(String(v || ''));
  const autoColorOn = () => cfg().cwpeAutoColor !== false;
  function autoPalette() {
    const p = state.palette;
    if (!autoColorOn() || !p) return null;
    return !state.current || p.id === String(state.current.id) ? p : null;
  }
  function effectiveGlassColorHex() {
    const p = autoPalette();
    if (p) return p.glass;
    if (glassClear()) return 'transparent';
    const v = String(cfg().cwpeGlassColor || '#16161a');
    return v.toLowerCase() === 'transparent' ? '#16161a' : v;
  }
  const effectiveAccent = () => (autoPalette() ? autoPalette().accent : DEFAULT_ACCENT);
  function syncAccent() {
    const a = effectiveAccent();
    if (panel && panel.style.getPropertyValue('--cwpe-accent') !== a) panel.style.setProperty('--cwpe-accent', a);
    const root = document.documentElement;
    if (root && root.style.getPropertyValue('--cwpe-accent') !== a) root.style.setProperty('--cwpe-accent', a);
    syncPalTip();
  }
  function syncPalTip() {
    const el = panel && panel.querySelector('#cwpe-paltip');
    if (!el) return;
    let text;
    if (!autoColorOn()) text = T('已关闭：玻璃用下面选的颜色', "Off — using the glass color selected below");
    else {
      const p = autoPalette();
      text = p ? (T('壁纸主色：玻璃 ', "Wallpaper colors: glass ") + p.glass + T(' · 强调 ', " · accent ") + p.accent) : T('正在从壁纸取色…', "Sampling colors from the wallpaper…");
    }
    if (el.textContent !== text) el.textContent = text;
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn;
    const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    let h;
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
  }
  /** 主色 → 玻璃色（压暗、降饱和）+ 强调色（提亮、提饱和）；灰白黑壁纸走默认蓝。 */
  function paletteFromRgb(r, g, b) {
    const [h, s, l] = rgbToHsl(r, g, b);
    if (s < 0.10) {
      return { glass: hslToHex(h, s * 0.5, Math.max(0.085, Math.min(0.12, 0.10 + (0.5 - l) * 0.04))), accent: DEFAULT_ACCENT };
    }
    const glass = hslToHex(h, Math.max(0.30, Math.min(0.60, s * 0.85 + 0.10)), Math.max(0.085, Math.min(0.165, 0.10 + (1 - l) * 0.05)));
    const accent = hslToHex(h, Math.max(0.55, Math.min(0.85, s * 0.95 + 0.18)), Math.max(0.50, Math.min(0.64, 0.52 + (l - 0.5) * 0.2)));
    return { glass, accent };
  }
  function paletteFromSchemeColor(v) {
    const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(String(v || ''));
    if (!m) return null;
    return paletteFromRgb(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  /** 色相直方图按饱和度加权，取最显眼的一桶的平均色（做玻璃色 + 强调色的种子）。 */
  function paletteFromImage(img) {
    try {
      const N = 40;
      const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, N, N);
      const d = ctx.getImageData(0, 0, N, N).data;
      const bins = new Map();
      let n = 0, sr = 0, sg = 0, sb = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const l = (mx + mn) / 510;
        if (l < 0.06 || l > 0.94) continue;
        const dl = mx - mn;
        const s = dl === 0 ? 0 : dl / (255 * (1 - Math.abs(2 * l - 1)));
        let h = 0;
        if (dl) {
          if (mx === r) h = ((g - b) / dl) % 6;
          else if (mx === g) h = (b - r) / dl + 2;
          else h = (r - g) / dl + 4;
          h = (h * 60 + 360) % 360;
        }
        const w = 0.25 + s * 1.6 + (1 - Math.abs(l - 0.5) * 2) * 0.35;
        const k = Math.floor(h / 15) % 24;
        let e = bins.get(k);
        if (!e) { e = { r: 0, g: 0, b: 0, w: 0 }; bins.set(k, e); }
        e.r += r * w; e.g += g * w; e.b += b * w; e.w += w;
        n++; sr += r; sg += g; sb += b;
      }
      let best = null;
      for (const e of bins.values()) if (!best || e.w > best.w) best = e;
      if (!best || !best.w) {
        if (!n) return null;
        return paletteFromRgb(sr / n, sg / n, sb / n);
      }
      return paletteFromRgb(best.r / best.w, best.g / best.w, best.b / best.w);
    } catch { return null; }
  }
  function paletteSource(w) {
    if (!w) return '';
    // 这里的 url 是 base64 路径，没有扩展名；用 type / mediaExt 判断它是不是静态图。
    const staticImg = w.type === 'image' || /^(jpe?g|png|webp|bmp)$/i.test(String(w.mediaExt || ''));
    const cand = staticImg && w.media ? w.media : (w.preview || (staticImg ? w.media : ''));
    return cand ? BASE + cand : '';
  }
  const paletteMemo = new Map();
  let paletteToken = 0;
  function rememberPalette(p) {
    paletteMemo.set(p.id, p);
    if (paletteMemo.size > 60) paletteMemo.delete(paletteMemo.keys().next().value);
  }
  /** 壁纸从库里移除后，取色缓存一起清掉，内存和 localStorage 都不留。 */
  function forgetPalette(id) {
    const key = String(id || '');
    if (!key) return;
    paletteMemo.delete(key);
    if (state.paletteId === key) { state.palette = null; state.paletteId = ''; }
    try {
      const p = JSON.parse(localStorage.getItem(PALETTE_KEY) || 'null');
      if (p && p.id === key) localStorage.removeItem(PALETTE_KEY);
    } catch { /* ignore */ }
  }
  /** 切壁纸 / 开关取色都调这里：有缓存先上缓存；像素结果记 sampled，下次不再重复解码。 */
  function refreshPalette(w) {
    const id = w ? String(w.id) : '';
    if (!id || !autoColorOn()) {
      paletteToken++;
      if (state.palette || state.paletteId) { state.palette = null; state.paletteId = ''; syncAccent(); }
      return;
    }
    if (state.paletteId === id && state.palette) { syncAccent(); return; }
    const token = ++paletteToken;
    let est = paletteMemo.get(id) || null;
    if (!est) {
      try {
        const p = JSON.parse(localStorage.getItem(PALETTE_KEY) || 'null');
        if (p && p.id === id && hexOk(p.glass) && hexOk(p.accent)) est = { id, glass: p.glass, accent: p.accent, sampled: true };
      } catch { /* ignore */ }
    }
    if (!est) est = paletteFromSchemeColor(w.schemeColor);
    if (est) {
      state.palette = Object.assign({ id }, est); state.paletteId = id;
      rememberPalette(state.palette);
      try { ensureStyle(false); } catch { syncAccent(); }
    } else if (state.palette) {
      state.palette = null; state.paletteId = ''; syncAccent();
      try { ensureStyle(false); } catch { /* ignore */ }
    }
    if (est && est.sampled) return;
    const src = paletteSource(w);
    if (!src) return;
    const img = new Image();
    img.decoding = 'async';
    try { img.crossOrigin = 'anonymous'; } catch { /* ignore */ }
    img.onload = () => {
      if (!alive() || token !== paletteToken) return;
      const got = paletteFromImage(img);
      if (!got) return;
      state.palette = Object.assign({ id, sampled: true }, got); state.paletteId = id;
      rememberPalette(state.palette);
      try { localStorage.setItem(PALETTE_KEY, JSON.stringify(state.palette)); } catch { /* ignore */ }
      try { ensureStyle(false); } catch { syncAccent(); }
    };
    img.src = src;
  }

  function glassSurfacesCss() {
    const c = cfg();
    if (c.glass === false || c.cwpeGlassComposer === false) return '';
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
    const out = [];
    if (rs > 0) out.push(S + 'aside.app-shell-left-panel { border-radius: 0 ' + rs + 'px ' + rs + 'px 0 !important; }');
    if (rc > 0) {
      out.push(S + '[class*="ComposerLayoutRoot"] { border-radius: ' + rc + 'px !important; }');
      out.push(S + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }');
      out.push(S + '[class*="ComposerLayoutBody"], ' + S + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"] { border-radius: ' + rc + 'px !important; }');
    }
    if (rm > 0) out.push(S + CHAT_SELECTORS.assistant + ', ' + S + CHAT_SELECTORS.user + ' { border-radius: ' + rm + 'px !important; }');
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
    const a = glassClear() ? '0.000' : (clampNum(c.cwpeMsgAlpha, 0, 96, 50) / 100).toFixed(3);
    const blur = clampNum(c.cwpeMsgBlur, 0, 30, 10);
    const r = clampNum(c.cwpeMsgRadius, 0, 40, 18);
    const sat = glassSat();
    const msgs = (c.glass === false || c.cwpeGlassMsgs === false) ? '' : [
      CHAT_SELECTORS.assistant + ' { background: rgba(' + glassRgb() + ', ' + a + ') !important;'
        + ' backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important;'
        + ' -webkit-backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important;'
        + ' border: 1px solid var(--cwpe-hair, rgba(255, 255, 255, .14)) !important;'
        + ' border-radius: ' + r + 'px !important; padding: 18px !important; }',
      CHAT_SELECTORS.user + ' { background: rgba(' + glassRgb() + ', ' + a + ') !important;'
        + ' backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important;'
        + ' -webkit-backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important;'
        + ' border-radius: ' + r + 'px !important; }',
    ].join('\n');
    return [
      msgs,
      '#' + LAYER_ID + ' > :not(#cwpe-plate) { transform: translate3d(var(--cwpe-px, 0px), var(--cwpe-py, 0px), 0) !important; will-change: transform !important; }',
      '@media (prefers-reduced-motion: no-preference) {',
      '#' + LAYER_ID + '[data-follow] > :not(#cwpe-plate) { transition: transform var(--cwpe-follow) !important; }',
      '#' + LAYER_ID + '[data-follow] > .cwpe-slide:not(#cwpe-plate) { transition: opacity 900ms ease, transform var(--cwpe-follow) !important; }',
      '}',
      glassSurfacesCss(), radiusCss(), panelCss(),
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
  const EPS = 0.001;
  let easeRaf = 0, lastEaseAt = null, nextEaseAt = 0;

  function platesWanted() {
    const c = cfg();
    return !!c.glass && (c.cwpeGlassTitlebar !== false || c.cwpeGlassSidebar !== false);
  }
  let mergeChecked = false;
  function ensurePlates() {
    if (!mergeChecked) {
      mergeChecked = true;
      try {
        if (!localStorage.getItem('cwpe-merge-v1')) {
          if (cfg().cwpeGlassTitlebar === false) saveCfg({ cwpeGlassTitlebar: true });
          localStorage.setItem('cwpe-merge-v1', '1');
        }
      } catch { /* ignore */ }
    }
    const layer = document.getElementById(LAYER_ID);
    if (!layer) return;
    for (const id of ['cwpe-plate-l', 'cwpe-plate-c']) { const el = document.getElementById(id); if (el) el.remove(); }
    let plate = document.getElementById('cwpe-plate');
    if (!platesWanted()) { if (plate) plate.remove(); return; }
    if (!plate || plate.parentElement !== layer) { plate = mk('div'); plate.id = 'cwpe-plate'; layer.appendChild(plate); chromeDirty = true; }
    if (!layer.__cwpePlateObs) {
      layer.__cwpePlateObs = new MutationObserver(function () {
        const p = document.getElementById('cwpe-plate');
        if (p && p.parentElement === layer) return;
        ensurePlates();
      });
      layer.__cwpePlateObs.observe(layer, { childList: true });
    }
    syncChrome();
  }

  function sideW(el) {
    if (!el || !el.isConnected) return 0;
    const rect = el.getBoundingClientRect();
    // 收起时内部 nav 仍可能保持展开宽度。平移动画以可见右边缘为准。
    return Math.max(0, Math.min(rect.width, rect.right));
  }
  let chromeQueued = false;
  let chromeSw = -1;
  let chromeSettle = 0;
  let chromeMoving = false;
  let chromeGeom = null;
  let chromeDirty = true;   // 只有布局真变了才重新量：缩放 / 侧栏收放 / 路由切换 / 标题栏重建
  let chromeVarsSig = '';
  function platePath(w, h, at, ch, sw, r, band, col) {
    if (!band && !col) return 'none';
    if (band && !col) return 'path("M0,0 H' + w + ' V' + ch + ' H0 Z")';
    if (!band && col) {
      const top = Math.max(0, Math.min(at, h - 1));
      if (!r) return 'path("M0,' + top + ' H' + sw + ' V' + h + ' H0 Z")';
      const rt = Math.min(r, Math.max(0, h - top - 1));
      return 'path("M0,' + top + ' H' + (sw - rt) + ' A' + rt + ',' + rt + ' 0 0 1 ' + sw + ',' + (top + rt) + ' V' + (h - r) + ' A' + r + ',' + r + ' 0 0 1 ' + (sw - r) + ',' + h + ' H0 Z")';
    }
    if (!r) return 'path("M0,0 H' + w + ' V' + ch + ' H' + sw + ' V' + h + ' H0 Z")';
    // 内凹角始终以内容卡片自己的圆角为圆心：fx 到 sw 那一段弧就是卡片左上角，
    // 侧栏再窄也照这个画，圆角不会变直角，也不会和卡片错位。
    const f = Math.min(r, Math.max(0, h - ch - 1));
    const fx = Math.min(w, sw + f);
    return 'path("M0,0 H' + w + ' V' + ch + ' H' + fx + ' A' + f + ',' + f + ' 0 0 0 ' + sw + ',' + (ch + f) + ' V' + (h - f) + ' A' + f + ',' + f + ' 0 0 1 ' + Math.max(0, sw - f) + ',' + h + ' H0 Z")';
  }
  function paintChrome(swRaw) {
    const { plate, w, h, ch, top, rr, band, side, hb } = chromeGeom;
    const sw = Math.min(swRaw, w);
    chromeGeom.sw = sw;
    if (sw === chromeSw) return;
    chromeSw = sw;
    const col = side && sw > 0;
    if (!band && !col) { plate.style.display = 'none'; return; }
    const tall = band && hb > ch + 1;
    const chUse = tall ? hb : ch;
    const r = tall ? 0 : Math.max(0, Math.min(rr, sw, (h - (band ? chUse : top)) / 2, band ? w - sw : sw));
    if (plate.style.display === 'none') plate.style.display = '';
    plate.style.clipPath = platePath(w, h, top, chUse, sw, r, band, col);
  }
  function followSide() {
    if (!chromeGeom?.plate.isConnected || !chromeGeom.side || state.native) return;
    const sw = Math.min(sideW(sideObsEl), chromeGeom.w);
    if (sw === chromeSw) return;
    // ResizeObserver 已在布局之后，直接裁剪才能赶上本帧绘制。
    paintChrome(sw);
    chromeMoving = true;
    clearTimeout(chromeSettle);
    chromeSettle = setTimeout(() => {
      chromeMoving = false;
      chromeDirty = true;
      syncChrome();
      ensureNativeEntry();
      glassSyncLater(180);
    }, 100);
  }
  function applyChrome() {
    const plate = document.getElementById('cwpe-plate');
    const c = cfg();
    if (!plate || !c.glass || state.native) {
      chromeGeom = null; chromeDirty = true; chromeVarsSig = '';
      if (plate) plate.style.display = 'none';
      return;
    }
    observeHeader();
    const root = document.documentElement;
    const rr = c.cwpeRadius === false ? 0 : clampNum(c.cwpeRadiusSidebar ?? 18, 0, 60, 18);
    const band = c.cwpeGlassTitlebar !== false, side = c.cwpeGlassSidebar !== false;
    const alpha = glassClear() ? 0 : clampNum(c.glassAlpha, 0, 100, 62) / 100;
    const blur = clampNum(c.glassBlur, 0, 40, 12) + 10;
    const rgb = glassRgb();
    // 几何只在布局真变了时量：拖滑杆只改样式变量，不再触发整页强制排版。
    if (chromeDirty || !chromeGeom || chromeGeom.plate !== plate) {
      const w = root.clientWidth || innerWidth;
      const h = root.clientHeight || innerHeight;
      const tb = $('[data-app-shell-titlebar="true"]');
      const menu = $('[class*="ApplicationMenuTopBar"]');
      const ch = Math.max(tb?.getBoundingClientRect().bottom || 0, menu?.getBoundingClientRect().bottom || 0, 36);
      const hd = $('[class*="catalogTopInset-"]');
      const hb = hd ? hd.getBoundingClientRect().bottom : 0;
      const top = sideObsEl?.getBoundingClientRect().top ?? ch;
      const sw = sideW(sideObsEl);
      chromeGeom = { plate, w, h, ch, hb, top, sw, rr, band, side };
      chromeDirty = false;
      chromeSw = -1;
      root.style.setProperty('--cwpe-chrome-h', ch + 'px');
      root.style.setProperty('--cwpe-side-w', sw + 'px');
      const sbEl = $('[class*="scrollbar-gutter:stable"]');
      root.style.setProperty('--cwpe-sbw', (sbEl ? Math.max(0, sbEl.offsetWidth - sbEl.clientWidth) : 0) + 'px');
      paintChrome(sw);
    } else if (chromeGeom.rr !== rr || chromeGeom.band !== band || chromeGeom.side !== side) {
      chromeGeom.rr = rr; chromeGeom.band = band; chromeGeom.side = side;
      chromeSw = -1;
      paintChrome(sideW(sideObsEl));
    }
    const vars = [rr, band, side, rgb, alpha.toFixed(3), blur].join('|');
    if (vars !== chromeVarsSig) {
      chromeVarsSig = vars;
      root.style.setProperty('--cwpe-side-r', rr + 'px');
      root.style.setProperty('--cwpe-plate-bg', 'rgba(' + rgb + ', ' + alpha.toFixed(3) + ')');
      root.style.setProperty('--cwpe-plate-blur', blur + 'px');
    }
  }
  function syncChrome() {
    if (chromeQueued || !alive()) return;
    chromeQueued = true;
    requestAnimationFrame(() => { chromeQueued = false; if (alive()) { applyChrome(); markGlassFlags(); } });
  }
  // 插件设置页头部（catalogTopInset）高度随搜索展开/路由切换变化：盯住它，变了就重算 plate 裁剪。
  let hdrObs = null, hdrObsEl = null;
  function observeHeader() {
    const el = $('[class*="catalogTopInset-"]');
    if (el === hdrObsEl) return;
    hdrObsEl = el;
    hdrObs ??= new ResizeObserver(() => { chromeDirty = true; if (!chromeMoving) syncChrome(); });
    hdrObs.disconnect();
    if (el) hdrObs.observe(el, { box: 'border-box' });
    chromeDirty = true;
    if (!chromeMoving) syncChrome();
  }

  const parallaxHost = () => document.getElementById(LAYER_ID);
  const parallaxEnabled = () => cfg().cwpeParallax !== false;
  function writeOffset(host) {
    host.style.setProperty('--cwpe-px', PAR.x.toFixed(4) + 'px');
    host.style.setProperty('--cwpe-py', PAR.y.toFixed(4) + 'px');
  }
  function syncFollow(host) {
    // 匹配旧缓动的初始速度，后续中间帧由浏览器合成，避免主线程卡住后一步跳到终点。
    const ms = Math.round(-4000 / (120 * Math.log1p(-PAR.ease)));
    host.style.setProperty('--cwpe-follow', ms + 'ms cubic-bezier(.16,.64,.37,1)');
  }
  function reapplyParallax() {
    const host = parallaxHost();
    if (!host) return;
    if (!parallaxEnabled()) PAR.tx = PAR.ty = PAR.x = PAR.y = 0;
    host.removeAttribute('data-follow');
    syncFollow(host);
    writeOffset(host);
  }
  function easeStep(ease) {
    const host = parallaxHost();
    if (!host) { PAR.x = PAR.tx; PAR.y = PAR.ty; return false; }
    PAR.x += (PAR.tx - PAR.x) * ease; PAR.y += (PAR.ty - PAR.y) * ease;
    if (Math.abs(PAR.tx - PAR.x) < EPS) PAR.x = PAR.tx;
    if (Math.abs(PAR.ty - PAR.y) < EPS) PAR.y = PAR.ty;
    writeOffset(host);
    return PAR.x !== PAR.tx || PAR.y !== PAR.ty;
  }
  function stopEase() {
    if (easeRaf) { cancelAnimationFrame(easeRaf); easeRaf = 0; }
  }
  function stopFollow(host) {
    if (!host.hasAttribute('data-follow')) return;
    // 切换帧率或缩小余量时，从画面当前的位置接手，而不是直接跳到鼠标目标。
    const media = host.querySelector(':scope > :not(#cwpe-plate)');
    if (media) {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(media).transform);
      PAR.x = matrix.m41;
      PAR.y = matrix.m42;
    }
    host.removeAttribute('data-follow');
    writeOffset(host);
  }
  // 仅限帧档由脚本步进，保留余数，避免 144Hz 上的 60 档降成 48。
  function easeTick(ts) {
    easeRaf = 0;
    if (!alive()) return;
    if (!state.fpsTarget) {
      const host = parallaxHost();
      if (!host || (PAR.x === PAR.tx && PAR.y === PAR.ty)) return;
      if (!host.hasAttribute('data-follow')) host.setAttribute('data-follow', '');
      PAR.x = PAR.tx; PAR.y = PAR.ty;
      writeOffset(host);
      return;
    }
    const gap = 1000 / state.fpsTarget;
    if (ts + 0.5 >= nextEaseAt) {
      const dt = lastEaseAt === null ? 1000 / 120 : Math.min(100, ts - lastEaseAt);
      lastEaseAt = ts;
      nextEaseAt = (nextEaseAt && ts - nextEaseAt < gap ? nextEaseAt : ts) + gap;
      if (!easeStep(1 - (1 - PAR.ease) ** (dt * 0.12))) return;
    }
    easeRaf = requestAnimationFrame(easeTick);
  }
  function easeKick() {
    if (!easeRaf) {
      lastEaseAt = null;
      easeRaf = requestAnimationFrame(easeTick);
    }
  }
  let lastPX = null, lastPY = null;
  function resetPointer() { lastPX = lastPY = null; }
  function startParallax() {
    PAR.ease = easeOf(cfg().cwpeParallaxSmooth);
    reapplyParallax();   // 重注入后先把上次的位移补进 DOM，避免交接时闪一下
    document.addEventListener('pointermove', (e) => {
      const c = cfgSnapshot || cfg();
      const host = parallaxHost();
      if (c.cwpeParallax === false || !state.current || !host) { resetPointer(); return; }
      if (lastPX === null) { lastPX = e.clientX; lastPY = e.clientY; return; }
      const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
      if (!dx && !dy) return;
      lastPX = e.clientX; lastPY = e.clientY;
      const depth = clampNum(c.cwpeParallaxDepth, 0, 120, 60);
      if (!depth) return;
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      PAR.tx = clampNum(PAR.tx - dx * depth / w, -depth, depth);
      PAR.ty = clampNum(PAR.ty - dy * depth / h, -depth, depth);
      if (PAR.x !== PAR.tx || PAR.y !== PAR.ty) easeKick();
    }, { passive: true, signal: life });
    for (const type of ['pointerleave', 'mouseleave']) document.addEventListener(type, resetPointer, { signal: life });
    window.addEventListener('blur', resetPointer, { signal: life });
  }

  // ── 面板行：滑杆/开关的数据表 + 建块与同步 ────────────────────────────────
  const WALL_ROWS = [['cwpeParallaxDepth', T('视差幅度', "Parallax amount"), 0, 120, 'px'], ['cwpeParallaxSmooth', T('视差平滑', "Parallax smoothing"), 0, 95, '%']];
  const CHAT_ROWS = [['cwpeMsgAlpha', T('玻璃透明度', "Glass opacity"), 0, 96, '%'], ['cwpeMsgBlur', T('雾化', "Blur"), 0, 30, 'px']];
  const BOX_OF = { wall: '#cwpe-wallbox', look: '#cwpe-lookbox', glass: '#cwpe-glassbox', radius: '#cwpe-radiusbox' };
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
      if (el.type === 'checkbox') {
        const on = el.dataset.invert === '1' ? c[k] === false : c[k] !== false;
        if (el.checked !== on) el.checked = on;
        continue;
      }
      if (el.type === 'color') {
        const val = /^#[0-9a-fA-F]{6}$/.test(String(c[k] || '')) ? c[k] : '#ffffff';
        if (el.value !== val) el.value = val;
        continue;
      }
      if (document.activeElement !== el) {
        const val = el.type === 'text' ? (c[k] || '') : String(c[k]);
        if (el.value !== val) el.value = val;
      }
      if (el.type === 'range') {
        paintRange(el);
        const out = el.parentElement.querySelector('output');
        const text = String(c[k]) + (el.dataset.unit || '');
        if (out && out.textContent !== text) out.textContent = text;
      }
    }
    const cur = effectiveGlassColorHex();
    for (const b of $$('[data-color]', host)) {
      const on = b.dataset.color === cur ? '1' : '0';
      if (b.dataset.on !== on) b.dataset.on = on;
      const pressed = String(b.dataset.color === cur);
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    }
    for (const p of $$('.cwpe-swatch-pick', host)) {
      if (p.style.getPropertyValue('--pick') !== cur) p.style.setProperty('--pick', cur);
      const on = (GLASS_SWATCHES.includes(cur) || glassClear()) ? '0' : '1';
      if (p.dataset.on !== on) p.dataset.on = on;
    }
    syncSegs(host);
    return host;
  }

  // ── 外观页：全局 / 对话 / 面板，三组折叠，逐项向下展开 ────────────────────────
  const MODE_OPTIONS = [['native', T('原生', "Native")], ['glass', T('液态玻璃', "Liquid glass")]];
  const GLASS_SWATCHES = ['#ffffff', '#d9e6f5', '#a8d8ff', '#ffd6e7', '#ffe0b2', '#c8f7d4', '#d8c8ff'];
  const GLOBAL_ROWS = [['glassAlpha', T('玻璃透明度', "Glass opacity"), 0, 100, '%'], ['glassBlur', T('雾化', "Blur"), 0, 40, 'px'], ['cwpeGlassFidelity', T('保真度', "Fidelity"), 0, 100, '%']];
  const COMPOSER_ROWS = [['cwpeComposerAlpha', T('输入框透明度', "Composer opacity"), 0, 100, '%'], ['cwpeComposerBlur', T('输入框雾化', "Composer blur"), 0, 60, 'px']];
  const RADIUS_ROWS = [['cwpeRadiusSidebar', T('侧栏圆角', "Sidebar radius"), 0, 60, 'px'], ['cwpeRadiusComposer', T('输入框圆角', "Composer radius"), 0, 60, 'px'], ['cwpeMsgRadius', T('消息圆角', "Message radius"), 0, 40, 'px']];

  function group(host, key, title) {
    const d = mk('section', 'cwpe-group');
    d.id = 'cwpe-g-' + key;
    const head = mk('div', 'cwpe-ghead');
    head.innerHTML = '<span>' + title + '</span><span class="badge" data-gbadge="' + key + '"></span>';
    d.appendChild(head); host.appendChild(d);
    return d;
  }
  let appearanceFrame = 0, appearanceScan = false, skipBoxSync = false;
  function applyAll(key) {
    if (key === 'glass' || key === 'cwpeGlassSidebar') appearanceScan = true;
    if (appearanceFrame) return;
    appearanceFrame = requestAnimationFrame(() => {
      appearanceFrame = 0;
      if (!alive() || state.native) { appearanceScan = false; skipBoxSync = false; return; }
      ensureStyle(appearanceScan);
      appearanceScan = false;
      if (skipBoxSync) skipBoxSync = false;
      else syncBox(state.pane);
      syncBadges();
    });
  }

  function applyMode(mode) {
    const empty = cfg().cwpeWallpaper === false || window.__CWPE_NATIVE__ === true;
    if (mode === 'glass') {
      saveCfg({ cwpeMode: 'glass' });
      if (empty) exitNative();
      else {
        saveCfg({
          glass: true, cwpeWallpaper: true, cwpeRadius: true, cwpeGlassPanels: true,
          cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
        });
        ensureStyle(); refreshAll();
      }
      try { ensurePlates(); glassSyncLater(120); } catch { /* ignore */ }
    } else {
      enterNative();   // 深原生：客户端整体退场，此后不再碰这个页面
      return;
    }
    syncModeSeg(); syncBadges();
  }
  /** 分段控件的亮块改成一颗会滑动的滑块：换值、换页、窗口缩放都重算位置。 */
  function syncSegThumb(seg) {
    if (!seg || !seg.isConnected) return;
    for (const b of seg.querySelectorAll('button')) {
      const pressed = String(b.dataset.on === '1');
      if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    }
    if (seg.closest('[hidden], details:not([open])')) return;
    const on = seg.querySelector('button[data-on="1"]');
    const first = seg.querySelector('button');
    const wrapTop = first ? first.offsetTop : 0;
    let th = seg.querySelector(':scope > .cwpe-seg-thumb');
    if (!on || on.offsetWidth < 1 || on.offsetTop !== wrapTop) {
      if (th && th.style.opacity !== '0') th.style.opacity = '0';
      return;
    }
    if (!th) { th = mk('i', 'cwpe-seg-thumb'); seg.insertBefore(th, seg.firstChild); }
    if (th.style.opacity !== '1') th.style.opacity = '1';
    const left = on.offsetLeft + 'px';
    if (th.style.left !== left) th.style.left = left;
    const width = on.offsetWidth + 'px';
    if (th.style.width !== width) th.style.width = width;
  }
  function syncSegs(root) {
    const scope = root || panel;
    if (!scope) return;
    for (const seg of scope.querySelectorAll('.cwpe-seg')) syncSegThumb(seg);
  }
  function syncModeSeg() {
    const seg = panel && $('#cwpe-mode-seg');
    if (!seg) return;
    const native = window.__CWPE_NATIVE__ === true || state.native === true || cfg().cwpeMode === 'native';
    for (const b of seg.querySelectorAll('button')) {
      const on = b.dataset.mode === (native ? 'native' : 'glass') ? '1' : '0';
      if (b.dataset.on !== on) b.dataset.on = on;
    }
    syncSegThumb(seg);
  }
  function syncBadges() {
    if (!panel) return;
    const map = { global: ['glass'], chat: ['cwpeGlassMsgs', 'cwpeGlassComposer'], panels: ['cwpeGlassSidebar', 'cwpeGlassTitlebar', 'cwpeGlassPanels'] };
    const c = cfg();
    for (const [k, keys] of Object.entries(map)) {
      const b = panel.querySelector('[data-gbadge="' + k + '"]');
      const text = keys.filter((x) => c[x] !== false).length + '/' + keys.length;
      if (b && b.textContent !== text) b.textContent = text;
    }
  }

  /** 外观页：只放开关。滑杆在「玻璃」，圆角在「圆角」。 */
  function buildAppearance() {
    box('look', (host) => {
      const g = group(host, 'global', T('全局', "General"));
      const modeRow = mk('div', 'cwpe-crow cwpe-crow-seg');
      modeRow.appendChild(mk('span', null, T('模式', "Mode")));
      const seg = mk('div', 'cwpe-seg'); seg.id = 'cwpe-mode-seg';
      for (const [val, name] of MODE_OPTIONS) {
        const b = mk('button', null, name);
        b.type = 'button'; b.dataset.mode = val;
        b.addEventListener('click', () => { applyMode(val); if (val !== 'native') syncAllPanes(); });
        seg.appendChild(b);
      }
      modeRow.appendChild(seg); g.appendChild(modeRow);
      addRangeRows(g, [['wallDim', T('壁纸变暗', "Wallpaper dimming"), 0, 100, '%']], () => applyWallDim());

      const d = group(host, 'chat', T('对话', "Chat"));
      addToggleRow(d, 'cwpeGlassMsgs', T('消息气泡玻璃', "Message bubble glass"), applyAll);
      addToggleRow(d, 'cwpeGlassComposer', T('输入框玻璃', "Composer glass"), applyAll);

      const p = group(host, 'panels', T('面板', "Panels"));
      addToggleRow(p, 'cwpeGlassSidebar', T('侧边栏玻璃', "Sidebar glass"), applyAll);
      addToggleRow(p, 'cwpeGlassTitlebar', T('标题栏玻璃', "Title bar glass"), applyAll);
      addToggleRow(p, 'cwpeGlassPanels', T('面板玻璃', "Panel glass"), applyAll);
      syncBadges();
    });
  }

  /** 玻璃页：颜色 + 所有调节滑杆。 */
  function buildGlassPane() {
    box('glass', (host) => {
      const col = group(host, 'color', T('玻璃颜色', "Glass color"));
      addToggleRow(col, 'cwpeAutoColor', T('跟随壁纸取色', "Sample color from wallpaper"), () => { refreshPalette(state.current); applyAll(); });
      const palTip = mk('div', 'cwpe-paltip'); palTip.id = 'cwpe-paltip';
      col.appendChild(palTip);
      const sw = mk('div', 'cwpe-swatches');
      for (const color of GLASS_SWATCHES) {
        const b = mk('button', 'cwpe-swatch');
        b.type = 'button'; b.dataset.color = color; b.style.background = color;
        b.title = T('玻璃颜色 ', "Glass color ") + color;
        b.setAttribute('aria-label', b.title);
        b.addEventListener('click', () => { saveCfg({ cwpeGlassColor: color, cwpeAutoColor: false }); applyAll(); });
        sw.appendChild(b);
      }
      const clear = mk('button', 'cwpe-swatch');
      clear.type = 'button'; clear.dataset.color = 'transparent';
      clear.style.background = 'repeating-conic-gradient(#c9c9cf 0% 25%, #ffffff 0% 50%) 50% / 8px 8px';
      clear.title = T('玻璃颜色 透明', "Glass color transparent");
      clear.setAttribute('aria-label', clear.title);
      clear.addEventListener('click', () => { saveCfg({ cwpeGlassColor: 'transparent', cwpeAutoColor: false }); applyAll(); });
      sw.appendChild(clear);
      const pick = mk('label', 'cwpe-swatch-pick'); pick.title = T('自定义颜色', "Custom color");
      const custom = mk('input', 'cwpe-swatch-input');
      custom.type = 'color'; custom.dataset.key = 'cwpeGlassColor';
      custom.setAttribute('aria-label', T('自定义玻璃颜色', "Custom glass color"));
      custom.addEventListener('input', () => { saveCfg({ cwpeGlassColor: custom.value, cwpeAutoColor: false }, true); applyAll(); });
      pick.appendChild(custom); sw.appendChild(pick); col.appendChild(sw);

      addRangeRows(group(host, 'tone', T('浓度与雾化', "Strength & blur")), GLOBAL_ROWS, applyAll);
      addRangeRows(group(host, 'msg', T('消息', "Messages")), CHAT_ROWS, applyAll);
      addRangeRows(group(host, 'composer', T('输入框', "Composer")), COMPOSER_ROWS, applyAll);
    });
  }

  /** 圆角页：总开关 + 三个圆角。 */
  function buildRadiusPane() {
    box('radius', (host) => {
      const g = group(host, 'radius', T('圆角', "Corners"));
      addToggleRow(g, 'cwpeRadius', T('改圆角', "Adjust corners"), applyAll);
      addRangeRows(g, RADIUS_ROWS, applyAll);
    });
  }


  /** 我自己的推荐值：每一项「↺」回到这里，不是回 0、也不是回出厂值。 */
  const BEST = {
    glassAlpha: 62, glassBlur: 14, cwpeGlassFidelity: 90, cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    cwpePanelAlpha: 68, cwpeRightPanelAlpha: 24, cwpeMsgAlpha: 50, cwpeMsgRadius: 18, cwpeMsgBlur: 12,
    cwpeSideAlpha: 62, cwpeTitleAlpha: 62,
    cwpeParallaxDepth: 24, cwpeParallaxSmooth: 90, cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    contentDim: 0, wallDim: 25,
  };
  /** 滑杆填充：当前值换算成百分比写进 --p，轨道左半段用强调色画出来。 */
  function paintRange(el) {
    if (!el || el.type !== 'range') return;
    const min = Number(el.min) || 0, max = Number(el.max) || 100, v = Number(el.value) || 0;
    const pct = (max > min ? Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)) : 0).toFixed(2) + '%';
    if (el.style.getPropertyValue('--p') !== pct) el.style.setProperty('--p', pct);
  }
  /** 通用滑杆行：三个页签共用同一种行结构。 */
  function addRangeRow(host, key, name, min, max, unit, onChange) {
    const row = mk('label', 'cwpe-crow');
    const input = mk('input');
    input.type = 'range'; input.min = String(min); input.max = String(max);
    input.setAttribute('aria-label', name);
    const start = cfg()[key] == null ? (BEST[key] ?? min) : cfg()[key];
    input.value = String(start);
    input.dataset.key = key; input.dataset.unit = unit || '';
    paintRange(input);
    const out = mk('output', null, String(start) + unit);
    const reset = mk('button', 'cwpe-reset', '↺');
    reset.type = 'button'; reset.title = T('重置为推荐值 ', "Reset to recommended ") + (BEST[key] ?? '') + unit;
    reset.setAttribute('aria-label', T('重置', "Reset ") + name);
    reset.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = BEST[key] ?? Math.round((min + max) / 2);
      input.value = String(v); out.textContent = v + unit; paintRange(input); saveCfg({ [key]: v }, true);
      skipBoxSync = true;
      if (onChange) onChange(key, v);
    });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = v + unit; paintRange(input); saveCfg({ [key]: v }, true);
      skipBoxSync = true;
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
  // ── 壁纸页：帧率 + 播放控制 + 视差 + 清单 ──────────────────────────────────
  const FPS_OPTIONS = [['pause', T('暂停', "Paused")], ['15', '15'], ['30', '30'], ['60', '60'], ['max', T('显示器', "Monitor")]];
  const QUALITY_OPTIONS = [['0', T('原画', "Original")], ['2560', '1440p'], ['1920', '1080p'], ['1280', '720p']];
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
    if (w && (w.type === 'scene' || w.type === 'web' || (!v && w.type === 'video'))) render();
    syncPlayBtn(); syncFpsRow();
  }
  function applyWallpaperFps(v) {
    const prevTarget = Number(state.fpsTarget) || 0;
    saveCfg({ cwpeWallpaperFps: v }); state.fpsTarget = fpsTargetFrom(v);
    nextEaseAt = 0;
    if (state.fpsTarget !== prevTarget) {
      stopEase();
      const host = parallaxHost();
      if (host) {
        stopFollow(host);
        if (PAR.x !== PAR.tx || PAR.y !== PAR.ty) easeKick();
      }
    }
    if (v === 'pause') { PAR.tx = PAR.x; PAR.ty = PAR.y; setPlaying(false); return; }
    const n = v === 'max' ? 0 : Number(v);
    persist({ fpsCap: n, sceneLiveFps: n || 60 }); setPlaying(true);
    if (state.current && state.current.type === 'video' && n !== prevTarget) render();
  }
  function buildFpsRow(host) {
    segRow(host, T('帧率', "Frame rate"), FPS_OPTIONS, 'fps', (val) => applyWallpaperFps(val));
    segRow(host, T('画质', "Quality"), QUALITY_OPTIONS, 'quality', (val) => applyWallpaperQuality(val));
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
  /** 「原画」按窗口实际需要的像素封顶：800×600 的窗口解 4K60 纯属浪费，转一份够用的就行。
   *  档位离散化，窗口小幅拖动不会反复触发转码。 */
  const ADAPT_WIDTHS = [960, 1280, 1600, 1920, 2560, 3840];
  function adaptiveMaxWidth(vw, vh) {
    if (!(vw > 0 && vh > 0)) return 0;
    const dpr = window.devicePixelRatio || 1;
    const depth = clampNum(cfg().cwpeParallaxDepth, 0, 120, 60);
    const need = (Math.max(window.innerWidth || 0, (window.innerHeight || 0) * (vw / vh)) + depth * 2) * dpr;
    for (const b of ADAPT_WIDTHS) if (b >= need) return b;
    return 0;   // 窗口比 3840 还宽：原画不封顶
  }
  function effectiveMaxWidth(vw, vh) {
    const user = maxWidthCfg();
    const auto = adaptiveMaxWidth(vw, vh);
    if (!auto) return user;
    return user ? Math.min(user, auto) : auto;
  }

  // ── 场景壁纸画质：抗锯齿 + 渲染倍率（引擎默认 off/1×，桌面上就是硬锯齿边）────────
  const SCENE_AA_OPTIONS = [['off', T('关', "Off")], ['fxaa', 'FXAA'], ['msaa2', 'MSAA 2×'], ['msaa4', 'MSAA 4×']];
  const SCENE_DPR_OPTIONS = [['0', T('原生', "Native")], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×']];
  const SCENE_POST_OPTIONS = [['high', T('高', "High")], ['medium', T('中', "Medium")], ['low', T('低', "Low")], ['off', T('关', "Off")]];
  const SCENE_TEX_OPTIONS = [['0', T('自动', "Auto")], ['1', T('全', "Full")], ['0.5', T('半', "Half")]];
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
    segRow(host, T('抗锯齿', "Anti-aliasing"), SCENE_AA_OPTIONS, 'aa', (val) => applySceneQuality('aa', val));
    segRow(host, T('渲染倍率', "Render scale"), SCENE_DPR_OPTIONS, 'sdpr', (val) => applySceneQuality('dpr', val));
    segRow(host, T('后处理', "Post-processing"), SCENE_POST_OPTIONS, 'post', (val) => applySceneQuality('post', val));
    segRow(host, T('纹理', "Textures"), SCENE_TEX_OPTIONS, 'tex', (val) => applySceneQuality('tex', val));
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
    if (live) syncSegs(scene);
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
    const det = mk('section', 'cwpe-props-wrap'); det.id = 'cwpe-props-wrap';
    const sum = mk('div', 'cwpe-opthead cwpe-props-sum', T('壁纸属性', "Wallpaper properties")); sum.id = 'cwpe-props-sum';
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
      const b = mk('button', 'cwpe-chip', on ? T('开', "On") : T('关', "Off"));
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
        const b = mk('button', 'cwpe-chip', h.label + (on ? T('：开', ": on") : T('：关', ": off")));
        b.type = 'button'; b.dataset.on = on ? '1' : '0'; b.title = h.def.name;
        b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); saveProp(h.def, !on); syncPropsRow(); });
        quick.appendChild(b);
      }
      quick.hidden = hot.length === 0;
      const qc = panel.querySelector('#cwpe-quick-card');
      if (qc) qc.hidden = hot.length === 0;
    }
    if (!list.length) {
      boxEl.appendChild(mk('div', 'cwpe-props-tip', propsState.loading ? T('读取壁纸属性…', "Loading wallpaper properties…") : T('这张壁纸没有可调属性', "This wallpaper has no adjustable properties")));
      if (sum) sum.textContent = T('壁纸属性', "Wallpaper properties");
      return;
    }
    for (const def of list) {
      const line = propLine(def);
      if (line) boxEl.appendChild(line);
    }
    if (sum) sum.textContent = T('壁纸属性 · ', "Wallpaper properties · ") + list.length + T(' 项', " items");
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
    syncSegs(row);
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
      sect(host, T('画面', "Playback & display"));
      const view = card(host);
      view.id = 'cwpe-fps';
      buildFpsRow(view);
      const sceneSect = sect(host, T('场景画质', "Scene quality")); sceneSect.id = 'cwpe-scene-sect';
      const scene = card(host); scene.id = 'cwpe-scene-card';
      buildSceneRow(scene);
      buildPropsRow(host);
      sect(host, T('视差', "Parallax"));
      const par = card(host);
      addToggleRow(par, 'cwpeParallax', T('跟随指针', "Follow pointer"), (key, on) => {
        resetPointer();
        if (!on) {
          stopEase();
          PAR.tx = 0; PAR.ty = 0; PAR.x = 0; PAR.y = 0;
        }
        resizeLayerMedia();
      });
      addRangeRows(par, WALL_ROWS, (k, v) => {
        if (k === 'cwpeParallaxSmooth') {
          PAR.ease = easeOf(v);
          const host = parallaxHost();
          if (host) syncFollow(host);
        }
        if (k === 'cwpeParallaxDepth') resizeLayerMedia();
      });
    });
    syncWallBox();
  }
  function syncWallBox() {
    if (syncBox('wall')) syncFpsRow();
    syncPropsRow();
  }

  function dropObsoleteKeys() {
    try {
      const raw = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      let dirty = false;
      if ('cwpeGlassCards' in raw || 'cwpeGlassBubbles' in raw) {
        const cards = raw.cwpeGlassCards !== false, bubbles = raw.cwpeGlassBubbles !== false;
        if (!('cwpeGlassMsgs' in raw)) raw.cwpeGlassMsgs = cards && bubbles;
        delete raw.cwpeGlassCards; delete raw.cwpeGlassBubbles; dirty = true;
      }
      for (const suffix of ['Blur', 'Alpha', 'Radius']) {
        const old = 'cwpeBubble' + suffix, key = 'cwpeMsg' + suffix;
        if (!(old in raw)) continue;
        if (!(key in raw)) raw[key] = raw[old];
        delete raw[old]; dirty = true;
      }
      for (const key of ['cwpeThinkingMode', 'cwpeGlassExtraSelectors']) {
        if (key in raw) { delete raw[key]; dirty = true; }
      }
      if (!Array.isArray(raw.cwpeHidden)) { raw.cwpeHidden = []; dirty = true; }
      if (dirty) localStorage.setItem(CFG_KEY, JSON.stringify(raw));
    } catch { /* ignore */ }
  }
  function applyWallDim() {
    const v = (clampNum(cfg().wallDim, 0, 100, 0) / 100).toFixed(3);
    const root = document.documentElement;
    if (root.style.getPropertyValue('--cwpe-wall-dim') !== v) root.style.setProperty('--cwpe-wall-dim', v);
  }
  function ensureStyle(scanContent = true) {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = mk('style'); el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    const next = cssText();
    if (el.textContent !== next) el.textContent = next;
    ensureChat(); applyWallDim(); syncAccent();
    const c = cfg();
    document.documentElement.classList.toggle('cwpe-glass', !!c.glass);
    document.documentElement.classList.toggle('cwpe-glasspanels', !!c.glass && c.cwpeGlassPanels !== false);
    document.documentElement.classList.toggle('cwpe-radius', c.cwpeRadius !== false);
    document.documentElement.classList.toggle('cwpe-on', !!state.current);
    markGlassFlags();
    enforceGlass(scanContent); glassifyPanels();
  }

  // ── 圆角的 inline 强制 ───────────────────────────────────────────────────
  const RADIUS_TARGETS = [
    { sel: 'aside.app-shell-left-panel', key: 'cwpeRadiusSidebar', def: 18, mk: (v) => '0 ' + v + 'px ' + v + 'px 0' },
    { sel: '[class*="ComposerLayoutRoot"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: '[class*="ComposerLayoutBody"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]', key: 'cwpeRadiusComposer', def: 22, mk: (v) => v + 'px' },
    { sel: '[data-local-conversation-final-assistant="true"]', key: 'cwpeMsgRadius', def: 18, mk: (v) => v + 'px' },
    { sel: '[data-user-message-bubble]', key: 'cwpeMsgRadius', def: 18, mk: (v) => v + 'px' },
  ];
  let radiusSig = '';
  function enforceRadius(force = false) {
    if (state.native) { radiusSig = ''; return; }
    const c = cfg();
    const on = c.cwpeRadius !== false;
    window.__CWPE_R = { on, composer: c.cwpeRadiusComposer, sidebar: c.cwpeRadiusSidebar };
    const sig = [on, c.cwpeRadiusComposer, c.cwpeRadiusSidebar, c.cwpeMsgRadius].join('|');
    if (!force && sig === radiusSig) return;
    radiusSig = sig;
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
  const PANEL_SKIP = '#cwpe-panel, #cwpe-layer, .cwpe-fab, .cwpe-native-chip, ' + PEEK_GLASS;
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
    } else {
      el.style.removeProperty('backdrop-filter');
      el.style.removeProperty('-webkit-backdrop-filter');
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
  // Shadow DOM 里的预览组件（DIFFS-CONTAINER 等）：底色写在组件自己的 @layer 样式里，light DOM 规则够不着。
  // 覆盖样式必须自己进 @layer 并且排在组件层前面：!important 在层叠里是「先声明的层赢」，
  // 不进层的 !important 反而输给组件带层的 !important（实测 pre 的 --diffs-bg 就是这么顶不动的）。
  // 预览字体跟 App 的亮暗走（--codex-base-ink：亮主题 #1f1f1f / 暗主题 #ffffff），
  // 不用 --cwpe-ink：那个按玻璃有效亮度算，亮主题配深色玻璃时仍是浅字，跟 App 正文对不上。
  const SHADOW_GLASS_CSS = [
    '@layer cwpe-shadow {',
    '  :host { background-color: transparent !important; color: var(--codex-base-ink, #1f1f1f) !important;',
    '    --diffs-fg: var(--codex-base-ink, #1f1f1f) !important;',
    '    --diffs-fg-number: var(--color-token-text-tertiary, color-mix(in srgb, var(--codex-base-ink, #1f1f1f) 62%, transparent)) !important; }',
    '  pre[data-file], pre[data-diff] {',
    '    color: var(--codex-base-ink, #1f1f1f) !important;',
    '    --diffs-fg: var(--codex-base-ink, #1f1f1f) !important;',
    '    --diffs-fg-number: var(--color-token-text-tertiary, color-mix(in srgb, var(--codex-base-ink, #1f1f1f) 62%, transparent)) !important;',
    '    --diffs-bg: transparent !important; --codex-diffs-surface: transparent !important;',
    '    --codex-diffs-context-surface: transparent !important;',
    '    --codex-diffs-hover-surface: color-mix(in srgb, var(--codex-base-ink, #1f1f1f) 8%, transparent) !important;',
    '    background-color: transparent !important;',
    '  }',
    '}',
  ].join('\n');
  const SHADOW_HOST_TAGS = ['diffs-container'];
  let shadowGlassCache = [];   // [{ host, root, style }]
  function restoreShadowGlass() {
    for (const it of shadowGlassCache) { try { it.style.remove(); } catch { /* ignore */ } }
    shadowGlassCache = [];
  }
  function glassifyShadowRoots() {
    const live = new Set();
    for (const tag of SHADOW_HOST_TAGS) {
      for (const host of document.getElementsByTagName(tag)) {
        const sr = host.shadowRoot;
        if (!sr) continue;
        live.add(host);
        let it = shadowGlassCache.find((x) => x.host === host && x.root === sr);
        if (!it) {
          for (const old of sr.querySelectorAll('style[data-cwpe-shadow-glass]')) old.remove();
          const style = document.createElement('style');
          style.setAttribute('data-cwpe-shadow-glass', '1');
          style.textContent = SHADOW_GLASS_CSS;
          sr.insertBefore(style, sr.firstChild);   // 放最前面，层序才排在组件自己的层之前
          it = { host, root: sr, style };
          shadowGlassCache.push(it);
        } else if (sr.firstChild !== it.style) {
          sr.insertBefore(it.style, sr.firstChild);
        }
      }
    }
    for (let i = shadowGlassCache.length - 1; i >= 0; i--) {
      const it = shadowGlassCache[i];
      if (live.has(it.host) && it.host.isConnected) continue;
      try { it.style.remove(); } catch { /* ignore */ }
      shadowGlassCache.splice(i, 1);
    }
  }
  function restoreAllPanelGlass() {
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-panel]'))) restorePanelGlass(el);
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-border]'))) restorePanelBorder(el);
    restoreShadowGlass();
  }
  let panelSig = '';
  let panelCache = [];   // 已上玻璃的浮层面板；只改填充参数时原地更新，不再整树扫描
  function glassifyPanels(force = false) {
    if (chromeMoving) return;
    const c = cfg();
    if (state.native || c.glass === false || c.cwpeGlassPanels === false) { restoreAllPanelGlass(); panelSig = ''; panelsDirty = false; panelCache = []; return; }
    const sig = [c.cwpePanelAlpha, c.cwpeRightPanelAlpha, c.glassBlur, c.cwpeGlassFidelity, glassClear(), glassRgb()].join('|');
    const dirty = panelsDirty;
    if (!force && !dirty && sig === panelSig) return;
    const prevSig = panelSig;
    panelSig = sig; panelsDirty = false;
    const rgb = glassRgb();
    const blurPx = clampNum(c.glassBlur, 0, 40, 12);
    const mkFill = (pct) => {
      const a = glassClear() ? 0 : clampNum(pct, 0, 100, 62);
      if (a <= 0) return { bg: 'transparent', blur: '', border: '1px solid transparent', sig: 'transparent' };
      const bg = 'rgba(' + rgb + ', ' + (a / 100).toFixed(3) + ')';
      return { bg, blur: 'blur(' + blurPx + 'px) saturate(' + glassSat() + ')', border: '1px solid rgba(255, 255, 255, .12)', sig: bg + '|blur(' + blurPx + ')' };
    };
    const fillPanel = mkFill(c.cwpePanelAlpha), fillRight = mkFill(c.cwpeRightPanelAlpha);
    // 结构没变、只是透明度/模糊/颜色变了：直接改上次那批元素，省掉一遍全 DOM 扫描。
    if (!force && !dirty && prevSig && panelCache.length && panelCache.every((it) => it.el.isConnected)) {
      for (const it of panelCache) applyPanelGlass(it.el, it.right ? fillRight : fillPanel);
      glassifyShadowRoots();
      return;
    }
    const seen = new Set(); const nextCache = [];
    const remember = (el, right) => {
      if (el.dataset.cwpeGlassSub === '1' || el.dataset.cwpeGlassPanel !== '1') return;
      if (seen.has(el)) return;
      seen.add(el);
      nextCache.push({ el, right });
    };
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
      const inRight = el.closest(RIGHT_PANEL_SELECTOR);
      glaze(el, inRight ? fillRight : fillPanel, false);
      remember(el, !!inRight);
    }
    for (const rc of document.querySelectorAll(RIGHT_PANEL_SELECTOR)) {
      if (rc.closest(PANEL_SKIP)) continue;
      for (const el of rc.querySelectorAll('*')) {
        if (el.closest(PANEL_SKIP)) continue;
        glaze(el, fillRight, true);
        remember(el, true);
      }
    }
    panelCache = nextCache;
    glassifyShadowRoots();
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
  // 样式表里不再用 :has()（Chrome 每次样式重算都要拿它扫整棵树，滚动实测掉 2~3 倍帧率）。
  // 结构变化时由这里打上等价 class，rAF 节流，只改真正变化的元素。
  let flagFrame = 0;
  function markGlassFlags() {
    if (flagFrame || !alive() || state.native) return;
    flagFrame = requestAnimationFrame(() => {
      flagFrame = 0;
      if (!alive() || state.native || document.hidden) return;
      const root = document.documentElement;
      const set = (el, name, on) => { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); };
      // 插件页（按钮/提示词卡）
      set(root, 'cwpe-pluginpage', !!document.querySelector('a[href^="/plugins/"], button[class*="prompt-"]'));
      // 设置页 catalog 头部所在的 main / 滚动容器
      const catMain = new Set(), catScroll = new Set();
      for (const hd of document.querySelectorAll('[class*="catalogTopInset-"]')) {
        for (let p = hd.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
          if (p.matches('main')) catMain.add(p);
          if (p.matches('div[class*="overflow-y-auto"]')) catScroll.add(p);
        }
      }
      for (const el of document.querySelectorAll('.cwpe-cat-main')) set(el, 'cwpe-cat-main', catMain.has(el));
      for (const el of catMain) set(el, 'cwpe-cat-main', true);
      for (const el of document.querySelectorAll('.cwpe-cat-scroll')) set(el, 'cwpe-cat-scroll', catScroll.has(el));
      for (const el of catScroll) set(el, 'cwpe-cat-scroll', true);
      // 输入框祖先
      const ca = new Set();
      for (const b of document.querySelectorAll('[class*="ComposerLayoutBody"]')) {
        for (let p = b.parentElement; p && p !== document.body && p !== root; p = p.parentElement) {
          if (p.matches('div, section, form') && !p.matches('main')) ca.add(p);
        }
      }
      for (const el of document.querySelectorAll('.cwpe-ca')) set(el, 'cwpe-ca', ca.has(el));
      for (const el of ca) set(el, 'cwpe-ca', true);
      // 悬停预览侧栏（peek）
      const peek = new Set(), motion = new Set();
      for (const a of document.querySelectorAll(PEEK_ASIDE)) {
        if (!a.querySelector(PEEK_NAV)) continue;
        peek.add(a);
        const c = a.parentElement;
        if (c && c.matches('.contents') && c.parentElement && c.parentElement.matches('.fixed.bottom-0.left-0')) motion.add(c.parentElement);
      }
      for (const el of document.querySelectorAll('.cwpe-peek')) set(el, 'cwpe-peek', peek.has(el));
      for (const el of peek) set(el, 'cwpe-peek', true);
      for (const el of document.querySelectorAll('.cwpe-peek-motion')) set(el, 'cwpe-peek-motion', motion.has(el));
      for (const el of motion) set(el, 'cwpe-peek-motion', true);
      // 顶栏右侧胶囊（入口要让位）
      for (const tb of document.querySelectorAll('[data-app-shell-titlebar="true"]')) {
        for (const el of tb.querySelectorAll('[class*="Toolbar-"] > .ms-auto')) {
          set(el, 'cwpe-tbpad', !!el.querySelector(':scope > [class*="capsule"] button'));
        }
      }
    });
  }
  /** 路由切换窗口：给根节点挂 0.5 秒的 cwpe-switching，并立刻补一次 inline 玻璃。 */
  let switchTimer = 0, switchFrame = 0, searchTimer = 0;
  function markSwitch() {
    if (switchFrame || !alive() || state.native) return;
    const rootEl = document.documentElement;
    panelsDirty = true; chromeDirty = true; rootEl.classList.add('cwpe-switching'); clearTimeout(switchTimer);
    switchTimer = setTimeout(() => {
      rootEl.classList.remove('cwpe-switching');
      glassSyncLater(540);
    }, 520);
    switchFrame = requestAnimationFrame(() => {
      switchFrame = 0;
      try { markGlassFlags(); } catch { /* ignore */ }
      try { enforceGlass(false, true); } catch { /* ignore */ }
      try { enforceRadius(true); } catch { /* ignore */ }
    });
  }
  const ROUTE_ORIG_KEY = '__CWPE_ROUTE_ORIG__';
  function hookRouteChanges() {
    window.__CWPE_ROUTE_SYNC__ = markSwitch;
    window.addEventListener('popstate', markSwitch, { signal: life });
    if (window.__CWPE_ROUTE_HOOKED__) return;
    window.__CWPE_ROUTE_HOOKED__ = true;
    // 存一份原函数：进入原生时要能把 history 还原成没被动过的样子。
    const origin = window[ROUTE_ORIG_KEY] || (window[ROUTE_ORIG_KEY] = { pushState: history.pushState, replaceState: history.replaceState });
    const wrap = (name) => {
      const orig = origin[name];
      if (typeof orig !== 'function') return;
      history[name] = function patched(...args) {
        const out = orig.apply(this, args);
        try { window.__CWPE_ROUTE_SYNC__?.(); } catch { /* ignore */ }
        return out;
      };
    };
    wrap('pushState'); wrap('replaceState');
  }
  function unhookRouteChanges() {
    try {
      const origin = window[ROUTE_ORIG_KEY];
      if (!origin) return;
      if (typeof origin.pushState === 'function') history.pushState = origin.pushState;
      if (typeof origin.replaceState === 'function') history.replaceState = origin.replaceState;
    } catch { /* ignore */ }
  }
  const CONTENT = 'main, [class*="ComposerLayoutRoot"]';
  const CONTENT_CHILDREN = 'main *, [class*="ComposerLayoutRoot"] *';
  const changedContent = new Set(), changedClasses = new Set();
  let contentFrame = 0;
  function clearOpaque(elements) {
    const opaque = [];
    for (const el of elements) {
      const g = getComputedStyle(el).backgroundColor;
      if (g === 'rgb(40, 40, 40)' || g === 'rgb(24, 24, 24)') opaque.push(el);
    }
    for (const el of opaque) el.style.setProperty('background', 'transparent', 'important');
  }
  function flushContent() {
    contentFrame = 0;
    const elements = new Set([...changedClasses].filter(el => el.isConnected));
    changedClasses.clear();
    for (const node of changedContent) {
      if (!node.isConnected) continue;
      const inside = node.parentElement?.closest(CONTENT);
      if (inside) elements.add(node);
      for (const child of node.querySelectorAll(inside ? '*' : CONTENT_CHILDREN)) elements.add(child);
    }
    changedContent.clear();
    if (alive() && !state.native && document.documentElement.classList.contains('cwpe-glass') &&
        cfg().cwpeGlassSidebar !== false && parallaxHost()) clearOpaque(elements);
  }
  function startPanelObserver() {
    if (!document.body) return;
    try { window.__CWPE_PANEL_OBSERVER__?.disconnect(); } catch { /* ignore */ }
    let queued = false, entryQueued = false;
    const has = (n, sel) => n.nodeType === 1 && ((n.matches && n.matches(sel)) || (n.querySelector && n.querySelector(sel)));
    panelObserver = new MutationObserver((muts) => {
      if (!alive()) { try { panelObserver.disconnect(); } catch { /* ignore */ } return; }
      const header = 'header.shell-header-controls,[data-app-shell-titlebar="true"]';
      const glass = !state.native && document.documentElement.classList.contains('cwpe-glass');
      let entry = false, side = sideObsEl && !sideObsEl.isConnected, hit = false, flagsNeed = false;
      for (const m of muts) {
        if (panel?.contains(m.target) || nativeEntry?.contains(m.target) || m.target.id === LAYER_ID) continue;
        if (m.type === 'attributes') {
          if (glass && !chromeMoving) {
            if (m.target.matches(CONTENT_CHILDREN) && document.documentElement.classList.contains('cwpe-switching')) changedClasses.add(m.target);
            if (m.target.dataset.cwpeGlassPanel !== '1' && m.target.matches(PANEL_SELECTOR)) hit = true;
            if (m.target.matches('main, aside, [class*="catalogTopInset-"], [data-app-shell-titlebar="true"]')) flagsNeed = true;
          }
          continue;
        }
        entry ||= !entryQueued && m.target.closest?.(header);
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1 || node.id === LAYER_ID) continue;
          entry ||= !entryQueued && has(node, header);
          entry ||= !entryQueued && has(node, '[class*="catalogTopInset-"]');
          flagsNeed ||= has(node, 'aside, [class*="catalogTopInset-"], [class*="ComposerLayoutBody"], a[href^="/plugins/"], button[class*="prompt-"], [data-app-shell-titlebar="true"]');
          side ||= !sideObsEl && has(node, 'aside.app-shell-left-panel');
          if (glass && (node.closest(CONTENT) || node.querySelector(CONTENT))) changedContent.add(node);
          if (chromeMoving) continue;
          if (!switchFrame && has(node, '[class*="ComposerLayoutBody"]')) markSwitch();
          hit ||= glass && !queued && (has(node, PANEL_SELECTOR) || has(node, SHADOW_HOST_TAGS.join(',')));
        }
      }
      if (glass && flagsNeed) markGlassFlags();
      if ((changedContent.size || changedClasses.size) && !contentFrame) contentFrame = setTimeout(() => { contentFrame = 0; requestAnimationFrame(flushContent); }, 220);
      if (entry) {
        entryQueued = true;
        requestAnimationFrame(() => {
          entryQueued = false;
          if (!alive()) return;
          if (nativeEntry?.isConnected) placeEntry(nativeEntry);
          chromeDirty = true;
          if (!chromeMoving) syncChrome();
        });
      }
      // 侧栏收放动画期间页面会在几十毫秒里抖出成百上千条 class 变更，这时别扫 DOM。
      if (side) observeSide();
      if (chromeMoving) { panelsDirty = true; return; }
      if (queued || !hit) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (alive()) glassifyPanels(true); });
    });
    panelObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.__CWPE_PANEL_OBSERVER__ = panelObserver;
  }

  const GLASS_TARGETS = [
    ['main', 'dim', null, null],
    ['aside.app-shell-left-panel', 'clear', null, null],
    ['[class*="app-shell-left-panel-width"]', 'clear', null, null],
    ['[class~="bg-surface"]', 'clear', null, (el) => el.classList.contains('rounded-s-xl-base') || (el.classList.contains('inset-y-0') && el.classList.contains('end-0'))],
    ['[data-app-shell-surface-backing]', 'clear', null, null],
    ['[class*="app-shell-content-fade"]', 'clear', null, null],
    ['[class*="surface-nr8PSS"], [class*="background-uNUrfY"][class*="surface-"]', 'clear', null, null],
    ['[class*="background-uNUrfY"][class*="fade-"]', 'clear', null, null],
    ['[class*="ComposerLayoutBody"]', 'composer', 'composer', null],
  ];
  const FADE_SELECTOR = '[class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]';
  const GLASS_SELECTORS = GLASS_TARGETS.map((t) => t[0]).concat(FADE_SELECTOR.split(', '), '[class*="background-uNUrfY"]');
  const titleTouched = new WeakSet();
  function clearTitlebar(el, on) {
    if (on) {
      if (!titleTouched.has(el)) {
        titleTouched.add(el);
        el.__cwpeTitlePrev = {
          bg: el.style.getPropertyValue('background'), bgi: el.style.getPropertyValue('background-image'),
          bf: el.style.getPropertyValue('backdrop-filter'), r: el.style.getPropertyValue('border-radius'),
        };
      }
      el.style.setProperty('background', 'transparent', 'important');
      el.style.setProperty('background-image', 'none', 'important');
      el.style.setProperty('backdrop-filter', 'none', 'important');
      el.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
      return;
    }
    if (!titleTouched.has(el)) return;
    const p = el.__cwpeTitlePrev || {};
    for (const [k, v] of [['background', p.bg], ['background-image', p.bgi], ['backdrop-filter', p.bf], ['border-radius', p.r]]) {
      if (v) el.style.setProperty(k, v, 'important'); else el.style.removeProperty(k);
    }
    titleTouched.delete(el); el.__cwpeTitlePrev = null;
  }
  let enforceSig = '';
  function enforceGlass(scanContent = true, force = false) {
    if (state.native) { enforceSig = ''; return; }   // 一键原生期间别再往页面写任何 inline 覆盖
    const c = cfg();
    const glassOn = !!c.glass && !!document.getElementById(LAYER_ID);
    const sig = [glassOn, c.glass, c.cwpeGlassSidebar, c.cwpeGlassTitlebar, c.cwpeGlassComposer, c.contentDim, c.cwpeComposerAlpha, c.cwpeComposerBlur, c.cwpeRadiusSidebar, glassClear(), glassRgb()].join('|');
    if (!force && sig === enforceSig) return;
    enforceSig = sig;
    // 不让旧路由卸载的输入框、正文等节点一直被还原记录引用。
    for (const el of glassTouched.keys()) {
      if (!el.isConnected) restoreGlass(el);
    }
    const sideOn = glassOn && c.cwpeGlassSidebar !== false;
    const titleOn = glassOn && c.cwpeGlassTitlebar !== false;
    const rgb = glassRgb();
    const dim = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const dimBg = 'rgba(8, 8, 12, ' + dim.toFixed(3) + ')';
    const composeOn = glassOn && c.cwpeGlassComposer !== false;
    const composerBg = 'rgba(' + rgb + ', ' + (glassClear() ? 0 : clampNum(c.cwpeComposerAlpha, 0, 100, 78) / 100).toFixed(3) + ')';
    const composerBlur = 'blur(' + clampNum(c.cwpeComposerBlur, 0, 60, 26) + 'px) saturate(150%)';
    for (const [sel, bgKey, , ok] of GLASS_TARGETS) {
      for (const el of document.querySelectorAll(sel)) {
        if (ok && !ok(el)) continue;
        if (bgKey === 'dim') {
          if (glassOn) applyGlassTo(el, dimBg, null); else restoreGlass(el);
        } else if (bgKey === 'composer') {
          if (composeOn) applyGlassTo(el, composerBg, composerBlur); else restoreGlass(el);
        } else if (sideOn) {
          applyGlassTo(el, 'transparent', null);
        } else {
          restoreGlass(el);
        }
      }
    }
    const titleSel = '[data-app-shell-titlebar="true"], [class*="ApplicationMenuTopBar"], [class*="h-toolbar-sm"], [class*="ActionBar"]';
    const pr = clampNum(c.cwpeRadiusSidebar, 0, 60, 18);
    for (const el of document.querySelectorAll(titleSel)) {
      clearTitlebar(el, titleOn);
      if (titleOn) el.style.setProperty('border-radius', '0 0 ' + pr + 'px 0', 'important');
    }
    for (const el of document.querySelectorAll(FADE_SELECTOR)) {
      if (sideOn) {
        el.style.setProperty('background', 'transparent', 'important'); el.style.setProperty('background-image', 'none', 'important');
      } else {
        el.style.removeProperty('background'); el.style.removeProperty('background-image');
      }
    }
    if (sideOn && scanContent) clearOpaque(document.querySelectorAll(CONTENT_CHILDREN));
    const body = document.body;
    if (body) {
      if (glassOn) {
        if (body.__cwpeBgForced !== 'set') {
          body.__cwpeBgOrig = body.style.getPropertyPriority('background'); body.__cwpeBgForced = 'set';
        }
        body.style.setProperty('background', 'transparent', 'important'); body.style.setProperty('background-image', 'none', 'important');
      } else if (body.__cwpeBgForced === 'set') {
        body.style.removeProperty('background'); body.style.removeProperty('background-image'); body.__cwpeBgForced = '';
      }
    }
  }
  // 玻璃自愈改成事件驱动：只在开合/切页/路由/改配置后跑一次，避免每隔几秒全量扫 DOM。
  let glassTimer = 0;
  let panelsDirty = true;   // 只有结构真的变了才全量扫面板
  function glassSyncLater(ms) {
    if (state.native) return;
    clearTimeout(glassTimer);
    glassTimer = setTimeout(function () {
      glassTimer = 0;
      if (chromeMoving) return;
      try { enforceGlass(false, true); } catch { /* ignore */ }
      if (panelsDirty) { try { glassifyPanels(true); } catch { /* ignore */ } }
    }, ms == null ? 260 : ms);
  }

  let hostWasDown = false;
  const idle = window.requestIdleCallback ? (fn) => window.requestIdleCallback(fn, { timeout: 4000 }) : (fn) => setTimeout(fn, 1200);
  every(async () => {
    if (state.native || document.hidden) return;
    idle(async () => {
    if (!alive()) return;
    try {
      const res = await fetch(API('/cwpe/health'), { cache: 'no-store', signal: life });
      if (!alive()) return;
      if (!res.ok) throw new Error('http ' + res.status);
      hideCspChip();   // 连得上宿主 = CSP 没挡，胶囊该撤了
      if (hostWasDown || !state.current) {
        hostWasDown = false;
        const warn = panel && panel.querySelector('#cwpe-warn');
        if (warn) warn.hidden = true;
        await refreshAll();
      }
    } catch {
      if (alive() && !hostWasDown) {
        hostWasDown = true;
        const warn = panel && panel.querySelector('#cwpe-warn');
        if (warn) { warn.hidden = false; warn.textContent = T('壁纸服务暂时不可达，正在等待恢复…', "Wallpaper service temporarily unreachable — waiting for it to recover…"); }
      }
    }
    });
  }, 12000);

  // ── 宿主 API ──────────────────────────────────────────────────────────
  async function getJson(path, signal) {
    const res = await fetch(API(path), { cache: 'no-store', signal });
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

  let playback = null;
  function releaseMedia(node) {
    if (node.tagName === 'VIDEO') {
      node.pause();
      node.removeAttribute('src');
      node.load();
    } else if (node.tagName === 'CANVAS') {
      node.__cwpeImg?.removeAttribute('src');
      node.__cwpeImg = null;
      node.width = node.height = 0;
    } else if (node.tagName === 'IMG') {
      node.removeAttribute('src');
    }
  }
  function stopWallpaper() {
    // 层容器会复用；即使 A -> B -> A，第一次 A 的响应也不能再碰新一轮播放。
    const el = playback?.layer || document.getElementById(LAYER_ID);
    if (playback) {
      playback.controller.abort();
      clearTimeout(playback.retry);
      playback = null;
    }
    if (state.slides.timer) { clearInterval(state.slides.timer); timers.delete(state.slides.timer); state.slides.timer = 0; }
    state.slides.images = []; state.slides.index = 0;
    state.fpsNote = ''; state.fpsBusy = false;
    if (!el) return;
    for (const child of Array.from(el.children)) {
      if (child.id === 'cwpe-plate') continue;
      releaseMedia(child.firstElementChild?.tagName === 'VIDEO' ? child.firstElementChild : child);
      child.remove();
    }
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
    if (node.id === 'cwpe-plate') return;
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
    const el = parallaxHost();
    if (!el) return;
    stopFollow(el);
    const d = layerHeadroom();
    for (const key of ['x', 'y', 'tx', 'ty']) PAR[key] = clampNum(PAR[key], -d, d);
    if (!state.fpsTarget) { PAR.tx = PAR.x; PAR.ty = PAR.y; }
    for (const node of el.children) mediaEl(node);
    reapplyParallax();
    applyCropLayer();
  }

  /**
   * 静态图壁纸画进 canvas，而不是直接挂 <img>：
   * <img> 被提升为独立合成层、又在合成器里缩小重采样时，Chromium 的栅格接续处
   * 会漏出 1px 亮线（有的壁纸能看到十字线）。canvas 的位图尺寸 = 盒子 CSS 尺寸 × dpr，
   * 屏幕上 1:1 贴像素，之后只做平移（视差），不在合成器里缩放，接缝就不会出现。
   */
  function paintStill(canvas, fit, crop) {
    const img = canvas.__cwpeImg;
    const iw = img && img.naturalWidth, ih = img && img.naturalHeight;
    if (!iw || !ih) return;
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (cw < 1 || ch < 1) return;
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cw * dpr)), H = Math.max(1, Math.round(ch * dpr));
    const key = [W, H, fit, crop?.x, crop?.y, crop?.w, crop?.h].join('|');
    if (canvas.__cwpePaint === key) return;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    try { ctx.imageSmoothingQuality = 'high'; } catch { /* ignore */ }
    // 裁剪只改变取样范围，画布始终是视口加视差余量，避免按缩放倍率平方分配显存。
    const sx = crop ? crop.x * iw : 0, sy = crop ? crop.y * ih : 0;
    const sw = crop ? crop.w * iw : iw, sh = crop ? crop.h * ih : ih;
    const s = fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh);
    const dw = fit === 'fill' ? W : sw * s, dh = fit === 'fill' ? H : sh * s;
    ctx.drawImage(img, sx, sy, sw, sh, (W - dw) / 2, (H - dh) / 2, dw, dh);
    canvas.__cwpePaint = key;
  }

  function stillEl(src, cls) {
    const canvas = document.createElement('canvas');
    if (cls) canvas.className = cls;
    const img = new Image();
    img.decoding = 'async';
    img.addEventListener('load', () => {
      if (!canvas.isConnected) return;
      canvas.__cwpePaint = null;
      try { applyCropLayer(); } catch { /* ignore */ }
    });
    canvas.addEventListener('contextrestored', () => {
      canvas.__cwpePaint = null;
      if (canvas.isConnected) applyCropLayer();
    });
    if (src) img.src = BASE + src;
    canvas.__cwpeImg = img;
    return canvas;
  }

  function render() {
    if (!alive()) return;
    stopWallpaper();
    if (state.native || cfg().cwpeWallpaper === false) {
      const old = document.getElementById(LAYER_ID);
      if (old) old.remove();
      document.documentElement.classList.remove('cwpe-on');
      return;
    }
    const firstLayer = !parallaxHost() || parallaxHost().style.display === 'none';
    const el = layer();
    ensurePlates();
    const w = state.current;
    refreshPalette(w);
    document.documentElement.classList.toggle('cwpe-on', !!w);
    if (!w) { el.style.display = 'none'; return; }
    el.style.display = 'block';

    playback = { layer: el, controller: new AbortController(), retry: 0 };
    const { signal } = playback.controller;
    const cap = Number(state.fpsTarget) || 0;
    if (w.type === 'video' && w.media) {
      const v = document.createElement('video');
      v.src = BASE + w.media;
      v.autoplay = false;   // 开着的话一挂上去就自己播，暂停档等于没生效
      v.loop = true; v.playsInline = true; v.preload = 'auto'; v.muted = cfg().volume === 0;
      v.volume = Math.min(1, (Number(cfg().volume) || 0) / 100);
      el.appendChild(v);
      v.addEventListener('loadedmetadata', () => { try { applyCropLayer(); } catch { /* ignore */ } }, { signal });
      v.addEventListener('loadedmetadata', () => { planTranscode(w, v, cap, playback); }, { once: true, signal });
      const kick = () => {
        if (!alive() || !v.isConnected || signal.aborted) return;
        if (state.playing && !(document.hidden && cfg().pauseOnHidden)) v.play().catch(() => {});
        else { try { v.pause(); } catch { /* ignore */ } }
      };
      kick(); v.addEventListener('loadeddata', kick, { once: true, signal });
    } else if (w.slides) {
      renderSlides(el, w, signal);
    } else if ((w.type === 'scene' || w.type === 'web') && state.playing && (w.sceneLiveSrc || w.webLiveSrc)) {
      const frame = liveFrame(w); el.appendChild(frame); frame.addEventListener('load', () => loadProps(true), { once: true, signal });
    } else if (w.type === 'image' && w.media) {
      el.appendChild(stillEl(w.media));
    } else if (w.preview) {
      el.appendChild(stillEl(w.preview));   // 暂停/无 live 源时退到静态预览
    }
    for (const node of el.children) mediaEl(node);
    reapplyParallax();
    applyCropLayer();
    if (firstLayer) { enforceGlass(true, true); glassifyPanels(true); }
  }

  function transcodeKey(w, cap, maxw) { return String(w.id) + ':' + String(cap) + ':' + String(maxw || 0); }

  function transcodeUrl(w, cap, maxw) {
    const map = state.transcodeReady || (state.transcodeReady = {});
    return map[transcodeKey(w, cap, maxw)] || '';
  }
  function swapToTranscoded(video, url, signal) {
    if (!url || video.src === url) return;
    const t = Number(video.currentTime) || 0;
    video.src = url;
    video.addEventListener('loadedmetadata', () => {
      try { video.currentTime = t > 0.4 ? t : 0.2; } catch { /* ignore */ }
    }, { once: true, signal });
    if (state.playing && !(document.hidden && cfg().pauseOnHidden)) video.play().catch(() => {});
  }
  /** 问服务端源视频的帧率（不会真的转码：用超高 fps + maxw=0 走 skipped 分支）。 */
  async function probeSourceFps(media, signal) {
    const lease = 'probe-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
    const q = '/cwpe/transcode?' + new URLSearchParams({ fps: 120, maxw: 0, url: media, lease });
    for (let i = 0; i < 30; i++) {
      const st = await getJson(q, signal);
      if (!st) return 0;
      if (st.state === 'skipped' || st.state === 'failed' || st.ready) return Number(st.sourceFps) || 0;
      await new Promise((r) => setTimeout(r, 250));
    }
    return 0;
  }
  /** 起播时窗口尺寸可能还没稳定（启动/重载那一下），过 1.2s 再对一次档位。 */
  function recheckAdapt(run, tries = 6) {
    clearTimeout(run.adaptTimer);
    run.adaptTimer = setTimeout(() => {
      run.adaptTimer = 0;
      const host = document.getElementById(LAYER_ID);
      const v = host && host.querySelector('video');
      if (!v || !v.isConnected || playback !== run || !state.current) return;
      if (effectiveMaxWidth(v.videoWidth, v.videoHeight) !== run.maxw) {
        planTranscode(state.current, v, Number(state.fpsTarget) || 0, run);
        return;
      }
      if (tries > 0) recheckAdapt(run, tries - 1);   // 启动时窗口尺寸可能过十几秒才落定
    }, 1200);
  }
  /** 挂上视频后按窗口需求决定转码参数：分辨率按 effectiveMaxWidth 封顶；帧率档「显示器」用源帧率。 */
  async function planTranscode(w, video, cap, run) {
    const { signal } = run.controller;
    if (!alive() || signal.aborted || !video.isConnected || !w.media) return;
    const maxw = effectiveMaxWidth(video.videoWidth, video.videoHeight);
    run.maxw = maxw;
    recheckAdapt(run);
    let fps = cap;
    if (!fps) {
      // 源本来就比窗口需要的还小，就不折腾了
      if (maxw && video.videoWidth && video.videoWidth <= maxw) return;
      try { fps = Math.round(await probeSourceFps(w.media, signal)); } catch { return; }
      if (!(fps > 0)) return;
    }
    if (!alive() || signal.aborted || !video.isConnected) return;
    const known = transcodeUrl(w, fps, maxw);
    if (known) {
      state.fpsNote = T('已切到 ', "Switched to the ") + fps + 'fps' + (maxw ? ' / ' + maxw + 'w' : '') + T(' 副本', " copy"); state.fpsBusy = false; syncFpsRow();
      swapToTranscoded(video, known, signal);
      return;
    }
    const lease = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const args = new URLSearchParams({ fps, maxw, url: w.media, lease });
    run.query = '/cwpe/transcode?' + args;
    const cancelUrl = API(run.query + '&release=1');
    signal.addEventListener('abort', () => {
      fetch(cancelUrl, { method: 'POST', keepalive: true }).catch(() => {});
    }, { once: true });
    maybeUpgradeToTranscoded(w, fps, maxw, video, run, 0);
  }
  async function maybeUpgradeToTranscoded(w, cap, maxw, video, run, attempt) {
    if (attempt > 40) return;                       // 约两分钟还不成就算了
    if (document.hidden) return;                    // 隐藏页不轮询转码；回到前台由 onVisibility 重新拉起
    const { signal } = run.controller;
    const current = () => alive() && !signal.aborted && video.isConnected;
    if (!current() || !w.media) return;
    const retry = ms => {
      if (current()) run.retry = setTimeout(() => maybeUpgradeToTranscoded(w, cap, maxw, video, run, attempt + 1), ms);
    };
    try {
      const st = await getJson(run.query, signal);
      if (!current()) return;
      if (st && st.state === 'skipped') {
        state.fpsNote = T('源 ', "Source ") + (st.sourceFps || '?') + 'fps'
          + (st.sourceWidth ? ' / ' + st.sourceWidth + 'w' : '') + T('，不用转码，直接用原片', ", using the original without transcoding");
        state.fpsBusy = false;
        syncFpsRow();
        return;
      }
      if (st && st.ready && st.url) {
        const url = BASE + st.url;
        const map = state.transcodeReady || (state.transcodeReady = {});
        map[transcodeKey(w, cap, maxw)] = url;
        state.fpsNote = T('已切到 ', "Switched to the ") + cap + 'fps' + (maxw ? ' / ' + maxw + 'w' : '') + T(' 副本', " copy"); state.fpsBusy = false; syncFpsRow();
        swapToTranscoded(video, url, signal);
        return;
      }
      if (st && st.state === 'failed') {
        state.fpsNote = T('抽帧失败（', "Frame extraction failed (") + String(st.error || '').slice(0, 40) + T('），继续用原片', "); continuing with the original"); state.fpsBusy = false; syncFpsRow();
        return;
      }
      const secs = Math.round((st && st.elapsedMs ? st.elapsedMs : 0) / 1000);
      state.fpsNote = (st && st.queued ? T('排队中… ', "Queueing… ") : T('正在生成 ', "Generating ") + cap + T('fps 副本… ', "fps copy… ")) + (secs ? secs + 's' : ''); state.fpsBusy = true; syncFpsRow();
      retry(2500);
    } catch {
      retry(4000);
    }
  }

  function renderSlides(el, w, signal) {
    getJson(w.slides, signal).then((d) => {
      if (!alive() || signal.aborted || !el.isConnected) return;
      const list = (d.images || []).map((e) => e.url);
      if (!list.length) return;
      state.slides.images = list;
      const a = stillEl(list[0], 'cwpe-slide cwpe-on');
      const b = stillEl(list[1] || '', 'cwpe-slide');
      el.append(a, b);
      const imgs = [a, b];
      for (const img of imgs) mediaEl(img);
      if (list.length === 1) return;
      state.slides.timer = every(() => {
        const s = state.slides;
        if (document.hidden) return;   // 隐藏页不换幻灯片，避免后台取图
        if (signal.aborted || !el.isConnected || !s.images.length || !state.playing) return;
        s.index = (s.index + 1) % s.images.length;
        const show = s.index % 2, hide = (s.index + 1) % 2;
        imgs[show].__cwpeImg.src = BASE + s.images[s.index];
        imgs[hide].__cwpeImg.src = BASE + s.images[(s.index + 1) % s.images.length];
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
  let panel = null, grid = null, dot = null, toTop = null;

  const ICON = {
    prev: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="3.2" width="1.8" height="9.6" rx=".4"/><path d="M12.6 3.6v8.8L6.3 8z"/></svg>',
    next: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="11.2" y="3.2" width="1.8" height="9.6" rx=".4"/><path d="M3.4 3.6v8.8L9.7 8z"/></svg>',
    play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5.2 3.1a.7.7 0 0 1 1.06-.6l6.2 4.3a.7.7 0 0 1 0 1.16l-6.2 4.34a.7.7 0 0 1-1.06-.6z"/></svg>',
    pause: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4.4" y="3.1" width="2.5" height="9.8" rx=".7"/><rect x="9.1" y="3.1" width="2.5" height="9.8" rx=".7"/></svg>',
    star: '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.7l1.86 3.9 4.14.6-3 3 .71 4.24L8 11.44l-3.71 1.99L5 9.19l-3-3 4.14-.6z"/></svg>',
    del: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 4.4h10.8"/><path d="M6.4 4.4V3.1h3.2v1.3"/><path d="M4.1 4.4l.7 8.4h6.4l.7-8.4"/><path d="M6.8 7v3.6M9.2 7v3.6"/></svg>',
    entry: '<svg class="Icon-X4VkKC" data-no-autosize="true" aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><rect x="1.9" y="3.1" width="12.2" height="9.8" rx="1.7"/><circle cx="5.7" cy="6.5" r="1.1"/><path d="M2.6 11.7l3-3 2.5 2.5 2.3-2.3 3 3"/></svg>',
    dl: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.6v7.2"/><path d="M4.8 7.1L8 10.3l3.2-3.2"/><path d="M3 13.2h10"/></svg>',
  };
  const wallPane = () => panel && panel.querySelector('.cwpe-pane[data-pane="wall"]');

  function panelHtml() {
    return `
      <div class="cwpe-head"><span class="cwpe-dot" id="cwpe-dot"></span><span id="cwpe-name">${T('壁纸引擎', 'Wallpaper Engine')}</span><span class="sp"></span>
        <span class="cwpe-ver" id="cwpe-ver" aria-label="${T('当前版本', 'Current version')}"></span>
        <button class="cwpe-check" data-act="update" aria-live="polite">${T('检查更新', 'Check for updates')}</button>
        <button class="cwpe-check" data-act="feedback" aria-label="${T('提供建议', 'Send feedback')}" title="${T('提供建议', 'Send feedback')}">${T('提建议', 'Feedback')}</button>
        <button class="cwpe-tbtn cwpe-dl" data-act="install-update" aria-label="${T('安装更新', 'Install update')}" title="${T('安装更新', 'Install update')}" hidden>${ICON.dl}</button>
        <button class="cwpe-tbtn" data-act="close" aria-label="${T('关闭壁纸面板', 'Close wallpaper panel')}" title="${T('关闭', 'Close')}">✕</button></div>
      <div class="cwpe-tabs" role="group" aria-label="${T('壁纸设置', 'Wallpaper settings')}">
        <button class="cwpe-tab" data-tab="wall">${T('壁纸', 'Wallpaper')}</button>
        <button class="cwpe-tab" data-tab="look">${T('外观', 'Appearance')}</button>
        <button class="cwpe-tab" data-tab="glass">${T('玻璃', 'Glass')}</button>
        <button class="cwpe-tab" data-tab="radius">${T('圆角', 'Corners')}</button>
      </div>
      <div class="cwpe-unote" id="cwpe-unote" hidden>
        <div class="cwpe-unote-head">
          <span class="cwpe-unote-title">${T('新版本 ', "What's new in ")}<span id="cwpe-unote-ver"></span>${T(' 更新内容', '')}</span>
          <button class="cwpe-tbtn cwpe-unote-btn" id="cwpe-unote-install" data-act="install-update" title="${T('安装更新', 'Install update')}" hidden>${T('安装更新', 'Install update')}</button>
        </div>
        <div class="cwpe-unote-body" id="cwpe-unote-body"></div>
      </div>
      <div class="cwpe-pane" data-pane="wall">
        <div class="cwpe-hint" role="note">
          <span class="cwpe-hint-txt">${T('壁纸偏暗时请选深色背景，偏亮时选浅色背景，读字更清楚。', 'Choose a dark background for darker wallpapers and a light background for brighter ones, so text stays easy to read.')}</span>
          <span class="cwpe-hint-btns">
            <button class="cwpe-tbtn" data-act="theme" data-theme="dark" aria-pressed="false">${T('深色背景', 'Dark background')}</button>
            <button class="cwpe-tbtn" data-act="theme" data-theme="light" aria-pressed="false">${T('浅色背景', 'Light background')}</button>
          </span>
        </div>
        <div class="cwpe-nowrow">
        <div class="cwpe-hero" id="cwpe-hero" data-empty="1"></div>
        <div class="cwpe-toolbar">
          <div class="cwpe-transport">
            <button class="cwpe-icon" data-act="prev" title="${T('上一个', 'Previous')}">${ICON.prev}</button>
            <button class="cwpe-icon cwpe-icon-main" data-act="play" id="cwpe-play" title="${T('播放 / 暂停', 'Play / pause')}">${ICON.pause}</button>
            <button class="cwpe-icon" data-act="next" title="${T('下一个', 'Next')}">${ICON.next}</button>
          </div>
          <div class="cwpe-actions">
            <button class="cwpe-tbtn" data-act="refresh">${T('刷新', 'Refresh')}</button>
            <button class="cwpe-tbtn" data-act="connlib">${T('连接库', 'Connect library')}</button>
            <button class="cwpe-tbtn" data-act="crop" title="${T('选择壁纸显示范围（图片 / 视频）', 'Choose the visible area (images / videos)')}">${T('裁剪', 'Crop')}</button>
          </div>
        </div>
        </div>
        <details class="cwpe-adjust"><summary>${T('播放与画面', 'Playback &amp; display')}</summary>
          <div class="cwpe-wallbox" id="cwpe-wallbox"></div>
        </details>
        <div class="cwpe-lib-head" id="cwpe-lib-sect">
          <div class="cwpe-lh1"><span class="cwpe-sec">${T('壁纸库', 'Library')}</span>
            <div class="cwpe-lhtabs">
              <button class="cwpe-libt" data-lib="all">${T('全部', 'All')}<i class="cwpe-libn" id="cwpe-alln">0</i></button>
              <button class="cwpe-libt" data-lib="fav" title="${T('收藏和我的壁纸', 'Favorites and uploads')}">${T('收藏/我的', 'Favorites / Mine')}<i class="cwpe-libn" id="cwpe-favn">0</i></button>
              <button class="cwpe-libt" data-lib="online" title="${T('Wallhaven 壁纸', 'Wallhaven wallpapers')}">Wallhaven</button>
              <button class="cwpe-libt" data-lib="workshop" title="${T('Steam 创意工坊', 'Steam Workshop')}">${T('创意工坊', 'Workshop')}</button>
            </div>
          </div>
          <div class="cwpe-lh2">
            <label class="cwpe-search"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="5.2" cy="5.2" r="3.6"/><path d="M8 8l2.6 2.6"/></svg><input id="cwpe-q" type="search" placeholder="${T('搜索壁纸', 'Search wallpapers')}" autocomplete="off" spellcheck="false"></label>
            <button class="cwpe-filtertxt" data-act="filter" id="cwpe-filterbtn" title="${T('筛选', 'Filter')}" aria-haspopup="menu" aria-expanded="false">${T('筛选', 'Filter')}<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.4 3.8L5 6.4l2.6-2.6"/></svg></button>
          </div>
        </div>
        <div class="cwpe-grid" id="cwpe-grid"></div>
        <div class="cwpe-ws" id="cwpe-ws" hidden>
          <div class="cwpe-ws-acct" id="cwpe-ws-acct" aria-live="polite"></div>
          <label class="cwpe-search"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="5.2" cy="5.2" r="3.6"/><path d="M8 8l2.6 2.6"/></svg><input id="cwpe-ws-q" type="search" placeholder="${T('搜索创意工坊壁纸…', 'Search Workshop wallpapers…')}" autocomplete="off" spellcheck="false" aria-label="${T('搜索创意工坊壁纸', 'Search Workshop wallpapers')}"></label>
          <div class="cwpe-ws-filters">
            <select class="cwpe-ws-select" id="cwpe-ws-sort" title="${T('排序方式', 'Sort by')}" aria-label="${T('排序方式', 'Sort by')}">
              <option value="trend">${T('趋势', 'Trending')}</option>
              <option value="mostrecent">${T('最新发布', 'Newest')}</option>
              <option value="lastupdated">${T('最近更新', 'Recently updated')}</option>
              <option value="totaluniquesubscribers">${T('最多订阅', 'Most subscribed')}</option>
              <option value="totalfavorited">${T('最多收藏', 'Most favorited')}</option>
              <option value="timecreated">${T('创建时间', 'Date created')}</option>
            </select>
            <select class="cwpe-ws-select" id="cwpe-ws-days" title="${T('时间范围（仅趋势排序生效）', 'Time range (trending only)')}" aria-label="${T('时间范围', 'Time range')}">
              <option value="0">${T('全部时间', 'All time')}</option>
              <option value="1">${T('今天', 'Today')}</option>
              <option value="7">${T('一周', 'Week')}</option>
              <option value="30">${T('一月', 'Month')}</option>
              <option value="90">${T('三月', '3 months')}</option>
              <option value="180">${T('半年', '6 months')}</option>
              <option value="365">${T('一年', 'Year')}</option>
            </select>
            <select class="cwpe-ws-select" id="cwpe-ws-type" title="${T('类型', 'Type')}" aria-label="${T('类型', 'Type')}">
              <option value="">${T('全部类型', 'All types')}</option>
              <option value="scene">${T('场景', 'Scene')}</option>
              <option value="video">${T('视频', 'Video')}</option>
              <option value="web">${T('网页', 'Web')}</option>
              <option value="gif">GIF</option>
            </select>
          </div>
          <div class="cwpe-ws-tags" id="cwpe-ws-tags" role="group" aria-label="${T('标签筛选', 'Filter by tag')}"></div>
          <div class="cwpe-ws-notice" id="cwpe-ws-notice" hidden></div>
          <div class="cwpe-ws-meta" id="cwpe-ws-meta"></div>
          <div class="cwpe-grid cwpe-ws-grid" id="cwpe-ws-grid"></div>
          <div class="cwpe-ws-dl" id="cwpe-ws-dl" hidden></div>
          <div class="cwpe-ws-dialog" id="cwpe-ws-login" role="dialog" aria-modal="false" aria-label="${T('Steam 登录', 'Steam sign-in')}" hidden>
            <div class="cwpe-ws-dialog-card">
              <div class="cwpe-ws-dlgtop">
                <div class="cwpe-ws-dlgtabs" role="tablist">
                  <button class="cwpe-ws-dlgtab" type="button" role="tab" data-ws="login-tab-qr">${T('扫码登录', 'QR code')}</button>
                  <button class="cwpe-ws-dlgtab" type="button" role="tab" data-ws="login-tab-pw">${T('账号密码', 'Username &amp; password')}</button>
                </div>
                <button class="cwpe-ws-close" type="button" data-ws="login-cancel" title="${T('关闭', 'Close')}" aria-label="${T('关闭登录窗口', 'Close sign-in dialog')}">✕</button>
              </div>
              <div class="cwpe-ws-qrw" id="cwpe-ws-qrw">
                <div class="cwpe-ws-dlgtip">${T('用手机 Steam 应用扫描二维码确认登录（二维码仅用于登录，不会保存密码）。', 'Scan the QR code with the Steam mobile app to sign in (the code is only used for sign-in; no password is saved).')}</div>
                <canvas class="cwpe-ws-qr" id="cwpe-ws-qr" width="0" height="0" hidden></canvas>
                <div class="cwpe-ws-qrstatus" id="cwpe-ws-qrstatus"></div>
                <div class="cwpe-ws-dlgbtns">
                  <button class="cwpe-tbtn" type="button" data-ws="qr-refresh">${T('刷新二维码', 'Refresh QR code')}</button>
                  <button class="cwpe-tbtn" type="button" data-ws="login-cancel">${T('取消', 'Cancel')}</button>
                </div>
              </div>
              <div class="cwpe-ws-pww" id="cwpe-ws-pww" hidden>
                <div class="cwpe-ws-dlgtip">${T('输入 Steam 账号密码，凭据只保存在本机（用于下载创意工坊物品）。', 'Enter your Steam username and password. Credentials are stored only on this computer (used to download Workshop items).')}</div>
                <input class="cwpe-ws-input" id="cwpe-ws-user" type="text" placeholder="${T('Steam 用户名或邮箱', 'Steam username or email')}" autocomplete="username" spellcheck="false">
                <input class="cwpe-ws-input" id="cwpe-ws-pass" type="password" placeholder="${T('Steam 密码', 'Steam password')}" autocomplete="current-password">
                <div class="cwpe-ws-error" id="cwpe-ws-loginerr" hidden></div>
                <div class="cwpe-ws-dlgbtns">
                  <button class="cwpe-tbtn cwpe-ws-primary" type="button" data-ws="login-submit">${T('登录', 'Sign in')}</button>
                  <button class="cwpe-tbtn" type="button" data-ws="login-cancel">${T('取消', 'Cancel')}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="cwpe-fpop" id="cwpe-fpop" role="group" aria-label="${T('筛选壁纸', 'Filter wallpapers')}" hidden></div>
      </div>
      <div class="cwpe-pane" data-pane="look" hidden>
        <div class="cwpe-lookbox" id="cwpe-lookbox"></div>
      </div>
      <div class="cwpe-pane" data-pane="glass" hidden>
        <div class="cwpe-glassbox" id="cwpe-glassbox"></div>
      </div>
      <div class="cwpe-pane" data-pane="radius" hidden>
        <div class="cwpe-radiusbox" id="cwpe-radiusbox"></div>
      </div>
      <div class="cwpe-warn" id="cwpe-warn" hidden></div>`;
  }

  function buildUi() {
    if (panel?.isConnected) return;
    // 重建前先清掉上一套同名节点：重建路径（原生切换、守卫补建）会把引用置空再重建，
    // 不清就会留下两套面板，一个开一个关，看起来像点了自己跳回去。
    closeCropEditor();
    for (const n of $$('.cwpe-panel, .cwpe-fab, #cwpe-tip, #cwpe-fpop')) n.remove();
    panel = mk('div', 'cwpe-panel');
    panel.id = 'cwpe-panel';
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-labelledby', 'cwpe-name');
    panel.hidden = !state.panelOpen;
    panel.innerHTML = panelHtml();
    document.body.appendChild(panel);
    syncAccent();
    if (updateReadyVersion) setUpdateReady(true, updateReadyVersion);
    paintUpdateNote();
    dot = panel.querySelector('#cwpe-dot');
    grid = panel.querySelector('#cwpe-grid');
    buildWallBox(); buildAppearance(); buildGlassPane(); buildRadiusPane();
    wsHydrateControls();
    showPane(state.pane || 'wall');
    const pop = document.getElementById('cwpe-fpop');
    document.body.appendChild(pop);
    pop.addEventListener('click', onPanelClick);
    const filter = panel.querySelector('#cwpe-filterbtn');
    filter.removeAttribute('aria-haspopup');
    filter.setAttribute('aria-controls', pop.id);
    panel.querySelector('.cwpe-adjust').addEventListener('toggle', e => {
      if (e.target.open) syncSegs(e.target);
    });
    function escapePanel(e) {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      if (ws.loginOpen) { wsCloseLogin(true); return; }
      if (!pop.hidden) { toggleFilter(false); filter.focus(); }
      else { closePanel(); nativeEntry?.focus(); }
    }
    panel.addEventListener('keydown', escapePanel);
    pop.addEventListener('keydown', escapePanel);
    panel.addEventListener('click', onPanelClick);
    panel.addEventListener('change', onPanelChange);
    panel.addEventListener('keydown', onWorkshopKeydown);
    panel.addEventListener('input', (e) => {
      const t = e.target;
      if (!t) return;
      if (t.type === 'range') paintRange(t);
      if (t.id === 'cwpe-ws-q') {
        ws.q = String(t.value || '');
        ws.needSearch = true;
        if (ws.searchTimer) clearTimeout(ws.searchTimer);
        ws.searchTimer = setTimeout(() => { ws.searchTimer = 0; wsSearchNow(); }, 300);
      }
      if (t.id === 'cwpe-q') {
        state.query = String(t.value || '').trim();
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          searchTimer = 0;
          try { saveCfg({ cwpeFilterQuery: state.query }, true); } catch { /* ignore */ }
          if (state.libFilter === 'online') searchOnline(1);
          else refreshGrid();
        }, 140);
      }
    });
    const q = panel.querySelector('#cwpe-q');
    q.setAttribute('aria-label', T('搜索壁纸', "Search wallpapers"));
    if (q) q.value = cfg().cwpeFilterQuery || '';
    toTop = mk('button', 'cwpe-totop');
    toTop.type = 'button'; toTop.setAttribute('aria-label', T('回到顶部', "Back to top")); toTop.title = T('回到顶部', "Back to top");
    toTop.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.6"/><path d="M3.9 7.4L8 3.3l4.1 4.1"/></svg>';
    panel.appendChild(toTop);
    toTop.addEventListener('click', () => scrollPanelToTop());
    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.id = 'cwpe-file';
    fileInput.accept = 'video/mp4,image/jpeg,image/png';
    fileInput.style.display = 'none';
    panel.appendChild(fileInput);
    fileInput.addEventListener('change', onUpload);
    panelEvents?.abort();
    panelEvents = new AbortController();
    document.addEventListener('pointerdown', (e) => {
      if (!panel || panel.hidden) return;
      // 只认真实指针事件：应用/其它插件会派发合成的 pointerdown（例如 codex-plus-modal-body），
      // 之前这类合成事件被当成「点了外面」，面板开 1.5 秒就自己关掉。
      if (!e.isTrusted) return;
      const t = e.target;
      if (!pop.hidden && !pop.contains(t) && !filter.contains(t)) toggleFilter(false);
      if (!t || panel.contains(t) || (nativeEntry && nativeEntry.contains(t))) return;
      if (t.closest && t.closest('#cwpe-tip, #cwpe-fpop, #cwpe-update-dl, #cwpe-crop, #cwpe-feedback')) return;
      closePanel();
    }, {capture:true, signal:panelEvents.signal});
    const scroller = wallPane();
    if (scroller) scroller.addEventListener('scroll', () => {
      syncToTop();
      if (!pop.hidden) toggleFilter(false);
    });
    syncLibTabs();
  }

  let panelEvents;
  function showPane(name) {
    if (!panel) return;
    if (name && !panel.querySelector('[data-pane="' + name + '"]')) name = 'look';
    state.pane = name;
    toggleFilter(false);
    for (const b of panel.querySelectorAll('[data-tab]')) {
      b.dataset.on = b.dataset.tab === name ? '1' : '0';
      b.setAttribute('aria-pressed', String(b.dataset.tab === name));
    }
    for (const p of panel.querySelectorAll('[data-pane]')) p.hidden = p.getAttribute('data-pane') !== name;
    syncPane(name);
    if (toTop) toTop.dataset.on = name === 'wall' && wallPane().scrollTop > 320 ? '1' : '0';
  }
  function syncPane(name) {
    if (name === 'wall') {
      syncWallBox(); wsSyncVisible();
      if (state.libFilter === 'workshop') wsOnShow(); else wsOnHide();
      if (gridDirty) refreshGrid(); updateHero(); syncOfficialThemeUI();
    }
    else if (name === 'look') { wsOnHide(); wsSyncVisible(); syncBox('look'); syncBadges(); syncModeSeg(); }
    else { wsOnHide(); wsSyncVisible(); syncBox(name); }
  }
  function syncAllPanes() { syncWallBox(); syncBox('look'); syncBox('glass'); syncBox('radius'); syncBadges(); syncModeSeg(); syncSegs(); syncOfficialThemeUI(); }
  function togglePanel() {
    if (!panel) return;
    if (!panel.hidden) { closePanel(); return; }
    panel.hidden = false; state.panelOpen = true;
    showPane(state.pane || 'wall');
    panel.querySelector('[data-tab][data-on="1"]').focus({preventScroll:true});
    syncEntryState();
  }

  // 入口按钮：常驻 #root 的 fixed 叠加层（React 会清 nav/body 里的外来节点）。
  // 顶栏挂载前保持隐藏；缺少胶囊的页面保留右侧入口。
  let nativeEntry = null;
  let entryHidden = false;
  let entryAnchor = null;
  const entryBornAt = Date.now();
  const ENTRY_FALLBACK_MS = 6000;
  let sideObs = null, sideObsEl = null;
  let sideFrame = 0;
  function trackSlide() {
    sideFrame = 0;
    followSide();
    if (sideObsEl?.isConnected && sideObsEl.getAnimations().some(a => a.playState === 'running' &&
      ['transform', 'translate'].includes(a.transitionProperty))) {
      sideFrame = requestAnimationFrame(trackSlide);
    }
  }
  function startSlide(e) {
    if (e.target === sideObsEl && !sideFrame && ['transform', 'translate'].includes(e.propertyName)) {
      sideFrame = requestAnimationFrame(trackSlide);
    }
  }
  function observeSide() {
    const el = sidebarShell();
    if (el === sideObsEl) return;
    sideObsEl?.removeEventListener('transitionrun', startSlide);
    sideObsEl = el;
    chromeDirty = true;
    sideObs ??= new ResizeObserver(followSide);
    sideObs.disconnect();
    if (el) {
      sideObs.observe(el, { box: 'border-box' });
      el.addEventListener('transitionrun', startSlide, { signal: life });
    }
    syncChrome();
  }
  function syncEntryState() {
    if (!nativeEntry || !nativeEntry.isConnected) return;
    nativeEntry.dataset.selected = state.panelOpen ? '1' : '0';
    nativeEntry.setAttribute('aria-expanded', String(state.panelOpen));
    nativeEntry.setAttribute('aria-controls', 'cwpe-panel');
  }
  // 悬停提示。原生按钮由 Radix Tooltip 在 280ms 后从底部居中弹出，尺寸 30px 高、2px 间距。
  // 这里用同样式的自绘气泡，只在指针停留/键盘聚焦时出现。
  let tipTimer = 0;
  function tipEl() {
    let t = document.getElementById('cwpe-tip');
    if (t) return t;
    t = document.createElement('div');
    t.id = 'cwpe-tip';
    t.setAttribute('role', 'tooltip');
    t.textContent = T('壁纸', "Wallpaper");
    document.body.appendChild(t);
    return t;
  }
  function showTip(btn) {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (!btn.isConnected) return;
      const r = btn.getBoundingClientRect();
      if (!r.width) return;
      const t = tipEl();
      t.textContent = btn.dataset.tip || btn.getAttribute('aria-label') || T('壁纸', "Wallpaper");
      t.style.visibility = 'hidden';
      t.dataset.on = '1';
      const tw = t.offsetWidth, th = t.offsetHeight;
      let left = Math.round(r.left + r.width / 2 - tw / 2);
      let top = Math.round(r.bottom + 2);
      left = Math.max(8, Math.min(left, innerWidth - tw - 8));
      if (top + th > innerHeight - 8) top = Math.round(r.top - th - 2);
      t.style.left = '';
      t.style.top = '';
      t.style.setProperty('--cwpe-tip-x', left + 'px');
      t.style.setProperty('--cwpe-tip-y', top + 'px');
      t.style.visibility = '';
    }, 280);
  }
  function hideTip() {
    clearTimeout(tipTimer);
    const t = document.getElementById('cwpe-tip');
    if (t) delete t.dataset.on;
  }
  function bindEntryTip(b) {
    // 用属性绑定，后注入的那一代直接覆盖，避免旧一代的闭包抢走点击/悬停
    b.dataset.gen = String(GEN);
    b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (updateReadyVersion) { installReadyUpdate(); return; }
      const f = window.__CWPE_TOGGLE__; if (typeof f === 'function') f();
    };
    b.onpointerenter = () => showTip(b);
    b.onpointerleave = hideTip;
    b.onpointerdown = hideTip;
    b.onfocus = () => showTip(b);
    b.onblur = hideTip;
  }
  // 调试钩子：确认当前代数与面板状态（线上排查用，无副作用）
  window.__CWPE_DEBUG_PANEL__ = () => ({ gen: GEN, active: window.__CWPE_GEN__, hidden: panel ? panel.hidden : null, native: state.native, booted: !!window.__CWPE_BOOTED__ });
  window.__CWPE_TOGGLE__ = () => { togglePanel(); return panel && !panel.hidden; };
  /** 入口的落脚容器：#root 最稳 —— Codex 的清理逻辑会扫 body 的外来节点，但不碰 #root。 */
  function entryHome() {
    const root = document.getElementById('root');
    if (root && root.isConnected) return root;
    return document.body || document.documentElement;
  }
  /** 收起时没有常驻侧栏；正文导航和悬停预览都不是壁纸层的裁剪依据。 */
  function sidebarShell() {
    return document.querySelector('aside.app-shell-left-panel');
  }
  /** 顶栏右侧那颗胶囊（装着「显示标签页 / 摘要」的容器）。只认它，别扫整行按钮 ——
   *  消息悬停时浮出来的「复制消息」之类也在这条带里，扫到它入口就会飘到正文上。 */
  function headerAnchor() {
    const header = $('[data-app-shell-titlebar="true"]') || $('header.shell-header-controls');
    if (!header) return null;
    const cands = header.querySelectorAll('[class*="capsule"]');
    const boxes = [];
    for (const el of cands) {
      if (el.classList.contains('cwpe-entry') || el.querySelector('.cwpe-entry')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 18) continue;
      if (r.top < 0 || r.top > 130) continue;
      if (r.right < innerWidth - 260 || r.right > innerWidth + 1) continue;
      if (header && !el.querySelector('button,[role="button"]') && !el.matches('button,[role="button"]')) continue;
      boxes.push(r);
    }
    // 仅合并紧挨右端的同排胶囊，不把另一行的状态栏算进来。
    boxes.sort((a, b) => b.right - a.right);
    let anchor = boxes[0];
    for (const r of boxes.slice(1)) {
      if (r.right >= anchor.left - 12 && r.left < anchor.left &&
          Math.abs(r.top + r.bottom - anchor.top - anchor.bottom) < 10) anchor = r;
    }
    return anchor;
  }
  /** 顶栏那条带上、胶囊左边真正压住落点的小元素（状态胶囊、计时），入口往左让开。
   *  整条工具栏这种超宽容器不算 —— 它会把落点一路推到屏幕外。 */
  function headerClearLeft(top, size, limit) {
    let left = limit;
    const header = $('[data-app-shell-titlebar="true"]') || $('header.shell-header-controls');
    if (!header) return left;
    const obstacles = [];
    for (const el of header.querySelectorAll('button, [role="button"], a[href], input, [role="status"]')) {
      if (el.closest('.cwpe-entry')) continue;
      const q = el.getBoundingClientRect();
      if (q.width < 16 || q.height < 16 || q.height > 60) continue;
      if (q.top >= top + size || q.bottom <= top) continue;
      obstacles.push(q);
    }
    for (const q of obstacles.sort((a,b) => b.right - a.right)) {
      if (q.right <= left - 4 || q.left >= left + size) continue;
      left = Math.max(8, Math.round(q.left - 6 - size));
    }
    return left;
  }

  /** 入口落点始终相对右边缘。 */
  function entryPos() {
    const size = 36;
    const head = headerAnchor();
    if (head) {
      const ht = Math.round((head.top + head.bottom) / 2 - size / 2);
      const hl = Math.max(8, headerClearLeft(ht, size, Math.round(head.left - 8 - size)));
      entryAnchor = { right: innerWidth - hl, top: Math.max(4, Math.min(ht, innerHeight - size - 4)) };
    }
    // 路由切换时工具组短暂卸载，保留右侧间距，不跳去侧栏。
    if (entryAnchor) return { left: Math.max(4, innerWidth - entryAnchor.right), top: entryAnchor.top };
    if (Date.now() - entryBornAt < ENTRY_FALLBACK_MS) return null;
    const top = Math.max(40, Math.round(($('[data-app-shell-titlebar="true"]')?.getBoundingClientRect().bottom || 82) - 41));
    return {left: headerClearLeft(top, size, Math.max(4, innerWidth - size - 12)), top};
  }
  function placeEntry(b) {
    const p = entryPos();
    if (!p) {
      entryHidden = true;
      b.style.setProperty('visibility', 'hidden', 'important');
      return;
    }
    if (entryHidden) { entryHidden = false; b.style.removeProperty('visibility'); }
    if (b.dataset.px === String(p.left) && b.dataset.py === String(p.top)) {
      const m = b.getBoundingClientRect();
      const dx = Math.round(p.left - m.left), dy = Math.round(p.top - m.top);
      if (!dx && !dy) return;
      b.dataset.px = String(p.left + dx); b.dataset.py = String(p.top + dy);
      b.style.setProperty('left', (p.left + dx) + 'px', 'important');
      b.style.setProperty('top', (p.top + dy) + 'px', 'important');
      return;
    }
    b.dataset.px = String(p.left); b.dataset.py = String(p.top);
    b.style.setProperty('left', p.left + 'px', 'important');
    b.style.setProperty('top', p.top + 'px', 'important');
    const m = b.getBoundingClientRect();
    const dx = Math.round(p.left - m.left), dy = Math.round(p.top - m.top);
    if (dx || dy) {
      b.dataset.px = String(p.left + dx); b.dataset.py = String(p.top + dy);
      b.style.setProperty('left', (p.left + dx) + 'px', 'important');
      b.style.setProperty('top', (p.top + dy) + 'px', 'important');
    }
  }
  function ensureNativeEntry() {
    if (state.native || !document.body) return;
    observeSide();
    if (chromeMoving && nativeEntry?.isConnected) return;
    if (nativeEntry?.isConnected && nativeEntry.parentElement === entryHome() &&
        nativeEntry.classList.contains('cwpe-entry') && nativeEntry.firstElementChild) {
      placeEntry(nativeEntry);
      return;
    }
    let b = document.querySelector('.cwpe-entry');
    // 采纳现有节点，不按自己的 KEY 判「谁的不该留」：同一份源码可能活在另一个执行世界里，
    // 它也会盯着这颗按钮 —— 两边轮流删自己那份就成了 450ms 一闪。谁先建的谁留着，
    // 心跳定主只决定「谁负责刷新外观」，不决定这颗节点的生死。
    if (b) b.dataset.key = KEY;
    if (!b) {
      b = mk('button', 'cwpe-entry');
      b.type = 'button';
      b.setAttribute('aria-label', T('壁纸', "Wallpaper"));
      b.dataset.cwpeEntry = '1';
      b.dataset.key = KEY;
      b.innerHTML = ICON.entry;
      entryHome().appendChild(b);
    }
    // 老版本插在侧栏头部的那颗（克隆原生按钮），留着就是第二个入口
    for (const d of document.querySelectorAll('[data-cwpe-entry]:not(.cwpe-entry)')) d.remove();
    // 旧版的蓝色小角标已并入入口，清掉残留
    for (const d of document.querySelectorAll('#cwpe-update-dl')) d.remove();
    // 挂进 #root，不要留在 body 上：Codex 自己的清理逻辑会扫 body（以及 nav 里）的外来节点，
    // 每秒两次把它挪走/摘掉，我们再补回来，观感就是一闪一闪。#root 里它不碰。
    const home = entryHome();
    if (home && b.parentElement !== home) home.appendChild(b);
    b.classList.add('cwpe-entry--rail');
    placeEntry(b);
    nativeEntry = b;
    bindEntryTip(b);
    paintEntryUpdate();
    syncEntryState();
  }
  let checking, updateLabelTimer, updateBusy = false;
  let updateReadyVersion = '';
  let updateNotesVersion = '';
  let updateNotesText = '';
  let updateWatchSeq = 0;

  function paintUpdateNote() {
    const box = panel && panel.querySelector('#cwpe-unote');
    if (!box) return;
    const has = !!updateNotesVersion && !!updateNotesText;
    box.hidden = !has;
    if (has) {
      const ver = box.querySelector('#cwpe-unote-ver');
      if (ver && ver.textContent !== 'v' + updateNotesVersion) ver.textContent = 'v' + updateNotesVersion;
      const body = box.querySelector('#cwpe-unote-body');
      if (body && body.textContent !== updateNotesText) body.textContent = updateNotesText;
    }
    const inst = box.querySelector('#cwpe-unote-install');
    if (inst) inst.hidden = !updateReadyVersion;
  }

  function setUpdateNotes(version, notes) {
    const t = typeof notes === 'string' ? notes.trim() : '';
    const v = t ? String(version || '') : '';
    if (updateNotesVersion === v && updateNotesText === t) return;
    updateNotesVersion = v;
    updateNotesText = t;
    paintUpdateNote();
  }

  function paintEntryUpdate() {
    const b = nativeEntry || document.querySelector('.cwpe-entry');
    if (!b) return;
    const ready = !!updateReadyVersion;
    if (b.firstElementChild && b.classList.contains('cwpe-entry--update') === ready &&
        (b.dataset.version || '') === updateReadyVersion && b.dataset.tip !== T('正在安装更新…', "Installing update…")) return;
    if (ready) {
      b.classList.add('cwpe-entry--update');
      b.dataset.version = updateReadyVersion;
      b.dataset.tip = T(`壁纸引擎 ${updateReadyVersion ? 'v' + updateReadyVersion + ' ' : ''}已下载，点击安装`, `Wallpaper Engine ${updateReadyVersion ? 'v' + updateReadyVersion + ' ' : ''}downloaded — click to install`);
      b.innerHTML = ICON.dl;
      b.setAttribute('aria-label', T('安装更新', "Install update"));
    } else {
      b.classList.remove('cwpe-entry--update');
      delete b.dataset.version;
      delete b.dataset.tip;
      b.innerHTML = ICON.entry;
      b.setAttribute('aria-label', T('壁纸', "Wallpaper"));
    }
  }

  function setUpdateReady(ready, version) {
    const v = String(version || '');
    updateReadyVersion = ready ? v : '';
    const head = panel && panel.querySelector('.cwpe-dl');
    if (head) {
      head.hidden = !ready;
      head.title = ready && v ? T(`安装壁纸引擎 v${v}`, `Install Wallpaper Engine v${v}`) : T('安装更新', "Install update");
    }
    paintEntryUpdate();
    paintUpdateNote();
  }

  function scheduleUpdateLabelReset() {
    clearTimeout(updateLabelTimer);
    updateLabelTimer = setTimeout(() => {
      const b = panel && panel.querySelector('.cwpe-check');
      if (b && b.isConnected && !updateBusy) {
        b.disabled = false;
        b.textContent = T('检查更新', "Check for updates");
      }
    }, 5000);
  }

  async function fetchUpdateStatus() {
    try {
      const res = await fetch(API('/cwpe/update/status'), { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  }

  function setVersionLabel(current) {
    const el = panel && panel.querySelector('#cwpe-ver');
    if (!el) return;
    const v = String(current || '').replace(/^v/i, '').trim();
    if (v && el.textContent !== 'v' + v) el.textContent = 'v' + v;
  }

  // ── 更新完成提示：新版本首次启动时弹出本次更新内容（每个版本只弹一次） ──
  const RELEASE_SEEN_KEY = 'cwpe-release-seen';
  let releasePopupShown = false;
  function showReleaseNotesPopup(version, notes) {
    if (releasePopupShown || document.getElementById('cwpe-relpop')) return;
    const v = String(version || '').trim();
    const t = String(notes || '').trim();
    if (!v || !t) return;
    releasePopupShown = true;
    const wrap = mk('div'); wrap.id = 'cwpe-relpop';
    const mask = mk('div', 'cwpe-rel-mask');
    const card = mk('div', 'cwpe-rel'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', T('更新内容', "What's new"));
    const title = mk('div', 'cwpe-rel-title', T('已更新到 v', "Updated to v") + v);
    const body = mk('div', 'cwpe-rel-body', t);
    const actions = mk('div', 'cwpe-rel-actions');
    const ok = mk('button', 'cwpe-rel-btn', T('知道了', "Got it")); ok.type = 'button';
    actions.appendChild(ok); card.append(title, body, actions); wrap.append(mask, card);
    document.body.appendChild(wrap);
    const close = () => {
      wrap.remove(); document.removeEventListener('keydown', onKey, true); releasePopupShown = false;
      try { localStorage.setItem(RELEASE_SEEN_KEY, v); } catch { /* ignore */ }
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    ok.addEventListener('click', close);
    mask.addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    try { ok.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  function maybeShowReleaseNotes(version, notes) {
    const v = String(version || '').trim();
    const t = String(notes || '').trim();
    if (!v || !t) return;
    let seen = '';
    try { seen = localStorage.getItem(RELEASE_SEEN_KEY) || ''; } catch { /* ignore */ }
    if (seen === v) return;
    showReleaseNotesPopup(v, t);
  }

  async function syncUpdateStatus() {
    if (updateBusy) return null;
    const st = await fetchUpdateStatus();
    if (!alive() || updateBusy) return null;
    if (st && st.current) setVersionLabel(st.current);
    if (st && st.state === 'ready') setUpdateReady(true, st.version);
    else setUpdateReady(false);
    if (st) {
      if (st.notes && st.version) setUpdateNotes(st.version, st.notes);
      else if ((st.version && st.version === updateNotesVersion) || (st.current && st.current === updateNotesVersion)) setUpdateNotes('', '');
      if (st.current && st.releaseNotes) maybeShowReleaseNotes(st.current, st.releaseNotes);
    }
    return st;
  }

  async function autoPrepareOnOpen() {
    if (!alive() || updateBusy) return;
    const st = await syncUpdateStatus();
    if (!st || st.state === 'idle' || st.state === 'error') {
      try {
        const res = await fetch(API('/cwpe/update/prepare'), { method: 'POST', signal: AbortSignal.timeout(20000) });
        const out = await res.json().catch(() => null);
        if (out && out.notes && out.version) setUpdateNotes(out.version, out.notes);
      } catch { /* 静默下载，失败不打扰 */ }
    }
  }

  async function installReadyUpdate() {
    if (updateBusy) return;
    const target = updateReadyVersion;
    updateBusy = true;
    updateWatchSeq++;
    clearTimeout(updateLabelTimer);
    if (nativeEntry) nativeEntry.dataset.tip = T('正在安装更新…', "Installing update…");
    const btn = panel && panel.querySelector('.cwpe-check');
    if (btn) { btn.disabled = true; btn.textContent = T('正在安装…', "Installing…"); }
    try {
      const res = await fetch(API('/cwpe/update/install'), { method: 'POST', signal: AbortSignal.timeout(20000) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || out.error || ('HTTP ' + res.status));
      watchInstall(String(out.version || target || ''));
    } catch (err) {
      updateBusy = false;
      const msg = T('安装失败：', "Installation failed: ") + ((err && err.message) || err);
      if (btn) { btn.disabled = false; btn.textContent = T('安装失败', "Install failed"); btn.title = msg; scheduleUpdateLabelReset(); }
      try { await syncUpdateStatus(); } catch { /* ignore */ }
    }
  }

  function watchInstall(version) {
    const seq = ++updateWatchSeq;
    const began = Date.now();
    const tick = async () => {
      if (seq !== updateWatchSeq || !alive()) return;
      const st = await fetchUpdateStatus();
      if (seq !== updateWatchSeq || !alive()) return;
      const btn = panel && panel.querySelector('.cwpe-check');
      if (st && st.state === 'error') {
        updateBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = T('更新失败', "Update failed"); btn.title = st.message || ''; scheduleUpdateLabelReset(); }
        try { await syncUpdateStatus(); } catch { /* ignore */ }
        return;
      }
      if (st && version && st.current === version) {
        // 更新装好了就地交班：注入器会把这一页的客户端换新，绝不整页刷新 ——
        // Codex 渲染器重载后要重新等宿主启动握手，迟迟不回时主界面就卡在启动图形上。
        updateBusy = false;
        updateWatchSeq++;
        if (btn) { btn.disabled = false; btn.textContent = T(`已更新到 v${version}`, `Updated to v${version}`); btn.title = T('新版本已安装，壁纸引擎已就地换新', "New version installed — Wallpaper Engine was swapped in place"); }
        try { await syncUpdateStatus(); } catch { /* ignore */ }
        return;
      }
      if (Date.now() - began > 15 * 60 * 1000) {
        updateBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = T('更新超时，请重试', "Update timed out. Try again"); scheduleUpdateLabelReset(); }
        try { await syncUpdateStatus(); } catch { /* ignore */ }
        return;
      }
      if (st && (st.state === 'installing' || st.state === 'restarting' || st.state === 'ready')) {
        if (btn) btn.textContent = T(`正在安装 v${version}…`, `Installing v${version}…`);
      }
      setTimeout(tick, 1000);
    };
    tick();
  }

  function watchPrepare(version) {
    const seq = ++updateWatchSeq;
    const tick = async () => {
      if (seq !== updateWatchSeq || !alive()) return;
      const st = await fetchUpdateStatus();
      if (seq !== updateWatchSeq || !alive()) return;
      const btn = panel && panel.querySelector('.cwpe-check');
      if (!btn || !btn.isConnected) return;
      if (st && st.notes && st.version) setUpdateNotes(st.version, st.notes);
      if (st && st.state === 'ready' && String(st.version) === String(version)) {
        setUpdateReady(true, version);
        btn.textContent = T('有新版本', "Update available");
        updateWatchSeq++;
        scheduleUpdateLabelReset();
        return;
      }
      if (st && st.state === 'error') {
        setUpdateReady(false);
        btn.disabled = false;
        btn.textContent = T('下载失败', "Download failed");
        btn.title = st.message || '';
        updateWatchSeq++;
        scheduleUpdateLabelReset();
        return;
      }
      if (st && st.state === 'downloading') {
        btn.textContent = T(`下载中 ${Math.round(Number(st.percent) || 0)}%`, `Downloading ${Math.round(Number(st.percent) || 0)}%`);
        setTimeout(tick, 800);
        return;
      }
      setTimeout(tick, 1200);
    };
    tick();
  }

  async function checkForUpdates(manual = false) {
    if (updateBusy) return;
    const btn = panel && panel.querySelector('.cwpe-check');
    if (!btn || !alive()) return;
    let startedWatch = false;
    if (manual) {
      clearTimeout(updateLabelTimer);
      updateWatchSeq++;
      btn.disabled = true;
      btn.textContent = T('正在检查…', "Checking…");
    }
    try {
      checking ??= fetch(API('/cwpe/update'), { cache: 'no-store', signal: AbortSignal.timeout(15000) })
        .then(res => {
          if (!res.ok) throw new Error('update');
          return res.json();
        }).finally(() => { checking = null; });
      const info = await checking;
      if (!alive() || !btn.isConnected) return;
      if (typeof info.available !== 'boolean') throw new Error('update');
      setVersionLabel(info.current);
      btn.title = T(`当前 v${info.current} · GitHub v${info.latest}`, `Current v${info.current} · GitHub v${info.latest}`);
      if (!info.available) {
        setUpdateNotes('', '');
        if (manual) btn.textContent = T(`无需更新 v${info.current}`, `Up to date: v${info.current}`);
        await syncUpdateStatus();
        return;
      }
      if (info.notes) setUpdateNotes(info.latest, info.notes);
      let st = await syncUpdateStatus();
      const same = st && String(st.version) === String(info.latest);
      if (st && st.state === 'ready' && same) {
        setUpdateReady(true, info.latest);
        if (manual) btn.textContent = T('有新版本', "Update available");
        return;
      }
      if (st && st.state === 'downloading' && same) {
        if (manual) {
          btn.textContent = T(`下载中 ${Math.round(Number(st.percent) || 0)}%`, `Downloading ${Math.round(Number(st.percent) || 0)}%`);
          startedWatch = true;
          watchPrepare(info.latest);
        }
        return;
      }
      // 没有任务、任务失败或任务版本已过期：让服务端在后台准备最新版。
      const res = await fetch(API('/cwpe/update/prepare'), { method: 'POST', signal: AbortSignal.timeout(20000) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.message || out.error || ('HTTP ' + res.status));
      st = out;
      if (st && st.notes && st.version) setUpdateNotes(st.version, st.notes);
      if (st && st.state === 'ready') {
        setUpdateReady(true, st.version || info.latest);
        if (manual) btn.textContent = T('有新版本', "Update available");
        return;
      }
      if (manual) {
        setUpdateReady(false);
        btn.textContent = T(`下载中 ${Math.round(Number(st && st.percent) || 0)}%`, `Downloading ${Math.round(Number(st && st.percent) || 0)}%`);
        startedWatch = true;
        watchPrepare(info.latest);
      }
    } catch {
      if (manual) btn.textContent = T('检查失败，重试', "Check failed. Retry");
    } finally {
      if (manual) {
        btn.disabled = false;
        if (!startedWatch) scheduleUpdateLabelReset();
      }
    }
  }
  function onPanelClick(e) {
    const wsEl = e.target.closest('[data-ws]');
    if (wsEl) { onWorkshopClick(wsEl, e); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { tab.focus({preventScroll:true}); showPane(tab.getAttribute('data-tab')); return; }
    const lib = e.target.closest('[data-lib]');
    if (lib) { setLibFilter(lib.dataset.lib); return; }
    const fk = e.target.closest('[data-fk]');
    if (fk) { pickFilter(fk.getAttribute('data-fk'), fk.getAttribute('data-fv')); return; }
    const del = e.target.closest('[data-del]');
    if (del) { e.preventDefault(); e.stopPropagation(); hideWallpaper(del.getAttribute('data-del')); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    if (act === 'close') { closePanel(); nativeEntry?.focus(); }
    else if (act === 'update') checkForUpdates(true);
    else if (act === 'feedback') openFeedbackDialog();
    else if (act === 'install-update') installReadyUpdate();
    else if (act === 'pick') selectWallpaper(btn.closest('[data-wid]').dataset.wid);
    else if (act === 'clear-filters') {
      state.filterType = state.filterRating = state.query = '';
      panel.querySelector('#cwpe-q').value = '';
      saveCfg({cwpeFilterType:'', cwpeFilterRating:'', cwpeFilterQuery:''});
      refreshGrid(); syncLibTabs();
    }
    else if (act === 'refresh') refreshAll();
    else if (act === 'theme') applyOfficialTheme(btn.getAttribute('data-theme'));
    else if (act === 'connlib') connectLibrary();
    else if (act === 'pickupdir') pickUploadDir();
    else if (act === 'resetupdir') resetUploadDir();
    else if (act === 'crop') openCropEditor();
    else if (act === 'rename') openRenameDialog(state.current);
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'play') {
      const next = !state.playing;
      if (next && cfg().cwpeWallpaperFps === 'pause') saveCfg({ cwpeWallpaperFps: 'max' });
      setPlaying(next);
    }
    else if (act === 'allon') { if (!e.isTrusted) return; applyMode('glass'); syncAllPanes(); }
    else if (act === 'native') { if (!e.isTrusted) return; applyMode('native'); }
    else if (act === 'filter') { e.stopPropagation(); toggleFilter(); }
    else if (act === 'fapply') toggleFilter(false);
    else if (act === 'upload') { const f = panel && panel.querySelector('#cwpe-file'); if (f) f.click(); }
    else if (act === 'online-prev') searchOnline(state.online.page - 1);
    else if (act === 'online-next') searchOnline(state.online.page + 1);
    else if (act === 'online-go') { const inp = panel && panel.querySelector('#cwpe-page-input'); if (inp) searchOnline(Number(inp.value)); }
    else if (act === 'online-get') onOnlineGet(btn);
  }
  function closePanel() {
    if (!panel) return;
    closeRenameDialog();
    closeFeedbackDialog();
    wsOnHide();
    panel.hidden = true; state.panelOpen = false;
    syncEntryState(); toggleFilter(false);
  }
  function syncPlayBtn() {
    const b = panel && panel.querySelector('#cwpe-play');
    if (b) { b.innerHTML = state.playing ? ICON.pause : ICON.play; b.title = state.playing ? T('暂停', "Pause") : T('播放', "Play"); }
  }
  const typeBadge = (t) => TYPE_LABEL[t] || t || '';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function syncToTop() {
    if (!toTop) return;
    const el = wallPane();
    toTop.dataset.on = el && el.scrollTop > 320 ? '1' : '0';
  }
  let cancelScrollToTop;
  function scrollPanelToTop() {
    cancelScrollToTop?.();
    const el = wallPane();
    if (!el) return;
    const start = el.scrollTop;
    if (start < 1) return;
    const dur = Math.max(260, Math.min(620, 240 + start * 0.28));
    const t0 = performance.now();
    let raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      cancelScrollToTop = null;
      el.removeEventListener('wheel', stop);
      el.removeEventListener('touchstart', stop);
    };
    cancelScrollToTop = stop;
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
  /** 只重画一颗星：收藏不改列表成员时不重建网格，位置也就不会跳回顶部。 */
  function paintStar(id) {
    if (!grid) return;
    const it = grid.querySelector('[data-wid="' + CSS.escape(String(id)) + '"]');
    const st = it && it.querySelector('.cwpe-star');
    if (!st) return;
    const on = isFav(id);
    st.classList.toggle('on', on);
    st.title = on ? T('取消收藏', "Unfavorite") : T('收藏', "Favorite");
    st.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  /** 网格所在的滚动容器：重排前后把「第一张可见的壁纸」按原位置接回去。 */
  function gridScroller(node) {
    let el = node || document.getElementById('cwpe-grid') || grid;
    while (el && el !== panel && el !== document.body) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') return el;
      el = el.parentElement;
    }
    return null;
  }
  /** 列表变短时补一块空白垫片，滚动范围不缩水，画面就不会被顶回上面。 */
  function paneSpacer(sc) {
    const host = sc || gridScroller();
    if (!host) return null;
    let sp = host.querySelector(':scope > .cwpe-pad');
    if (!sp) {
      sp = document.createElement('div');
      sp.className = 'cwpe-pad';
      sp.style.cssText = 'height: 0; flex: 0 0 auto; pointer-events: none;';
      host.appendChild(sp);
    }
    return sp;
  }
  function keepScroll(fn) {
    const g0 = document.getElementById('cwpe-grid') || grid;
    const sc0 = gridScroller(g0);
    if (!sc0 || !g0) { fn(); return; }
    const before = sc0.scrollTop;
    let anchor = null;
    for (const it of g0.querySelectorAll('[data-wid]')) {
      const r = it.getBoundingClientRect();
      if (r.bottom > 0) { anchor = { id: it.dataset.wid, top: r.top }; break; }
    }
    fn();
    const g1 = document.getElementById('cwpe-grid') || g0;
    const sc = gridScroller(g1) || sc0;
    let want = before;
    if (anchor) {
      const again = g1.querySelector('[data-wid="' + CSS.escape(anchor.id) + '"]');
      if (again) want = sc.scrollTop + (again.getBoundingClientRect().top - anchor.top);
    }
    restorePaneOffset(sc, want);
  }
  function restorePaneOffset(sc, want) {
    const sp = paneSpacer(sc);
    if (sp) {
      // 短列表的 scrollHeight 至少等于视口高度。临时撑开一屏，量出内容实际高度（含底部留白）。
      const viewport = sc.clientHeight;
      sp.style.height = viewport + 'px';
      const content = sc.scrollHeight - viewport;
      sp.style.height = want > 0 ? Math.max(0, Math.ceil(viewport + want - content)) + 'px' : '0px';
    }
    sc.scrollTop = Math.max(0, want);
  }
  function toggleFav(id) {
    const cur = favList();
    saveCfg({ cwpeFavs: cur.includes(id) ? cur.filter((x) => x !== id) : cur.concat(id) });
    // 合并页里取消收藏：同时属于自己的上传项仍要保留，只有不再属于合并页的格子才重排。
    const uploads = new Set(uploadedList());
    if (state.libFilter === 'fav' && !uploads.has(id)) keepScroll(() => refreshGrid());
    else paintStar(id);
    syncLibTabs();
  }
  const HIDDEN_KEY = 'cwpe-hidden-v1';
  /** 删除列表双存储：配置里一份、独立键一份，union 读回，重开面板/重启都不丢。 */
  const hiddenList = () => {
    let a = [], b = [];
    try { a = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'); } catch { /* ignore */ }
    try { b = JSON.parse(localStorage.getItem(CFG_KEY) || '{}').cwpeHidden || []; } catch { /* ignore */ }
    return [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].map(String).filter(Boolean))];
  };
  function writeHidden(list) {
    saveCfg({ cwpeHidden: list });
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  }
  const uploadedList = () => Array.isArray(cfg().cwpeUploaded) ? cfg().cwpeUploaded : [];
  function hideWallpaper(id) {
    if (!id) return;
    writeHidden(hiddenList().concat(String(id)));
    forgetPalette(id);
    if (state.current && state.current.id === id) {
      const rest = visibleWallpapers();
      if (rest.length) selectWallpaper(rest[0].id);
      else { state.current = null; render(); updateHero(); }
    }
    keepScroll(() => refreshGrid()); syncLibTabs();
  }
  function setLibFilter(kind) {
    toggleFilter(false);
    if (kind === 'up') kind = 'fav';   // 旧版「我的」页签并入「收藏/我的」
    const next = ['fav', 'online', 'workshop'].includes(kind) ? kind : 'all';
    if (next === state.libFilter) return;
    cancelScrollToTop?.();
    state.libFilter = next;
    saveCfg({ cwpeLibTab: next });
    wsSyncVisible();
    if (next === 'workshop') {
      wsOnShow();
      restorePaneOffset(wallPane(), 0);
      syncLibTabs(); syncToTop();
      return;
    }
    wsOnHide();
    if (next !== 'online') cancelOnlineSearch();
    // 切换分类保持按钮位置，不跟随某张壁纸在新列表里的位置。
    const pane = wallPane();
    const offset = pane.scrollTop;
    if (next === 'online') {
      const o = state.online;
      const q = String(state.query || '').trim();
      if (o.loaded && o.q === q && !o.loading && !o.error) refreshGrid();
      else searchOnline(1);
    } else refreshGrid();
    restorePaneOffset(pane, offset);
    syncLibTabs(); syncToTop();
  }
  /* ── 筛选浮层 ─────────────────────────────────────────────── */
  const FILTER_TYPES = [['', T('全部', "All")], ['scene', TYPE_LABEL.scene], ['video', TYPE_LABEL.video], ['image', TYPE_LABEL.image], ['web', TYPE_LABEL.web]];
  const FILTER_RATINGS = [['', T('全部', "All")], ['Everyone', T('通用', "General")], ['Questionable', T('敏感', "Questionable")], ['Mature', T('成人', "Adult")]];
  function toggleFilter(force) {
    const f = document.getElementById('cwpe-fpop');
    if (!f) return;
    const open = force === undefined ? f.hidden : force;
    f.hidden = !open;
    const b = panel.querySelector('#cwpe-filterbtn');
    if (b) { b.dataset.open = open ? '1' : '0'; b.setAttribute('aria-expanded', open ? 'true' : 'false'); }
    if (open) { renderFilter(); placeFilter(); f.querySelector('.opt')?.focus({preventScroll:true}); }
  }
  function renderFilter() {
    const f = document.getElementById('cwpe-fpop');
    if (!f) return;
    const sec = (label, key, opts, cur) => '<div class="grp">' + label + '</div>'
      + opts.map(([v, n]) => '<button type="button" class="opt" data-fk="' + key + '" data-fv="' + v + '" aria-pressed="' + (v === cur) + '" data-on="' + (v === cur ? '1' : '0') + '">' + n + '</button>').join('');
    f.innerHTML = sec(T('类型', "Type"), 'type', FILTER_TYPES, state.filterType || '') + '<div class="sep"></div>'
      + sec(T('分级', "Rating"), 'rating', FILTER_RATINGS, state.filterRating || '');
  }
  function placeFilter() {
    const f = document.getElementById('cwpe-fpop');
    const b = panel && panel.querySelector('#cwpe-filterbtn');
    if (!f || !b) return;
    const br = b.getBoundingClientRect();
    const w = f.offsetWidth || 178, h = f.offsetHeight || 0;
    let left = br.right - w;
    let top = br.bottom + 6;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    if (top + h > window.innerHeight - 8) top = Math.max(8, br.top - h - 6);
    f.style.setProperty('--cwpe-fx', left + 'px'); f.style.setProperty('--cwpe-fy', top + 'px');
  }
  function pickFilter(key, val) {
    if (key === 'type') { state.filterType = val; saveCfg({ cwpeFilterType: val }); }
    else { state.filterRating = val; saveCfg({ cwpeFilterRating: val }); }
    refreshGrid(); syncLibTabs(); toggleFilter(false);
    panel.querySelector('#cwpe-filterbtn').focus({preventScroll:true});
  }
  function visibleWallpapers() {
    const hidden = new Set(hiddenList());
    return (state.inventory?.wallpapers || []).filter(w => !hidden.has(String(w.id)));
  }
  function filteredList(favorites) {
    let list = visibleWallpapers();
    if (state.libFilter === 'fav') {
      const uploads = new Set(uploadedList());
      list = list.filter(w => favorites.has(w.id) || uploads.has(w.id));
    }
    const t = state.filterType, r = state.filterRating, q = String(state.query || '').toLowerCase();
    if (t) list = list.filter((w) => w.type === t);
    if (r) list = list.filter((w) => String(w.contentrating || 'Everyone') === r);
    if (q) list = list.filter((w) => String(w.title || w.id).toLowerCase().includes(q));
    return list;
  }
  function syncLibTabs() {
    if (!panel) return;
    const all = visibleWallpapers();
    const favorites = new Set(favList()), uploads = new Set(uploadedList());
    const filter = panel.querySelector('#cwpe-filterbtn');
    filter.firstChild.textContent = [FILTER_TYPES.find(([v]) => v && v === state.filterType)?.[1],
      FILTER_RATINGS.find(([v]) => v && v === state.filterRating)?.[1]].filter(Boolean).join(' · ') || T('筛选', "Filters");
    const setn = (sel, n) => { const el = panel.querySelector(sel); if (el) el.textContent = String(n); };
    setn('#cwpe-alln', all.length);
    setn('#cwpe-favn', all.filter(w => favorites.has(w.id) || uploads.has(w.id)).length);
    panel.querySelectorAll('.cwpe-libt').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lib === state.libFilter));
      if (b.dataset.lib === state.libFilter) b.dataset.on = '1'; else delete b.dataset.on;
    });
  }
  function isRenameable(w) {
    const id = String((w && w.id) || '');
    return /^up-[a-z0-9-]+$/i.test(id) && !id.startsWith('up-dir-');
  }
  let renameUi = null;
  function closeRenameDialog() {
    if (!renameUi) return;
    try { renameUi.cleanup && renameUi.cleanup(); } catch { /* ignore */ }
    try { renameUi.root.remove(); } catch { /* ignore */ }
    renameUi = null;
  }
  function openRenameDialog(w) {
    if (!isRenameable(w)) return;
    closeRenameDialog();
    const root = document.createElement('div');
    root.id = 'cwpe-rename';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', T('重命名壁纸', "Rename wallpaper"));
    root.style.cssText = 'position:fixed;inset:0;z-index:2147483030;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f3f4f6;';
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;gap:10px;width:' + Math.min(380, Math.max(260, window.innerWidth - 32)) + 'px;padding:16px 18px;border-radius:12px;background:#17171c;border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 60px rgba(0,0,0,.55);box-sizing:border-box;';
    const head = document.createElement('div');
    head.style.cssText = 'font-size:14px;font-weight:600;';
    head.textContent = T('重命名壁纸', "Rename wallpaper");
    const input = document.createElement('input');
    input.type = 'text';
    input.value = String(w.title || w.id || '');
    input.maxLength = 80;
    input.setAttribute('aria-label', T('壁纸名称', "Wallpaper name"));
    input.style.cssText = 'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#0f0f14;color:#f3f4f6;font:inherit;outline:none;';
    const msg = document.createElement('div');
    msg.style.cssText = 'font-size:11.5px;color:#9ca3af;min-height:17px;';
    msg.textContent = T('最多 80 个字符，回车保存', "Up to 80 characters. Press Enter to save");
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
    const mk = (label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.style.cssText = 'padding:6px 12px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#f3f4f6;font:inherit;cursor:pointer;';
      return b;
    };
    const cancel = mk(T('取消', "Cancel"));
    const ok = mk(T('保存', "Save"));
    row.append(cancel, ok);
    box.append(head, input, msg, row);
    root.append(box);
    document.body.appendChild(root);
    let busy = false;
    const save = async () => {
      if (busy) return;
      const title = input.value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!title) { msg.textContent = T('名称不能为空', "Name cannot be empty"); msg.style.color = '#f87171'; input.focus(); return; }
      if (Array.from(title).length > 80) { msg.textContent = T('名称最多 80 个字符', "Name must be 80 characters or fewer"); msg.style.color = '#f87171'; input.focus(); return; }
      busy = true;
      ok.disabled = true; cancel.disabled = true; ok.textContent = T('保存中…', "Saving…");
      try {
        const res = await fetch(API('/cwpe/rename'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: w.id, title }),
          signal: AbortSignal.timeout(15000),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok || !out.ok) throw new Error(out.error || ('HTTP ' + res.status));
        w.title = String(out.title || title);
        closeRenameDialog();
        updateHero();
        void refreshAll();
      } catch (err) {
        busy = false;
        ok.disabled = false; cancel.disabled = false; ok.textContent = T('保存', "Save");
        msg.textContent = T('重命名失败：', "Rename failed: ") + String((err && err.message) || err);
        msg.style.color = '#f87171';
      }
    };
    ok.addEventListener('click', save);
    cancel.addEventListener('click', closeRenameDialog);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); void save(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRenameDialog(); }
    });
    root.addEventListener('pointerdown', (e) => { if (e.target === root) closeRenameDialog(); });
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault(); e.stopPropagation();
      closeRenameDialog();
    };
    window.addEventListener('keydown', onKey, true);
    renameUi = { root, cleanup: () => window.removeEventListener('keydown', onKey, true) };
    setTimeout(() => { if (renameUi && renameUi.root === root) { input.focus(); input.select(); } }, 0);
  }
  // ── 提供建议：只把写下的正文交给服务端转发，不带账号、设备或任何身份信息 ──
  let fbUi = null;
  function closeFeedbackDialog() {
    if (!fbUi) return;
    const ui = fbUi; fbUi = null;
    try { ui.cleanup(); } finally { ui.root.remove(); }
  }
  function openFeedbackDialog() {
    closeFeedbackDialog();
    const root = document.createElement('div');
    root.id = 'cwpe-feedback';
    root.style.cssText = 'position:fixed;inset:0;z-index:2147483030;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;';
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;gap:10px;width:min(400px,calc(100vw - 32px));padding:16px 18px;border-radius:12px;background:#17171c;color:#f5f5f7;border:1px solid rgba(255,255,255,.14);box-shadow:0 16px 48px rgba(0,0,0,.5);font:13px/1.45 "Segoe UI","Microsoft YaHei UI",system-ui,sans-serif;';
    const title = document.createElement('div');
    title.style.cssText = 'font-size:14px;font-weight:600;';
    title.textContent = T('提供建议', "Send feedback");
    const hint = document.createElement('div');
    hint.style.cssText = 'font-size:12px;color:#c0c1c9;';
    hint.textContent = T('写几句就行。只把你写的内容发给作者，不带账号、设备或任何个人信息。', "A few lines is enough. Only what you write is sent to the author — no account, device, or personal information.");
    const ta = document.createElement('textarea');
    ta.maxLength = 1000; ta.rows = 5;
    ta.placeholder = T('哪里用着别扭，或者想要什么新功能？', "Something awkward, or a feature you'd like to see?");
    ta.style.cssText = 'width:100%;box-sizing:border-box;min-height:112px;padding:9px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#f5f5f7;font:inherit;line-height:1.5;resize:vertical;';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const count = document.createElement('span');
    count.style.cssText = 'font-size:11px;color:#8f9099;flex:1;';
    const mk = (label, primary) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.style.cssText = primary
        ? 'padding:6px 12px;border-radius:7px;border:1px solid transparent;background:#0969da;color:#fff;font:inherit;cursor:pointer;'
        : 'padding:6px 12px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#f5f5f7;font:inherit;cursor:pointer;';
      return b;
    };
    const cancel = mk(T('取消', "Cancel"), false);
    const send = mk(T('发送', "Send"), true);
    const msg = document.createElement('div');
    msg.style.cssText = 'font-size:12px;min-height:16px;color:#f87171;';
    row.append(count, cancel, send);
    box.append(title, hint, ta, row, msg);
    root.appendChild(box);
    document.body.appendChild(root);
    const paintCount = () => { count.textContent = Array.from(ta.value).length + '/1000'; };
    paintCount();
    ta.addEventListener('input', paintCount);
    let busy = false;
    send.onclick = async () => {
      if (busy) return;
      const text = ta.value.trim();
      if (!text) { msg.style.color = '#f87171'; msg.textContent = T('先写一点内容再发送。', "Write something before sending."); ta.focus(); return; }
      busy = true; send.disabled = true; send.textContent = T('发送中…', "Sending…"); msg.textContent = '';
      let out = null;
      try {
        const r = await fetch(API('/cwpe/feedback'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(20000) });
        out = await r.json().catch(() => null);
      } catch { out = null; }
      busy = false;
      if (out && out.ok) {
        ta.disabled = true; ta.style.opacity = '.7';
        send.hidden = true;
        cancel.textContent = T('完成', "Done");
        msg.style.color = '#3fa76b';
        msg.textContent = T('已发送，谢谢你的反馈，我们会及时处理。', "Sent — thanks for your feedback. We'll look into it.");
        cancel.focus();
        return;
      }
      send.disabled = false; send.textContent = T('发送', "Send");
      msg.style.color = '#f87171';
      msg.textContent = (out && out.error === 'not-configured') ? T('反馈通道还没开通，暂时收不到。', "Feedback isn't enabled yet.") : T('没发出去，检查网络后再试。', "Couldn't send — check your connection and try again.");
    };
    cancel.onclick = () => closeFeedbackDialog();
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFeedbackDialog(); } };
    window.addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', (e) => { if (e.target === root) closeFeedbackDialog(); });
    fbUi = { root, cleanup: () => window.removeEventListener('keydown', onKey, true) };
    setTimeout(() => { if (fbUi && fbUi.root === root) ta.focus(); }, 0);
  }
  function updateHero() {
    const el = panel && panel.querySelector('#cwpe-hero');
    if (!el) return;
    const w = state.current;
    if (!w) { el.dataset.empty = '1'; el.title = ''; el.innerHTML = T('<span>还没选壁纸</span>', "<span>No wallpaper selected</span>"); return; }
    delete el.dataset.empty;
    const img = w.preview ? BASE + w.preview : '';
    const full = (w.title || w.id) + ' · ' + typeBadge(w.type) + (w.contentrating ? ' · ' + w.contentrating : '');
    el.title = full;
    el.innerHTML = (img ? '<img src="' + esc(img) + '" alt="">' : '') + '<div class="sh"></div>'
      + '<div class="cap"><span class="nm">' + esc(w.title || w.id) + '</span>'
      + (isRenameable(w) ? T('<button type="button" class="cwpe-ren" data-act="rename" title="重命名选中的上传壁纸" aria-label="重命名">重命名</button>', "<button type=\"button\" class=\"cwpe-ren\" data-act=\"rename\" title=\"Rename the selected uploaded wallpaper\" aria-label=\"Rename\">Rename</button>") : '')
      + '<span class="sub">'
      + esc(typeBadge(w.type)) + (w.contentrating ? ' · ' + esc(w.contentrating) : '') + '</span></div>';
  }

  // ── 框选显示区域（仅图片/视频；按屏幕比例锁定，归一化存 cfg().cwpeCrops[id]） ──
  let cropUi = null;
  function cropMap() {
    const m = cfg().cwpeCrops;
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  }
  function cropOf(w) {
    if (!w) return null;
    const r = cropMap()[w.id];
    if (!r || typeof r !== 'object') return null;
    const x = clampNum(r.x, 0, 1, 0), y = clampNum(r.y, 0, 1, 0);
    const ww = clampNum(r.w, 0, 1, 0), hh = clampNum(r.h, 0, 1, 0);
    if (ww <= 0.0005 || hh <= 0.0005 || x + ww > 1.00001 || y + hh > 1.00001) return null;
    return { x, y, w: ww, h: hh };
  }
  function canCrop(w) {
    return !!w && !w.slides && (w.type === 'image' || w.type === 'video') && !!(w.media || w.preview);
  }
  /**
   * 框选区域铺满目标矩形：把一个归一化选区 x/y/w/h 等比放大到刚好盖住 cw×ch，
   * 多出来的部分居中裁掉。媒体先在 ew×eh 的盒子里以 object-fit:cover 摆好
   * （b = cover 比例，ox/oy = 居中留白），再整体 scale(s) + translate。
   * 返回的 tx/ty 是「媒体盒左上角（未算 ex/ey）」的位移。
   */
  function cropPlacement(iw, ih, crop, cw, ch, ew, eh) {
    const b = Math.max(ew / iw, eh / ih);
    const ox = (ew - iw * b) / 2, oy = (eh - ih * b) / 2;
    const wantW = Math.max(1e-6, crop.w * iw * b), wantH = Math.max(1e-6, crop.h * ih * b);
    const s = Math.max(cw / wantW, ch / wantH);
    return {
      s,
      tx: (cw - wantW * s) / 2 - (ox + crop.x * iw * b) * s,
      ty: (ch - wantH * s) / 2 - (oy + crop.y * ih * b) * s,
    };
  }
  /**
   * 把“裁剪选区铺满 cw×ch 盒”直接摆成绝对盒子（不靠 scale）。
   * 用 transform: scale 会把元素自己的裁剪框一起放大并移位：选区顶边超出媒体盒时，
   * 上面那段被 object-fit 裁掉，露出页面底色（裁剪图 y>0 时顶部的白条）。
   * 这里改成元素盒 = 整张图的尺寸，用 left/top 把选区摆到正好盖住目标盒，盒子始终包住选区。
   */
  function placeCroppedMedia(node, iw, ih, crop, cw, ch, ex, ey) {
    const b = Math.max(cw / iw, ch / ih);
    const ox = (cw - iw * b) / 2, oy = (ch - ih * b) / 2;
    const t = cropPlacement(iw, ih, crop, cw, ch, cw, ch);
    for (const [k, v] of [
      ['width', (iw * b * t.s).toFixed(2) + 'px'],
      ['height', (ih * b * t.s).toFixed(2) + 'px'],
      ['left', (ex + t.tx + ox * t.s).toFixed(2) + 'px'],
      ['top', (ey + t.ty + oy * t.s).toFixed(2) + 'px'],
      ['right', 'auto'], ['bottom', 'auto'],
      ['max-width', 'none'], ['max-height', 'none'],
      ['object-fit', 'cover'],
    ]) node.style.setProperty(k, v, 'important');
    node.style.removeProperty('transform');
  }
  function applyCropLayer() {
    const el = document.getElementById(LAYER_ID);
    if (!el) return;
    const w = state.current;
    const crop = canCrop(w) ? cropOf(w) : null;
    const d = layerHeadroom();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 720;
    for (const node of el.children) {
      const tag = node.tagName;
      if (tag !== 'IMG' && tag !== 'VIDEO' && tag !== 'CANVAS') continue;
      const isCanvas = tag === 'CANVAS';
      if (isCanvas || !crop) {
        const fit = crop ? 'cover' : fitCss();
        node.style.removeProperty('transform');
        node.style.removeProperty('transform-origin');
        mediaEl(node);
        node.style.setProperty('object-fit', fit, 'important');
        if (isCanvas) paintStill(node, fit, crop);
        continue;
      }
      const iw = tag === 'IMG' ? node.naturalWidth : node.videoWidth;
      const ih = tag === 'IMG' ? node.naturalHeight : node.videoHeight;
      if (!iw || !ih) continue;
      const ew = vw + d * 2, eh = vh + d * 2;
      if (ew < 2 || eh < 2) continue;
      placeCroppedMedia(node, iw, ih, crop, ew, eh, -d, -d);
    }
  }
  function closeCropEditor() {
    const ui = cropUi;
    cropUi = null;
    if (ui) { try { ui.cleanup(); } catch { /* ignore */ } }
    document.getElementById('cwpe-crop')?.remove();
  }
  function openCropEditor(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const pending = !!o.pending;
    const w = o.wallpaper || state.current;
    if (!w) { setWarn(T('先选一张壁纸再调整显示范围', "Select a wallpaper before adjusting the visible area")); return; }
    if (!canCrop(w)) { setWarn(T('裁剪暂时只支持图片和视频壁纸', "Cropping is only available for image and video wallpapers")); return; }
    closeCropEditor();
    const docW = Math.max(320, window.innerWidth || 1280), docH = Math.max(240, window.innerHeight || 720);
    const aspect = docW / docH;
    const boxW = Math.round(Math.min(docW * 0.94, 1360));
    const innerW = Math.max(220, boxW - 38);
    const sideW = 200, sideGap = 12;
    const showSide = innerW >= 320 + sideGap + sideW;
    const stageW = Math.round(Math.min(1100, showSide ? innerW - sideW - sideGap : innerW));
    const maxRowH = Math.max(100, Math.round(docH * 0.94) - 184);
    const stageH = Math.round(Math.max(100, Math.min(docH * 0.62, 660, maxRowH)));
    const src = BASE + ((w.type === 'video' && w.media) ? w.media : (w.media || w.preview));
    const root = document.createElement('div');
    root.id = 'cwpe-crop';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', T('选择壁纸显示范围', "Choose the wallpaper's visible area"));
    root.style.cssText = 'position:fixed;inset:0;z-index:2147483020;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f3f4f6;';
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;gap:10px;width:' + boxW + 'px;max-width:94vw;max-height:94vh;min-height:0;padding:16px 18px;border-radius:12px;background:#17171c;border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 60px rgba(0,0,0,.55);overflow:hidden;box-sizing:border-box;';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;';
    head.innerHTML = T('<b style="font-size:14px;">选择显示范围</b><span style="font-size:11.5px;color:#9ca3af;">滚轮或滑块缩放，拖动移动；比例固定为窗口 ', "<b style=\"font-size:14px;\">Select visible area</b><span style=\"font-size:11.5px;color:#9ca3af;\">Scroll or drag to zoom and pan; the aspect ratio is fixed to the window ") + docW + '×' + docH + '</span>';
    const rowEl = document.createElement('div');
    rowEl.style.cssText = 'display:flex;align-items:flex-start;gap:' + sideGap + 'px;flex-wrap:nowrap;min-height:0;flex:0 1 auto;';
    const stage = document.createElement('div');
    stage.id = 'cwpe-crop-stage';
    stage.style.cssText = 'position:relative;display:block;width:' + stageW + 'px;height:' + stageH + 'px;background:#0a0a0d;border-radius:8px;overflow:hidden;user-select:none;touch-action:none;flex:none;cursor:grab;';
    const wrap = document.createElement('div');
    wrap.id = 'cwpe-crop-wrap';
    wrap.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;overflow:visible;pointer-events:none;';
    const sel = document.createElement('div');
    sel.id = 'cwpe-crop-frame';
    sel.className = 'cwpe-crop-sel';
    sel.style.cssText = 'position:absolute;border:1.5px solid #fff;box-shadow:0 0 0 9999px rgba(0,0,0,.52);pointer-events:none;box-sizing:border-box;';
    let media;
    if (w.type === 'video') {
      media = document.createElement('video');
      media.src = src; media.muted = true; media.loop = true; media.autoplay = true; media.playsInline = true; media.preload = 'auto';
    } else {
      media = document.createElement('img');
      media.src = src; media.alt = '';
    }
    media.style.cssText = 'display:block;width:100%;height:100%;object-fit:fill;pointer-events:none;user-select:none;-webkit-user-drag:none;';
    wrap.append(media);
    stage.append(wrap, sel);
    const side = document.createElement('div');
    side.style.cssText = 'display:' + (showSide ? 'flex' : 'none') + ';flex-direction:column;gap:6px;width:' + sideW + 'px;flex:none;';
    const pvLabel = document.createElement('div');
    pvLabel.style.cssText = 'font-size:11.5px;color:#9ca3af;';
    pvLabel.textContent = T('铺满窗口效果 ', "Window preview ") + docW + '×' + docH;
    const pvBox = document.createElement('div');
    const PVW = 200;
    const PVH = Math.max(60, Math.round(PVW * docH / docW));
    pvBox.id = 'cwpe-crop-preview';
    pvBox.style.cssText = 'position:relative;width:' + PVW + 'px;height:' + PVH + 'px;overflow:hidden;border-radius:6px;background:#000;border:1px solid rgba(255,255,255,.12);flex:none;';
    let pvMedia;
    if (w.type === 'video') {
      pvMedia = document.createElement('video');
      pvMedia.src = src; pvMedia.muted = true; pvMedia.loop = true; pvMedia.autoplay = true; pvMedia.playsInline = true; pvMedia.preload = 'auto';
    } else {
      pvMedia = document.createElement('img');
      pvMedia.src = src; pvMedia.alt = '';
    }
    pvMedia.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;transform-origin:0 0;display:block;pointer-events:none;user-select:none;-webkit-user-drag:none;';
    pvBox.append(pvMedia);
    const pvNote = document.createElement('div');
    pvNote.style.cssText = 'font-size:11px;color:#6b7280;line-height:1.35;max-width:' + PVW + 'px;';
    pvNote.textContent = T('比例始终与窗口一致，放大、拖动只改变取景范围和位置。', "The aspect ratio always matches the window; zooming and dragging only change the framing and position.");
    side.append(pvLabel, pvBox, pvNote);
    rowEl.append(stage, side);
    const zoomBar = document.createElement('div');
    zoomBar.style.cssText = 'display:flex;align-items:center;gap:8px;flex:0 0 auto;font-size:11.5px;color:#9ca3af;';
    zoomBar.innerHTML = T('<span>缩放</span>', "<span>Zoom</span>");
    const zoomInput = document.createElement('input');
    zoomInput.type = 'range'; zoomInput.id = 'cwpe-crop-zoom'; zoomInput.min = '1'; zoomInput.max = '8'; zoomInput.step = '0.05'; zoomInput.value = '1';
    zoomInput.setAttribute('aria-label', T('裁剪缩放', "Crop zoom"));
    zoomInput.style.cssText = 'flex:1 1 auto;min-width:80px;accent-color:#fff;';
    const zoomVal = document.createElement('span');
    zoomVal.id = 'cwpe-crop-zoomval';
    zoomVal.textContent = '100%';
    zoomVal.style.cssText = 'min-width:38px;text-align:right;font-variant-numeric:tabular-nums;';
    zoomBar.append(zoomInput, zoomVal);
    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;min-height:0;flex:0 0 auto;';
    const info = document.createElement('span');
    info.id = 'cwpe-crop-info';
    info.style.cssText = 'flex:1 1 160px;min-width:0;font-size:11.5px;color:#9ca3af;';
    info.textContent = T('载入图片中…', "Loading image…");
    const mkBtn = (label, act) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.dataset.crop = act;
      b.style.cssText = 'padding:6px 12px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#f3f4f6;font:inherit;cursor:pointer;';
      return b;
    };
    foot.append(info, mkBtn(T('恢复整张', "Reset to full image"), 'clear'), mkBtn(T('取消', "Cancel"), 'cancel'), mkBtn(T('完成', "Done"), 'ok'));
    box.append(head, rowEl, zoomBar, foot);
    root.append(box);
    document.body.appendChild(root);

    let iw = 0, ih = 0, maxW = 1, zoom = 1, cx = 0.5, cy = 0.5;
    let frameW = 0, frameH = 0, frameX = 0, frameY = 0;
    let drag = null;
    const ZOOM_MAX = 8;
    const cropNow = () => {
      const cw = maxW / zoom;
      const ch = cw * iw / (aspect * ih);
      return { x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch };
    };
    const clampView = () => {
      zoom = clampNum(zoom, 1, ZOOM_MAX, 1);
      const cw = maxW / zoom;
      const ch = cw * iw / (aspect * ih);
      const hw = Math.min(0.5, cw / 2), hh = Math.min(0.5, ch / 2);
      cx = clampNum(cx, hw, 1 - hw, 0.5);
      cy = clampNum(cy, hh, 1 - hh, 0.5);
    };
    const paintPreview = () => {
      if (!iw || !ih || !frameW) return;
      placeCroppedMedia(pvMedia, iw, ih, cropNow(), PVW, PVH, 0, 0);
    };
    const paint = () => {
      if (!frameW) return;
      clampView();
      const crop = cropNow();
      const k = frameW / Math.max(1e-6, crop.w * iw);
      wrap.style.width = (iw * k).toFixed(2) + 'px';
      wrap.style.height = (ih * k).toFixed(2) + 'px';
      wrap.style.transform = 'translate(' + (frameX - crop.x * iw * k).toFixed(2) + 'px, ' + (frameY - crop.y * ih * k).toFixed(2) + 'px)';
      sel.style.left = frameX.toFixed(1) + 'px';
      sel.style.top = frameY.toFixed(1) + 'px';
      sel.style.width = frameW.toFixed(1) + 'px';
      sel.style.height = frameH.toFixed(1) + 'px';
      zoomInput.value = String(zoom);
      zoomVal.textContent = Math.round(zoom * 100) + '%';
      const nw = Math.round(crop.w * iw), nh = Math.round(crop.h * ih);
      info.textContent = T('所选区域 ', "Selected area ") + nw + '×' + nh + T(' 像素 · 窗口比例 ', " px · Window ratio ") + docW + ':' + docH + T(' · 缩放 ', " · Zoom ") + Math.round(zoom * 100) + '%';
      paintPreview();
    };
    const init = () => {
      if (frameW) return;
      iw = Number(media.naturalWidth || media.videoWidth) || 0;
      ih = Number(media.naturalHeight || media.videoHeight) || 0;
      if (!iw || !ih) return;
      const sw = stage.clientWidth || stageW, sh = stage.clientHeight || stageH;
      const pad = Math.max(10, Math.round(Math.min(sw, sh) * 0.06));
      frameW = Math.max(40, sw - pad * 2);
      frameH = frameW / aspect;
      if (frameH > sh - pad * 2) { frameH = Math.max(40, sh - pad * 2); frameW = frameH * aspect; }
      if (frameW > sw - pad * 2) { frameW = Math.max(40, sw - pad * 2); frameH = frameW / aspect; }
      frameX = (sw - frameW) / 2;
      frameY = (sh - frameH) / 2;
      maxW = Math.min(1, (aspect * ih) / iw);
      const saved = cropOf(w);
      cx = 0.5; cy = 0.5; zoom = 1;
      if (saved) {
        cx = saved.x + saved.w / 2; cy = saved.y + saved.h / 2;
        const sw0 = Math.min(maxW, Math.max(1e-4, saved.w));
        zoom = clampNum(maxW / sw0, 1, ZOOM_MAX, 1);
      }
      clampView();
      paint();
    };
    if (w.type === 'video') {
      media.addEventListener('loadedmetadata', init);
      if (media.readyState >= 1) init();
    } else {
      media.addEventListener('load', init);
      if (media.complete && media.naturalWidth) init();
    }
    const onDown = (e) => {
      if (!frameW || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation();
      drag = { px: e.clientX, py: e.clientY, cx, cy };
      stage.style.cursor = 'grabbing';
      try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
      if (!drag || !frameW) return;
      e.preventDefault();
      const cw = maxW / zoom;
      const k = frameW / Math.max(1e-6, cw * iw);
      cx = drag.cx - (e.clientX - drag.px) / (iw * k);
      cy = drag.cy - (e.clientY - drag.py) / (ih * k);
      clampView();
      paint();
    };
    const onUp = (e) => {
      if (!drag) return;
      drag = null;
      stage.style.cursor = 'grab';
      try { stage.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onWheel = (e) => {
      if (!frameW) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const mx = clampNum(e.clientX - rect.left - frameX, 0, frameW, frameW / 2);
      const my = clampNum(e.clientY - rect.top - frameY, 0, frameH, frameH / 2);
      const old = cropNow();
      const px = old.x + (mx / frameW) * old.w;
      const py = old.y + (my / frameH) * old.h;
      const nz = clampNum(zoom * Math.exp(-Number(e.deltaY || 0) * 0.0012), 1, ZOOM_MAX, zoom);
      const nw = maxW / nz, nh = nw * iw / (aspect * ih);
      cx = px - (mx / frameW) * nw + nw / 2;
      cy = py - (my / frameH) * nh + nh / 2;
      zoom = nz;
      clampView();
      paint();
    };
    const onZoom = () => {
      zoom = clampNum(Number(zoomInput.value) || 1, 1, ZOOM_MAX, 1);
      clampView();
      paint();
    };
    zoomInput.addEventListener('input', onZoom);
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('pointerdown', (e) => { if (e.target === root) closeCropEditor(); });
    root.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-crop]');
      if (!b) return;
      const act = b.dataset.crop;
      const crops = Object.assign({}, cropMap());
      if (act === 'cancel') { closeCropEditor(); return; }
      if (act === 'clear') {
        delete crops[w.id]; saveCfg({ cwpeCrops: crops }); closeCropEditor();
        if (pending) selectWallpaper(String(w.id)); else applyCropLayer();
        return;
      }
      if (act === 'ok') {
        if (!frameW) { info.textContent = T('图片还没载入好，稍等…', "The image isn't ready yet — one moment…"); return; }
        const cr = cropNow();
        const cw = Math.max(1e-5, Math.min(1, cr.w));
        const ch = Math.max(1e-5, Math.min(1, cr.h));
        const x = Math.max(0, Math.min(1 - cw, cr.x));
        const y = Math.max(0, Math.min(1 - ch, cr.y));
        crops[w.id] = {
          x: +x.toFixed(6),
          y: +y.toFixed(6),
          w: +cw.toFixed(6),
          h: +ch.toFixed(6),
        };
        saveCfg({ cwpeCrops: crops });
        closeCropEditor();
        if (pending) selectWallpaper(String(w.id)); else applyCropLayer();
      }
    });
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault(); e.stopPropagation();
      closeCropEditor();
    };
    window.addEventListener('keydown', onKey, true);
    cropUi = { cleanup: () => {
      window.removeEventListener('keydown', onKey, true);
      releaseMedia(media);
      releaseMedia(pvMedia);
    } };
  }

  // ── Wallhaven 壁纸：搜索、翻页、下载到上传库 ───────────────────────────
  let onlineToken = 0;
  let onlineCtrl = null;
  let onlineSkeletonTimer = 0;
  function onlineVisible() {
    return !!(grid && !panel.hidden && state.pane === 'wall' && state.libFilter === 'online');
  }
  /** 取消进行中的 Wallhaven 搜索（切页 / 离开在线库 / 销毁时调用）。 */
  function cancelOnlineSearch() {
    onlineToken++;
    if (onlineSkeletonTimer) { clearTimeout(onlineSkeletonTimer); onlineSkeletonTimer = 0; }
    if (onlineCtrl) { try { onlineCtrl.abort(); } catch { /* ignore */ } onlineCtrl = null; }
    if (state.online.loading) state.online.loading = false;
  }
  async function searchOnline(page) {
    if (!alive()) return;
    const o = state.online;
    const q = String(state.query || '').trim();
    let pg = Math.max(1, Math.floor(Number(page)) || 1);
    if (o.loaded && o.q === q && o.lastPage >= 1 && pg > o.lastPage) pg = o.lastPage;
    const token = ++onlineToken;
    if (onlineCtrl) { try { onlineCtrl.abort(); } catch { /* ignore */ } }
    if (onlineSkeletonTimer) { clearTimeout(onlineSkeletonTimer); onlineSkeletonTimer = 0; }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    onlineCtrl = ctrl;
    if (o.q !== q) { o.items = []; o.loaded = false; o.page = 1; o.lastPage = 1; }
    o.loading = true; o.error = '';
    // 慢请求才在 120ms 后画一次「正在搜索」骨架；快请求直接一次出最终结果，避免整网格重建两次。
    onlineSkeletonTimer = setTimeout(() => {
      onlineSkeletonTimer = 0;
      if (!alive() || token !== onlineToken || !o.loading) return;
      if (onlineVisible()) renderOnlineGrid();
    }, 120);
    try {
      const res = await fetch(API('/cwpe/wallhaven/search?q=' + encodeURIComponent(q) + '&page=' + pg),
        ctrl ? { cache: 'no-store', signal: ctrl.signal } : { cache: 'no-store' });
      let out = {};
      try { out = await res.json(); } catch { /* ignore */ }
      if (!alive() || token !== onlineToken) return;
      if (!res.ok || out.ok === false) throw new Error(out.error || ('HTTP ' + res.status));
      o.items = Array.isArray(out.items) ? out.items : [];
      o.page = Number(out.page) || pg;
      o.lastPage = Number(out.lastPage) || 1;
      o.q = q; o.loaded = true; o.loading = false; o.error = '';
    } catch (err) {
      if (!alive() || token !== onlineToken) return;
      if (err && err.name === 'AbortError') return;
      o.loading = false; o.error = String((err && err.message) || err);
    } finally {
      if (onlineCtrl === ctrl) onlineCtrl = null;
      if (onlineSkeletonTimer) { clearTimeout(onlineSkeletonTimer); onlineSkeletonTimer = 0; }
    }
    if (!alive()) return;
    if (onlineVisible()) renderOnlineGrid();
    else gridDirty = true;
  }
  function renderOnlineGrid() {
    if (!grid) return;
    gridDirty = false;
    const o = state.online;
    const frag = document.createDocumentFragment();
    const info = o.loading ? T('正在搜索…', "Searching…") : o.error ? o.error
      : o.loaded ? (T('第 ', "Page ") + o.page + ' / ' + o.lastPage + T(' 页', "") + (o.q ? ' · ' + o.q : ''))
      : T('输入关键词搜索 Wallhaven 壁纸', "Enter a keyword to search Wallhaven wallpapers");
    const infoBar = mk('div', 'cwpe-onbar');
    const infoEl = mk('span', 'cwpe-oninfo', info);
    infoEl.title = info;
    infoBar.appendChild(infoEl);
    frag.appendChild(infoBar);
    if (!o.items.length && !o.loading && !o.error) {
      frag.appendChild(mk('div', 'cwpe-empty', o.loaded ? T('没有搜到壁纸，换个关键词试试', "No wallpapers found — try another keyword") : T('在上面的搜索框输入关键词（如 anime、nature），或者直接看热门', "Enter a keyword in the search box above (e.g. anime, nature), or browse popular")));
    }
    for (const it of o.items) {
      const item = mk('div', 'cwpe-item cwpe-onitem');
      item.dataset.oid = it.id; item.dataset.url = it.url;
      imp(item, { 'aspect-ratio': '16/9', 'background-color': '#2a2a31' });
      if (it.thumb) {
        // 懒加载：只给接近视口的卡片取缩略图（沿用本地库的 <img> 方案，不再用 background-image 全量预载）。
        const pic = document.createElement('img');
        pic.className = 'cwpe-pic'; pic.loading = 'lazy'; pic.decoding = 'async';
        pic.alt = ''; pic.draggable = false;
        pic.addEventListener('error', () => pic.remove());
        pic.src = API('/cwpe/wallhaven/thumb?url=' + encodeURIComponent(it.thumb));
        item.appendChild(pic);
      }
      item.insertAdjacentHTML('beforeend', '<div class="meta"><div class="nm">' + esc(it.resolution || ('#' + it.id)) + '</div></div>');
      const add = mk('button', 'cwpe-onadd', T('下载', "Download"));
      add.type = 'button'; add.dataset.act = 'online-get';
      add.setAttribute('aria-label', T('下载 ', "Download ") + (it.resolution || it.id));
      item.appendChild(add);
      frag.appendChild(item);
    }
    const pageBtn = (act, label, disabled) => {
      const b = mk('button', 'cwpe-tbtn', label);
      b.type = 'button'; b.dataset.act = act; b.disabled = !!disabled;
      return b;
    };
    const foot = mk('div', 'cwpe-onbar cwpe-onfoot');
    foot.appendChild(pageBtn('online-prev', T('上一页', "Previous"), o.loading || o.page <= 1));
    const pin = mk('input', 'cwpe-pagein');
    pin.type = 'number'; pin.id = 'cwpe-page-input';
    pin.min = '1'; pin.max = String(Math.max(1, o.lastPage || 1));
    pin.value = String(o.page || 1);
    pin.setAttribute('aria-label', T('页码', "Page number")); pin.setAttribute('inputmode', 'numeric');
    pin.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); searchOnline(Number(pin.value)); }
    });
    foot.appendChild(pin);
    foot.appendChild(mk('span', 'cwpe-onpages', '/ ' + Math.max(1, o.lastPage || 1) + T(' 页', "")));
    foot.appendChild(pageBtn('online-go', T('前往', "Go"), o.loading));
    foot.appendChild(pageBtn('online-next', T('下一页', "Next"), o.loading || o.page >= o.lastPage || !o.loaded));
    frag.appendChild(foot);
    grid.replaceChildren(frag);
  }
  async function onOnlineGet(btn) {
    if (!btn || btn.disabled) return;
    const item = btn.closest('.cwpe-onitem');
    if (!item) return;
    const url = item.dataset.url || '';
    const title = 'wallhaven-' + (item.dataset.oid || '');
    const warn = panel && panel.querySelector('#cwpe-warn');
    const say = (msg) => { if (warn) { warn.hidden = false; warn.textContent = msg; } };
    btn.disabled = true; btn.textContent = T('下载中…', "Downloading…");
    say(T('正在下载：', "Downloading: ") + title + '…');
    try {
      const res = await fetch(API('/cwpe/wallhaven/download'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, title }),
      });
      let out = {};
      try { out = await res.json(); } catch { /* ignore */ }
      if (!res.ok || out.error) throw new Error(out.error || ('HTTP ' + res.status));
      const entryId = out.id ? String(out.id) : '';
      if (entryId) {
        const list = uploadedList();
        if (!list.includes(entryId)) saveCfg({ cwpeUploaded: list.concat(entryId) });
      }
      say(T('已下载：', "Downloaded: ") + title);
      if (entryId) { state.libFilter = 'fav'; saveCfg({ cwpeLibTab: 'fav' }); }
      await refreshAll();
      if (entryId) selectWallpaper(entryId);
      setTimeout(() => { if (warn && warn.textContent === T('已下载：', "Downloaded: ") + title) warn.hidden = true; }, 3000);
    } catch (err) {
      say(T('下载失败：', "Download failed: ") + String((err && err.message) || err));
      btn.disabled = false; btn.textContent = T('下载', "Download");
    }
  }
  // 本地卡片和创意工坊一样用原生动图：直接取 WE 项目里的 preview.gif。
  // 没有 GIF 的条目才回退静态缩略图；不再挂实时 <video>/<iframe>，避免首帧黑屏和卡顿。
  // 后台自动生成 GIF 有延迟：miss 只记住 20 秒，之后重建卡片会再试一次。
  const localGifMiss = new Map();
  const LOCAL_GIF_MISS_MS = 20000;
  function localGifToken(w) {
    if (!w || w.type === 'image') return '';
    if (w.sceneLiveSrc) return String(w.sceneLiveSrc);
    const raw = String(w.media || w.webLiveSrc || '');
    const m = raw.match(/\/(?:media|scene-files)\/([^/?#]+)/);
    return m ? m[1] : '';
  }
  function localGifUrl(w) {
    const token = localGifToken(w);
    if (!token) return '';
    const missedAt = localGifMiss.get(token);
    if (missedAt) {
      if (Date.now() - missedAt < LOCAL_GIF_MISS_MS) return '';
      localGifMiss.delete(token);
    }
    return BASE + '/wallpaper-engine/scene-files/' + encodeURIComponent(token) + '/preview.gif';
  }
  let gridDirty = true;
  function refreshGrid() {
    if (!grid) return;
    if (dot) dot.className = 'cwpe-dot' + (state.inventory ? ' ok' : '');
    // 清单可在后台更新，缩略图等到壁纸页可见再建，重开面板时复用。
    gridDirty = panel.hidden || state.pane !== 'wall';
    if (gridDirty) return;
    if (state.libFilter === 'workshop') { wsSyncVisible(); return; }
    if (state.libFilter === 'online') { renderOnlineGrid(); return; }
    const favorites = new Set(favList());
    const list = filteredList(favorites);
    const filtering = state.filterType || state.filterRating || state.query;
    if (!list.length && (state.libFilter !== 'fav' || filtering)) {
      const empty = !state.inventory ? T('还没连上壁纸服务', "Not connected to the wallpaper service yet")
        : filtering ? T('没有符合条件的壁纸', "No wallpapers match the current filters")
        : T('没有可用壁纸', "No wallpapers available");
      grid.innerHTML = '<div class="cwpe-empty">' + empty + (filtering && state.inventory ?
        T('<br><button class="cwpe-tbtn" data-act="clear-filters">清除搜索与筛选</button>', "<br><button class=\"cwpe-tbtn\" data-act=\"clear-filters\">Clear search and filters</button>") : '') + '</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    if (state.libFilter === 'fav') {
      const upDir = (state.inventory && state.inventory.uploadDir) || '';
      const dirBar = mk('div', 'cwpe-updir');
      dirBar.innerHTML = T('<span class="cwpe-updir-label">默认保存位置</span>', "<span class=\"cwpe-updir-label\">Default save location</span>")
        + '<span class="cwpe-updir-path" title="' + esc(upDir) + '">' + esc(upDir || T('（尚未获取）', "(not set)")) + '</span>'
        + T('<button class="cwpe-tbtn" data-act="pickupdir" title="选择新的保存位置，现有上传文件会一起迁移">更改…</button>', "<button class=\"cwpe-tbtn\" data-act=\"pickupdir\" title=\"Choose a new save location; existing uploads will be moved automatically\">Change…</button>")
        + T('<button class="cwpe-tbtn" data-act="resetupdir" title="恢复到默认上传位置">恢复默认</button>', "<button class=\"cwpe-tbtn\" data-act=\"resetupdir\" title=\"Restore the default upload location\">Restore default</button>");
      frag.appendChild(dirBar);
      const up = mk('button', 'cwpe-upcard');
      up.type = 'button'; up.dataset.act = 'upload';
      up.innerHTML = T('<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 11.4V3.2"/><path d="M4.6 6.6L8 3.2l3.4 3.4"/><path d="M3 12.8h10"/></svg><span>上传本地壁纸</span><small>JPG / PNG · 图片 ≤ 50MB　MP4 · 视频 ≤ 60 秒、≤ 100MB<br>上传后可选显示边框</small>', "<svg viewBox=\"0 0 16 16\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M8 11.4V3.2\"/><path d=\"M4.6 6.6L8 3.2l3.4 3.4\"/><path d=\"M3 12.8h10\"/></svg><span>Upload local wallpaper</span><small>JPG / PNG · image ≤ 50 MB; MP4 · video ≤ 60 s, ≤ 100 MB<br>You can choose the visible frame after uploading</small>");
      frag.appendChild(up);
    }
    if (!list.length) {
      const tip = mk('div', 'cwpe-upempty', T('还没有收藏或上传过壁纸', "No favorites or uploads yet"));
      frag.appendChild(tip);
    }
    const curId = state.current && state.current.id;
    for (const w of list) {
      const it = mk('div', 'cwpe-item' + (w.id === curId ? ' cur' : ''));
      it.dataset.wid = w.id;
      imp(it, { 'aspect-ratio': '16/9', 'background-color': '#2a2a31' });
      it.innerHTML = '<div class="meta" style="position:absolute;left:0;right:0;bottom:0;padding:12px 7px 5px;font-size:11px;line-height:1.3;background:linear-gradient(to bottom,rgba(10,10,12,0),rgba(10,10,12,.86));">'
        + '<div class="nm" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all;color:#f0f0f2;">'
        + esc(w.title || w.id) + '</div></div>';
      const gifUrl = localGifUrl(w);
      if (w.preview || gifUrl) {
        // 懒加载：只给接近视口的卡片取缩略图，避免整库一起下载。
        const pic = document.createElement('img');
        pic.className = 'cwpe-pic'; pic.loading = 'lazy'; pic.decoding = 'async';
        pic.alt = ''; pic.draggable = false;
        let fallbackTried = !gifUrl;
        pic.addEventListener('error', () => {
          if (!fallbackTried) {
            fallbackTried = true;
            const token = localGifToken(w);
            if (token) localGifMiss.set(token, Date.now());
            if (w.preview) { pic.src = BASE + w.preview; return; }
          }
          pic.remove();
        });
        pic.src = gifUrl || (BASE + w.preview);
        it.insertBefore(pic, it.firstChild);
      }
      const pick = mk('button', 'cwpe-pick');
      pick.dataset.act = 'pick';
      pick.setAttribute('aria-label', T('使用壁纸：', "Use wallpaper: ") + (w.title || w.id));
      pick.setAttribute('aria-pressed', String(w.id === curId));
      it.appendChild(pick);
      const on = favorites.has(w.id);
      it.insertAdjacentHTML('beforeend', '<button class="cwpe-star' + (on ? ' on' : '') + '"'
        + ' title="' + (on ? T('取消收藏', "Unfavorite") : T('收藏', "Favorite")) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + ICON.star + '</button>'
        + '<button class="cwpe-del" data-del="' + esc(w.id) + T('" title="从壁纸库移除" aria-label="从壁纸库移除">', "\" title=\"Remove from library\" aria-label=\"Remove from library\">") + ICON.del + '</button>');
      const star = it.querySelector('.cwpe-star');
      if (star) star.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); toggleFav(w.id); });
      frag.appendChild(it);
    }
    grid.replaceChildren(frag);
    updateHero();
  }

  function selectWallpaper(id) {
    const list = (state.inventory && state.inventory.wallpapers) || [];
    const w = list.find((x) => x.id === id);
    if (!w) return;
    state.current = w; state.playing = true; render(); syncPlayBtn();
    for (const it of grid.querySelectorAll('.cur, [data-wid="' + CSS.escape(String(id)) + '"]')) {
      const selected = it.dataset.wid === String(id);
      it.classList.toggle('cur', selected);
      it.querySelector('.cwpe-pick')?.setAttribute('aria-pressed', String(selected));
    }
    updateHero(); syncFpsRow(); syncTitle(); loadProps(true); persist({ id });
  }
  function syncTitle() {
    const nm = panel && panel.querySelector('#cwpe-name');
    if (nm) nm.textContent = T('壁纸引擎', "Wallpaper Engine");
  }
  function step(delta) {
    const list = visibleWallpapers();
    if (!list.length) return;
    let idx = list.findIndex((w) => w.id === (state.current && state.current.id));
    if (idx < 0) idx = delta > 0 ? -1 : 0;
    idx = (idx + delta + list.length) % list.length; selectWallpaper(list[idx].id);
  }
  let persistTimer = 0, persistQueue = null;
  function flushPersist() {
    if (persistTimer) { clearTimeout(persistTimer); persistTimer = 0; }
    if (!persistQueue) return;
    const body = JSON.stringify(persistQueue); persistQueue = null;
    fetch(API('/wallpaper-engine/settings'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }).catch(() => {});
  }
  function persist(patch) {
    try {
      Object.assign(state.settings, patch);
      persistQueue = Object.assign(persistQueue || {}, patch);
      if (!persistTimer) persistTimer = setTimeout(flushPersist, 160);
    } catch { /* ignore */ }
  }
  const UPLOAD_MAX_IMAGE_MB = 50, UPLOAD_MAX_VIDEO_MB = 100, UPLOAD_MAX_VIDEO_SECONDS = 60;
  function readVideoDuration(file) {
    return new Promise((resolveP, rejectP) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      let done = false;
      let timer = 0;
      const finish = (fn, val) => {
        if (done) return; done = true;
        clearTimeout(timer);
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        try { v.removeAttribute('src'); v.load(); } catch { /* ignore */ }
        fn(val);
      };
      timer = setTimeout(() => finish(rejectP, new Error(T('读取视频时长超时', "Timed out reading video duration"))), 10000);
      v.preload = 'metadata';
      v.onloadedmetadata = () => finish(resolveP, Number(v.duration) || 0);
      v.onerror = () => finish(rejectP, new Error(T('浏览器无法解码这个视频（建议使用 H.264 编码的 MP4）', "The browser can't decode this video (an H.264-encoded MP4 is recommended)")));
      v.src = url;
    });
  }
  async function onUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const warn = panel && panel.querySelector('#cwpe-warn');
    const showErr = (msg) => { if (warn) { warn.hidden = false; warn.textContent = msg; } };
    const type = String(file.type || '').toLowerCase();
    const isImage = type === 'image/jpeg' || type === 'image/png';
    const isVideo = type === 'video/mp4';
    if (!isImage && !isVideo) {
      showErr(T('不支持的格式：', "Unsupported format: ") + (type || T('未知', "unknown")) + T('（仅支持 JPG / PNG 图片和 MP4 视频）', " (only JPG / PNG images and MP4 videos are supported)"));
      return;
    }
    if (isImage && file.size > UPLOAD_MAX_IMAGE_MB * 1024 * 1024) {
      showErr(T('图片过大（上限 ', "Image too large (limit ") + UPLOAD_MAX_IMAGE_MB + T('MB，当前 ', " MB, current ") + (file.size / 1048576).toFixed(1) + T('MB）', " MB)"));
      return;
    }
    if (isVideo) {
      if (file.size > UPLOAD_MAX_VIDEO_MB * 1024 * 1024) {
        showErr(T('视频过大（上限 ', "Video too large (limit ") + UPLOAD_MAX_VIDEO_MB + T('MB，当前 ', " MB, current ") + (file.size / 1048576).toFixed(1) + T('MB）', " MB)"));
        return;
      }
      let sec = 0;
      try { sec = await readVideoDuration(file); } catch (err) { showErr(T('读取视频信息失败：', "Failed to read video info: ") + (err && err.message || err)); return; }
      if (!Number.isFinite(sec) || !(sec > 0)) { showErr(T('读不到这个视频的时长（请换一个常规 MP4）', "Couldn't read this video's duration — try a regular MP4")); return; }
      if (sec > UPLOAD_MAX_VIDEO_SECONDS + 0.05) {
        showErr(T('视频时长 ', "Video length ") + sec.toFixed(1) + T(' 秒，超过上限 ', "s, exceeding the limit of ") + UPLOAD_MAX_VIDEO_SECONDS + T(' 秒', "s"));
        return;
      }
    }
    try {
      if (warn) { warn.hidden = false; warn.textContent = T('正在上传：', "Uploading: ") + file.name + '…'; }
      const res = await fetch(API('/cwpe/upload?title=' + encodeURIComponent(file.name.slice(0, 60))), {
        method: 'POST', headers: { 'Content-Type': type }, body: file,
      });
      if (!res.ok) {
        let msg = 'HTTP ' + res.status;
        try { const j = await res.json(); if (j && j.error) msg = j.error; } catch { /* ignore */ }
        throw new Error(msg);
      }
      const entry = await res.json();
      const entryId = entry && entry.id ? String(entry.id) : '';
      if (entryId) {
        const list = uploadedList();
        if (!list.includes(entryId)) saveCfg({ cwpeUploaded: list.concat(entryId) });
        state.libFilter = 'fav'; saveCfg({ cwpeLibTab: 'fav' });
      }
      await refreshAll();
      toggleFilter(false);
      if (!entryId) return;
      const pickFresh = () => {
        const all = (state.inventory && state.inventory.wallpapers) || [];
        return all.find(x => String(x.id) === entryId) || null;
      };
      let fresh = pickFresh();
      // 上游清单有 3 秒缓存：刚传完的第一次刷新可能还看不到新条目。
      // 以前这里静默找不到就结束，用户要再选一次文件才行；现在等清单出现再开框选。
      for (let i = 0; !fresh && i < 16 && alive(); i++) {
        await new Promise((r) => setTimeout(r, 250));
        await refreshAll();
        fresh = pickFresh();
      }
      if (!fresh) { showErr(T('上传完成，但壁纸列表还没刷新出来，请稍后重试', "Upload finished, but the wallpaper list hasn't refreshed yet — try again shortly")); return; }
      // 先只打开框选，用户点「完成 / 恢复整张」才真正应用；取消则保持原来的壁纸。
      openCropEditor({ wallpaper: fresh, pending: true });
    } catch (err) {
      showErr(T('上传失败：', "Upload failed: ") + (err && err.message || err));
    }
  }
  async function postUploadDir(body) {
    const res = await fetch(API('/cwpe/upload-dir'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    let out = {};
    try { out = await res.json(); } catch { /* ignore */ }
    return { ok: res.ok && out && out.ok !== false, out };
  }
  async function pickUploadDir() {
    setWarn(T('正在打开目录选择框…', "Opening folder picker…"));
    let picked;
    try {
      picked = await (await fetch(API('/cwpe/pick-folder'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: T('选择上传壁纸的默认保存位置', "Choose the default save location for uploaded wallpapers") }),
      })).json();
    } catch (err) {
      setWarn(T('打不开选择框：', "Couldn't open the picker: ") + (err && err.message || err));
      return;
    }
    if (!picked || !picked.ok) {
      setWarn(picked && picked.error === 'cancelled' ? T('已取消选择', "Selection cancelled") : T('没有选中目录', "No folder selected"));
      return;
    }
    setWarn(T('正在切换保存位置：', "Switching save location: ") + picked.path + '…');
    let r;
    try { r = await postUploadDir({ dir: picked.path, migrate: true }); }
    catch (err) { setWarn(T('切换失败：', "Switch failed: ") + (err && err.message || err)); return; }
    if (!r.ok) { setWarn(T('切换失败：', "Switch failed: ") + (r.out && r.out.error || T('未知错误', "Unknown error"))); return; }
    await refreshAll();
    const moved = r.out && typeof r.out.migrated === 'number' ? r.out.migrated : 0;
    setWarn(T('已切换到：', "Switched to: ") + (r.out.dir || picked.path) + (moved ? T('（迁移了 ', " (") + moved + T(' 个文件）', " files migrated)") : ''));
    setTimeout(() => setWarn(''), 4000);
  }
  async function resetUploadDir() {
    setWarn(T('正在恢复默认保存位置…', "Restoring the default save location…"));
    let r;
    try { r = await postUploadDir({ reset: true, migrate: true }); }
    catch (err) { setWarn(T('恢复失败：', "Restore failed: ") + (err && err.message || err)); return; }
    if (!r.ok) { setWarn(T('恢复失败：', "Restore failed: ") + (r.out && r.out.error || T('未知错误', "Unknown error"))); return; }
    await refreshAll();
    setWarn(T('已恢复默认保存位置：', "Restored the default save location: ") + (r.out.dir || ''));
    setTimeout(() => setWarn(''), 4000);
  }
  let refreshRetry = 0;
  async function refreshAll() {
    const warn = panel && panel.querySelector('#cwpe-warn');
    try {
      const inv = await getJson('/wallpaper-engine/inventory');
      if (!alive() || state.native) return;
      state.inventory = inv;
      try {
        const s = await getJson('/wallpaper-engine/settings');
        state.settings = (s && s.settings) || {};
      } catch { state.settings = {}; }
      if (!alive() || state.native) return;
      refreshRetry = 0;
      if (warn) warn.hidden = true;
      const list = visibleWallpapers();
      const wanted = state.current?.id ?? state.settings.id;
      state.current = list.find(x => x.id === wanted) || list[0] || null;
      render(); syncPlayBtn(); syncFpsRow(); refreshGrid(); updateHero(); syncLibTabs(); syncTitle();
    } catch (err) {
      // 冷启动/重载后的头几秒宿主可能瞬断（Failed to fetch）：先短重试，别急着贴 CSP 胶囊
      if (refreshRetry < 4 && alive() && !state.native) {
        refreshRetry++;
        setTimeout(() => { if (alive()) refreshAll(); }, 350 * refreshRetry);
        return;
      }
      refreshRetry = 0;
      if (warn) { warn.hidden = false; warn.textContent = T('连接壁纸服务失败（127.0.0.1:', "Failed to connect to the wallpaper service (127.0.0.1:") + PORT + T('）：', "): ") + err.message; }
      if (typeof showCspChip === 'function') showCspChip();
    }
  }

  // ── 生命周期 ────────────────────────────────────────────────────────────
  function onVisibility() {
    // 工坊轮询只在面板可见、工坊页签激活时跑；隐藏页立刻停，回前台再拉起。
    if (document.hidden) { wsStopTicker(); }
    else {
      if (wsActive()) {
        wsStartTicker();
        if (ws.needSearch || (!ws.loaded && !ws.loading)) wsSearch(1);
      }
    }
    if (!document.hidden && playback && state.current) {
      // 隐藏期间停掉的转码轮询，回前台后接着等（仅当确实有等待中的副本任务）。
      const h = document.getElementById(LAYER_ID);
      const pv = h && h.querySelector('video');
      if (pv && pv.isConnected && state.fpsBusy) {
        planTranscode(state.current, pv, Number(state.fpsTarget) || 0, playback);
      }
    }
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
    document.querySelectorAll(CONTENT_CHILDREN).forEach((el) => {
      if (el.style.getPropertyValue('background') === 'transparent') el.style.removeProperty('background');
    });
  }
  /** 页面侧的全部痕迹：顺序是先还原 inline（还读得到原值），再删样式表和节点。 */
  function teardownVisuals() {
    stopWallpaper();
    closeCropEditor();
    state.current = null; state.slides.images = []; restoreInlineOverrides(); purgeInlineGlass();
    document.documentElement.classList.remove('cwpe-glass', 'cwpe-on');
    panelEvents?.abort();
    for (const sel of ['#' + LAYER_ID, '#cwpe-chat', '#cwpe-style', '.cwpe-panel', '.cwpe-fab', '#cwpe-fpop', '#cwpe-update-dl']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    panel = null; grid = null; dot = null; state.panelOpen = false;
  }

  /** 壁纸被页面 CSP 挡住的提示胶囊。点它 = 让注入器「先开 bypass 再重载」（裸 reload 是白重载）。 */
  let cspChip = null;
  function showCspChip() {
    window.__CWPE_CSP_BLOCKED__ = true;
    if (cspChip && cspChip.isConnected) return;
    if (!document.body || state.native) return;   // 等守护循环下次调；一键原生下壁纸本来就不该出现
    const b = mk('div', 'cwpe-csp-chip', T('壁纸未加载 · 点此修复', "Wallpaper didn't load · Click to repair"));
    b.title = T('页面在注入之前就加载完了，CSP 挡住了壁纸。点一下重载页面（正在生成的回复会中断）。', "The page finished loading before injection, and CSP blocked the wallpaper. Click to reload the page (replies being generated will be interrupted).");
    b.style.cssText = ['position:fixed', 'left:10px', 'bottom:14px', 'z-index:2147483000', 'padding:4px 10px',
      'border-radius:999px', 'cursor:pointer', 'background:rgba(120,60,20,.72)', 'color:#ffe9d6',
      'font:11px/16px system-ui,"Segoe UI",sans-serif', 'border:1px solid rgba(255,190,120,.45)',
      'box-shadow:0 2px 8px rgba(0,0,0,.35)', 'user-select:none'].join(';');
    b.addEventListener('click', (e) => {
      e.stopPropagation(); b.textContent = T('正在修复…', "Repairing…");
      try {
        if (typeof window.__cwpeHost === 'function') {
          window.__cwpeHost(JSON.stringify({ t: 'repair' }));
          setTimeout(() => { if (b.isConnected && window.__CWPE_CSP_BLOCKED__) b.textContent = T('修复请求已发出…', "Repair request sent…"); }, 2500);
          return;
        }
      } catch { /* ignore */ }
      b.textContent = T('壁纸未加载，请重启 Codex 后再试', "The wallpaper didn't load. Restart Codex and try again.");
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
    if (cspChip) cspChip.textContent = T('壁纸未加载 · 自动修复中…', "Wallpaper didn't load · Auto-repairing…");
    try { window.__cwpeHost(JSON.stringify({ t: 'repair' })); } catch { /* ignore */ }
  }
  function hideCspChip() {
    window.__CWPE_CSP_BLOCKED__ = false;
    if (cspChip) { cspChip.remove(); cspChip = null; }
  }
  /** 原生模式下唯一的入口：与玻璃模式同一颗 36×36 顶栏图标按钮（样式表已随深退场删除，这里用 inline 样式复刻）。 */
  function buildNativeChip() {
    document.querySelectorAll('.cwpe-native-chip, .cwpe-native-chip-tip').forEach((n) => n.remove());
    if (!document.body) return;
    const b = mk('button', 'cwpe-native-chip');
    b.type = 'button';
    b.setAttribute('aria-label', T('壁纸', "Wallpaper"));
    b.innerHTML = ICON.entry;
    imp(b, {
      position: 'fixed', 'z-index': '2147483000', width: '36px', height: '36px', margin: '0', padding: '0',
      border: '0', 'border-radius': '8px', display: 'grid', 'place-items': 'center', background: 'transparent',
      color: 'inherit', cursor: 'pointer', outline: 'none', isolation: 'isolate', transition: 'background 100ms ease',
      '-webkit-app-region': 'no-drag',
    });
    const svg = b.querySelector('svg');
    if (svg) imp(svg, { width: '16px', height: '16px', display: 'block', position: 'relative', 'z-index': '1' });
    let tip = null, tipTimer = 0;
    const hideTip = () => { clearTimeout(tipTimer); if (tip) { tip.remove(); tip = null; } };
    const showTip = () => {
      clearTimeout(tipTimer);
      tipTimer = setTimeout(() => {
        if (!b.isConnected) return;
        const r = b.getBoundingClientRect();
        if (!r.width) return;
        if (!tip) {
          tip = document.createElement('div');
          tip.className = 'cwpe-native-chip-tip';
          tip.setAttribute('role', 'tooltip');
          tip.textContent = T('壁纸', "Wallpaper");
          imp(tip, {
            position: 'fixed', 'z-index': '2147483000', 'pointer-events': 'none', background: 'rgb(31,31,31)',
            color: '#fff', 'border-radius': '16px', padding: '6px 12px', 'font-size': '14px', 'line-height': '18px',
            'font-weight': '430', 'white-space': 'nowrap', 'box-shadow': '0 8px 18px rgba(15,23,42,.2)',
            opacity: '0', transform: 'translateY(-2px)', transition: 'opacity 120ms ease, transform 120ms ease',
          });
          document.body.appendChild(tip);
        }
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let left = Math.round(r.left + r.width / 2 - tw / 2);
        let top = Math.round(r.bottom + 2);
        left = Math.max(8, Math.min(left, innerWidth - tw - 8));
        if (top + th > innerHeight - 8) top = Math.round(r.top - th - 2);
        tip.style.setProperty('left', left + 'px', 'important');
        tip.style.setProperty('top', top + 'px', 'important');
        tip.style.setProperty('opacity', '1', 'important');
        tip.style.setProperty('transform', 'none', 'important');
      }, 280);
    };
    b.onpointerenter = () => { b.style.setProperty('background', 'rgba(31,31,31,.08)', 'important'); showTip(); };
    b.onpointerleave = () => { b.style.setProperty('background', 'transparent', 'important'); hideTip(); };
    b.onpointerdown = hideTip;
    b.onfocus = showTip;
    b.onblur = hideTip;
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); hideTip(); nativeChipRestore(); };
    entryHome().appendChild(b);
    placeEntry(b);
    const tick = () => {
      if (!b.isConnected) { clearInterval(pid); window.removeEventListener('resize', tick); hideTip(); return; }
      if (!document.hidden) placeEntry(b);
    };
    window.addEventListener('resize', tick);
    const pid = setInterval(tick, 1000);
  }
  /** 原生胶囊点击：写回玻璃配置 → 通知宿主解除原生态。
   *  深退场时 DISPOSE 已把定时器/观察器停掉，原地 exitNative 出来的界面是死的；
   *  由注入器重新注入一份新客户端接管页面（旧胶囊在新客户端 boot 时清掉），客户端自身不刷新页面。 */
  function nativeChipRestore() {
    try {
      saveCfg({
        cwpeMode: 'glass',
        cwpeWallpaper: true, glass: true, cwpeRadius: true, cwpeGlassPanels: true,
        cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
      });
    } catch { /* ignore */ }
    try { state.native = false; setNativeFlag(false); } catch { /* ignore */ }
    try { notifyNative(false); } catch { /* ignore */ }
  }
  /** 原生态的配置快照：外观层全关 + cwpeMode=native（下次启动由注入器识别原生，不注入）。 */
  const NATIVE_CFG = {
    cwpeMode: 'native',
    cwpeWallpaper: false, glass: false, cwpeRadius: false, cwpeGlassPanels: false,
    cwpeGlassMsgs: false, cwpeGlassSidebar: false, cwpeGlassTitlebar: false, cwpeGlassComposer: false,
  };
  /** 告诉宿主/注入器「现在是原生」：bridge 立即静默注入器，HTTP latch 让它在下次启动也不再注入。 */
  function notifyNative(on) {
    try { if (typeof window.__cwpeHost === 'function') window.__cwpeHost(JSON.stringify({ t: 'native', on: on !== false })); } catch { /* ignore */ }
    try {
      const body = JSON.stringify({ on: on !== false });
      void fetch(API('/cwpe/native'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
    } catch { /* ignore */ }
  }
  /** 清掉页面节点上由本客户端留下的全部痕迹：类名、data-cwpe-*、--cwpe-* 变量、节点。 */
  function nativeTeardownDom() {
    try { restoreInlineOverrides(); } catch { /* ignore */ }
    try { restoreAllPanelGlass(); } catch { /* ignore */ }
    try { teardownVisuals(); } catch { /* ignore */ }
    const root = document.documentElement;
    const scrub = (el) => {
      if (!el || el.nodeType !== 1) return;
      if (el.classList && el.classList.length) {
        for (const cls of Array.from(el.classList)) if (cls.startsWith('cwpe-')) el.classList.remove(cls);
      }
      if (el.style && el.style.length) {
        for (const prop of Array.from(el.style)) if (prop.startsWith('--cwpe-')) el.style.removeProperty(prop);
      }
      for (const attr of Array.from(el.attributes || [])) {
        if (attr.name.startsWith('data-cwpe')) el.removeAttribute(attr.name);
      }
      for (const key of ['__cwpePanelPrev', '__cwpeBorderPrev', '__cwpeBgForced', '__cwpeBgOrig', '__cwpePlateObs']) {
        try { delete el[key]; } catch { /* ignore */ }
      }
    };
    if (root) scrub(root);
    if (document.body) scrub(document.body);
    for (const el of Array.from(document.querySelectorAll('[class*="cwpe-"], [style*="--cwpe"], [data-cwpe-glass-panel], [data-cwpe-glass-border], [data-cwpe-glass-sub], [data-cwpe-glass-kids]'))) scrub(el);
    // 自己的 UI 节点
    for (const sel of ['#' + LAYER_ID, '#' + STYLE_ID, '#' + CHAT_STYLE_ID, '.cwpe-panel', '.cwpe-fab', '.cwpe-entry', '.cwpe-csp-chip', '.cwpe-native-chip', '.cwpe-native-chip-tip', '#cwpe-fpop', '#cwpe-update-dl', '#cwpe-tip', '#cwpe-probe']) {
      for (const n of Array.from(document.querySelectorAll(sel))) n.remove();
    }
    for (const n of Array.from(document.querySelectorAll('[id^="cwpe-"]'))) n.remove();
    // 悬停层等写在 body 上的内联样式（restoreInlineOverrides 已经还原主体，这里兜底一次）
    if (document.body) {
      if (document.body.__cwpeBgForced === 'set') document.body.style.removeProperty('background');
      document.body.style.removeProperty('background-image');
    }
  }
  /** 删掉本客户端和注入器 bridge 挂在 window 上的入口（注入器自己拆 CDP 绑定）。 */
  function nativeReleaseGlobals() {
    try { window.__CWPE_PANEL_OBSERVER__?.disconnect(); } catch { /* ignore */ }
    unhookRouteChanges();
    for (const k of Object.getOwnPropertyNames(window)) {
      if (/^__cwpe/i.test(k)) { try { delete window[k]; } catch { /* ignore */ } }
    }
  }
  /** 一键原生（深）：客户端整个退场，页面回到没注入过的样子；注入器收到信号后停止注入并断开连接。 */
  function enterNative() {
    const wasNative = cfg().cwpeMode === 'native' && !window.__CWPE_ACTIVE__;
    try { saveCfg(NATIVE_CFG); } catch { /* ignore */ }
    try { setNativeFlag(true); } catch { /* ignore */ }
    try { window.__CWPE_NATIVE__ = true; } catch { /* ignore */ }
    state.native = true;
    notifyNative(true);   // 先发信号：注入器立刻静默，后面拆 DOM 时不会再被兜底重建
    try { window.__CWPE_DISPOSE__?.(); } catch { /* ignore */ }
    try { nativeTeardownDom(); } catch { /* ignore */ }
    nativeReleaseGlobals();
    // 兜底：bridge 断掉后 Chromium 有时把 __cwpeHost 留在 window 上
    try { delete window.__cwpeHost; } catch { /* ignore */ }
    // 深退场清干净后，重新放回唯一的返回入口（与玻璃模式同位的右上 36×36 壁纸入口）
    try { buildNativeChip(); } catch { /* ignore */ }
    return wasNative ? 'already-native' : 'native';
  }
  /** 回到完整外观：壁纸 + 玻璃 + 圆角全开（幂等，重复调用不报错）。 */
  function exitNative() {
    const wasFull = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false && !state.native;
    saveCfg({
      cwpeMode: 'glass',
      cwpeWallpaper: true, glass: true, cwpeRadius: true, cwpeGlassPanels: true,
      cwpeGlassMsgs: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true, cwpeGlassComposer: true,
    }); state.native = false; setNativeFlag(false);
    // 状态先落地，再重建：任一步抛错都不能把「已回到液态玻璃」的标记留在半路
    window.__CWPE_NATIVE__ = false; window.__CWPE_BOOTED__ = true;
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    try { ensureStyle(); } catch { /* ignore */ }
    try { buildUi(); } catch { /* ignore */ }
    // 清单是异步取的：等它回来再兜底渲染一次，否则会停在「面板好了但壁纸没回来」。
    (async () => {
      try { await refreshAll(); } catch { /* ignore */ }
      try { if (!document.getElementById(LAYER_ID) && state.current) render(); } catch { /* ignore */ }
      try { ensurePlates(); glassSyncLater(120); } catch { /* ignore */ }
    })();
    return wasFull ? 'already-wallpaper' : 'wallpaper';
  }
  /** 硬撤（逃生口，只在 CLI 用）：走一键原生的深退场。 */
  function hardTeardown() {
    return enterNative();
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
    setWarn(T('正在打开目录选择框…', "Opening folder picker…"));
    let picked;
    try {
      picked = await (await fetch(API('/cwpe/pick-folder'), { method: 'POST' })).json();
    } catch (err) {
      setWarn(T('打不开选择框：', "Couldn't open the picker: ") + err.message + T('（也可以把路径填进 data/connect.json）', " (you can also put the path in data/connect.json)"));
      return;
    }
    if (!picked || !picked.ok) {
      setWarn(picked && picked.error === 'cancelled' ? T('已取消选择', "Selection cancelled") : T('没有选中目录', "No folder selected"));
      return;
    }
    setWarn(T('正在连接：', "Connecting: ") + picked.path);
    let out;
    try {
      out = await (await fetch(API('/cwpe/connect'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: picked.path }),
      })).json();
    } catch {
      out = { ok: true, restart: true };   // 连上后 host 会主动重启，fetch 断在这里不算失败
    }
    if (out && out.ok === false) { setWarn(T('这个目录用不了：', "That folder can't be used: ") + (out.hint || out.error)); return; }
    setWarn(T('已连接', "Connected") + (out.workshopCount ? T('（', " (") + out.workshopCount + T(' 张壁纸）', " wallpapers)") : '') + T('，壁纸服务重启中…', ", restarting the wallpaper service…"));
    const p = await waitForHost(25000);
    await refreshAll(); await markTutorialDone(); hideTutorial(true);
    setWarn(p && p.connected ? T('壁纸库已连接，点任意一张就能用', "Library connected — pick any wallpaper to use it") : T('服务已回来，但库里还是没有壁纸 —— 检查一下 Steam 里是否装了 Wallpaper Engine', "The service is back, but the library is still empty — check that Wallpaper Engine is installed in Steam"));
    setTimeout(() => setWarn(''), 4000);
  }

  const TUTORIAL_HTML = T(`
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
    </div>`, `
    <div class="cwpe-tut-mask" id="cwpe-tut-mask"></div>
    <div class="cwpe-tut" id="cwpe-tut" role="dialog" aria-label="How to use">
      <div class="cwpe-tut-title">First time here? Let's get your wallpapers connected</div>
      <ol class="cwpe-tut-steps">
        <li><b>Open Steam</b>, make sure Wallpaper Engine is installed, and subscribe to a few wallpapers you like.</li>
        <li>Click "Choose Steam folder" below and pick the folder that <b>contains the steamapps folder</b>.</li>
        <li>Once connected, the wallpaper service restarts by itself (about 5 seconds). Go back to the Wallpaper tab and click any wallpaper to use it.</li>
      </ol>
      <div class="cwpe-tut-actions">
        <button class="cwpe-tut-btn cwpe-tut-primary" data-tut="connect">Choose Steam folder</button>
        <button class="cwpe-tut-btn" data-tut="upload">Upload your own image / video</button>
        <button class="cwpe-tut-btn" data-tut="skip">Got it</button>
      </div>
      <div class="cwpe-tut-note">You can use it without Wallpaper Engine too: upload your own image or video, and glass, corners, and parallax still apply.</div>
    </div>`);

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
        btn.disabled = true; btn.textContent = T('连接中…', "Connecting…");
        await connectLibrary(); btn.disabled = false; btn.textContent = T('选择 Steam 目录', "Choose Steam folder");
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
    if (!p || !alive()) return;
    if (p.tutorialDone && !force) return;   // 用户点过「知道了」
    buildTutorial();
    const info = document.getElementById('cwpe-tut-info');
    if (info && p.libraries && p.libraries.length) {
      const lib = p.libraries.find((l) => l.hasWorkshop || l.hasWallpaperEngine);
      info.textContent = lib ? (T('已发现：', "Found: ") + lib.steamRoot + (lib.workshopCount ? T('（', " (") + lib.workshopCount + T(' 张）', " items)") : '')) : '';
    }
  }

  let resizeFrame = 0;
  let adaptTimer = 0;
  function onResize() {
    if (resizeFrame || state.native) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      panelsDirty = true;
      chromeDirty = true;
      applyChrome();
      ensureNativeEntry();
      if (state.panelOpen) syncSegs();
      applyCropLayer();
      glassSyncLater(400);
      if (adaptTimer) clearTimeout(adaptTimer);
      adaptTimer = setTimeout(() => {
        adaptTimer = 0;
        const host = document.getElementById(LAYER_ID);
        const v = host && host.querySelector('video');
        if (!v || !v.isConnected || !playback || !state.current) return;
        if (effectiveMaxWidth(v.videoWidth, v.videoHeight) === playback.maxw) return;
        planTranscode(state.current, v, Number(state.fpsTarget) || 0, playback);
      }, 900);
    });
  }
  /* ── Steam 创意工坊 ─────────────────────────────────────────── */
  const WS_BASE = '/wallpaper-engine/workshop';
  const WS_SORTS = ['trend', 'mostrecent', 'lastupdated', 'totaluniquesubscribers', 'totalfavorited', 'timecreated'];
  const WS_DAYS = [0, 1, 7, 30, 90, 180, 365];
  const WS_TYPES = ['', 'scene', 'video', 'web', 'gif'];
    const WS_TAGS = ['Anime', 'Game', 'Landscape', 'Nature', 'Sci-Fi', 'Fantasy', 'Cyberpunk', 'Abstract', 'Pixel art', 'Relaxing', 'Music', 'Technology'];
  const WS_TAG_LABEL = { 'Anime': T('动漫', "Anime"), 'Game': T('游戏', "Games"), 'Landscape': T('风景', "Scenery"), 'Nature': T('自然', "Nature"), 'Sci-Fi': T('科幻', "Sci-Fi"), 'Fantasy': T('奇幻', "Fantasy"), 'Cyberpunk': T('赛博朋克', "Cyberpunk"), 'Abstract': T('抽象', "Abstract"), 'Pixel art': T('像素', "Pixel art"), 'Relaxing': T('放松', "Relaxing"), 'Music': T('音乐', "Music"), 'Technology': T('科技', "Technology") };
  const WS_TASK_LABEL = { queued: T('排队中', "Queueing"), authenticating: T('登录中', "Signing in"), downloading: T('下载中', "Downloading"), installing: T('安装中', "Installing"), done: T('已完成', "Done"), failed: T('失败', "Failed") };
  const wsCache = new Map();
  const ws = {
    q: '', sort: 'trend', days: 0, type: '', tags: [],
    items: [], page: 1, total: 0, hasMore: false, truncated: false, loaded: false, loading: false, error: '',
    seq: 0, ctrl: null, searchTimer: 0, needSearch: false,
    tool: null, toolErr: '', toolLoading: false,
    install: { running: false, phase: '', progress: 0, message: '', startedAt: 0, everRunning: false },
    progressBusy: false,
    cred: null, credErr: '', credLoading: false,
    loginOpen: false, loginTab: 'qr', loginErr: '', loginSubmitting: false,
    qr: null, qrSeq: 0, qrBusy: false,
    tasks: [], tasksInit: false, tasksBusy: false, tasksErr: '', tasksSig: '',
    doneSeen: new Set(), starting: new Set(),
    notice: '', noticeKind: 'info', noticeTag: '',
    ticker: 0, nextTasks: 0, nextQr: 0, nextProgress: 0,
  };

  function wsEl(id) {
    return panel ? panel.querySelector('#' + id) : null;
  }
  function wsActive() {
    return !!(alive() && panel && !panel.hidden && state.panelOpen && state.pane === 'wall' && state.libFilter === 'workshop' && !document.hidden);
  }
  function wsErrText(err) {
    const raw = String((err && err.message) || err || T('未知错误', "Unknown error"));
    if (err && err.status === 404) return T('创意工坊服务不可用（后端尚未升级）', "Workshop service unavailable (backend not upgraded)");
    if (/^HTTP 404$/.test(raw)) return T('创意工坊服务不可用（后端尚未升级）', "Workshop service unavailable (backend not upgraded)");
    if (/Failed to fetch|NetworkError|Load failed|ECONNREFUSED/.test(raw)) return T('无法连接壁纸服务（127.0.0.1:9327）', "Cannot reach the wallpaper service (127.0.0.1:9327)");
    return raw;
  }
  async function wsRequest(path, opts) {
    const o = opts || {};
    const init = { method: o.method || 'GET', cache: 'no-store' };
    if (o.body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(o.body);
    }
    let sig = o.signal || null;
    if (typeof AbortSignal !== 'undefined' && AbortSignal.any) {
      try { sig = AbortSignal.any([life, sig || new AbortController().signal]); } catch { /* ignore */ }
    }
    if (sig) init.signal = sig;
    let res;
    try {
      res = await fetch(API(WS_BASE + path), init);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error(T('无法连接壁纸服务（127.0.0.1:9327）', "Cannot reach the wallpaper service (127.0.0.1:9327)"));
    }
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = null; } }
    if (!res.ok) {
      const msg = data && (data.error || data.message);
      const e = new Error(msg ? String(msg) : 'HTTP ' + res.status);
      e.status = res.status;
      throw e;
    }
    return data === null ? {} : data;
  }

  function wsSyncVisible() {
    if (!panel) return;
    const on = state.libFilter === 'workshop';
    const box = wsEl('cwpe-ws');
    if (box) box.hidden = !on;
    if (grid) grid.hidden = on;
    const lh2 = panel.querySelector('.cwpe-lh2');
    if (lh2) lh2.hidden = on;
    if (on) {
      const fpop = document.getElementById('cwpe-fpop');
      if (fpop && !fpop.hidden) toggleFilter(false);
    }
  }
  function wsSyncControls() {
    const sort = wsEl('cwpe-ws-sort'); if (sort) sort.value = ws.sort;
    const days = wsEl('cwpe-ws-days');
    if (days) { days.value = String(ws.days); days.disabled = ws.sort !== 'trend'; }
    const type = wsEl('cwpe-ws-type'); if (type) type.value = ws.type;
  }
  function wsHydrateControls() {
    if (!panel) return;
    const q = wsEl('cwpe-ws-q');
    if (q && q.value !== ws.q) q.value = ws.q;
    wsSyncControls();
    wsBuildTags();
    wsRenderMeta();
    wsRenderAccount();
    wsRenderTasks();
    wsRenderLogin();
    wsRenderNotice();
    const g = wsEl('cwpe-ws-grid');
    if (g) {
      if (ws.loaded || ws.items.length) wsRenderCards(g);
      else g.replaceChildren();
    }
  }
  function wsBuildTags() {
    const box = wsEl('cwpe-ws-tags');
    if (!box) return;
    const frag = document.createDocumentFragment();
    for (const name of WS_TAGS) {
      const on = ws.tags.includes(name);
      const b = mk('button', 'cwpe-ws-chip', WS_TAG_LABEL[name] || name);
      b.type = 'button';
      b.dataset.ws = 'tag'; b.dataset.tag = name;
      b.dataset.on = on ? '1' : '0';
      b.setAttribute('aria-pressed', String(on));
      frag.appendChild(b);
    }
    if (ws.tags.length) {
      const c = mk('button', 'cwpe-ws-chip cwpe-ws-chip--clear', T('清除标签', "Clear tags"));
      c.type = 'button'; c.dataset.ws = 'clear-tags';
      frag.appendChild(c);
    }
    box.replaceChildren(frag);
  }
  function wsRenderNotice() {
    const box = wsEl('cwpe-ws-notice');
    if (!box) return;
    const msg = ws.notice || '';
    box.hidden = !msg;
    box.textContent = msg;
    box.className = 'cwpe-ws-notice' + (msg ? ' cwpe-ws-notice--' + (ws.noticeKind || 'info') : '');
  }
  function wsSetNotice(msg, kind, tag) {
    ws.notice = String(msg || '');
    ws.noticeKind = kind || 'info';
    ws.noticeTag = String(tag || '');
    wsRenderNotice();
  }

  function wsFmtCount(n) {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '';
    if (LANG_EN) {
      if (v >= 1e9) return (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'B';
      if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
      if (v >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
      return String(Math.round(v));
    }
    if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
    if (v >= 10000) return (v / 10000).toFixed(v >= 100000 ? 0 : 1).replace(/\.0$/, '') + '万';
    return String(Math.round(v));
  }
  function wsStatsText(it) {
    if (!it || typeof it !== 'object') return '';
    const parts = [];
    const subs = wsFmtCount(it.subscriptions);
    if (subs) parts.push(T('订阅 ', "Subscribers ") + subs);
    const favs = wsFmtCount(it.favorited);
    if (favs) parts.push(T('收藏 ', "Favorites ") + favs);
    return parts.join(' · ');
  }
  function wsCacheTouch(qs) {
    if (!wsCache.has(qs)) return null;
    const v = wsCache.get(qs);
    wsCache.delete(qs);
    wsCache.set(qs, v);
    return v;
  }
  function wsCachePut(qs, out) {
    wsCache.set(qs, out);
    while (wsCache.size > 16) wsCache.delete(wsCache.keys().next().value);
  }
  function wsQueryString(page) {
    const p = new URLSearchParams();
    const q = String(ws.q || '').trim();
    if (q) p.set('q', q);
    if (ws.type) p.set('type', ws.type);
    p.set('sort', ws.sort || 'trend');
    if (ws.sort === 'trend' && ws.days > 0) p.set('days', String(ws.days));
    p.set('page', String(page));
    for (const t of ws.tags) p.append('tag', t);
    return p.toString();
  }
  function wsApplyPage(out, append) {
    if (append && ws.items.length) {
      const seen = new Set(ws.items.map((x) => String(x && x.id)));
      const add = [];
      for (const it of out.items) {
        const k = String(it && it.id);
        if (k && k !== 'undefined' && k !== 'null' && !seen.has(k)) { seen.add(k); add.push(it); }
      }
      ws.items = ws.items.concat(add);
    } else {
      ws.items = out.items.slice();
    }
    ws.total = out.total || 0;
    ws.hasMore = !!out.hasMore;
    ws.truncated = !!out.truncated;
    ws.loaded = true;
    ws.page = out.page || ws.page;
    ws.error = '';
  }
  function wsSearchNow() {
    if (ws.searchTimer) { clearTimeout(ws.searchTimer); ws.searchTimer = 0; }
    if (wsActive()) wsSearch(1);
    else ws.needSearch = true;
  }
  function wsSearch(page, append) {
    if (!alive()) return;
    if (!append) ws.needSearch = false;
    const pg = Math.max(1, Math.floor(Number(page)) || 1);
    const qs = wsQueryString(pg);
    if (ws.ctrl) { try { ws.ctrl.abort(); } catch { /* ignore */ } ws.ctrl = null; }
    const seq = ++ws.seq;
    const cached = wsCacheTouch(qs);
    if (cached) {
      ws.loading = false;
      wsApplyPage(cached, !!append);
      wsRenderResults();
      return;
    }
    const ctrl = new AbortController();
    ws.ctrl = ctrl;
    ws.loading = true; ws.error = '';
    if (!append) {
      ws.items = []; ws.total = 0; ws.hasMore = false; ws.truncated = false; ws.loaded = false; ws.page = pg;
    }
    wsRenderResults();
    wsRequest('/search?' + qs, { signal: ctrl.signal }).then((data) => {
      if (!alive() || seq !== ws.seq) return;
      ws.loading = false;
      if (ws.ctrl === ctrl) ws.ctrl = null;
      const out = {
        items: Array.isArray(data.items) ? data.items : [],
        total: Math.max(0, Number(data.total) || 0),
        hasMore: !!data.hasMore,
        truncated: !!data.truncated,
        page: Math.max(1, Number(data.page) || pg),
      };
      wsCachePut(qs, out);
      wsApplyPage(out, !!append);
      if (out.truncated) wsSetNotice(T('筛选标签组合过多，结果可能不完整。', "Too many filter tags — results may be incomplete."), 'warn', 'partial');
      else if (data.degraded) wsSetNotice(T('Steam 详情接口未返回完整数据，部分条目缺少统计信息（约 10 秒后重试可恢复）。', "Steam details response was incomplete; some items lack stats (try again in about 10 seconds)."), 'warn', 'partial');
      else if (ws.noticeKind === 'warn' && ws.noticeTag === 'partial') wsSetNotice('');
      wsRenderResults();
    }).catch((err) => {
      if (!alive() || seq !== ws.seq) return;
      if (err && err.name === 'AbortError') return;
      if (ws.ctrl === ctrl) ws.ctrl = null;
      ws.loading = false;
      const msg = wsErrText(err);
      if (append) { wsSetNotice(T('加载更多失败：', "Load more failed: ") + msg, 'error'); wsRenderResults(); }
      else { ws.error = msg; wsRenderResults(); }
    });
  }
  function wsRenderMeta() {
    const box = wsEl('cwpe-ws-meta');
    if (!box) return;
    const frag = document.createDocumentFragment();
    const q = String(ws.q || '').trim();
    let text = '';
    let retry = false;
    let cls = 'cwpe-ws-metatxt';
    if (!ws.items.length && ws.loading) text = T('搜索中…', "Searching…");
    else if (!ws.items.length && ws.error) {
      text = /不可用|unavailable/i.test(ws.error) ? ws.error : (T('搜索失败：', "Search failed: ") + ws.error);
      retry = true; cls += ' cwpe-ws-txt err';
    } else if (!ws.loaded) text = T('输入关键词搜索创意工坊壁纸', "Search Workshop wallpapers");
    else if (!ws.items.length) text = q ? (T('没有匹配「', "No results for \"") + q + T('」的壁纸', "\"")) : T('没有结果', "No results");
    else {
      const shown = ws.items.length;
      const total = ws.total || shown;
      text = total > shown ? (T('已显示 ', "Showing ") + shown + T(' / 约 ', " / about ") + total + T(' 个结果', " results")) : (T('共约 ', "About ") + total + T(' 个结果', " results"));
      if (ws.loading) text += T(' · 加载中…', " · Loading…");
    }
    frag.appendChild(mk('span', cls, text));
    if (retry) {
      const b = mk('button', 'cwpe-tbtn cwpe-ws-retry', T('重试', "Retry"));
      b.type = 'button'; b.dataset.ws = 'retry-search';
      frag.appendChild(b);
    }
    box.replaceChildren(frag);
  }
  function wsRenderCards(g) {
    if (!g) return;
    const frag = document.createDocumentFragment();
    if (!ws.items.length) {
      if (ws.loaded && !ws.error) frag.appendChild(mk('div', 'cwpe-empty', T('没有结果', "No results")));
      g.replaceChildren(frag);
      return;
    }
    for (const it of ws.items) {
      if (!it || it.id === undefined || it.id === null) continue;
      const id = String(it.id);
      const title = String(it.title || (T('物品 ', "Item ") + id));
      const type = String(it.type || '');
      const card = mk('div', 'cwpe-ws-card');
      card.dataset.wsItem = id;
      const thumb = mk('div', 'cwpe-ws-thumb');
      const previewUrl = String(it.previewUrl || '');
      if (previewUrl) {
        const img = document.createElement('img');
        img.className = 'cwpe-pic';
        img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.draggable = false;
        img.addEventListener('error', () => {
          if (img.isConnected) img.remove();
          if (thumb.isConnected && !thumb.querySelector('.cwpe-ws-nophoto')) thumb.appendChild(mk('span', 'cwpe-ws-nophoto', T('无预览', "No preview")));
        });
        img.src = API(WS_BASE + '/preview?u=' + encodeURIComponent(previewUrl));
        thumb.appendChild(img);
      } else {
        thumb.appendChild(mk('span', 'cwpe-ws-nophoto', T('无预览', "No preview")));
      }
      if (TYPE_LABEL[type]) thumb.appendChild(mk('span', 'cwpe-ws-type', TYPE_LABEL[type]));
      const prog = mk('div', 'cwpe-ws-prog');
      prog.hidden = true;
      const bar = mk('div', 'cwpe-ws-prog-bar');
      bar.appendChild(mk('div', 'cwpe-ws-prog-fill'));
      prog.appendChild(bar);
      prog.appendChild(mk('span', 'cwpe-ws-prog-label', ''));
      thumb.appendChild(prog);
      card.appendChild(thumb);
      const info = mk('div', 'cwpe-ws-info');
      const ttl = mk('div', 'cwpe-ws-title', title);
      ttl.title = title;
      info.appendChild(ttl);
      info.appendChild(mk('div', 'cwpe-ws-stats', wsStatsText(it) || '—'));
      const foot = mk('div', 'cwpe-ws-foot');
      const dl = mk('button', 'cwpe-tbtn cwpe-ws-dlbtn', T('下载', "Download"));
      dl.type = 'button';
      dl.dataset.ws = 'download';
      dl.dataset.itemId = id;
      foot.appendChild(dl);
      info.appendChild(foot);
      card.appendChild(info);
      frag.appendChild(card);
    }
    if (ws.hasMore) {
      const more = mk('button', 'cwpe-tbtn cwpe-ws-more', ws.loading ? T('加载中…', "Loading…") : T('加载更多', "Load more"));
      more.type = 'button'; more.dataset.ws = 'more';
      more.disabled = !!ws.loading;
      frag.appendChild(more);
    }
    g.replaceChildren(frag);
  }
  function wsRenderResults() {
    if (!panel) return;
    wsRenderMeta();
    const g = wsEl('cwpe-ws-grid');
    if (g) wsRenderCards(g);
    wsRenderTasks();
    wsSyncCardStates();
  }
  function wsDownloaded(id) {
    const sid = String(id);
    if ((ws.tasks || []).some((t) => t && t.status === 'done' && String(t.itemId) === sid)) return true;
    const list = (state.inventory && state.inventory.wallpapers) || [];
    for (const w of list) {
      const wid = String((w && w.id) || '');
      if (wid === 'up-dir-' + sid || wid.endsWith('-up-dir-' + sid)) return true;
    }
    return false;
  }
  function wsCardState(id) {
    const sid = String(id);
    if (wsDownloaded(sid)) return { state: 'done', label: T('已下载', "Downloaded"), disabled: true, progress: null };
    const task = ws.tasks.find((t) => t && String(t.itemId) === sid && t.status !== 'done' && t.status !== 'failed');
    if (task) {
      const st = String(task.status || '');
      const pct = Math.max(0, Math.min(100, Number(task.progress) || 0));
      const label = WS_TASK_LABEL[st] || T('下载中', "Downloading");
      const overlay = st === 'downloading' && pct > 0 ? pct + '%' : label;
      return {
        state: 'pending',
        label: st === 'downloading' && pct > 0 ? T('下载中 ', "Downloading ") + pct + '%' : label,
        disabled: true,
        progress: st === 'downloading' || st === 'installing' ? pct : 0,
        overlay,
      };
    }
    if (ws.starting.has(sid)) return { state: 'pending', label: T('入队中…', "Queueing…"), disabled: true, progress: null };
    return { state: '', label: T('下载', "Download"), disabled: false, progress: null };
  }
  function wsSyncCardStates() {
    const g = wsEl('cwpe-ws-grid');
    if (!g) return;
    for (const card of g.querySelectorAll('.cwpe-ws-card')) {
      const id = card.dataset.wsItem || '';
      const btn = card.querySelector('[data-ws="download"]');
      if (!btn) continue;
      const st = wsCardState(id);
      btn.textContent = st.label;
      btn.disabled = st.disabled;
      btn.dataset.state = st.state;
      const prog = card.querySelector('.cwpe-ws-prog');
      if (prog) {
        const show = st.progress !== null && st.progress !== undefined;
        prog.hidden = !show;
        if (show) {
          const pct = Math.max(0, Math.min(100, Number(st.progress) || 0));
          const indet = !(pct > 0 && pct < 100);
          prog.classList.toggle('cwpe-ws-prog--indet', indet);
          const fill = prog.querySelector('.cwpe-ws-prog-fill');
          if (fill) fill.style.width = indet ? '30%' : pct + '%';
          const label = prog.querySelector('.cwpe-ws-prog-label');
          if (label) label.textContent = st.overlay || st.label || '';
        }
      }
    }
  }

  function wsRenderAccount() {
    const box = wsEl('cwpe-ws-acct');
    if (!box) return;
    const frag = document.createDocumentFragment();
    const addRow = () => { const r = mk('div', 'cwpe-ws-acctrow'); frag.appendChild(r); return r; };
    const addTxt = (row, text, cls) => { row.appendChild(mk('span', 'cwpe-ws-txt' + (cls ? ' ' + cls : ''), text)); };
    const addBtn = (row, label, act) => {
      const b = mk('button', 'cwpe-ws-acctbtn', label);
      b.type = 'button'; b.dataset.ws = act;
      row.appendChild(b);
      return b;
    };
    const addBar = (row, pct, indet) => {
      const bar = mk('div', 'cwpe-ws-taskbar' + (indet ? ' cwpe-ws-taskbar--indet' : ''));
      const fill = mk('div', 'cwpe-ws-taskfill');
      const v = Math.max(0, Math.min(100, Number(pct) || 0));
      fill.style.width = v > 0 ? v + '%' : '30%';
      bar.appendChild(fill);
      row.appendChild(bar);
    };
    const tr = addRow();
    const tool = ws.tool;
    const inst = ws.install;
    if (!tool && ws.toolErr) {
      addTxt(tr, T('下载工具状态不可用：', "Download tool status unavailable: ") + ws.toolErr, 'err');
      addBtn(tr, T('重试', "Retry"), 'tool-refresh');
    } else if (!tool) addTxt(tr, T('正在检查下载工具…', "Checking download tool…"), 'pending');
    else if (inst.running) {
      addTxt(tr, T('正在安装 DepotDownloader… ', "Installing DepotDownloader… ") + Math.round(Number(inst.progress) || 0) + '%', 'pending');
      addBar(tr, inst.progress, false);
    } else if (!tool.supported) {
      addTxt(tr, T('当前平台没有 DepotDownloader 官方构建，无法下载。', "No official DepotDownloader build is available for this platform — downloads are unavailable."), 'err');
    } else if (!tool.installed) {
      addTxt(tr, T('下载工具：未安装', "Download tool: not installed"), 'warn');
      addBtn(tr, T('直连下载', "Direct download"), 'install-direct');
      addBtn(tr, T('国内加速下载', "Accelerated download (China)"), 'install-auto');
      if (inst.phase === 'failed' && inst.message) addTxt(tr, T('安装失败：', "Installation failed: ") + inst.message, 'err');
    } else {
      addTxt(tr, T('下载工具：已就绪', "Download tool: ready") + (tool.version ? ' (' + tool.version + ')' : ''), 'ok');
      addBtn(tr, T('修复工具', "Repair tool"), 'repair');
      if (ws.toolErr) addTxt(tr, T('工具状态刷新失败：', "Tool status refresh failed: ") + ws.toolErr, 'err');
    }
    const cr = addRow();
    const cred = ws.cred;
    if (!cred && ws.credErr) {
      addTxt(cr, T('账号状态不可用：', "Account status unavailable: ") + ws.credErr, 'err');
      addBtn(cr, T('重试', "Retry"), 'cred-refresh');
    } else if (!cred) addTxt(cr, T('正在检查 Steam 登录状态…', "Checking Steam sign-in status…"), 'pending');
    else {
      if (cred.configured) {
        const verified = cred.verified === true;
        addTxt(cr, (verified ? T('已登录 Steam：', "Signed in to Steam: ") : T('账号已保存·未验证：', "Saved account (unverified): ")) + String(cred.username || ''), verified ? 'ok' : 'warn');
        addBtn(cr, T('清除账号', "Clear account"), 'logout');
        if (cred.lastError) addTxt(cr, T('上次登录失败：', "Last sign-in failed: ") + String(cred.lastError), 'err');
      } else {
        addTxt(cr, T('未登录 Steam', "Not signed in to Steam"), 'warn');
        addBtn(cr, T('扫码登录', "QR sign-in"), 'login-qr');
        addBtn(cr, T('账号密码', "Username & password"), 'login-pw');
      }
      if (ws.credErr) addTxt(cr, T('账号操作失败：', "Account action failed: ") + ws.credErr, 'err');
    }
    box.replaceChildren(frag);
  }
  async function wsRefreshTool() {
    if (!alive()) return;
    ws.toolLoading = true;
    ws.toolErr = '';
    wsRenderAccount();
    try {
      const t = await wsRequest('/download-tool');
      if (!alive()) return;
      ws.tool = (t && typeof t === 'object') ? t : {};
    } catch (err) {
      if (!alive()) return;
      if (err && err.name === 'AbortError') return;
      ws.toolErr = wsErrText(err);
    } finally {
      ws.toolLoading = false;
    }
    if (!alive()) return;
    wsRenderAccount();
    wsSyncCardStates();
  }
  async function wsRefreshCred() {
    if (!alive()) return;
    ws.credLoading = true;
    ws.credErr = '';
    wsRenderAccount();
    try {
      const c = await wsRequest('/credentials');
      if (!alive()) return;
      ws.cred = (c && typeof c === 'object') ? c : { configured: false, username: '' };
    } catch (err) {
      if (!alive()) return;
      if (err && err.name === 'AbortError') return;
      ws.credErr = wsErrText(err);
    } finally {
      ws.credLoading = false;
    }
    if (!alive()) return;
    wsRenderAccount();
    wsSyncCardStates();
  }
  async function wsInstallTool(mode, force) {
    if (!wsActive() || ws.install.running) return;
    ws.install = { running: true, phase: '', progress: 0, message: '', startedAt: Date.now(), everRunning: false };
    wsRenderAccount();
    wsStartTicker();
    ws.nextProgress = 0;
    try {
      await wsRequest('/download-tool/install', { method: 'POST', body: { mode: mode === 'direct' ? 'direct' : 'auto', force: !!force } });
    } catch (err) {
      if (!alive()) return;
      if (err && err.name === 'AbortError') return;
      const msg = wsErrText(err);
      if (/已在进行中/.test(msg)) {
        ws.install.everRunning = true;
      } else {
        ws.install = { running: false, phase: 'failed', progress: 0, message: msg, startedAt: 0, everRunning: false };
        wsRenderAccount();
        wsSetNotice(T('下载工具安装失败：', "Download tool installation failed: ") + msg, 'error');
        return;
      }
    }
    if (!alive()) return;
    wsRenderAccount();
  }
  async function wsPollProgress() {
    if (!alive() || ws.progressBusy || !ws.install.running) return;
    ws.progressBusy = true;
    let done = false;
    try {
      const p = await wsRequest('/download-tool/progress');
      if (!alive()) return;
      const d = p && typeof p === 'object' ? p : {};
      const running = d.running === true;
      const inst = ws.install;
      if (running) {
        inst.everRunning = true;
        inst.phase = String(d.phase || inst.phase || '');
        inst.progress = Number(d.progress) || 0;
        inst.message = String(d.message || '');
        wsRenderAccount();
        return;
      }
      const phase = String(d.phase || '');
      const terminal = phase === 'done' || phase === 'failed';
      if (!inst.everRunning && !terminal) {
        if (Date.now() - (inst.startedAt || 0) < 5000) return;
        ws.install = { running: false, phase: 'failed', progress: 0, message: T('安装未能启动，请重试', "Installation could not start. Please try again."), startedAt: 0, everRunning: false };
        wsRenderAccount();
        wsSetNotice(T('下载工具安装失败：安装未能启动，请重试', "Download tool installation failed: installation could not start. Please try again."), 'error');
        done = true;
        return;
      }
      ws.install = {
        running: false,
        phase: phase || 'done',
        progress: Number(d.progress) || (phase === 'done' ? 100 : 0),
        message: String(d.message || ''),
        startedAt: 0,
        everRunning: true,
      };
      wsRenderAccount();
      if (phase === 'failed') wsSetNotice(T('下载工具安装失败：', "Download tool installation failed: ") + (d.message || T('未知错误', "Unknown error")), 'error');
      else { wsSetNotice(T('下载工具安装完成', "Download tool installed"), 'ok'); wsRefreshTool(); }
      done = true;
    } catch (err) {
      if (!alive() || (err && err.name === 'AbortError')) return;
      // 进度接口瞬断：下一轮继续，超过 5 秒没有跑起来由调用方兜底。
      const inst = ws.install;
      if (inst.running && !inst.everRunning && Date.now() - (inst.startedAt || 0) >= 5000) {
        ws.install = { running: false, phase: 'failed', progress: 0, message: T('安装未能启动，请重试', "Installation could not start. Please try again."), startedAt: 0, everRunning: false };
        wsRenderAccount();
        wsSetNotice(T('下载工具安装失败：安装未能启动，请重试', "Download tool installation failed: installation could not start. Please try again."), 'error');
        done = true;
      }
    } finally {
      ws.progressBusy = false;
    }
    if (done && alive()) wsSyncCardStates();
  }

  function wsQrPending() {
    const q = ws.qr;
    if (!q) return false;
    const st = String(q.status || '');
    return st === 'pending' || st === 'idle' || st === '';
  }
  function wsQrStatusText(qr) {
    if (!qr) return T('正在生成二维码…', "Generating QR code…");
    const st = String(qr.statusText || '');
    if (st === 'connecting') return T('正在连接 Steam…', "Connecting to Steam…");
    let m = /^con(\d+)$/.exec(st);
    if (m) return T('正在连接 Steam…（第 ', "Connecting to Steam… (retry ") + m[1] + T(' 次重试）', ")");
    m = /^retry(\d+)$/.exec(st);
    if (m) return T('连接失败，正在自动重连…（第 ', "Connection failed, reconnecting… (attempt ") + m[1] + T(' 次）', ")");
    if (qr.status === 'expired') return String(qr.error || T('二维码已失效，请点击“刷新二维码”', "QR code expired — click \"Refresh QR code\""));
    if (qr.status === 'error') return String(qr.error || T('获取二维码失败，请稍后重试', "Failed to get a QR code — try again shortly"));
    if (qr.status === 'success') return T('扫码成功', "QR sign-in confirmed");
    if (qr.status === 'pending') return (Array.isArray(qr.qr) && qr.qr.length) ? T('等待扫码…', "Waiting for scan…") : T('正在生成二维码…', "Generating QR code…");
    return T('正在生成二维码…', "Generating QR code…");
  }
  function wsRenderLogin() {
    const dlg = wsEl('cwpe-ws-login');
    if (!dlg) return;
    dlg.hidden = !ws.loginOpen;
    if (!ws.loginOpen) return;
    const isQr = ws.loginTab === 'qr';
    for (const b of dlg.querySelectorAll('.cwpe-ws-dlgtab')) {
      const on = b.getAttribute('data-ws') === (isQr ? 'login-tab-qr' : 'login-tab-pw');
      b.dataset.on = on ? '1' : '0';
      b.setAttribute('aria-selected', String(on));
    }
    const qrw = dlg.querySelector('#cwpe-ws-qrw'); if (qrw) qrw.hidden = !isQr;
    const pww = dlg.querySelector('#cwpe-ws-pww'); if (pww) pww.hidden = isQr;
    const err = dlg.querySelector('#cwpe-ws-loginerr');
    if (err) { err.hidden = !ws.loginErr; err.textContent = ws.loginErr || ''; }
    const qr = ws.qr || null;
    const canvas = dlg.querySelector('#cwpe-ws-qr');
    if (canvas) {
      const lines = qr && Array.isArray(qr.qr) ? qr.qr : [];
      if (!lines.length) {
        canvas.hidden = true;
        canvas.width = 0;
        canvas.height = 0;
        canvas.dataset.qrSig = '';
      } else {
        const rows = lines.length;
        const cols = lines.reduce((m, l) => Math.max(m, Math.ceil(String(l).length / 2)), 0);
        const sig = rows + ':' + cols + ':' + lines.join('\n');
        if (canvas.dataset.qrSig !== sig) {
          const scale = Math.max(2, Math.min(8, Math.floor(240 / Math.max(1, cols))));
          canvas.width = cols * scale;
          canvas.height = rows * scale;
          const c2d = canvas.getContext('2d');
          if (c2d) {
            c2d.fillStyle = '#fff';
            c2d.fillRect(0, 0, canvas.width, canvas.height);
            c2d.fillStyle = '#000';
            for (let y = 0; y < rows; y++) {
              const line = String(lines[y] || '');
              for (let x = 0; x < cols; x++) {
                if (line.slice(x * 2, x * 2 + 2).indexOf('█') !== -1) c2d.fillRect(x * scale, y * scale, scale, scale);
              }
            }
          }
          canvas.dataset.qrSig = sig;
        }
        canvas.hidden = false;
      }
    }
    const st = dlg.querySelector('#cwpe-ws-qrstatus');
    if (st) st.textContent = wsQrStatusText(qr);
    const submit = dlg.querySelector('[data-ws="login-submit"]');
    if (submit) { submit.disabled = !!ws.loginSubmitting; submit.textContent = ws.loginSubmitting ? T('登录中…', "Signing in…") : T('登录', "Sign in"); }
  }
  function wsApplyQr(data) {
    const prev = ws.qr || {};
    const d = data || {};
    ws.qr = {
      status: String(d.status || 'pending'),
      qr: Array.isArray(d.qr) ? d.qr : (Array.isArray(prev.qr) ? prev.qr : null),
      username: String(d.username || ''),
      error: String(d.error || ''),
      statusText: String(d.statusText || ''),
    };
    if (ws.qr.status === 'success') {
      const who = ws.qr.username;
      ws.qr = null; ws.loginOpen = false; ws.loginErr = ''; ws.qrBusy = false;
      wsRenderLogin();
      wsSetNotice(T('扫码成功，已登录 Steam', "Signed in to Steam") + (who ? T('：', ": ") + who : ''), 'ok');
      wsRefreshCred();
      wsRefreshTool();
      return;
    }
    wsRenderLogin();
  }
  async function wsQrStart() {
    if (!wsActive()) return;
    const seq = ++ws.qrSeq;
    ws.qr = { status: 'idle', qr: null, username: '', error: '', statusText: 'connecting' };
    ws.qrBusy = false;
    wsRenderLogin();
    try {
      const data = await wsRequest('/login/qr/start', { method: 'POST' });
      if (!alive() || seq !== ws.qrSeq) return;
      wsApplyQr(data || {});
    } catch (err) {
      if (!alive() || seq !== ws.qrSeq) return;
      if (err && err.name === 'AbortError') return;
      ws.qr = { status: 'error', qr: null, username: '', error: wsErrText(err), statusText: '' };
      wsRenderLogin();
    }
  }
  async function wsPollQr() {
    if (!alive() || ws.qrBusy || !wsQrPending()) return;
    const seq = ws.qrSeq;
    ws.qrBusy = true;
    try {
      const data = await wsRequest('/login/qr/status');
      if (!alive() || seq !== ws.qrSeq) return;
      wsApplyQr(data || {});
    } catch (err) {
      if (!alive() || seq !== ws.qrSeq) return;
      if (err && err.name === 'AbortError') return;
      ws.qr = { status: 'error', qr: null, username: '', error: wsErrText(err), statusText: '' };
      wsRenderLogin();
    } finally {
      if (seq === ws.qrSeq) ws.qrBusy = false;
    }
  }
  async function wsQrRefresh() {
    if (!wsActive()) return;
    ws.qrSeq++; ws.qrBusy = false;
    try { await wsRequest('/login/qr/cancel', { method: 'POST' }); } catch { /* ignore */ }
    if (!alive() || !ws.loginOpen || ws.loginTab !== 'qr') return;
    wsQrStart();
  }
  function wsOpenLogin(tab) {
    if (!wsActive()) return;
    ws.loginOpen = true;
    ws.loginTab = tab === 'pw' ? 'pw' : 'qr';
    ws.loginErr = ''; ws.loginSubmitting = false;
    ws.qr = null; ws.qrBusy = false; ws.qrSeq++;
    wsRenderLogin();
    wsStartTicker();
    if (ws.loginTab === 'qr') wsQrStart();
    else setTimeout(() => {
      if (!alive() || !ws.loginOpen) return;
      const u = wsEl('cwpe-ws-user');
      if (u) u.focus({ preventScroll: true });
    }, 0);
  }
  function wsCloseLogin(cancel) {
    const wasQr = ws.loginOpen && ws.loginTab === 'qr';
    ws.loginOpen = false;
    ws.qr = null; ws.qrSeq++; ws.qrBusy = false; ws.loginErr = ''; ws.loginSubmitting = false;
    wsRenderLogin();
    if (cancel && wasQr) {
      try { wsRequest('/login/qr/cancel', { method: 'POST' }).catch(() => {}); } catch { /* ignore */ }
    }
  }
  async function wsSaveCreds() {
    if (!wsActive() || ws.loginSubmitting) return;
    const u = wsEl('cwpe-ws-user');
    const p = wsEl('cwpe-ws-pass');
    const username = u ? String(u.value || '').trim() : '';
    const password = p ? String(p.value || '') : '';
    if (!username) { ws.loginErr = T('请填写 Steam 用户名', "Please enter your Steam username"); wsRenderLogin(); return; }
    if (!password) { ws.loginErr = T('请填写 Steam 密码', "Please enter your Steam password"); wsRenderLogin(); return; }
    ws.loginSubmitting = true; ws.loginErr = '';
    wsRenderLogin();
    try {
      const out = await wsRequest('/credentials', { method: 'POST', body: { username, password } });
      if (!alive()) return;
      ws.loginSubmitting = false;
      ws.loginOpen = false;
      if (p) p.value = '';
      wsSetNotice(T('已保存 Steam 账号：', "Saved Steam account: ") + String((out && out.username) || username), 'ok');
      wsRenderLogin();
      wsRefreshCred();
      wsRefreshTool();
    } catch (err) {
      if (!alive()) return;
      if (err && err.name === 'AbortError') return;
      ws.loginSubmitting = false;
      ws.loginErr = wsErrText(err);
      wsRenderLogin();
    }
  }
  async function wsLogout() {
    if (!wsActive()) return;
    wsSetNotice('');
    try {
      await wsRequest('/credentials', { method: 'DELETE' });
      if (!alive()) return;
      ws.cred = { configured: false, username: '', verified: false };
      ws.credErr = '';
      wsSetNotice(T('已清除已保存的 Steam 账号', "Saved Steam account cleared"), 'ok');
      wsRenderAccount();
    } catch (err) {
      if (!alive() || (err && err.name === 'AbortError')) return;
      wsSetNotice(T('清除账号失败：', "Failed to clear account: ") + wsErrText(err), 'error');
    }
  }

  function wsRenderTasks() {
    const box = wsEl('cwpe-ws-dl');
    if (!box) return;
    const active = document.activeElement;
    if (active && active.matches && active.matches('[data-guard-input]')) return false;
    const gvals = new Map();
    box.querySelectorAll('.cwpe-ws-task').forEach((row) => {
      const inp = row.querySelector('[data-guard-input]');
      if (inp && inp.value) gvals.set(row.dataset.taskId || '', inp.value);
    });
    const frag = document.createDocumentFragment();
    if (ws.tasksErr) frag.appendChild(mk('div', 'cwpe-ws-error', T('下载任务状态不可用：', "Download task status unavailable: ") + ws.tasksErr));
    for (const t of ws.tasks) {
      if (!t) continue;
      const id = String(t.id);
      const st = String(t.status || '');
      const pct = Math.max(0, Math.min(100, Number(t.progress) || 0));
      const row = mk('div', 'cwpe-ws-task');
      row.dataset.taskId = id;
      const top = mk('div', 'cwpe-ws-tasktop');
      const title = mk('span', 'cwpe-ws-tasktitle', String(t.title || (T('物品 ', "Item ") + (t.itemId || id))));
      title.title = title.textContent;
      top.appendChild(title);
      let statusTxt = WS_TASK_LABEL[st] || st || T('等待中', "Waiting");
      if (st === 'downloading' && pct > 0) statusTxt += ' ' + pct + '%';
      top.appendChild(mk('span', 'cwpe-ws-taskstatus', statusTxt));
      row.appendChild(top);
      if (st === 'queued' || st === 'authenticating' || st === 'downloading' || st === 'installing') {
        const bar = mk('div', 'cwpe-ws-taskbar' + (pct > 0 ? '' : ' cwpe-ws-taskbar--indet'));
        const fill = mk('div', 'cwpe-ws-taskfill');
        if (pct > 0) fill.style.width = pct + '%';
        bar.appendChild(fill);
        row.appendChild(bar);
      }
      if (t.errorMsg) row.appendChild(mk('div', 'cwpe-ws-error', String(t.errorMsg)));
      else if (st === 'failed') row.appendChild(mk('div', 'cwpe-ws-error', T('下载失败', "Download failed")));
      if (t.guard && t.guard.message) {
        const g = mk('div', 'cwpe-ws-guard');
        g.appendChild(mk('div', 'cwpe-ws-guardmsg', String(t.guard.message || T('需要 Steam Guard 验证码', "Steam Guard code required"))));
        const inp = document.createElement('input');
        inp.className = 'cwpe-ws-input'; inp.type = 'text'; inp.placeholder = T('Steam Guard 验证码', "Steam Guard code");
        inp.autocomplete = 'one-time-code'; inp.spellcheck = false;
        inp.setAttribute('data-guard-input', '1');
        inp.setAttribute('aria-label', T('Steam Guard 验证码', "Steam Guard code"));
        g.appendChild(inp);
        const gb = mk('button', 'cwpe-tbtn', T('提交验证码', "Submit code"));
        gb.type = 'button'; gb.dataset.ws = 'guard'; gb.dataset.taskId = id;
        g.appendChild(gb);
        row.appendChild(g);
      }
      const acts = mk('div', 'cwpe-ws-taskact');
      const addAct = (action, label) => {
        const b = mk('button', 'cwpe-tbtn', label);
        b.type = 'button'; b.dataset.ws = action; b.dataset.taskId = id;
        acts.appendChild(b);
      };
      if (st === 'failed') { addAct('retry', T('重试', "Retry")); addAct('remove', T('移除', "Remove")); }
      else if (st === 'done') addAct('remove', T('移除', "Remove"));
      else if (st === 'queued' || st === 'authenticating' || st === 'downloading') addAct('cancel', T('取消', "Cancel"));
      else if (st === 'installing') { addAct('cancel', T('取消', "Cancel")); }
      row.appendChild(acts);
      frag.appendChild(row);
    }
    box.replaceChildren(frag);
    box.hidden = !(ws.tasks.length || ws.tasksErr);
    if (gvals.size) {
      box.querySelectorAll('.cwpe-ws-task').forEach((row) => {
        const v = gvals.get(row.dataset.taskId || '');
        if (!v) return;
        const inp = row.querySelector('[data-guard-input]');
        if (inp) inp.value = v;
      });
    }
    return true;
  }
  /** 下载任务签名：覆盖所有展示字段与顺序；签名不变就不重建 DOM、不全卡扫描。 */
  function wsTasksSig(list) {
    return list.map((t) => {
      if (!t) return '';
      const g_kind = t.guard && t.guard.kind != null ? String(t.guard.kind) : '';
      const g_msg = t.guard && t.guard.message != null ? String(t.guard.message) : '';
      return [t.id, t.itemId, t.status, t.progress, t.title, t.errorMsg, t.errorCode, g_kind, g_msg].join('\u0001');
    }).join('\u0002');
  }
  async function wsPollTasks() {
    if (!alive() || ws.tasksBusy) return;
    ws.tasksBusy = true;
    let changed = false;
    try {
      const data = await wsRequest('/downloads');
      if (!alive()) return;
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      const first = !ws.tasksInit;
      ws.tasksInit = true;
      ws.tasks = tasks;
      const hadErr = !!ws.tasksErr;
      ws.tasksErr = '';
      const sig = wsTasksSig(tasks);
      if (hadErr || sig !== ws.tasksSig) { ws.tasksSig = sig; changed = true; }
      const fresh = [];
      for (const t of tasks) {
        if (!t || t.status !== 'done') continue;
        const k = String(t.id);
        if (!ws.doneSeen.has(k)) { ws.doneSeen.add(k); if (!first) fresh.push(t); }
      }
      if (fresh.length) {
        const names = fresh.map((t) => String(t.title || ('#' + t.itemId))).join(T('、', ", "));
        wsSetNotice(T('下载完成：', "Download complete: ") + names + T('（已刷新壁纸库）', " (library refreshed)"), 'ok');
        try { await refreshAll(); } catch { /* ignore */ }
      }
    } catch (err) {
      if (!alive()) return;
      if (err && err.name === 'AbortError') return;
      const msg = wsErrText(err);
      if (ws.tasksErr !== msg) { ws.tasksErr = msg; ws.tasksSig = ''; changed = true; }
    } finally {
      ws.tasksBusy = false;
    }
    if (!alive() || !changed) return;
    // 输入框聚焦时 wsRenderTasks 不重建；重置签名让下一拍补渲染（保留输入值）。
    if (!wsRenderTasks()) ws.tasksSig = '';
    wsSyncCardStates();
  }
  async function wsTaskAction(action, id, extra) {
    if (!wsActive()) return;
    const num = Number(id);
    if (!num) return;
    const body = Object.assign({ id: num }, extra || {});
    wsSetNotice('');
    try {
      await wsRequest('/downloads/' + action, { method: 'POST', body });
    } catch (err) {
      if (!alive() || (err && err.name === 'AbortError')) return;
      wsSetNotice(T('操作失败：', "Action failed: ") + wsErrText(err), 'error');
    }
    if (alive()) wsPollTasks();
  }
  async function wsDownload(itemId) {
    if (!wsActive()) return;
    const id = String(itemId || '');
    if (!/^\d{1,20}$/.test(id)) { wsSetNotice(T('无效的创意工坊物品 ID', "Invalid Workshop item ID"), 'error'); return; }
    if (ws.starting.has(id) || wsDownloaded(id)) return;
    if (ws.tasks.some((t) => t && String(t.itemId) === id && t.status !== 'done' && t.status !== 'failed')) return;
    ws.starting.add(id);
    wsSyncCardStates();
    wsSetNotice('');
    const it = ws.items.find((x) => x && String(x.id) === id);
    const title = String((it && it.title) || ('workshop-' + id));
    try {
      await wsRequest('/download', { method: 'POST', body: { itemId: id, title } });
      if (!alive()) return;
      wsSetNotice(T('已加入下载队列：', "Added to download queue: ") + title, 'ok');
    } catch (err) {
      if (!alive() || (err && err.name === 'AbortError')) return;
      ws.starting.delete(id);
      wsSetNotice(T('下载失败：', "Download failed: ") + wsErrText(err), 'error');
      wsSyncCardStates();
      return;
    }
    ws.starting.delete(id);
    if (!alive()) return;
    ws.nextTasks = 0;
    wsPollTasks();
    wsSyncCardStates();
  }

  function wsTick() {
    if (!alive() || !wsActive()) { wsStopTicker(); return; }
    const now = Date.now();
    if (now >= ws.nextTasks) {
      // 只有真正在下载/登录（或等待 Steam Guard 输入）时才快速轮询；排队/安装阶段降频。
      const busy = ws.tasks.some((t) => t && (t.status === 'downloading' || t.status === 'authenticating'
        || (t.guard && t.status !== 'done' && t.status !== 'failed')));
      const slow = ws.tasks.some((t) => t && (t.status === 'queued' || t.status === 'installing'));
      ws.nextTasks = now + (busy ? 700 : slow ? 2500 : 2000);
      wsPollTasks();
    }
    if (ws.install.running && now >= ws.nextProgress) { ws.nextProgress = now + 500; wsPollProgress(); }
    if (ws.loginOpen && ws.loginTab === 'qr' && wsQrPending() && now >= ws.nextQr) { ws.nextQr = now + 1500; wsPollQr(); }
  }
  function wsStartTicker() {
    if (!alive() || ws.ticker || !wsActive()) return;
    ws.nextTasks = 0; ws.nextQr = 0; ws.nextProgress = 0;
    ws.ticker = setInterval(wsTick, 250);
    timers.add(ws.ticker);
    wsTick();
  }
  function wsStopTicker() {
    if (!ws.ticker) return;
    clearInterval(ws.ticker);
    timers.delete(ws.ticker);
    ws.ticker = 0;
  }
  function wsOnShow() {
    if (!alive() || !wsActive()) return;
    wsHydrateControls();
    if (ws.needSearch || (!ws.loaded && !ws.loading)) wsSearch(1);
    if (!ws.tool && !ws.toolLoading) wsRefreshTool();
    if (!ws.cred && !ws.credLoading) wsRefreshCred();
    wsStartTicker();
  }
  function wsOnHide() {
    wsStopTicker();
    if (ws.loginOpen || ws.qr) wsCloseLogin(true);
    if (ws.ctrl) { try { ws.ctrl.abort(); } catch { /* ignore */ } ws.ctrl = null; }
    if (ws.loading) { ws.loading = false; ws.needSearch = true; }
    if (ws.searchTimer) { clearTimeout(ws.searchTimer); ws.searchTimer = 0; ws.needSearch = true; }
  }
  function wsDispose() {
    wsStopTicker();
    if (ws.searchTimer) { clearTimeout(ws.searchTimer); ws.searchTimer = 0; }
    if (ws.ctrl) { try { ws.ctrl.abort(); } catch { /* ignore */ } ws.ctrl = null; }
    ws.qrSeq++;
  }
  function onPanelChange(e) {
    const t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'cwpe-ws-sort') {
      ws.sort = WS_SORTS.includes(t.value) ? t.value : 'trend';
      wsSyncControls();
      wsSearchNow();
    } else if (t.id === 'cwpe-ws-days') {
      const v = Number(t.value);
      ws.days = WS_DAYS.includes(v) ? v : 0;
      wsSearchNow();
    } else if (t.id === 'cwpe-ws-type') {
      ws.type = WS_TYPES.includes(t.value) ? t.value : '';
      wsSearchNow();
    }
  }
  function onWorkshopKeydown(e) {
    const t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'cwpe-ws-q' && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      wsSearchNow();
    } else if ((t.id === 'cwpe-ws-user' || t.id === 'cwpe-ws-pass') && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      wsSaveCreds();
    }
  }
  function onWorkshopClick(el, e) {
    const act = el.getAttribute('data-ws') || '';
    if (act === 'tag') {
      e.preventDefault();
      const name = el.dataset.tag || '';
      if (!name) return;
      ws.tags = ws.tags.includes(name) ? ws.tags.filter((x) => x !== name) : ws.tags.concat(name);
      wsBuildTags();
      wsSearch(1);
      return;
    }
    if (act === 'clear-tags') { e.preventDefault(); ws.tags = []; wsBuildTags(); wsSearch(1); return; }
    if (act === 'retry-search') { wsSearch(1); return; }
    if (act === 'more') { if (!ws.loading && ws.hasMore) wsSearch(ws.page + 1, true); return; }
    if (act === 'download') { wsDownload(el.dataset.itemId || ''); return; }
    if (act === 'install-direct') { wsInstallTool('direct', false); return; }
    if (act === 'install-auto') { wsInstallTool('auto', false); return; }
    if (act === 'repair') { wsInstallTool('auto', true); return; }
    if (act === 'tool-refresh') { wsRefreshTool(); return; }
    if (act === 'cred-refresh') { wsRefreshCred(); return; }
    if (act === 'login-qr') { wsOpenLogin('qr'); return; }
    if (act === 'login-pw') { wsOpenLogin('pw'); return; }
    if (act === 'login-tab-qr') {
      if (ws.loginTab !== 'qr') {
        ws.loginTab = 'qr'; ws.loginErr = ''; ws.qr = null; ws.qrBusy = false; ws.qrSeq++;
        wsRenderLogin();
        wsStartTicker();
        wsQrStart();
      }
      return;
    }
    if (act === 'login-tab-pw') {
      ws.loginTab = 'pw'; ws.loginErr = '';
      wsRenderLogin();
      const u = wsEl('cwpe-ws-user');
      if (u) u.focus({ preventScroll: true });
      return;
    }
    if (act === 'login-cancel') { wsCloseLogin(true); return; }
    if (act === 'qr-refresh') { wsQrRefresh(); return; }
    if (act === 'login-submit') { wsSaveCreds(); return; }
    if (act === 'logout') { wsLogout(); return; }
    if (act === 'cancel' || act === 'retry' || act === 'remove') { wsTaskAction(act, el.dataset.taskId || ''); return; }
    if (act === 'guard') {
      const row = el.closest('.cwpe-ws-task');
      const inp = row ? row.querySelector('[data-guard-input]') : null;
      const code = inp ? String(inp.value || '').trim() : '';
      if (!code) {
        wsSetNotice(T('请输入 Steam Guard 验证码', "Please enter the Steam Guard code"), 'error');
        if (inp) inp.focus();
        return;
      }
      wsTaskAction('guard', el.dataset.taskId || '', { code });
      return;
    }
  }

  window.__CWPE_DISPOSE__ = () => {
    if (life.aborted) return;
    lifetime.abort();
    try { wsDispose(); } catch { /* ignore */ }
    try { cancelOnlineSearch(); } catch { /* ignore */ }
    for (const timer of timers) clearInterval(timer);
    for (const timer of [chromeSettle, switchTimer, glassTimer, tipTimer, updateLabelTimer, contentFrame, searchTimer, persistTimer]) clearTimeout(timer);
    for (const frame of [easeRaf, appearanceFrame, sideFrame, switchFrame, resizeFrame]) cancelAnimationFrame(frame);
    try { flushCfgWrite(); flushPersist(); } catch { /* ignore */ }
    themeObserver?.disconnect(); themeObserver = null; themeWatchArmed = false;
    panelObserver?.disconnect();
    sideObs?.disconnect();
    parallaxHost()?.__cwpePlateObs?.disconnect();
    panelEvents?.abort();
    document.documentElement?.classList.remove('cwpe-switching');
    stopWallpaper();
    closeRenameDialog();
    closeCropEditor();
    hideTutorial();
    nativeEntry?.remove();
    document.getElementById('cwpe-fpop')?.remove();
    document.getElementById('cwpe-tip')?.remove();
    hdrObs?.disconnect(); hdrObs = null; hdrObsEl = null;
    window.__CWPE_ROUTE_SYNC__ = null;
  };
  function boot() {
    if (!alive()) return;
    if (document.readyState !== 'complete' || !document.body) { setTimeout(boot, 300); return; }
    // 原生态：注入器本不该把客户端送进来（页面导航残留的新文档脚本可能晚到），
    // 兜底识别后一声不吭地退出：不改 DOM、不建样式、不装 UI，只把注入器静默。
    const bootCfg = cfg();
    if (bootCfg.cwpeMode === 'native' || nativeWanted()) {
      try { setNativeFlag(true); } catch { /* ignore */ }
      state.native = true;
      notifyNative(true);
      try { delete window.__cwpeHost; } catch { /* ignore */ }
      return;
    }
    // 文档创建时还没有根节点，必须在此补记版本，避免同版补注入。
    if (KEY) document.documentElement.setAttribute('data-cwpe-client', KEY);
    const leftover = document.getElementById('cwpe-probe');   // 旧版调试注入的探针残留
    if (leftover) leftover.remove();
    document.querySelectorAll('.cwpe-native-chip, .cwpe-native-chip-tip').forEach((n) => n.remove());   // 从原生切回后旧入口的残影
    dropObsoleteKeys();
    const c0 = cfg();
    state.filterType = c0.cwpeFilterType || '';
    state.filterRating = c0.cwpeFilterRating || '';
    state.query = c0.cwpeFilterQuery || '';
    const savedLibTab = c0.cwpeLibTab === 'up' ? 'fav' : c0.cwpeLibTab;
    state.libFilter = ['fav', 'online', 'workshop'].includes(savedLibTab) ? savedLibTab : 'all';
    window.__CWPE_RESTORE_NATIVE__ = enterNative; window.__CWPE_RESTORE_WALLPAPER__ = exitNative;
    window.__CWPE_HARD_TEARDOWN__ = hardTeardown;
    window.__CWPE_CSP_CHIP__ = (on) => { if (on) { showCspChip(); return 'shown'; } hideCspChip(); return 'hidden'; };
    window.__CWPE_DEBUG__ = {
      panels: () => ({ marked: document.querySelectorAll('[data-cwpe-glass-panel]').length, native: state.native, glass: cfg().glass }),
      glassify: () => { glassifyPanels(true); return 'ran'; },
      restorePanels: () => { restoreAllPanelGlass(); return 'restored'; },
      connect: () => connectLibrary(),
      tutorial: () => { tutorialChecked = false; maybeShowTutorial(true); return 'shown'; },
      preflight: () => fetchPreflight(),
      adapt: () => {
        const v = document.querySelector('#cwpe-layer video');
        return {
          play: playback ? { maxw: playback.maxw, layer: playback.layer && playback.layer.id } : null,
          cur: state.current && state.current.id, native: state.native,
          eff: v ? effectiveMaxWidth(v.videoWidth, v.videoHeight) : null,
          vw: v && v.videoWidth, iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio,
          depth: clampNum(cfg().cwpeParallaxDepth, 0, 120, 60), cap: Number(state.fpsTarget) || 0,
        };
      },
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
    window.addEventListener('resize', onResize, { signal: life });
    window.addEventListener('storage', e => { if (!e.key || e.key === CFG_KEY) { cfgReload(); try { ensureStyle(); } catch { /* ignore */ } } }, { signal: life });
    window.__CWPE_APPLY_CONFIG__ = () => {
      cfgReload();
      const c = cfg();
      window.__CWPE_NATIVE__ = c.cwpeWallpaper === false && c.glass === false && c.cwpeRadius === false;
      ensureStyle(); refreshAll();
      return 'applied';
    };
    {
      const c0 = cfg();
      if (c0.cwpeWallpaper === false && c0.glass === false && c0.cwpeRadius === false) {
        saveCfg({ cwpeWallpaper: true, glass: true, cwpeRadius: true, cwpeGlassPanels: true, cwpeGlassMsgs: true, cwpeGlassComposer: true, cwpeGlassSidebar: true, cwpeGlassTitlebar: true });
      }
    }
    window.__CWPE_NATIVE__ = false;
    startOfficialThemeWatch();
    state.fpsTarget = fpsTargetFrom(cfg().cwpeWallpaperFps); ensureStyle(); buildUi(); refreshAll(); startParallax(); ensureNativeEntry();
    if (state.libFilter === 'online') searchOnline(1);
    document.addEventListener('visibilitychange', onVisibility, { signal: life });
    window.__CWPE_BOOTED__ = true; startDomGuard(); startPanelObserver(); hookRouteChanges();
    setTimeout(() => { if (alive()) maybeShowTutorial(); }, 1200);
    setTimeout(() => {
      if (!alive()) return;
      void autoPrepareOnOpen();
      every(() => { if (!document.hidden) void syncUpdateStatus(); }, 10000);
    }, 2000);
    // 首屏若因瞬断没拉到清单（state.current 仍为空），补一次，不让壁纸干等 12 秒健康心跳
    setTimeout(() => { if (alive() && !state.current && !state.native && !window.__CWPE_CSP_BLOCKED__) refreshAll(); }, 2500);
  }

  let guardStarted = false;
  function startDomGuard() {
    if (guardStarted) return;
    guardStarted = true;
    let guardBeat = 0;
    markGlassFlags();   // 首拍立即报告一次；之后每 10 拍（约 30s）兜底，其余靠 DOM 自愈与变更观察
    every(() => {
      if (!document.body || state.native) return;   // 一键原生：别把刚撤掉的按钮和壁纸层补回来
      guardBeat++;
      if (window.__CWPE_CSP_BLOCKED__) {
        if (!document.querySelector('.cwpe-csp-chip')) showCspChip();
        else autoRepair();   // 胶囊在：若当时 __cwpeHost 还没绑定，这里补发修复请求（内部 30s 节流）
      }
      if (!panel?.isConnected) {
        gridDirty = true; buildUi(); syncPlayBtn(); syncTitle();
      }
      ensureNativeEntry();
      if (guardBeat % 10 === 0) markGlassFlags();
      if (state.current && !document.getElementById(LAYER_ID)) render();
      if (!state.current && !window.__CWPE_CSP_BLOCKED__ && cfg().cwpeWallpaper !== false && Date.now() - (window.__cwpeLastRefreshTry || 0) > 6000) {
        window.__cwpeLastRefreshTry = Date.now();
        refreshAll();
      }
    }, 3000);
  }

  if (document.readyState === 'complete') {
    boot();
  } else {
    window.addEventListener('load', boot, { once: true, signal: life });
  }
})();
