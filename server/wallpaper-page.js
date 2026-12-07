// 注入到 Codex 页面的壁纸客户端（由 injector.mjs 通过 CDP 注入，不依赖 Codex++ 扩展系统）。
// 依赖前提：页面已由 injector 打开 CSP bypass，因此可以直连 http://127.0.0.1:9327。
(() => {
  'use strict';
  if (window.__CWPE_ACTIVE__) return;
  window.__CWPE_ACTIVE__ = true;

  // 代际隔离：重新注入时旧实例的定时器还在跑（它们闭包着旧版常量），
  // 会不停把旧样式写回页面 —— 表现就是「改了代码但效果没变」。
  // 每个实例领一个号，旧实例下一次 tick 发现号变了就自行清掉自己的定时器。
  const GEN = (window.__CWPE_GEN__ || 0) + 1;
  window.__CWPE_GEN__ = GEN;
  const generationAlive = () => window.__CWPE_GEN__ === GEN;
  const every = (fn, ms) => {
    const id = setInterval(() => {
      if (!generationAlive()) { clearInterval(id); return; }
      fn();
    }, ms);
    return id;
  };

  const PORT = 9327;
  const BASE = 'http://127.0.0.1:' + PORT;
  const API = (p) => BASE + p;
  const LAYER_ID = 'cwpe-layer';
  const STYLE_ID = 'cwpe-style';

  const state = {
    inventory: null,
    settings: {},
    current: null,
    playing: true,
    visible: true,
    slides: { timer: 0, index: 0, images: [] },
    panelOpen: false,
    pane: 'wall',     // 面板当前页签：wall / look / glass / radius / chat
    native: false,   // true = 一键原生：壁纸层/玻璃/按钮全部撤掉，只留一个回来用的小胶囊
    fpsTarget: 0,     // 壁纸帧率上限（0 = 跟显示器），由「帧率」那排按钮写入
  };

  // ── 配置（本地，可在面板里改） ───────────────────────────────────────────────────
  const CFG_KEY = 'cwpe-config-v1';
  const defaults = {
    glass: true, glassAlpha: 62, glassBlur: 12,
    // contentDim：主内容区那层暗色蒙版的强度（0–100）。0 = 壁纸完全透出，100 = 全黑。
    // 文字看不清就调高，嫌壁纸被压暗就调低。
    contentDim: 0,
    volume: 0, fit: 'cover', slidesSeconds: 30,
    pauseOnHidden: true,
    // 对话卡片 / 用户气泡 / 圆角 / 视差：只碰这两个面，别的一概不动。
    cwpeMsgAlpha: 50, cwpeMsgRadius: 18,
    cwpeBubbleAlpha: 50, cwpeBubbleBlur: 10, cwpeBubbleRadius: 16,
    cwpeParallax: true, cwpeParallaxDepth: 60, cwpeParallaxSmooth: 90,
    // 壁纸帧率：'pause' | '15' | '30' | '60' | 'max'（max = 跟显示器刷新率，不下限）
    // 数值档同时写进 host 的 fpsCap（视频壁纸由 host 抽帧转码）与 sceneLiveFps（WebGL 场景渲染帧率）；
    // 对我们自己那条视差缓动循环也生效，省下来的都是合成/布局时间。
    cwpeWallpaperFps: 'max',
    // 视频壁纸抽帧副本的最大宽度（0 = 原分辨率）。4K 解码本身是大头，降到 1080p 比降帧更省。
    cwpeWallpaperMaxWidth: 0,
    // 首次教程是否已读（用户在弹窗里点过「知道了」或完成连接）
    cwpeTutorialDone: false,
    // 玻璃 UI（对齐 DSH 引擎「玻璃 UI」页签）：颜色 / 保真度 / 逐面开关 / 额外选择器 / 思考块三态
    cwpeGlassColor: '#16161a', cwpeGlassFidelity: 100,
    cwpeGlassSidebar: true, cwpeGlassTitlebar: false, cwpeGlassComposer: true,
    cwpeGlassCards: true, cwpeGlassBubbles: true,
    cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    // 输入框那档毛玻璃：不透明度 + 单独雾化（背景文字不该透上来，跟 DSH 的输入框对齐）
    cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    // 三件事各管各的，互不牵连：
    //   cwpeWallpaper=false  不铺壁纸（但仍然改圆角/玻璃）
    //   glass=false          不做玻璃填充（底色/模糊全撤）
    //   cwpeRadius=false     不改圆角
    // 「一键原生」= 三个全关；「圆角模式」= 只留 cwpeRadius。
    cwpeWallpaper: true, cwpeRadius: true,
    // 浮层面板（会话摘要卡 / 右侧产物面板）：满不透明的一张板子最扎眼，单独给一档。
    // cwpeRightPanelAlpha = 0 就是完全透明（只剩文字，跟壁纸直接叠着）。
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
  // 「原生」= 这个页面看起来跟没装过这套东西一样：壁纸层、玻璃样式表、enforceGlass 写进去的
  // inline 覆盖、左下角按钮全部撤掉；只撤外观，宿主 / 注入器两个进程继续跑。
  // 状态落在 localStorage，刷新页面也保持原生（否则一刷新又回来了）。
  // 回来有两条路：左下角那个小胶囊，或 `node tools/native-mode.mjs wallpaper`。
  const NATIVE_KEY = 'cwpe-native';
  const nativeWanted = () => {
    try { return localStorage.getItem(NATIVE_KEY) === '1'; } catch { return false; }
  };
  const setNativeFlag = (on) => {
    try {
      if (on) localStorage.setItem(NATIVE_KEY, '1');
      else localStorage.removeItem(NATIVE_KEY);
    } catch { /* ignore */ }
  };

  // ── 样式 ──────────────────────────────────────────────────────────────
  function cssText() {
    const c = cfg();
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const blur = (Number(c.glassBlur) || 12) + 'px';
    const bg = `rgba(${glassRgb()}, ${alpha.toFixed(3)})`;
    const mainDim = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const mainBgCss = `rgba(8, 8, 12, ${mainDim.toFixed(3)})`;
    // 输入框单独一档：DSH 那个输入框是把背景彻底糊掉的毛玻璃（能看到色块、看不到字），
    // 沿用全局那档（0.62/21px）在长对话里背景文字还是会从下面透上来。
    const cAlpha = (Number(c.cwpeComposerAlpha ?? 78)) / 100;
    const cBlur = Number(c.cwpeComposerBlur ?? 26);
    const cBg = `rgba(${glassRgb()}, ${cAlpha.toFixed(3)})`;
    return `
#${LAYER_ID} {
  position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;
  z-index: -1 !important; overflow: hidden !important; pointer-events: none !important;
  background: transparent !important;
}
#${LAYER_ID}[hidden] { display: none !important; }
#${LAYER_ID} > video, #${LAYER_ID} > img, #${LAYER_ID} > iframe, #${LAYER_ID} > .cwpe-slide {
  position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important;
  border: 0 !important; margin: 0 !important; padding: 0 !important;
}
#${LAYER_ID} > .cwpe-slide { transition: opacity 900ms ease !important; opacity: 0 !important; }
#${LAYER_ID} > .cwpe-slide.cwpe-on { opacity: 1 !important; }
/* 壁纸在层叠最底：html / body 必须让出底色，否则负 z-index 会被盖住 */
html.cwpe-on, html.cwpe-on body { background: transparent !important; }
html.cwpe-glass body { background: transparent !important; }
/* 选择器里重复 .cwpe-glass 是刻意的：DreamSkin 的透明度补丁用
   html[data-dream-skin][data-dream-art-wide] main:is(… ) 这种 (0,3,x) 特异性的
   !important 规则把背景清空，重复三次把特异性抬到 (0,5,x) 才压得住。 */
/* 侧栏玻璃：受「左侧栏液态玻璃」开关控制 —— 关掉时这条规则整条不生成，
   只留 cwpe 原生外观（inline 那条由 enforceGlass 的 want 判定一起关掉）。 */
${c.cwpeGlassSidebar === false ? '' : `html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass aside.app-shell-left-panel {
  background: ${bg} !important;
  backdrop-filter: blur(${blur}) saturate(140%) !important;
  -webkit-backdrop-filter: blur(${blur}) saturate(140%) !important;
  border-radius: 0 ${Math.max(0, Math.min(40, Number(c.cwpeRadiusSidebar) || 0))}px ${Math.max(0, Math.min(40, Number(c.cwpeRadiusSidebar) || 0))}px 0 !important;
  overflow: hidden !important;
}`}
/* 顶部标题栏保持全透明：用户明确不要这层遮罩，让壁纸一直顶到窗口边；
   composer 输入框则反过来要毛玻璃，单独一条给它。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(
  [class*="ApplicationMenuTopBar"],
  [class*="ActionBar"]
) {
  background: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
/* 聊天区顶/底部的渐隐遮罩：渐变的起点是 Codex 自己的不透明底色 rgb(24,24,24)，
   在壁纸上就是一条硬边横带（真机反馈「还是有黑色分层」）。直接去掉渐变。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]) {
  background: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
/* 根节点：只做清场，视觉全在 ComposerLayoutBody 上（这里就是唯一一处定义，别处不再重复写） */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutRoot"] {
  background: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  border: 0 !important;
  box-shadow: none !important;
}
/* 外层只在顶部留 18px 同色，把上方 fade 渐变接到输入框本体，其余透明 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="surface-nr8PSS"] {
  background: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
/* 输入框上方的渐隐条同样全透明，避免在卡片上方多出一条更宽的暗带 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="background-uNUrfY"][class*="fade-"] {
  background: transparent !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"] {
  background: transparent !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="overflow-clip"][class*="text-default"], [class*="overflow-clip"][class*="min-w-0"]) {
  background: transparent !important;
}
/* 输入框周围那几层包装：路由切换 / 发送消息的瞬间，Codex 会给它们临时套一层实色底，
   方角、比我们带圆角的玻璃板大一圈 —— 看到的就是"黑框闪一下"。
   这里无条件压透明（不依赖 JS 那一拍），闪就没有了。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(
  [class*="ComposerRegion"],
  [class*="ComposerPosition"],
  [class*="ComposerChrome"],
  [class*="ComposerFooter"],
  [class*="home-composer-layout"]
) {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
/* 「正在创建聊天」那一瞬间输入框是**另一套结构**（骨架行 + 新的包装层），
   类名对不上上面这张名单 —— 那一帧的方角实色底就是它。
   这里改成不认类名：只要某个 div/section/form 的子树里有输入框本体，就算包装层，
   一律压透明（连同它的伪元素）。排除 body/html/main，别把主内容区的压暗一起干掉。
   :has() 在 Chromium 105+ 可用，Codex 内置的是 158。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"]) {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"])::before,
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(div, section, form):not(main, body, html):has([class*="ComposerLayoutBody"])::after {
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
}
/* 顶部菜单栏整棵子树强制透明：只给 background 覆盖不住它的子元素（有渐变/阴影），
   实测顶部仍会留一条 40px 的暗带。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="ApplicationMenuTopBar"], [class*="ApplicationMenuTopBar"] *, [class*="ActionBar"], [class*="ActionBar"] *) {
  background: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
/* 关键：<main> 带着 clip-path（computed 值 border-box）。clip-path 会切出一个 backdrop root，
   main 里所有 backdrop-filter（输入框、气泡、卡片）的背景就只剩"自己子树"——
   表现是纯半透明、一点模糊都没有。置 none 之后输入框立刻糊起来（clip 本来就是 no-op）。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main {
  clip-path: none !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"] {
  background: ${cBg} !important;
  background-image: linear-gradient(180deg, rgba(255, 255, 255, .10), rgba(255, 255, 255, .02) 40%, rgba(0, 0, 0, .16)) !important;
  backdrop-filter: blur(${cBlur}px) saturate(150%) !important;
  -webkit-backdrop-filter: blur(${cBlur}px) saturate(150%) !important;
  /* 圆角这一条不要写：这条规则的选择器是 4 个 .cwpe-glass，特异性高于
     html.cwpe-radius×3，写死数值就把「输入框圆角」滑杆按住不动（历史 bug）；
     写成 inherit 更糟 —— 它的父级是个 0px 的定位层，内层直接被抹成直角。
     圆角现在由 radiusCss + enforceRadius() 的 inline !important 独家负责。 */
  /* 边缘反光：顶边一道亮线、左右两条弱光、底边留一点回光。
   外投影故意做小：36px/40% 那档在「新对话 → 对话」的布局动画里会被裁切成一条硬边，
   看起来就是输入框周围闪一下黑框。现在最大只到 18px/28%。 */
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .50),
    inset 0 -1px 0 rgba(255, 255, 255, .08),
    inset 1px 0 0 rgba(255, 255, 255, .14),
    inset -1px 0 0 rgba(255, 255, 255, .14),
    0 6px 18px rgba(0, 0, 0, .28) !important;
  border: 1px solid rgba(255, 255, 255, .16) !important;
  /* Codex 给这层写了 will-change: opacity —— 带 will-change 的元素会变成 backdrop root，
     于是它自己的 backdrop-filter 只对子树取样 = 一点没糊。实测把它置回 auto，模糊立刻生效。 */
  will-change: auto !important;
}
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"]::after {
  content: "" !important;
  position: absolute !important;
  inset: 0 !important;
  border-radius: inherit !important;
  pointer-events: none !important;
  z-index: -1 !important;
  background:
    radial-gradient(130% 74% at 50% -28%, rgba(255, 255, 255, .22), rgba(255, 255, 255, 0) 62%),
    linear-gradient(180deg, rgba(255, 255, 255, .07), rgba(255, 255, 255, 0) 20%) !important;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .08) !important;
}
/* 路由切换 / 刚发出消息的那 0.5 秒：把外投影整个摘掉。
   布局动画会裁切输入框，投影在那一帧看起来就是"围一圈的黑框"；
   这一档只保留内侧反光，视觉上几乎无差别。 */
html.cwpe-switching.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="ComposerLayoutBody"] {
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, .50),
    inset 0 -1px 0 rgba(255, 255, 255, .08),
    inset 1px 0 0 rgba(255, 255, 255, .14),
    inset -1px 0 0 rgba(255, 255, 255, .14) !important;
}
/* 主内容区单独一条：只给实色底，不给 backdrop-filter。
   聊天页的消息、表格、代码块自带宽底色，main 上一旦加模糊，整页看起来就是
   一层毛玻璃罩着（实时反馈的「全都变成毛玻璃」）。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass main:is(.main-surface,[data-app-shell-main-surface],[class*="MainContentSurface"]) {
  background: ${mainBgCss} !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
/* 主内容底衬：Codex 新版在 main 后面加了一个 absolute inset-y-0 end-0 的实色层
   （bg-surface = oklab 0.209 ≈ rgb(24,24,24)），高度撑满整个内容区。
   壁纸层还在，只是被这层整块盖住 —— 真机表现就是「壁纸不透明」。
   只清背景，不动圆角/定位，布局不受影响。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is(
  [class~="bg-surface"][class~="rounded-s-xl-base"],
  [class~="bg-surface"][class~="inset-y-0"][class~="end-0"]
) {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
}
/* 输入框底衬：composer footer 的两个伪元素叠在壁纸上 ——
   ::before 是 transparent → rgb(24,24,24) 的渐隐，::after 是一条实色 rgb(24,24,24)，
   合起来就是「输入框底下那块黑影」。伪元素没法用 inline 覆盖，只能走样式表。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::before,
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass :is([class*="shiftWithTranscript-"])::after {
  background: transparent !important;
  background-image: none !important;
}
/* 内容区顶部那条 40px 渐隐：渐变起点同样是 rgb(24,24,24) 实色，落在壁纸上就是一条硬边横带。 */
html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass [class*="app-shell-content-fade"] {
  background: transparent !important;
  background-image: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
}
.cwpe-fab, .cwpe-panel, .cwpe-tbtn, .cwpe-item { box-sizing: border-box !important; }
.cwpe-fab {
  position: fixed !important; left: 14px !important; bottom: 92px !important; z-index: 2147483000 !important;
  width: 38px !important; height: 38px !important; display: flex !important; align-items: center !important;
  justify-content: center !important; border-radius: 50% !important; cursor: pointer !important;
  border: 1px solid rgba(255,255,255,.16) !important; background: #232328 !important; color: #e8e8ea !important;
  box-shadow: 0 4px 14px rgba(0,0,0,.45) !important; opacity: .92 !important;
  font-size: 16px !important; line-height: 1 !important; user-select: none !important;
  transition: opacity 160ms ease, transform 160ms ease !important;
}
.cwpe-fab:hover { opacity: 1 !important; transform: scale(1.08) !important; }
.cwpe-panel {
  position: fixed !important; left: 14px !important; bottom: 138px !important; z-index: 2147483001 !important;
  width: min(580px, calc(100vw - 28px)) !important; height: min(620px, calc(100vh - 150px)) !important;
  max-height: calc(100vh - 120px) !important; min-width: 420px !important; min-height: 380px !important;
  resize: both !important;
  display: flex !important; flex-direction: column !important; border-radius: 12px !important;
  overflow: hidden !important; border: 1px solid rgba(255,255,255,.16) !important;
  background: #1e1e22 !important; color: #e8e8ea !important;
  box-shadow: 0 16px 48px rgba(0,0,0,.66) !important; isolation: isolate !important;
  font-family: "Segoe UI","Microsoft YaHei UI",system-ui,sans-serif !important;
}
.cwpe-panel[hidden] { display: none !important; }
.cwpe-head {
  display: flex !important; align-items: center !important; gap: 8px !important; padding: 10px 12px !important;
  border-bottom: 1px solid rgba(255,255,255,.1) !important; background: #26262c !important;
  font-size: 13px !important; font-weight: 650 !important;
}
.cwpe-head .sp { flex: 1 !important; }
.cwpe-dot { width: 8px !important; height: 8px !important; border-radius: 50% !important; background: #d05555 !important; }
.cwpe-dot.ok { background: #3fa76b !important; }
/* 页签：面板头部只放「去哪一页」，不放动作。一个设置项只在一个页签里出现一次。 */
.cwpe-tabs { display: flex !important; gap: 4px !important; padding: 0 10px 8px !important; background: #26262c !important; flex-wrap: wrap !important; }
.cwpe-tab {
  padding: 4px 10px !important; border-radius: 7px !important; border: 1px solid transparent !important;
  background: transparent !important; color: #b9bcc4 !important; font-size: 12px !important;
  cursor: pointer !important; font-family: inherit !important; user-select: none !important;
}
.cwpe-tab:hover { background: rgba(255,255,255,.06) !important; color: #e8e8ea !important; }
.cwpe-tab[data-on="1"] { background: #33333b !important; border-color: rgba(255,255,255,.16) !important; color: #fff !important; }
.cwpe-pane { display: flex !important; flex-direction: column !important; gap: 6px !important; padding: 8px 10px !important; min-height: 0 !important; overflow: auto !important; }
.cwpe-pane[hidden] { display: none !important; }
/* 壁纸页要吃掉剩余高度（网格自己滚） */
.cwpe-pane[data-pane="wall"] { flex: 1 !important; gap: 0 !important; padding: 0 !important; overflow: hidden !important; }
/* 壁纸页的视差区要自带左右留白，否则开关/数值会贴到面板边缘被裁掉 */
.cwpe-wallbox { padding: 6px 10px 4px !important; }
.cwpe-sec { font-size: 11px !important; color: #8f939c !important; padding: 6px 2px 0 !important; letter-spacing: .02em !important; }
.cwpe-bar { display: flex !important; gap: 6px !important; padding: 8px 10px !important; flex-wrap: wrap !important; background: #1e1e22 !important; }
.cwpe-tbtn {
  padding: 5px 10px !important; border-radius: 7px !important; border: 1px solid rgba(255,255,255,.16) !important;
  background: #2a2a31 !important; color: #e8e8ea !important; font-size: 12px !important;
  cursor: pointer !important; user-select: none !important; font-family: inherit !important;
}
.cwpe-tbtn:hover { background: #34343c !important; }
/* 帧率档位：一排小胶囊，选中态用主色描边 */
.cwpe-fps {
  display: flex !important; align-items: center !important; gap: 6px !important;
  padding: 8px 10px 2px !important; flex-wrap: wrap !important;
}
.cwpe-fps > span { font-size: 11px !important; color: #9a9aa6 !important; margin-right: 2px !important; }
.cwpe-fps-q { font-size: 11px !important; color: #9a9aa6 !important; margin-left: 6px !important; }
.cwpe-fps-note { flex: 1 0 100% !important; font-size: 11px !important; color: #8a8a96 !important; margin-top: 2px !important; }
.cwpe-chip {
  padding: 3px 9px !important; border-radius: 999px !important;
  border: 1px solid rgba(255,255,255,.16) !important; background: #232329 !important;
  color: #cfcfd6 !important; font-size: 11px !important; line-height: 16px !important;
  cursor: pointer !important; font-family: inherit !important;
}
.cwpe-chip:hover { background: #2e2e37 !important; }
.cwpe-chip[data-on="1"] {
  border-color: #4f8cff !important; color: #eaf1ff !important;
  background: rgba(79, 140, 255, .18) !important;
}
/* 首次教程：盖在最上面、只在还没有壁纸库时出现一次 */
#cwpe-tut-wrap { position: fixed !important; inset: 0 !important; z-index: 2147483000 !important; font-family: inherit !important; }
.cwpe-tut-mask { position: absolute !important; inset: 0 !important; background: rgba(0,0,0,.55) !important; backdrop-filter: blur(2px) !important; }
.cwpe-tut {
  position: absolute !important; left: 50% !important; top: 50% !important; transform: translate(-50%, -50%) !important;
  width: 460px !important; max-width: calc(100vw - 48px) !important;
  background: #1d1d22 !important; color: #e8e8ea !important;
  border: 1px solid rgba(255,255,255,.14) !important; border-radius: 14px !important;
  box-shadow: 0 24px 60px rgba(0,0,0,.55) !important; padding: 20px 22px 16px !important;
  font-size: 13px !important; line-height: 1.65 !important;
}
.cwpe-tut-title { font-size: 15px !important; font-weight: 600 !important; margin-bottom: 10px !important; }
.cwpe-tut-steps { margin: 0 0 14px !important; padding-left: 20px !important; }
.cwpe-tut-steps li { margin: 4px 0 !important; }
.cwpe-tut-actions { display: flex !important; gap: 8px !important; flex-wrap: wrap !important; }
.cwpe-tut-btn {
  padding: 7px 14px !important; border-radius: 8px !important; cursor: pointer !important;
  border: 1px solid rgba(255,255,255,.18) !important; background: #2a2a31 !important;
  color: #e8e8ea !important; font-size: 12px !important; font-family: inherit !important;
}
.cwpe-tut-btn:hover { background: #34343c !important; }
.cwpe-tut-btn:disabled { opacity: .6 !important; cursor: default !important; }
.cwpe-tut-primary { background: #2f6fe0 !important; border-color: #4f8cff !important; color: #fff !important; }
.cwpe-tut-primary:hover { background: #3a7cf0 !important; }
.cwpe-tut-note { margin-top: 12px !important; font-size: 12px !important; color: #9a9aa6 !important; }
.cwpe-grid {
  flex: 1 !important; overflow-y: auto !important; padding: 8px 10px 12px !important;
  display: grid !important; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)) !important;
  gap: 8px !important; align-content: start !important; background: #1e1e22 !important; min-height: 110px !important;
}
.cwpe-item {
  position: relative !important; border-radius: 9px !important; overflow: hidden !important;
  border: 1px solid rgba(255,255,255,.1) !important; cursor: pointer !important;
  background-color: #2a2a31 !important; background-size: cover !important;
  background-position: center !important; min-height: 108px !important;
  user-select: none !important;
}
.cwpe-item:hover { border-color: rgba(255,255,255,.34) !important; }
.cwpe-item.cur { border-color: #3fa76b !important; outline: 2px solid rgba(63,167,107,.35) !important; }
.cwpe-item .meta {
  position: absolute !important; left: 0 !important; right: 0 !important; bottom: 0 !important;
  padding: 12px 7px 5px !important; font-size: 11px !important; line-height: 1.3 !important;
  background: linear-gradient(to bottom, rgba(10,10,12,0), rgba(10,10,12,.86)) !important;
}
.cwpe-item .nm { display: -webkit-box !important; -webkit-line-clamp: 2 !important; -webkit-box-orient: vertical !important; overflow: hidden !important; word-break: break-all !important; color: #f0f0f2 !important; }
.cwpe-item .bd { position: absolute !important; top: 6px !important; left: 6px !important; padding: 1px 6px !important; border-radius: 5px !important; font-size: 10px !important; background: rgba(10,10,12,.8) !important; color: #fff !important; }
.cwpe-empty { grid-column: 1 / -1 !important; padding: 18px !important; text-align: center !important; font-size: 12px !important; color: #9a9aa2 !important; }
/* 行容器：页签里只放行，不再各自带边框/滚动条（滚动交给 .cwpe-pane） */
.cwpe-glassbox, .cwpe-radiusbox, .cwpe-chatbox, .cwpe-wallbox, .cwpe-lookbox {
  display: flex !important; flex-direction: column !important; gap: 5px !important;
}
.cwpe-swatches { display: flex !important; gap: 6px !important; align-items: center !important; flex-wrap: wrap !important; }
.cwpe-swatch { width: 20px !important; height: 20px !important; border-radius: 50% !important; cursor: pointer !important; border: 2px solid rgba(255,255,255,.25) !important; padding: 0 !important; }
.cwpe-swatch[data-on="1"] { border-color: #8fd0ff !important; box-shadow: 0 0 0 2px rgba(143,208,255,.35) !important; }
.cwpe-seg { display: flex !important; gap: 4px !important; }
.cwpe-seg button { font: 11px/1.2 inherit !important; padding: 3px 8px !important; border-radius: 6px !important; cursor: pointer !important; color: #cfd2da !important; background: rgba(255,255,255,.06) !important; border: 1px solid rgba(255,255,255,.16) !important; }
.cwpe-seg button[data-on="1"] { background: #4f8cff !important; border-color: #4f8cff !important; color: #fff !important; }
.cwpe-glassbox input[type="text"], .cwpe-radiusbox input[type="text"] { font: 11px/1.3 inherit !important; padding: 4px 6px !important; border-radius: 6px !important; border: 1px solid rgba(255,255,255,.18) !important; background: rgba(0,0,0,.25) !important; color: #e8e8ea !important; width: 100% !important; box-sizing: border-box !important; }
.cwpe-crow { display: grid !important; grid-template-columns: 112px 1fr 46px 22px !important; align-items: center !important; gap: 6px !important; font: 11px/1.5 inherit !important; color: #c3c6ce !important; }
.cwpe-crow input[type="range"] { width: 100% !important; accent-color: #4f8cff !important; }
/* 每一项滑杆后面那个「↺」：一键回到推荐值。做成小方块，不抢滑杆的注意力。 */
.cwpe-reset {
  font: 11px/1 inherit !important; width: 20px !important; height: 20px !important; padding: 0 !important;
  display: inline-flex !important; align-items: center !important; justify-content: center !important;
  border-radius: 5px !important; cursor: pointer !important;
  color: #9aa3b5 !important; background: rgba(255,255,255,.05) !important;
  border: 1px solid rgba(255,255,255,.14) !important;
}
.cwpe-reset:hover { color: #fff !important; background: rgba(79,140,255,.30) !important; border-color: rgba(79,140,255,.65) !important; }
/* 分组小标题：外观页里「玻璃」「对话」两段的分隔 */
.cwpe-sect {
  margin: 10px 0 2px 0 !important; padding-top: 8px !important;
  border-top: 1px solid rgba(255,255,255,.10) !important;
  font: 11px/1.4 inherit !important; font-weight: 600 !important; letter-spacing: .04em !important;
  color: #8b93a6 !important; text-transform: none !important;
}
.cwpe-sect:first-child { margin-top: 0 !important; padding-top: 0 !important; border-top: 0 !important; }
/* Codex 的全局样式把 range 也重绘了（只剩一个能拖的圆点，没有轨道），这里恢复原生外观 */
.cwpe-pane input[type="range"] {
  appearance: auto !important; -webkit-appearance: auto !important;
  height: 16px !important; background: transparent !important; cursor: pointer !important;
}
.cwpe-crow output { text-align: right !important; font-variant-numeric: tabular-nums !important; }
.cwpe-crow-toggle { grid-template-columns: 1fr auto !important; }
/* Codex 自己的全局样式把 checkbox 设成 appearance:none，于是渲染成 0×0 的点不动的方块；
   这里强制恢复原生外观并给尺寸。按 .cwpe-pane 统一命中，避免新增页签时又漏一个。 */
.cwpe-pane input[type="checkbox"] {
  appearance: auto !important; -webkit-appearance: auto !important;
  width: 14px !important; height: 14px !important; min-width: 14px !important;
  accent-color: #4f8cff !important; cursor: pointer !important; margin: 0 !important;
}
.cwpe-crow-toggle input { accent-color: #4f8cff !important; }
.cwpe-ext { display: flex !important; font-size: 11px !important; color: #d8a24a !important; border-top: 1px solid rgba(255,255,255,.1) !important; background: #26262c !important; }
.cwpe-warn[hidden] { display: none !important; }
`;
  }

  // ── 对话卡片 / 用户气泡 / 视差：最小实现 ───────────────────────────────────────────
  // 只碰两个面（[data-local-conversation-final-assistant] 与 [data-user-message-bubble]），
  // 不做 querySelectorAll 扫描、不在 pointermove 里建节点、样式只在参数变化时重建一次。
  // 上一版掉帧的主因是给菜单/提示几十个节点加 backdrop-filter 并在每次指针事件里建 DOM。
  const CHAT_SELECTORS = {
    assistant: '[data-local-conversation-final-assistant="true"]',
    user: '[data-user-message-bubble]',
  };
  const clampNum = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

  // #rrggbb → "r, g, b"：所有玻璃底色统一从这里取（对齐 DSH 的「玻璃颜色」）
  function glassRgb() {
    const hex = String(cfg().cwpeGlassColor || '#ffffff').replace('#', '');
    const full = hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex.padEnd(6, 'f').slice(0, 6);
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return '22, 22, 26';
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(', ');
  }
  // 「玻璃保真度」：0 = 不加深饱和（0.6×），100 = 1.5×
  const glassSat = () => (0.6 + clampNum(cfg().cwpeGlassFidelity, 0, 100, 100) / 100 * 0.9).toFixed(2);

  // 玻璃 UI：composer / 标题栏 / 思考块 / 自定义选择器。
  // 四连 .cwpe-glass 是压不过 cwpe 自己 (0,5,x) !important 透明规则时的唯一办法。
  function glassSurfacesCss() {
    const c = cfg();
    const rgb = glassRgb();
    const sat = glassSat();
    const alpha = (clampNum(c.glassAlpha, 0, 100, 62) / 100).toFixed(3);
    const blur = clampNum(c.glassBlur, 0, 40, 12);
    const SPEC = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';
    const rules = [];

    // 输入框：按"卡片"做——圆角 + 半透明 + 模糊 + 1px 描边 + 轻微外阴影。
    // Codex 把输入区的底色写在好几层包装上（ComposerLayoutRoot / overflow-clip / surface-*），
    // 所以这几层都要一起上色，否则里层透明、外层有底，看起来还是"一块透明的框"。
    if (c.cwpeGlassComposer !== false) {
      const radius = clampNum(c.cwpeRadiusComposer, 0, 40, 22);
      // 不是"把底色调实"，而是做成一整块玻璃卡片：
      //   底色（可调不透明度）+ 上一层的垂直渐变（上亮下暗，模拟受光）+ 内侧 1px 高光
      //   + 外侧投影 + 背景模糊。只调底色透明度的话，永远是一块平涂的色块。
      // 关键：根节点上**不能**留 backdrop-filter。带了它的元素会成为一个「backdrop root」，
// 里面再套 backdrop-filter 就只对子树内取样（等于没有）—— 之前输入框内部那层
// blur(26px) 一直不生效、背景文字照样透上来，就是这个原因。
      // 根节点的清场规则只在 cssText 里写一处（那边优先级更高、也先于本表生效）。
      // 这里只保留必须带 radius 变量的那条：圆角要跟「圆角」页联动。
      const card = SPEC + '[class*="ComposerLayoutRoot"]'
        + ' { border-radius: ' + radius + 'px !important; }';
      rules.push(card);
      // 内层裁剪的透明已在 cssText 里钉死，这里只补圆角（同样为了跟滑杆联动）
      rules.push(SPEC + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]'
        + ' { border-radius: ' + radius + 'px !important; }');
      rules.push(SPEC + '[class*="surface-nr8PSS"] { background-color: transparent !important;'
        + ' background-image: none !important;'
        + ' border-radius: ' + radius + 'px !important; }');
      // 从「新会话」跳进对话时，输入框的布局行（footer / attachments / adaptive footer）
      // 会带上一层实色底，而 enforceGlass 的补扫要等下一拍 —— 于是那一瞬间看到的是一块
      // 方角黑底：卡片圆角之外露出四角，就是「输入框周围一圈黑边」。
      // 这几行的底色本来也不该有（底色只归 ComposerLayoutRoot），直接按类名钉死。
      rules.push(SPEC + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"])'
        + ' :is([class*="ComposerLayoutFooter"], [class*="ComposerLayoutAttachments"], [class*="AnimatedAdaptiveFooter"])'
        + ' { background-color: transparent !important; background-image: none !important; }');
      // ComposerLayoutBody 自带 16px 圆角，卡片是 22px：四个角会露出深色楔形。
      rules.push(SPEC + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }');
    }

    if (c.cwpeGlassTitlebar === true) {
      const paint = (sel) => SPEC + sel + ' { background: rgba(' + rgb + ', ' + alpha + ') !important;'
        + ' backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important;'
        + ' -webkit-backdrop-filter: blur(' + blur + 'px) saturate(' + sat + ') !important; }';
      rules.push(paint('[data-app-shell-titlebar="true"]'), paint('[class*="ApplicationMenuTopBar"]'), paint('[class*="ActionBar"]'));
    }

    // 侧栏圆角（0 = 不干预）
    const rs = clampNum(c.cwpeRadiusSidebar, 0, 40, 18);
    if (c.cwpeGlassSidebar !== false && rs > 0) {
      // 只给右侧上下加圆角：左侧贴着窗口边，圆了反而露缝
      rules.push(SPEC + 'aside.app-shell-left-panel { border-radius: 0 ' + rs + 'px ' + rs + 'px 0 !important; overflow: hidden !important; }');
    }
    return rules.join(String.fromCharCode(10));
  }

  // 圆角是独立的一层：不铺壁纸、不开玻璃也能单独改。
  // 前缀用 html.cwpe-radius（不是 cwpe-glass）—— 玻璃关掉时 cwpe-glass 类会被摘掉，
  // 挂在它下面的规则会一起失效，这正是「关了玻璃圆角也没了」的原因。
  function radiusCss() {
    const c = cfg();
    if (c.cwpeRadius === false) return '';
    const SPEC4 = 'html.cwpe-radius.cwpe-radius.cwpe-radius ';
    const rs = clampNum(c.cwpeRadiusSidebar, 0, 60, 18);
    const rc = clampNum(c.cwpeRadiusComposer, 0, 60, 22);
    const rm = clampNum(c.cwpeMsgRadius, 0, 60, 18);
    const rb = clampNum(c.cwpeBubbleRadius, 0, 60, 16);
    const out = [];
    if (rs > 0) {
      out.push(SPEC4 + 'aside.app-shell-left-panel { border-radius: 0 ' + rs + 'px ' + rs + 'px 0 !important; }');
    }
    if (rc > 0) {
      out.push(SPEC4 + '[class*="ComposerLayoutRoot"] { border-radius: ' + rc + 'px !important; }');
      out.push(SPEC4 + '[class*="ComposerLayoutRoot"] > * { border-radius: inherit !important; }');
      out.push(SPEC4 + '[class*="ComposerLayoutBody"], ' + SPEC4 + ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]'
        + ' { border-radius: ' + rc + 'px !important; }');
    }
    if (rm > 0) out.push(SPEC4 + CHAT_SELECTORS.assistant + ' { border-radius: ' + rm + 'px !important; }');
    if (rb > 0) out.push(SPEC4 + CHAT_SELECTORS.user + ' { border-radius: ' + rb + 'px !important; }');
    return out.join(String.fromCharCode(10));
  }

  // 面板内部还有一种底色是伪元素画的（Tailwind 的 `before:bg-…`）：
// 行/标题条把底色铺在 ::before 上，inline 只能改元素本身，改不到伪元素 ——
// 于是「元素都透明了，横带还在」。这种只能靠样式表，且只在玻璃化期间生效
// （规则挂在 [data-cwpe-glass-panel] 上，一还原属性就摘掉）。
  function panelCss() {
    const c = cfg();
    if (c.glass === false || c.cwpeGlassPanels === false) return '';
    const S = 'html.cwpe-glass.cwpe-glass.cwpe-glass.cwpe-glass ';
    return [
      S + '[data-cwpe-glass-panel] :is(header, [class*="sticky"])::before,'
        + S + '[data-cwpe-glass-panel] :is(header, [class*="sticky"])::after'
        + ' { background-color: transparent !important; background-image: none !important; box-shadow: none !important; }',
      S + '[data-cwpe-glass-panel] [class*="before:bg-"]::before,'
        + S + '[data-cwpe-glass-panel] [class*="after:bg-"]::after'
        + ' { background-color: transparent !important; background-image: none !important; }',
    ].join(String.fromCharCode(10));
  }

  function chatCss() {
    const c = cfg();
    const a1 = (clampNum(c.cwpeMsgAlpha, 0, 90, 50) / 100).toFixed(3);
    const r1 = clampNum(c.cwpeMsgRadius, 0, 40, 18);
    const a2 = (clampNum(c.cwpeBubbleAlpha, 0, 90, 50) / 100).toFixed(3);
    const b2 = clampNum(c.cwpeBubbleBlur, 0, 20, 10);
    const r2 = clampNum(c.cwpeBubbleRadius, 0, 40, 16);
    const depth = clampNum(c.cwpeParallaxDepth, 0, 60, 22);
    return [
      // 参考实现（codex-live-wallpaper）对这条消息只做半透明 + 圆角 + 内边距，不加 backdrop-filter；
      // 之前给它加 blur(12px)，等于让整块宽卡片每帧重算背景模糊，这就是卡的来源。
      (c.cwpeGlassCards === false ? '' : CHAT_SELECTORS.assistant + ' { background: rgba(' + glassRgb() + ', ' + a1 + ') !important;'
        + ' backdrop-filter: none !important; -webkit-backdrop-filter: none !important;'
        + ' border: 1px solid rgba(200, 221, 240, .14) !important;'
        + ' border-radius: ' + r1 + 'px !important; padding: 18px !important; }'),
      // 气泡面积小，模糊留着（参考实现也是给它加 blur）
      (c.cwpeGlassBubbles === false ? '' : CHAT_SELECTORS.user + ' { background: rgba(' + glassRgb() + ', ' + a2 + ') !important;'
        + ' backdrop-filter: blur(' + b2 + 'px) saturate(' + glassSat() + ') !important;'
        + ' -webkit-backdrop-filter: blur(' + b2 + 'px) saturate(' + glassSat() + ') !important;'
        + ' border-radius: ' + r2 + 'px !important; }'),
      // 视差：只做位移，不做 scale（每帧 scale 会让视频/WebGL 每帧重采样）。
      // 位移余量靠静态放大 4% 留出来：盒子比视口大，移动时不会露底。
      '#' + LAYER_ID + ' > * { transform: translate3d(var(--cwpe-px, 0px), var(--cwpe-py, 0px), 0) !important;'
        + ' will-change: transform !important; }',
      glassSurfacesCss(),
      radiusCss(),
      panelCss(),
      // 回正过渡：只在 .cwpe-return 期间生效，平时不加过渡（加了会让跟手变迟钝）
      '#' + LAYER_ID + '.cwpe-return > * { transition: transform var(--cwpe-return-ms, 320ms) cubic-bezier(.22,.61,.36,1) !important; }',
    ].join(String.fromCharCode(10));
  }

  const CHAT_STYLE_ID = 'cwpe-chat';
  function ensureChat() {
    let el = document.getElementById(CHAT_STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = CHAT_STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    const next = chatCss();
    if (el.textContent !== next) el.textContent = next;
    // 样式表只管「能赢的那部分」；输入框内层被 Codex 自己的 16px 压着，必须再走一遍 inline。
    enforceRadius();
  }

  // 视差：状态挂在 window 上 + 缓动收敛 + 真离开才回正
  // 状态为什么挂在 window：注入器会重注入、React 每条新回答都会重排 DOM，
  // 局部变量一重置，壁纸就"跳"到 0 或上一次的残值——这就是"每次重新回答页面会到一个固定值"。
  const PAR = window.__CWPE_PAR__ || (window.__CWPE_PAR__ = { x: 0, y: 0, tx: 0, ty: 0, ease: 0.1 });
  // 平滑度 → 每步靠近比例：smooth 0 = 立刻跟手（0.5/步），90 = 0.1/步，95 = 0.05/步。
  // 参考实现同口径（parallaxSmooth 0..98，85 ≈ 15%/帧）。
  const easeOf = (smooth) => Math.max(0.02, Math.min(0.5, (100 - clampNum(smooth, 0, 98, 90)) / 100));
  const EPS = 0.05;    // 收敛阈值（px）
  let easeRaf = 0, easeTimer = 0;
  // 指针是否已经在窗口里：从边框进来的第一个 pointermove 不做同步步进，
  // 否则壁纸会在那一帧"跳"一截（用户看到的卡一下），改成从当前位置平滑滑过去。
  let pointerActive = false;

  function parallaxHost() { return document.getElementById(LAYER_ID); }
  const parallaxEnabled = () => cfg().cwpeParallax !== false;

  function writeOffset(host) {
    host.style.setProperty('--cwpe-px', PAR.x.toFixed(2) + 'px');
    host.style.setProperty('--cwpe-py', PAR.y.toFixed(2) + 'px');
  }
  // 媒体节点重建后把当前位移补回去（render 里调用）
  function reapplyParallax() {
    const host = parallaxHost();
    if (host && parallaxEnabled()) writeOffset(host);
  }

  function easeStep() {
    const host = parallaxHost();
    if (!host) { PAR.x = PAR.tx; PAR.y = PAR.ty; return false; }
    PAR.x += (PAR.tx - PAR.x) * PAR.ease;
    PAR.y += (PAR.ty - PAR.y) * PAR.ease;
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
  function easeIntervalMs() {
    const t = Number(state.fpsTarget) || 0;
    return t > 0 ? Math.max(16, Math.round(1000 / t)) : 16;
  }

  /** 帧率节流：rAF 每帧都会来，这里按档位把多余的那些帧直接跳过（不写 CSS 变量 = 不触发合成）。 */
  let lastEaseAt = 0;
  function easeTick(ts) {
    const gap = easeIntervalMs();
    const now = ts || 0;
    if (now && lastEaseAt && now - lastEaseAt < gap - 1) {
      easeRaf = requestAnimationFrame(easeTick);
      return;
    }
    lastEaseAt = now;
    easeRaf = 0;
    if (!easeStep()) { if (!easeTimer) stopEase(); return; }
    easeRaf = requestAnimationFrame(easeTick);
  }

  function easeKick() {
    if (!easeRaf) {
      lastEaseAt = 0;
      easeRaf = requestAnimationFrame(easeTick);
    }
    if (!easeTimer) {
      // 定时器兜底：窗口被判定遮挡时 rAF 会被掐掉，只靠 rAF 会滑到一半停住。
      // 间隔跟帧率档位一致，15fps 档下不要再用 16ms 的空转去抵消省下来的东西。
      easeTimer = setInterval(() => { if (!easeStep()) stopEase(); }, easeIntervalMs());
    }
  }

  function startParallax() {
    PAR.ease = easeOf(cfg().cwpeParallaxSmooth);
    // 重注入后先把上次的位移补进 DOM，避免新旧实例交接时闪一下
    reapplyParallax();

    // 位移按指针走过的距离累加，不按绝对坐标：
    //   · 绝对坐标的问题：在一个地方画圈，壁纸会被钉在"光标离中心多远"的那个偏移上，
    //     圈越小、位置越偏，看起来幅度照样很大；
    //   · 累加距离：画圈时正负位移互相抵消，回到原点就回到起点；一路划过去则持续累加。
    // 整窗划过一次 = 走满 depth（k = depth / w），4px 死区过滤手抖。
    let lastPX = null, lastPY = null;
    document.addEventListener('pointermove', (e) => {
      if (!parallaxEnabled()) return;
      pointerActive = true;
      const depth = clampNum(cfg().cwpeParallaxDepth, 0, 120, 60);
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      if (lastPX === null) { lastPX = e.clientX; lastPY = e.clientY; return; }
      const dx = e.clientX - lastPX;
      const dy = e.clientY - lastPY;
      lastPX = e.clientX;
      lastPY = e.clientY;
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;   // 死区：原地小幅抖动不推位移
      PAR.tx = clampNum(PAR.tx - dx * depth / w, -depth, depth);
      PAR.ty = clampNum(PAR.ty - dy * depth / h, -depth, depth);
      easeKick();
    }, { passive: true });

    // 指针离开窗口时不回正、不清零，只把"进入原点"解掉。
    // 目标停在离开那一瞬的位置，缓动循环继续把它走完 —— 这就是沿着出去的方向慢慢移动直到停住。
    // 参考实现（dsh-plugin-wallpaper-engine 的 parallaxBg / parallaxSmooth）也是这个语义：
    // 目标由指针位置决定，离开后只是不再更新目标，位移靠平滑系数一点点追上去。
    const detach = () => {
      pointerActive = false;
      lastPX = null;   // 离开后重新进入时以新位置为基准，不把离开那段距离算进位移
      lastPY = null;
    };
    document.addEventListener('pointerleave', detach, { passive: true });
    document.addEventListener('mouseleave', detach, { passive: true });
    window.addEventListener('blur', detach, { passive: true });
  }

  // ── 面板内的「对话与视差」区 ────────────────────────────────────────────────────
  // 上一版做成独立浮动窗：拖动时 setPointerCapture 把点击抢走，根本点不动；
  // 而且窗体和面板互相遮挡。现在直接放进原面板，做成可折叠的一条。
  // 视差本来放在「对话」区里，跟消息卡片混在一起 —— 它其实是壁纸的运动参数，
  // 现在归到「壁纸」页，对话页只留卡片和气泡。
  const WALL_ROWS = [
    ['cwpeParallaxDepth', '视差幅度', 0, 120, 'px'],
    ['cwpeParallaxSmooth', '视差平滑', 0, 95, '%'],
  ];

  // 对话页只管「透多少、糊多少」；卡片和气泡的圆角统一在「圆角」页，不在这里重复一遍。
  const CHAT_ROWS = [
    ['cwpeMsgAlpha', '卡片透明度', 0, 90, '%'],
    ['cwpeBubbleAlpha', '气泡透明度', 0, 90, '%'],
    ['cwpeBubbleBlur', '气泡模糊', 0, 20, 'px'],
  ];

  function buildChatBox() {
    const host = panel && panel.querySelector('#cwpe-chatbox');
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';
    host.innerHTML = '';
    for (const [key, label, min, max, unit] of CHAT_ROWS) {
      addRangeRow(host, key, label, min, max, unit, (k, v) => {
        ensureChat();
        // 平滑度改了要立刻作用到缓动循环，不用重载
        if (k === 'cwpeParallaxSmooth') PAR.ease = easeOf(v);
      });
    }
  }

  function syncChatBox() {
    const host = panel && panel.querySelector('#cwpe-chatbox');
    if (!host) return;
    const c = cfg();
    for (const input of host.querySelectorAll('[data-key]')) {
      const key = input.dataset.key;
      if (input.type === 'checkbox') { input.checked = !!c[key]; continue; }
      if (document.activeElement !== input) input.value = String(c[key]);
      const out = input.parentElement.querySelector('output');
      const row = CHAT_ROWS.find((x) => x[0] === key);
      if (out && row) out.textContent = String(c[key]) + row[4];
    }
  }

  // 视差开关住在「壁纸」页里，头部不再有按钮（面板只放页签，不放动作）。

  // ── 玻璃 UI：颜色 / 透明度 / 雾化 / 保真度 / 逐面开关 / 思考块 / 额外选择器 ──────────────────
  const GLASS_SWATCHES = ['#ffffff', '#d9e6f5', '#a8d8ff', '#ffd6e7', '#ffe0b2', '#c8f7d4', '#d8c8ff'];
  const GLASS_ROWS = [
    ['glassAlpha', '玻璃透明度', 0, 100, '%'],
    ['glassBlur', '雾化', 0, 40, 'px'],
    ['cwpeGlassFidelity', '玻璃保真度', 0, 100, '%'],
    ['cwpeComposerAlpha', '输入框不透明度', 0, 100, '%'],
    ['cwpeComposerBlur', '输入框雾化', 0, 60, 'px'],
    ['cwpePanelAlpha', '浮层不透明度', 0, 100, '%'],
    ['cwpeRightPanelAlpha', '右栏不透明度', 0, 100, '%'],
  ];
  const GLASS_TOGGLES = [
    ['cwpeGlassSidebar', '左侧栏液态玻璃'],
    ['cwpeGlassTitlebar', '标题栏液态玻璃'],
    ['cwpeGlassComposer', '输入框液态玻璃'],
    ['cwpeGlassCards', '对话卡片玻璃'],
    ['cwpeGlassBubbles', '消息气泡玻璃'],
    ['cwpeGlassPanels', '浮层面板玻璃'],
  ];

  function buildGlassBox() {
    const host = panel && panel.querySelector('#cwpe-glassbox');
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';
    host.innerHTML = '';

    const label = (text) => { const el = document.createElement('div'); el.className = 'cwpe-crow'; el.style.gridTemplateColumns = '1fr'; el.textContent = text; return el; };

    // 颜色
    host.appendChild(label('玻璃颜色'));
    const sw = document.createElement('div');
    sw.className = 'cwpe-swatches';
    for (const color of GLASS_SWATCHES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cwpe-swatch';
      b.dataset.color = color;
      b.style.background = color;
      b.addEventListener('click', () => {
        saveCfg({ cwpeGlassColor: color });
        s(host, 'cwpeGlassColor', color);
      });
      sw.appendChild(b);
    }
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.dataset.key = 'cwpeGlassColor';
    custom.style.cssText = 'width:24px!important;height:22px!important;padding:0!important;border:none!important;background:none!important;';
    custom.addEventListener('input', () => { saveCfg({ cwpeGlassColor: custom.value }); syncGlassBox(); ensureChat(); });
    sw.appendChild(custom);
    host.appendChild(sw);

    // 滑杆（和圆角页共用同一种行，行尾都有「↺」重置）
    for (const [key, name, min, max, unit] of GLASS_ROWS) {
      addRangeRow(host, key, name, min, max, unit, () => { ensureChat(); ensureStyle(); });
    }

    // 逐面开关
    host.appendChild(label('逐面开关'));
    for (const [key, name] of GLASS_TOGGLES) {
      const row = document.createElement('label');
      row.className = 'cwpe-crow cwpe-crow-toggle';
      const span = document.createElement('span');
      span.textContent = name;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = cfg()[key] !== false;
      box.dataset.key = key;
      box.addEventListener('change', () => {
        saveCfg({ [key]: box.checked });
        ensureChat();
        ensureStyle();
      });
      row.append(span, box);
      host.appendChild(row);
    }

    syncGlassBox();
  }

  function syncGlassBox() {
    const host = panel && panel.querySelector('#cwpe-glassbox');
    if (!host) return;
    const c = cfg();
    for (const input of host.querySelectorAll('[data-key]')) {
      const key = input.dataset.key;
      if (input.type === 'checkbox') { input.checked = c[key] !== false; continue; }
      if (input.type === 'color') { input.value = c[key] || '#ffffff'; continue; }
      if (input.type === 'text') { if (document.activeElement !== input) input.value = c[key] || ''; continue; }
      if (document.activeElement !== input) input.value = String(c[key]);
      const out = input.parentElement.querySelector('output');
      const row = GLASS_ROWS.find((x) => x[0] === key);
      if (out && row) out.textContent = String(c[key]) + row[4];
    }
    for (const btn of host.querySelectorAll('[data-color]')) btn.dataset.on = btn.dataset.color === (c.cwpeGlassColor || '#ffffff') ? '1' : '0';
    const rb = host.querySelector('input[type="color"]');
    if (rb) rb.value = c.cwpeGlassColor || '#ffffff';
  }

  // 色板点击后统一走这里：保存、刷样式、同步按钮态
  function s(host, key, value) {
    ensureChat();
    syncGlassBox();
  }

  // ── 圆角页：只有四个数值。主开关统一在「外观」页，这里不再重复。 ────────────────
  const RADIUS_ROWS = [
    ['cwpeRadiusSidebar', '侧栏圆角', 0, 60, 'px'],
    ['cwpeRadiusComposer', '输入框圆角', 0, 60, 'px'],
    ['cwpeMsgRadius', '对话卡片圆角', 0, 60, 'px'],
    ['cwpeBubbleRadius', '气泡圆角', 0, 60, 'px'],
  ];

  /** 我自己的推荐值：每一项「重置」按钮回到这里，不是回到 0、也不是回到出厂值。
   *  取值标准是「在 1080p 视频壁纸 + Codex 默认主题下看起来最舒服、开销也可接受」。 */
  const BEST = {
    glassAlpha: 62, glassBlur: 14, cwpeGlassFidelity: 90,
    cwpeComposerAlpha: 78, cwpeComposerBlur: 26,
    cwpePanelAlpha: 68, cwpeRightPanelAlpha: 24,
    cwpeMsgAlpha: 50, cwpeMsgRadius: 18,
    cwpeBubbleAlpha: 52, cwpeBubbleBlur: 12, cwpeBubbleRadius: 18,
    cwpeParallaxDepth: 24, cwpeParallaxSmooth: 90,
    cwpeRadiusSidebar: 18, cwpeRadiusComposer: 22,
    contentDim: 0,
  };

  /** 通用滑杆行：三个页签共用同一种行结构，省得每处各写一遍。 */
  function addRangeRow(host, key, name, min, max, unit, onChange) {
    const row = document.createElement('label');
    row.className = 'cwpe-crow';
    const span = document.createElement('span');
    span.textContent = name;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min); input.max = String(max);
    input.value = String(cfg()[key]);
    input.dataset.key = key;
    const out = document.createElement('output');
    out.textContent = String(cfg()[key]) + unit;
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'cwpe-reset';
    reset.textContent = '↺';
    reset.title = '重置为推荐值 ' + (BEST[key] ?? '') + unit;
    reset.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const v = BEST[key] ?? Math.round((min + max) / 2);
      input.value = String(v);
      out.textContent = v + unit;
      saveCfg({ [key]: v });
      if (onChange) onChange(key, v);
    });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = v + unit;
      saveCfg({ [key]: v });
      if (onChange) onChange(key, v);
    });
    row.append(span, input, out, reset);
    host.appendChild(row);
  }

  /** 通用开关行。 */
  function addToggleRow(host, key, name, onToggle, { invert = false } = {}) {
    const row = document.createElement('label');
    row.className = 'cwpe-crow cwpe-crow-toggle';
    const span = document.createElement('span');
    span.textContent = name;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = invert ? cfg()[key] === false : cfg()[key] !== false;
    box.dataset.key = key;
    box.dataset.invert = invert ? '1' : '0';
    box.addEventListener('change', () => {
      const value = invert ? !box.checked : box.checked;
      saveCfg({ [key]: value });
      if (onToggle) onToggle(key, value);
    });
    row.append(span, box);
    host.appendChild(row);
  }

  function buildRadiusBox() {
    const host = panel && panel.querySelector('#cwpe-radiusbox');
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';
    host.innerHTML = '';
    for (const [key, name, min, max, unit] of RADIUS_ROWS) {
      // 圆角只走样式表，不碰 inline，也不依赖玻璃开关
      addRangeRow(host, key, name, min, max, unit, () => ensureChat());
    }
    syncRadiusBox();
  }

  function syncRadiusBox() {
    const host = panel && panel.querySelector('#cwpe-radiusbox');
    if (!host) return;
    syncRangeRows(host, RADIUS_ROWS);
  }

  /** 把某个 host 里所有滑杆的值和输出同步回配置。 */
  function syncRangeRows(host, rows) {
    const c = cfg();
    for (const input of host.querySelectorAll('[data-key]')) {
      if (input.type === 'checkbox') continue;
      const key = input.dataset.key;
      if (document.activeElement !== input) input.value = String(c[key]);
      const out = input.parentElement.querySelector('output');
      const row = rows.find((x) => x[0] === key);
      if (out && row) out.textContent = String(c[key]) + row[4];
    }
  }

  /** 把某个 host 里所有开关的状态同步回配置。 */
  function syncToggleRows(host) {
    const c = cfg();
    for (const box of host.querySelectorAll('input[type="checkbox"][data-key]')) {
      const key = box.dataset.key;
      box.checked = box.dataset.invert === '1' ? c[key] === false : c[key] !== false;
    }
  }

  // ── 壁纸页：帧率 + 播放控制 + 视差 + 清单 ──────────────────────────────────────
  const FPS_OPTIONS = [['pause', '暂停'], ['15', '15'], ['30', '30'], ['60', '60'], ['max', '显示器']];
  // 抽帧副本的最大宽度：4K 视频的解码开销主要在分辨率，降到 1080p 比降帧更省（实测 6.7% → 2.2%）
  const QUALITY_OPTIONS = [['0', '原画'], ['2560', '1440p'], ['1920', '1080p'], ['1280', '720p']];

  /** 配置里的值 → 我们自己的帧率上限（0 = 不限，跟显示器刷新）。 */
  function fpsTargetFrom(v) {
    if (!v || v === 'pause' || v === 'max') return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * 帧率档位落三处：
   *   1. host 配置 fpsCap —— 视频壁纸由 host 用 ffmpeg 抽帧成该帧率的副本（解码占用随之下降）
   *   2. host 配置 sceneLiveFps —— WebGL 场景壁纸的实时渲染帧率
   *   3. 我们自己的视差缓动循环（state.fpsTarget），省的是合成与布局时间
   * 「暂停」不走 host，直接把播放停掉（视频暂停 / 场景退回静态预览）。
   */
  /** 播放/暂停：能就地停就地停，别整层重建 —— 重建会把播放位置清零（暂停一下回到第 0 秒）。
 *  只有场景/网页壁纸必须重建（暂停要退回静态预览图），以及层里根本没有媒体节点时才重建。 */
  function setPlaying(next) {
    state.playing = !!next;
    const layerEl = document.getElementById(LAYER_ID);
    const v = layerEl && layerEl.querySelector('video');
    const w = state.current;
    const needsRender = !!(w && (w.type === 'scene' || w.type === 'web'));
    if (v) {
      if (state.playing) v.play().catch(() => {});
      else { try { v.pause(); } catch { /* ignore */ } }
    }
    if (needsRender || (!v && w)) render();
    syncPlayBtn();
    syncFpsRow();
  }

  function applyWallpaperFps(v) {
    const prevTarget = Number(state.fpsTarget) || 0;
    saveCfg({ cwpeWallpaperFps: v });
    state.fpsTarget = fpsTargetFrom(v);
    if (v === 'pause') {
      PAR.tx = PAR.x;
      PAR.ty = PAR.y;
      setPlaying(false);
      return;
    }
    const n = v === 'max' ? 0 : Number(v);
    persist({ fpsCap: n, sceneLiveFps: n || 60 });
    setPlaying(true);
    // 只有帧率档真的变了、且当前是视频时才重建（换源/走抽帧副本）。
    // 从暂停点回播放不该重建 —— 重建会把播放位置清零。
    if (state.current && state.current.type === 'video' && n !== prevTarget) render();
  }

  function buildFpsRow(host) {
    const row = document.createElement('div');
    row.className = 'cwpe-fps';
    row.id = 'cwpe-fps';
    const label = document.createElement('span');
    label.textContent = '帧率';
    row.appendChild(label);
    for (const [val, name] of FPS_OPTIONS) {
      const b = document.createElement('button');
      b.className = 'cwpe-chip';
      b.type = 'button';
      b.dataset.fps = val;
      b.textContent = name;
      b.addEventListener('click', () => applyWallpaperFps(val));
      row.appendChild(b);
    }
    const qlabel = document.createElement('span');
    qlabel.className = 'cwpe-fps-q';
    qlabel.textContent = '画质';
    row.appendChild(qlabel);
    for (const [val, name] of QUALITY_OPTIONS) {
      const b = document.createElement('button');
      b.className = 'cwpe-chip';
      b.type = 'button';
      b.dataset.quality = val;
      b.textContent = name;
      b.addEventListener('click', () => applyWallpaperQuality(val));
      row.appendChild(b);
    }
    const note = document.createElement('div');
    note.className = 'cwpe-fps-note';
    note.id = 'cwpe-fps-note';
    row.appendChild(note);
    host.appendChild(row);
  }

  /** 画质档：只对视频壁纸生效（抽帧副本按最大宽度缩一次）。 */
  function applyWallpaperQuality(val) {
    saveCfg({ cwpeWallpaperMaxWidth: Number(val) || 0 });
    const w = state.current;
    if (w && w.type === 'video') render();
    syncFpsRow();
  }

  function maxWidthCfg() {
    const n = Number(cfg().cwpeWallpaperMaxWidth) || 0;
    return n > 0 ? n : 0;
  }

  function syncFpsRow() {
    const row = panel && panel.querySelector('#cwpe-fps');
    if (!row) return;
    const cur = state.playing ? String(cfg().cwpeWallpaperFps || 'max') : 'pause';
    for (const b of row.querySelectorAll('[data-fps]')) b.dataset.on = b.dataset.fps === cur ? '1' : '0';
    const qcur = String(maxWidthCfg());
    for (const b of row.querySelectorAll('[data-quality]')) b.dataset.on = b.dataset.quality === qcur ? '1' : '0';
    const note = row.querySelector('#cwpe-fps-note');
    if (note) {
      const txt = state.fpsNote || '';
      note.textContent = txt;
      note.hidden = !txt;
    }
  }

  function buildWallBox() {
    const host = panel && panel.querySelector('#cwpe-wallbox');
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';
    host.innerHTML = '';
    buildFpsRow(host);
    addToggleRow(host, 'cwpeParallax', '视差（跟随指针）', (key, on) => {
      if (!on) {
        PAR.tx = 0; PAR.ty = 0; PAR.x = 0; PAR.y = 0;
        const l = document.getElementById(LAYER_ID);
        if (l) { l.style.setProperty('--cwpe-px', '0px'); l.style.setProperty('--cwpe-py', '0px'); }
      }
    });
    for (const [key, name, min, max, unit] of WALL_ROWS) {
      addRangeRow(host, key, name, min, max, unit, (k, v) => { if (k === 'cwpeParallaxSmooth') PAR.ease = easeOf(v); });
    }
    syncWallBox();
  }

  function syncWallBox() {
    const host = panel && panel.querySelector('#cwpe-wallbox');
    if (!host) return;
    syncToggleRows(host);
    syncRangeRows(host, WALL_ROWS);
    syncFpsRow();
  }

  // ── 外观页：三个总开关 + 两个整体动作 ─────────────────────────────────────────
  const LOOK_TOGGLES = [
    ['cwpeWallpaper', '铺壁纸'],
    ['glass', '玻璃填充'],
    ['cwpeRadius', '改圆角'],
  ];

  function buildLookBox() {
    const host = panel && panel.querySelector('#cwpe-lookbox');
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';
    host.innerHTML = '';
    for (const [key, name] of LOOK_TOGGLES) {
      addToggleRow(host, key, name, (k, on) => {
        if (k === 'cwpeWallpaper') refreshAll();
        else ensureStyle();
      });
    }
    const hint = document.createElement('div');
    hint.className = 'cwpe-sec';
    hint.style.paddingTop = '2px';
    hint.textContent = '三项互不影响：关掉壁纸也能单独改圆角或玻璃';
    host.appendChild(hint);
    const acts = document.createElement('div');
    acts.className = 'cwpe-bar';
    acts.style.padding = '6px 0 0';
    acts.innerHTML = '<button class="cwpe-tbtn" data-act="allon">全部开启</button>'
      + '<button class="cwpe-tbtn" data-act="native">一键原生</button>';
    host.appendChild(acts);
    syncLookBox();
  }

  function syncLookBox() {
    const host = panel && panel.querySelector('#cwpe-lookbox');
    if (!host) return;
    syncToggleRows(host);
    const on = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false;
    const btn = host.querySelector('[data-act="native"]');
    if (btn) btn.textContent = on ? '一键原生' : '全部关闭中';
    if (btn) btn.dataset.state = on ? 'on' : 'off';
  }

  // 一次性清理：思考块三态与额外雾化选择器在 Codex 里没有对应结构，已从界面移除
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

  function ensureStyle() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = cssText();
    ensureChat();
    const c = cfg();
    document.documentElement.classList.toggle('cwpe-glass', !!c.glass);
    document.documentElement.classList.toggle('cwpe-radius', c.cwpeRadius !== false);
    document.documentElement.classList.toggle('cwpe-on', !!state.current);
    enforceGlass();
    glassifyPanels();
    enforceRadius();
  }

  // ── 圆角的 inline 强制 ───────────────────────────────────────────────────
  // 为什么需要它：Codex 给输入框内层（ComposerLayoutBody）写了 16px 圆角，样式表里同写法
  // `[class*="ComposerLayoutBody"] { border-radius: 22px !important }` 抢不过 ——
  // 表现就是「拖圆角滑杆，外框变了、看得见的那层没变」，也就是用户说的圆角失效。
  // inline !important 的优先级仅次于动画，能稳定压过任何样式表规则；关掉圆角时逐条撤掉。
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

  // 侧栏等元素上 DreamSkin 的 !important 规则比样式表里能稳定压过的那条更靠后，
  // 这里直接写 inline !important（优先级仅次于动画），并记下原值以便关玻璃时还原。
  // React 会重建这些节点，所以除了 render 之后，还要低频重施一次。
  const glassTouched = new Map();
  function restoreGlass(el) {
    const orig = glassTouched.get(el);
    if (!orig) return;
    el.style.setProperty('background', orig.bg, orig.bgp);
    el.style.removeProperty('backdrop-filter');
    el.style.removeProperty('-webkit-backdrop-filter');
    el.__cwpeGlassBg = '';
    el.__cwpeGlassBdf = '';
    glassTouched.delete(el);
  }
  function applyGlassTo(el, background, bdf) {
    // 缓存之外还要核对 inline 现值：React 重排、主题切换、别的增强脚本都可能把
    // 我们写的 inline !important 抹掉，只认缓存会导致「抹掉后再也不重写」，
    // 表现就是壁纸忽然又被不透明底盖住。
    const live = el.style.getPropertyValue('background');
    if (el.__cwpeGlassBg === background && el.__cwpeGlassBdf === (bdf || '') && live === background) return;
    if (!glassTouched.has(el)) {
      glassTouched.set(el, { bg: el.style.getPropertyValue('background'), bgp: el.style.getPropertyPriority('background') });
    }
    el.style.setProperty('background', background, 'important');
    if (bdf) {
      el.style.setProperty('backdrop-filter', bdf, 'important');
      el.style.setProperty('-webkit-backdrop-filter', bdf, 'important');
    } else {
      el.style.removeProperty('backdrop-filter');
      el.style.removeProperty('-webkit-backdrop-filter');
    }
    el.__cwpeGlassBg = background;
    el.__cwpeGlassBdf = bdf || '';
  }
  // ── 浮层面板玻璃化 ─────────────────────────────────────────────────────────────
  // Codex 的浮层（会话摘要卡、右侧产物预览面板、下拉面板）自带实色底，跟玻璃外壳放在一起
  // 就是一块块不透明的板子。这里按「类名 token + 面积」认这几类面，把它们也变成玻璃。
  // 为什么用 JS 而不是写在样式表里：面积判据（小芯片不该铺模糊）CSS 表达不了，
  // 而且这几个类名在 Codex 各版本里会换，样式表里写死一份反而更容易碎。
  // 没有闪：MutationObserver 的回调是微任务，在下一帧绘制之前就把样式写好了。
  const PANEL_SELECTOR = [
    '[class*="summary-panel"]',              // 会话摘要卡（输出内容 / 子智能体 / 来源）
    '[class*="bg-surface-elevated-secondary"]', // 同一族的抬升面色
    '[class*="app-shell-panel-background"]', // 右侧产物面板容器
  ].join(',');
  const RIGHT_PANEL_SELECTOR = '[class*="app-shell-panel-background"]';
  // 原值存在元素自己身上（el.__cwpePanelPrev），不放在闭包里：
  // 热注入会换实例，上一代写的 inline 在新实例的 map 里查不到原值 —— 就会出现
  // 「关掉玻璃，面板还是玻璃」这种跨代失联。dataset 只当「处理过」的标记用。

  function isDarkSolid(color) {
    const m = /rgba?\(([\d.]+), ?([\d.]+), ?([\d.]+)(?:, ?([\d.]+))?\)/.exec(color || '');
    if (m) {
      const a = m[4] === undefined ? 1 : Number(m[4]);
      return a > 0.55 && (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 90;
    }
    // oklab(0.2…) 这类：L 越小越暗
    const o = /oklab\(([\d.]+)/.exec(color || '');
    if (o) return Number(o[1]) < 0.62;
    return false;
  }

  function applyPanelGlass(el, fill) {
    // 第一次碰到就记原值（内层底衬也要记，否则还原时它还是透明的）
    if (!el.__cwpePanelPrev) {
      el.__cwpePanelPrev = {
        bg: el.style.getPropertyValue('background-color'),
        bgi: el.style.getPropertyValue('background-image'),
        bdf: el.style.getPropertyValue('backdrop-filter'),
        border: el.style.getPropertyValue('border'),
        borderColor: el.style.getPropertyValue('border-color'),
      };
    }
    el.style.setProperty('background-color', fill.bg, 'important');
    el.style.setProperty('background-image', 'none', 'important');
    if (fill.blur) {
      el.style.setProperty('backdrop-filter', fill.blur, 'important');
      el.style.setProperty('-webkit-backdrop-filter', fill.blur, 'important');
    }
    if (fill.border) {
      el.style.setProperty('border', fill.border, 'important');
      el.style.setProperty('border-color', fill.border.includes('transparent') ? 'transparent' : 'rgba(255, 255, 255, .12)', 'important');
    }
    el.dataset.cwpeGlassPanel = '1';
    el.dataset.cwpeGlassSig = fill.sig || (fill.bg + '|' + (fill.blur || ''));
  }

  function restorePanelGlass(el) {
    const prev = el.__cwpePanelPrev;
    if (prev) {
      if (prev.bg) el.style.setProperty('background-color', prev.bg, '');
      else el.style.removeProperty('background-color');
      if (prev.bgi) el.style.setProperty('background-image', prev.bgi, '');
      else el.style.removeProperty('background-image');
      if (prev.bdf) el.style.setProperty('backdrop-filter', prev.bdf, '');
      else { el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter'); }
      if (prev.border) el.style.setProperty('border', prev.border, '');
      else el.style.removeProperty('border');
      if (prev.borderColor) el.style.setProperty('border-color', prev.borderColor, '');
      else el.style.removeProperty('border-color');
      delete el.__cwpePanelPrev;
    }
    delete el.dataset.cwpeGlassPanel;
    delete el.dataset.cwpeGlassSig;
    delete el.dataset.cwpeGlassSub;
  }

  function restoreAllPanelGlass() {
    // 按 DOM 上的标记扫，不依赖任何一代实例的闭包状态
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-panel]'))) restorePanelGlass(el);
    for (const el of Array.from(document.querySelectorAll('[data-cwpe-glass-border]'))) restorePanelBorder(el);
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

  function glassifyPanels() {
    if (state.native || cfg().cwpeGlassPanels === false) { restoreAllPanelGlass(); return; }
    const c = cfg();
    if (c.glass === false) { restoreAllPanelGlass(); return; }
    const rgb = glassRgb();
    const blurPx = clampNum(c.glassBlur, 0, 40, 12);
    // 0% 就是「完全透明」：不铺底色、不铺模糊、连边框也收掉，只剩文字压在壁纸上。
    // 两条档位分开：右侧产物面板默认 0（用户要的就是透），摘要卡默认跟全局玻璃一致。
    const mkFill = (pct) => {
      const a = clampNum(pct, 0, 100, 62);
      if (a <= 0) return { bg: 'transparent', blur: '', border: '1px solid transparent', sig: 'transparent' };
      return {
        bg: 'rgba(' + rgb + ', ' + (a / 100).toFixed(3) + ')',
        blur: 'blur(' + blurPx + 'px) saturate(' + glassSat() + ')',
        border: '1px solid rgba(255, 255, 255, .12)',
        sig: 'rgba(' + rgb + ', ' + (a / 100).toFixed(3) + ')|blur(' + blurPx + ')',
      };
    };
    const fillPanel = mkFill(c.cwpePanelAlpha);
    const fillRight = mkFill(c.cwpeRightPanelAlpha);
    const rightContainers = Array.from(document.querySelectorAll(RIGHT_PANEL_SELECTOR));
    const inRight = (el) => rightContainers.some((rc) => rc === el || rc.contains(el));

    for (const el of document.querySelectorAll(PANEL_SELECTOR)) {
      if (el.closest('#cwpe-panel, #cwpe-layer, .cwpe-fab, .cwpe-native-chip')) continue;
      // 已经在一个玻璃面板里面了就别再当面板处理：同族类名（bg-surface-elevated-secondary）
      // 在面板内部到处都是，逐个套上「面板填充」就会变成一条条深色横带 —— 就是那些黑带。
      if (el.parentElement && el.parentElement.closest('[data-cwpe-glass-panel]')) continue;
      // 上一代实例贴过玻璃但没留下原值（老版本用闭包 map，跨代就查不到）：
      // 按「这个元素原本没有 inline 底色」处理，还原时把 inline 摘掉、让类名样式接管。
      if (el.dataset.cwpeGlassPanel === '1' && !el.__cwpePanelPrev) {
        el.__cwpePanelPrev = { bg: '', bgi: '', bdf: '', border: '', borderColor: '' };
      }
      const fill = inRight(el) ? fillRight : fillPanel;
      // 颜色/透明度/雾化改过之后要重刷：只认 data 标记会把旧配色一直留在面板上
      if (el.dataset.cwpeGlassPanel === '1' && el.dataset.cwpeGlassSig === fill.sig) {
        // 面板自己没变，但展开后新渲染出来的行/分区还没清 —— 用子节点数当指纹补一遍
        const kids = String(el.querySelectorAll('*').length);
        if (el.dataset.cwpeGlassKids === kids) continue;
        clearInnerFills(el);
        softenPanelBorders(el);
        el.dataset.cwpeGlassKids = kids;
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width * r.height < 9000) continue;            // 小芯片不铺模糊，省性能
      if (!isDarkSolid(getComputedStyle(el).backgroundColor)) continue;
      applyPanelGlass(el, fill);
      // 面板内部的实色底衬 / 深色分隔条让出来，玻璃才透得过去（不动圆角和布局）
      clearInnerFills(el);
      // 「黑线」：Codex 在这类面板内部用深色分隔线（border/divide），铺上半透明底之后
      // 那些线会比底色更暗、看着像一道黑边。把面板内所有深色边框换成一层浅白。
      softenPanelBorders(el);
      el.dataset.cwpeGlassKids = String(el.querySelectorAll('*').length);
    }

    // 右栏的容器本身通常是透明的（--app-shell-panel-background 被设成 transparent），
    // 真正画底的是它内部的某一层。所以再补一遍：在右栏容器里找「面积够大的深色面」。
    for (const rc of rightContainers) {
      if (rc.closest('#cwpe-panel, #cwpe-layer, .cwpe-fab')) continue;
      for (const el of rc.querySelectorAll('*')) {
        if (el.closest('#cwpe-panel, #cwpe-layer, .cwpe-fab, .cwpe-native-chip')) continue;
        const r = el.getBoundingClientRect();
        if (r.width * r.height < 9000) continue;
        if (el.dataset.cwpeGlassPanel === '1' && el.dataset.cwpeGlassSig === fillRight.sig) continue;
        if (!isDarkSolid(getComputedStyle(el).backgroundColor)) continue;
        applyPanelGlass(el, fillRight);
        clearInnerFills(el);
        softenPanelBorders(el);
      }
    }
  }

  /** 把面板内部「宽条状」的实色底 / 渐变清掉：那些就是玻璃面板上的一道道黑带。 */
  function clearInnerFills(panel) {
    const pw = panel.getBoundingClientRect().width || 1;
    let n = 0;
    for (const el of panel.querySelectorAll('*')) {
      if (n >= 150) break;
      if (el.dataset.cwpeGlassSub === '1') continue;
      if (el.closest('#cwpe-panel, .cwpe-fab, .cwpe-layer')) continue;
      const r = el.getBoundingClientRect();
      // 只处理「接近整宽」的条状元素：图标、缩略图这类小方块保持原样
      if (r.width < pw * 0.55 || r.height < 10) continue;
      const cs = getComputedStyle(el);
      const dark = isDarkSolid(cs.backgroundColor);
      const img = cs.backgroundImage !== 'none';
      if (!dark && !img) continue;
      applyPanelGlass(el, { bg: 'transparent', blur: '', border: '', sig: 'transparent' });
      el.dataset.cwpeGlassSub = '1';
      n++;
    }
  }

  /** 把面板内部的深色边框换成浅色（只改颜色，不动宽度和布局）。 */
  function softenPanelBorders(root) {
    const LIGHT = 'rgba(255, 255, 255, .10)';
    const nodes = [root, ...root.querySelectorAll('*')];
    let touched = 0;
    for (const el of nodes) {
      if (touched > 120) break;
      const cs = getComputedStyle(el);
      const widths = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth];
      if (widths.every((w) => parseFloat(w) === 0)) continue;
      const colors = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
      const dark = colors.some((col) => isDarkSolid(col));
      if (!dark) continue;
      if (!el.__cwpeBorderPrev) el.__cwpeBorderPrev = el.style.getPropertyValue('border-color');
      el.style.setProperty('border-color', LIGHT, 'important');
      el.dataset.cwpeGlassBorder = '1';
      touched++;
    }
  }

  /** 面板是点开才有的，用 MutationObserver 在绘制前补上，避免「先实色后玻璃」的闪。 */
  let panelObserver = null;
  /** 路由切换窗口：给根节点挂 0.5 秒的 cwpe-switching，并立刻补一次 inline 玻璃。
 *  为什么要有它：新对话 → 对话 的那一刻 Codex 会把输入框从页面中间搬到最下面并做布局动画，
 *  投影/包装层的实色底在动画里被裁切成硬边，看起来就是"输入框周围闪一下黑框"。
 *  单靠 MutationObserver 抓不到（React 会原地复用输入框节点，不是新插入）。 */
  let switchTimer = 0;
  function markSwitch() {
    const rootEl = document.documentElement;
    rootEl.classList.add('cwpe-switching');
    clearTimeout(switchTimer);
    switchTimer = setTimeout(() => {
      try { rootEl.classList.remove('cwpe-switching'); } catch { /* ignore */ }
    }, 520);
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
    wrap('pushState');
    wrap('replaceState');
    window.addEventListener('popstate', () => { try { markSwitch(); } catch { /* ignore */ } });
  }

  function startPanelObserver() {
    if (!document.body) return;
    // 观察器挂在 window 上：热注入换实例时，上一代的观察器必须被摘掉，
    // 否则它用旧代码继续给新面板贴样式（而且旧代码不留原值，还原时就还不了）。
    if (window.__CWPE_PANEL_OBSERVER__) {
      try { window.__CWPE_PANEL_OBSERVER__.disconnect(); } catch { /* ignore */ }
    }
    let queued = false;
    let composerQueued = false;
    let markSwitchTimer = 0;
    panelObserver = new MutationObserver((muts) => {
      if (!generationAlive()) { try { panelObserver.disconnect(); } catch { /* ignore */ } return; }
      // 输入框（重新）挂载 = 路由在切 / 刚发完消息。这一拍必须立刻补 inline 玻璃，
      // 否则要等 2.5 秒那轮定时器，中间就是"黑框闪一下"。跟面板那条分开排队，
      // 因为 enforceGlass 比 glassifyPanels 贵，不该被每条聊天流水的 DOM 更新带着跑。
      if (!composerQueued) {
        for (const m of muts) {
          if (m.type !== 'childList') continue;
          for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if ((n.matches && n.matches('[class*="ComposerLayoutBody"]'))
              || (n.querySelector && n.querySelector('[class*="ComposerLayoutBody"]'))) {
              composerQueued = true;
              break;
            }
          }
          if (composerQueued) break;
        }
        if (composerQueued) {
          requestAnimationFrame(() => {
            composerQueued = false;
            // 布局动画期间给根节点打个标记：CSS 里那一档会把外投影摘掉，
            // 避免输入框被裁切时投影看起来像"围一圈黑框"。
            const rootEl = document.documentElement;
            rootEl.classList.add('cwpe-switching');
            clearTimeout(markSwitchTimer);
            markSwitchTimer = setTimeout(() => {
              try { rootEl.classList.remove('cwpe-switching'); } catch { /* ignore */ }
            }, 520);
            try { enforceGlass(); } catch { /* ignore */ }
            try { enforceRadius(); } catch { /* ignore */ }
          });
        }
      }
      if (queued) return;
      // 只关心「新出现的浮层」和「浮层换了类名」，别被聊天流水的 DOM 更新带着空转
      let hit = false;
      for (const m of muts) {
        if (m.type === 'childList') {
          for (const n of m.addedNodes) {
            if (n.nodeType !== 1) continue;
            if ((n.matches && n.matches(PANEL_SELECTOR)) || (n.querySelector && n.querySelector(PANEL_SELECTOR))) { hit = true; break; }
          }
        } else if (m.type === 'attributes' && m.target.nodeType === 1) {
          if (m.target.matches && m.target.matches(PANEL_SELECTOR) && m.target.dataset.cwpeGlassPanel !== '1') hit = true;
        }
        if (hit) break;
      }
      if (!hit) return;
      queued = true;
      // rAF 仍在绘制之前，样式不会闪；比微任务稳（一次只跑一帧）
      requestAnimationFrame(() => { queued = false; glassifyPanels(); });
    });
    panelObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    window.__CWPE_PANEL_OBSERVER__ = panelObserver;
  }

  function enforceGlass() {
    if (state.native) return;   // 一键原生期间别再往页面写任何 inline 覆盖
    const c = cfg();
    // 判据用「壁纸层在不在」而不是 state.current：清单刷新失败时 state.current 会
  // 短暂为 null，那时会把玻璃整块还原成 Codex 原生不透明底，表现就是背景一闪一闪地黑。
  const want = !!c.glass && c.cwpeGlassSidebar !== false && !!document.getElementById(LAYER_ID);
    const alpha = (Number(c.glassAlpha) || 62) / 100;
    const bg = `rgba(${glassRgb()}, ${alpha.toFixed(3)})`;
    const blur = `blur(${(Number(c.glassBlur) || 12)}px) saturate(140%)`;
    // 主内容区只压一层很淡的暗色：它的原生底色就是透明的，压太实会把壁纸整块盖死
    // （真机反馈「大黑框全挡住了」就是这个）。不加 backdrop-filter —— 加了壁纸会糊成
    // 一团，反而不像壁纸。
    const mainDim2 = Math.max(0, Math.min(100, Number(c.contentDim) || 0)) / 100;
    const mainBg = `rgba(8, 8, 12, ${mainDim2.toFixed(3)})`;

    for (const el of document.querySelectorAll('main')) {
      if (want) applyGlassTo(el, mainBg, null);
      else restoreGlass(el);
    }
    for (const el of document.querySelectorAll('aside.app-shell-left-panel')) {
      // 注意：会话标题栏 header 也带 data-app-shell-titlebar=true，不能一起玻璃化，
      // 否则整条标题栏会变成一条 0.62 的灰色横带（真机反馈「上面这个遮罩」）。
      if (want) applyGlassTo(el, bg, blur);
      else restoreGlass(el);
    }
    // app shell 根容器：新版把底色从 background-color 换成了铺满整窗的
    // linear-gradient(50% 黑)，html/body 透明了也白搭 —— 壁纸在它后面被整体压成灰。
    // 用 class 里的 CSS 变量名定位，不依赖具体工具类顺序。
    for (const el of document.querySelectorAll('[class*="app-shell-left-panel-width"]')) {
      if (want) applyGlassTo(el, 'transparent', null);
      else restoreGlass(el);
    }
    // 主内容底衬：absolute inset-y-0 end-0 + bg-surface，实色撑满内容区，
    // 是「壁纸不透明」的直接原因。类名可能变，按 token 判，圆角和布局保持原样。
    for (const el of document.querySelectorAll('[class~="bg-surface"]')) {
      const cl = el.classList;
      if (!cl.contains('rounded-s-xl-base') && !(cl.contains('inset-y-0') && cl.contains('end-0'))) continue;
      if (want) applyGlassTo(el, 'transparent', null);
      else restoreGlass(el);
    }
    // 内容区上下渐隐条（渐变起点是 Codex 的实色底，会在壁纸上留一条硬边横带）
    for (const el of document.querySelectorAll('[class*="app-shell-content-fade"]')) {
      if (want) applyGlassTo(el, 'transparent', null);
      else restoreGlass(el);
    }
    // 输入框是三层嵌套，宽度不一：fade 约 965、surface 约 953、本体 736。渐变若按元素自身
    // 宽度铺，会比卡片左右各宽出 100 多像素，看着像一条更宽的暗带（真机反馈「还是有」）。
    // 所以把渐变收窄到与本体同宽、水平居中，多出来的部分不画。
    for (const el of document.querySelectorAll('[class*="surface-nr8PSS"], [class*="background-uNUrfY"][class*="surface-"]')) {
      if (want) applyGlassTo(el, 'transparent', null);
      else restoreGlass(el);
    }
    // 聊天区顶/底部渐隐遮罩同样清掉（CSS 匹配不到的变体由这里兜底）
    for (const el of document.querySelectorAll('[class*="MainContentTopFade"], [class*="MainContentBottomFade"], [class*="ContentTopFade"], [class*="ContentBottomFade"]')) {
      if (want) {
        el.style.setProperty('background', 'transparent', 'important');
        el.style.setProperty('background-image', 'none', 'important');
      } else {
        el.style.removeProperty('background');
        el.style.removeProperty('background-image');
      }
    }
    // 输入框本体才是毛玻璃：不透明度/雾化走它自己的两档（cwpeComposerAlpha / cwpeComposerBlur）
    const composerAlpha = clampNum(c.cwpeComposerAlpha, 0, 100, 78) / 100;
    const composerBlur = clampNum(c.cwpeComposerBlur, 0, 60, 26);
    for (const el of document.querySelectorAll('[class*="ComposerLayoutBody"]')) {
      if (want) applyGlassTo(el, 'rgba(' + glassRgb() + ', ' + composerAlpha.toFixed(3) + ')', `blur(${composerBlur}px) saturate(150%)`);
      else restoreGlass(el);
    }
    // 输入框内部还有一层 Codex 的次级表面色 rgb(40,40,40)（"选择项目"那行就是它），
    // 它不透明，会把本体切成深浅两段 —— 真机反馈的「中间有分界线」。
    for (const el of document.querySelectorAll('main *, [class*="ComposerLayoutRoot"] *')) {
      if (!want) continue;
      const bg = getComputedStyle(el).backgroundColor;
      if (bg === 'rgb(40, 40, 40)' || bg === 'rgb(24, 24, 24)') {
        el.style.setProperty('background', 'transparent', 'important');
      }
    }
    // 紧贴输入框上方那条 fade-* 是渐隐遮罩，作用是让聊天内容淡入背景。
    // 给它铺实色会变成一条突兀的横带（真机反馈「这是啥」），所以只给渐变、不给模糊。
    for (const el of document.querySelectorAll('[class*="background-uNUrfY"][class*="fade-"]')) {
      if (want) applyGlassTo(el, 'transparent', null);
      else restoreGlass(el);
    }
    // DreamSkin 会在 body 上铺自己的背景图 + 一层深蓝底色，压在壁纸层之上：
    // 标题栏、侧栏顶部这些没被面板盖住的位置就会露出一块块暗色（真机反馈「黑色的框」）。
    // 这里直接把 body 让干净，壁纸才能一路透到最上面。
    if (document.body) {
      if (want) {
        if (document.body.__cwpeBgForced !== 'set') {
          document.body.__cwpeBgOrig = document.body.style.getPropertyPriority('background');
          document.body.__cwpeBgForced = 'set';
        }
        document.body.style.setProperty('background', 'transparent', 'important');
        document.body.style.setProperty('background-image', 'none', 'important');
      } else if (document.body.__cwpeBgForced === 'set') {
        document.body.style.removeProperty('background');
        document.body.style.removeProperty('background-image');
        document.body.__cwpeBgForced = '';
      }
    }
  }
  // 面板玻璃化也挂在同一个节拍上：面板折叠/展开、换内容不一定触发 class 变化，
// 靠观察器会漏；2.5 秒兜一次够用，代价是几十次 getComputedStyle。
  every(() => { enforceGlass(); glassifyPanels(); }, 2500);

  // 心跳：宿主是被计划任务看管的独立进程，可能重启（watchdog 拉起、更新后重启）。
  // 宿主一旦断过，页面里的 video/iframe 已经指向失效地址，光靠 CSS 不会自己回来 ——
  // 所以这里一旦发现「之前断了、现在通了」，就重新拉清单并重建壁纸层。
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

  // ── 壁纸层 ─────────────────────────────────────────────────────────────
  function layer() {
    let el = document.getElementById(LAYER_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = LAYER_ID;
      el.style.zIndex = '0';
      document.body.insertBefore(el, document.body.firstChild);
    }
    return el;
  }

  function stopSlides() {
    if (state.slides.timer) { clearInterval(state.slides.timer); state.slides.timer = 0; }
    state.slides.images = [];
    state.slides.index = 0;
  }

  function fitCss() {
    const f = cfg().fit;
    return f === 'fill' ? 'fill' : f === 'contain' ? 'contain' : 'cover';
  }

  function render() {
    // 不铺壁纸：直接把层摘掉，状态留在 state.current 里，切回来时照旧能画。
    if (cfg().cwpeWallpaper === false) {
      const old = document.getElementById(LAYER_ID);
      if (old) old.remove();
      document.documentElement.classList.remove('cwpe-on');
      return;
    }
    const el = layer();
    el.replaceChildren();
    stopSlides();
    const w = state.current;
    document.documentElement.classList.toggle('cwpe-on', !!w);
    if (!w) { el.style.display = 'none'; return; }
    el.style.display = 'block';

    if (w.type === 'video' && w.media) {
      const v = document.createElement('video');
      const cap = Number(state.fpsTarget) || 0;
      // 有抽帧副本就直接用它（省解码），没有就先用原片，后台等副本生成好再换源
      const maxw = maxWidthCfg();
      const ready = cap ? transcodeUrl(w, cap, maxw) : '';
      v.src = ready || (BASE + w.media);
      // autoplay 必须关：开着的话 render() 一挂上去就自己播，暂停档等于没生效。
      // 播放与否只由 state.playing 决定。
      v.autoplay = false;
      v.loop = true; v.playsInline = true; v.preload = 'auto';
      v.muted = cfg().volume === 0;
      v.volume = Math.min(1, (Number(cfg().volume) || 0) / 100);
      v.style.objectFit = fitCss();
      el.appendChild(v);
      // 必须在 append 之后再 play()：元素还没进 DOM 时 play() 会被拒（AbortError），
      // 这也是"暂停之后再也播不起来 / 暂停不生效"的一半原因（另一半是 autoplay）。
      const kick = () => {
        if (!v.isConnected) return;
        if (state.playing) v.play().catch(() => {});
        else { try { v.pause(); } catch { /* ignore */ } }
      };
      kick();
      v.addEventListener('loadeddata', kick, { once: true });
      if (cap && !ready) maybeUpgradeToTranscoded(w, cap, maxw, v, 0);
    } else if (w.slides) {
      renderSlides(el, w);
    } else if (w.type === 'image' && w.media) {
      const img = document.createElement('img');
      img.src = BASE + w.media;
      img.style.objectFit = fitCss();
      el.appendChild(img);
    } else if ((w.type === 'scene' || w.type === 'web') && (w.sceneLiveSrc || w.webLiveSrc)) {
      // 暂停时退到静态预览：这一支以前什么都不挂，暂停一次壁纸层就空了，
      // 页面上看到的是纯黑底（真机反馈「壁纸没了」）。
      if (state.playing) el.appendChild(liveFrame(w));
      else if (w.preview) {
        const img = document.createElement('img');
        img.src = BASE + w.preview;
        img.style.objectFit = fitCss();
        el.appendChild(img);
      }
    } else if (w.preview) {
      const img = document.createElement('img');
      img.src = BASE + w.preview;
      img.style.objectFit = fitCss();
      el.appendChild(img);
    }
    // 位移余量：媒体比视口大 8%（内联 important，样式表里的 inset:0 !important 压不过也别被压）
    for (const node of el.children) {
      // 8% 余量：够覆盖整窗扫描时的 2×depth（1449 宽下约 116px，depth 到 58 也不会露边）
      node.style.setProperty('width', '120%', 'important');
      node.style.setProperty('height', '120%', 'important');
      node.style.setProperty('left', '-10%', 'important');
      node.style.setProperty('top', '-10%', 'important');
      node.style.setProperty('right', 'auto', 'important');
      node.style.setProperty('bottom', 'auto', 'important');
      // Tailwind preflight 给 img/video 设了 max-width:100%，会把 108% 再夹回 100%（实测宽度始终等于视口）
      node.style.setProperty('max-width', 'none', 'important');
      node.style.setProperty('max-height', 'none', 'important');
    }
    reapplyParallax();
    // 壁纸就位后才把玻璃写进具体元素（enforceGlass 依赖 state.current 判定开关）
    enforceGlass();
    glassifyPanels();
  }

  // ── 视频抽帧副本 ─────────────────────────────────────────────────────────
  // 上游的 fpsCap 走它自己的 /media-info + /transcoded 管线，我们宿主管不到那条；
  // 这里用自己的 /cwpe/transcode：让宿主用 ffmpeg 把源视频按目标帧率重编码一份并缓存。
  function transcodeKey(w, cap, maxw) { return String(w.id) + ':' + String(cap) + ':' + String(maxw || 0); }

  function transcodeUrl(w, cap) {
    const map = state.transcodeReady || (state.transcodeReady = {});
    return map[transcodeKey(w, cap)] || '';
  }

  async function maybeUpgradeToTranscoded(w, cap, maxw, video, attempt) {
    if (attempt > 40) return;                       // 约两分钟还不成就算了
    if (!video || !video.isConnected || !w.media) return;
    try {
      const q = '/cwpe/transcode?fps=' + cap + (maxw ? '&maxw=' + maxw : '') + '&url=' + encodeURIComponent(w.media);
      const res = await fetch(API(q), { cache: 'no-store' });
      const st = await res.json();
      if (st && st.state === 'skipped') {
        state.fpsNote = '源 ' + (st.sourceFps || '?') + 'fps，不用抽帧';
        syncFpsRow();
        return;
      }
      if (st && st.ready && st.url) {
        const url = BASE + st.url;
        const map = state.transcodeReady || (state.transcodeReady = {});
        map[transcodeKey(w, cap, maxw)] = url;
        state.fpsNote = '已切到 ' + cap + 'fps' + (maxw ? ' / ' + maxw + 'w' : '') + ' 副本';
        syncFpsRow();
        // 换源会把画面清掉一帧，所以保留播放位置、只在本来就在播时续播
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
        state.fpsNote = '抽帧失败（' + String(st.error || '').slice(0, 40) + '），继续用原片';
        syncFpsRow();
        return;
      }
      const secs = Math.round((st && st.elapsedMs ? st.elapsedMs : 0) / 1000);
      state.fpsNote = (st && st.queued ? '排队中… ' : '正在生成 ' + cap + 'fps 副本… ') + (secs ? secs + 's' : '');
      syncFpsRow();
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
      a.className = 'cwpe-slide cwpe-on';
      b.className = 'cwpe-slide';
      a.style.objectFit = b.style.objectFit = fitCss();
      a.src = list[0];
      if (list[1]) b.src = list[1];
      el.append(a, b);
      const imgs = [a, b];
      state.slides.timer = every(() => {
        const s = state.slides;
        if (!s.images.length || !state.playing) return;
        s.index = (s.index + 1) % s.images.length;
        const show = s.index % 2, hide = (s.index + 1) % 2;
        imgs[show].src = s.images[s.index];
        imgs[hide].src = s.images[(s.index + 1) % s.images.length];
        imgs[show].classList.add('cwpe-on');
        imgs[hide].classList.remove('cwpe-on');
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
      'muted=' + (Number(cfg().volume) > 0 ? 'false' : 'true'),
      'src=' + encodeURIComponent(src),
      'mediaBase=' + encodeURIComponent(mediaBase),
    ].filter(Boolean).join('&');
    const f = document.createElement('iframe');
    f.allow = 'autoplay; fullscreen';
    f.src = API('/wallpaper-engine/scene-live/index.html?' + q);
    return f;
  }

  // ── UI ──────────────────────────────────────────────────────────────
  let fab = null, panel = null, grid = null, dot = null;

  function buildUi() {
    if (fab && fab.isConnected) return;
    fab = document.createElement('div');
    fab.className = 'cwpe-fab';
    // 用内联 SVG 而不是 emoji：这台机器上 🖼 会渲染成一个白方块。
    fab.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
    fab.title = '壁纸引擎';
    fab.addEventListener('click', (e) => { e.stopPropagation(); togglePanel(); });
    document.body.appendChild(fab);

    panel = document.createElement('div');
    panel.className = 'cwpe-panel';
    // 重建时保持原来的开合状态：Codex 每次路由切换都会把 body 子节点整块换掉，
    // DOM 守护把面板补回来的时候如果一律 hidden，用户正改到一半就「自己关了」。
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
        <div class="cwpe-bar">
          <button class="cwpe-tbtn" data-act="prev">⏮</button>
          <button class="cwpe-tbtn" data-act="play" id="cwpe-play">⏸</button>
          <button class="cwpe-tbtn" data-act="next">⏭</button>
          <button class="cwpe-tbtn" data-act="hide">清除</button>
          <label class="cwpe-tbtn">上传<input type="file" id="cwpe-file" accept="video/mp4,image/jpeg,image/png" style="display:none"></label>
          <button class="cwpe-tbtn" data-act="refresh">刷新清单</button>
          <button class="cwpe-tbtn" data-act="connlib">连接壁纸库</button>
        </div>
        <div class="cwpe-wallbox" id="cwpe-wallbox"></div>
        <div class="cwpe-grid" id="cwpe-grid"></div>
      </div>
      <div class="cwpe-pane" data-pane="look" hidden>
        <div class="cwpe-lookbox" id="cwpe-lookbox"></div>
        <div class="cwpe-sect">玻璃</div>
        <div class="cwpe-glassbox" id="cwpe-glassbox"></div>
        <div class="cwpe-sect">对话</div>
        <div class="cwpe-chatbox" id="cwpe-chatbox"></div>
      </div>
      <div class="cwpe-pane" data-pane="radius" hidden><div class="cwpe-radiusbox" id="cwpe-radiusbox"></div></div>
      <div class="cwpe-warn" id="cwpe-warn" hidden></div>`;
    document.body.appendChild(panel);

    dot = panel.querySelector('#cwpe-dot');
    grid = panel.querySelector('#cwpe-grid');
    buildWallBox();
    buildLookBox();
    buildChatBox();
    buildGlassBox();
    buildRadiusBox();
    showPane(state.pane || 'wall');
    panel.addEventListener('click', onPanelClick);
    panel.querySelector('#cwpe-file').addEventListener('change', onUpload);
  }

  /** 切页签：一次只显示一页，杜绝「同一项在两处各出现一遍」。 */
  function showPane(name) {
    if (!panel) return;
    // 旧版本存下来的 'glass' / 'chat' 页签已经并进外观：落到不存在的页时回外观
    if (name && !panel.querySelector('[data-pane="' + name + '"]')) name = 'look';
    state.pane = name;
    for (const b of panel.querySelectorAll('[data-tab]')) {
      b.dataset.on = b.getAttribute('data-tab') === name ? '1' : '0';
    }
    for (const p of panel.querySelectorAll('[data-pane]')) {
      p.hidden = p.getAttribute('data-pane') !== name;
    }
    syncPane(name);
  }

  function syncPane(name) {
    if (name === 'wall') { syncWallBox(); refreshGrid(); }
    else if (name === 'look') { syncLookBox(); syncGlassBox(); syncChatBox(); }
    else if (name === 'radius') syncRadiusBox();
  }

  function syncAllPanes() {
    syncWallBox(); syncLookBox(); syncGlassBox(); syncRadiusBox(); syncChatBox();
  }

  function togglePanel() {
    if (!panel) return;
    panel.hidden = !panel.hidden;
    state.panelOpen = !panel.hidden;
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
      // 从「暂停」档点播放：把档位退回显示器帧率，否则芯片一直停在暂停上
      if (next && cfg().cwpeWallpaperFps === 'pause') saveCfg({ cwpeWallpaperFps: 'max' });
      setPlaying(next);
    }
    else if (act === 'hide') { state.current = null; render(); refreshGrid(); }
    else if (act === 'allon') { if (!e.isTrusted) return; exitNative(); syncAllPanes(); }
    else if (act === 'native') { if (!e.isTrusted) return; enterNative(); syncAllPanes(); }
  }

  function syncPlayBtn() {
    const b = panel && panel.querySelector('#cwpe-play');
    if (b) b.textContent = state.playing ? '⏸' : '▶';
  }

  function typeBadge(t) {
    return ({ scene: '场景', web: '网页', video: '视频', image: '图片' }[t] || t || '');
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function refreshGrid() {
    if (!grid) return;
    if (dot) dot.className = 'cwpe-dot' + (state.inventory ? ' ok' : '');
    const list = (state.inventory && state.inventory.wallpapers) || [];
    if (!list.length) {
      grid.innerHTML = '<div class="cwpe-empty">' + (state.inventory ? '没有可用壁纸' : '还没连上壁纸服务') + '</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    const curId = state.current && state.current.id;
    for (const w of list) {
      const it = document.createElement('div');
      it.className = 'cwpe-item' + (w.id === curId ? ' cur' : '');
      it.dataset.wid = w.id;
      // 缩略图用 background 而不是 <img>：Codex 页面把图片元素压扁过（实测 img 高度被压成
      // 一条线），背景图受布局影响小得多。尺寸走内联：样式表里的 min-height 在这页上会被
      // Codex 自己的重置规则压成 auto（实测 computed minHeight=auto、height=2px）。
      it.style.setProperty('min-height', '112px', 'important');
      it.style.setProperty('height', '112px', 'important');
      it.style.setProperty('background-color', '#2a2a31', 'important');
      if (w.preview) {
        it.style.setProperty('background-image', 'url("' + BASE + w.preview + '")', 'important');
        it.style.setProperty('background-size', 'cover', 'important');
        it.style.setProperty('background-position', 'center', 'important');
        it.style.setProperty('background-repeat', 'no-repeat', 'important');
      }
      it.innerHTML = '<span class="bd" style="position:absolute;top:6px;left:6px;padding:1px 6px;border-radius:5px;font-size:10px;background:rgba(10,10,12,.8);color:#fff;">' +
        esc(typeBadge(w.type)) + '</span>' +
        '<div class="meta" style="position:absolute;left:0;right:0;bottom:0;padding:12px 7px 5px;font-size:11px;line-height:1.3;background:linear-gradient(to bottom,rgba(10,10,12,0),rgba(10,10,12,.86));">' +
        '<div class="nm" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-all;color:#f0f0f2;">' +
        esc(w.title || w.id) + '</div></div>';
      it.addEventListener('click', () => selectWallpaper(w.id));
      frag.appendChild(it);
    }
    grid.replaceChildren(frag);
  }

  function selectWallpaper(id) {
    const list = (state.inventory && state.inventory.wallpapers) || [];
    const w = list.find((x) => x.id === id);
    if (!w) return;
    state.current = w;
    state.playing = true;
    render();
    syncPlayBtn();
    refreshGrid();
    syncTitle();
    persist({ id });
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
    idx = (idx + delta + list.length) % list.length;
    selectWallpaper(list[idx].id);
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
      render();
      syncPlayBtn();
      refreshGrid();
      syncTitle();
    } catch (err) {
      if (warn) { warn.hidden = false; warn.textContent = '连接壁纸服务失败（127.0.0.1:' + PORT + '）：' + err.message; }
      // 拿不到库存就先把胶囊挂上：不用等注入器下一轮探测（15 秒），用户当场能修。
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
    root.style.removeProperty('--cwpe-px');
    root.style.removeProperty('--cwpe-py');
    document.querySelectorAll('#' + LAYER_ID + ',[class*="ComposerLayoutRoot"],[class*="ComposerLayoutBody"]').forEach((el) => {
      el.style.removeProperty('--cwpe-px');
      el.style.removeProperty('--cwpe-py');
    });
  }

  // enforceGlass 摸过的选择器清单（和它里面的那几段循环一一对应）。
  // 为什么要按选择器再擦一遍、而不是只靠 glassTouched：inline !important 会跨「客户端代际」
  // 活下来（热注入换了实例，旧实例写的 inline 还在），新实例的 map 里没有它们的原值，
  // 于是「一键原生」了、页面里却还留着上一位写的半透明底。
  const GLASS_SELECTORS = [
    'main',
    'aside.app-shell-left-panel',
    '[class*="app-shell-left-panel-width"]',
    '[class~="bg-surface"]',
    '[class*="app-shell-content-fade"]',
    '[class*="ComposerLayoutBody"]',
    '[class*="surface-nr8PSS"]',
    '[class*="background-uNUrfY"]',
    '[class*="MainContentTopFade"]', '[class*="MainContentBottomFade"]',
    '[class*="ContentTopFade"]', '[class*="ContentBottomFade"]',
  ];
  function purgeInlineGlass() {
    for (const sel of GLASS_SELECTORS) {
      document.querySelectorAll(sel).forEach((el) => {
        el.style.removeProperty('background');
        el.style.removeProperty('background-image');
        el.style.removeProperty('backdrop-filter');
        el.style.removeProperty('-webkit-backdrop-filter');
      });
    }
    // 还有一段补扫把 rgb(24,24,24) / rgb(40,40,40) 的子节点刷成了 transparent，同样按痕迹擦掉
    document.querySelectorAll('main *, [class*="ComposerLayoutRoot"] *').forEach((el) => {
      if (el.style.getPropertyValue('background') === 'transparent') {
        el.style.removeProperty('background');
      }
    });
  }

  /** 页面侧的全部痕迹：顺序是先还原 inline（还读得到原值），再删样式表和节点。 */
  function teardownVisuals() {
    try { stopSlides(); } catch { /* ignore */ }
    state.current = null;
    state.slides.images = [];
    restoreInlineOverrides();
    purgeInlineGlass();
    document.documentElement.classList.remove('cwpe-glass', 'cwpe-on');
    for (const sel of ['#' + LAYER_ID, '#cwpe-chat', '#cwpe-style', '.cwpe-panel', '.cwpe-fab']) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }
    fab = null; panel = null; grid = null; dot = null;
    state.panelOpen = false;
  }

  /**
   * 壁纸被页面 CSP 挡住的提示胶囊。
   *
   * 什么时候会出现：注入器比页面晚到，CSP bypass 没赶上文档创建。页面 CSP 的
   * connect-src 不含 http://127.0.0.1:9327，界面的 fetch 全被拦 —— 按钮在、壁纸不出现。
   * setBypassCSP 对已加载文档无效（实测 before/after 都是 Failed to fetch），但它是
   * session 级的、对**之后创建的文档**有效。所以点一下不能用 location.reload，
   * 而是通过 CDP binding 让注入器先 bypass 再 reload —— 那条路 100% 成。
   */
  let cspChip = null;
  function showCspChip() {
    window.__CWPE_CSP_BLOCKED__ = true;
    if (cspChip && cspChip.isConnected) return;
    if (!document.body) return;       // 等注入器/守护循环下一次调
    if (state.native) return;         // 一键原生：壁纸本来就不该出现
    const b = document.createElement('div');
    b.className = 'cwpe-csp-chip';
    b.textContent = '壁纸未加载 · 点此修复';
    b.title = '页面在注入之前就加载完了，CSP 挡住了壁纸。点一下重载页面（正在生成的回复会中断）。';
    b.style.cssText = [
      'position:fixed', 'left:10px', 'bottom:14px', 'z-index:2147483000',
      'padding:4px 10px', 'border-radius:999px', 'cursor:pointer',
      'background:rgba(120,60,20,.72)', 'color:#ffe9d6',
      'font:11px/16px system-ui,"Segoe UI",sans-serif',
      'border:1px solid rgba(255,190,120,.45)',
      'box-shadow:0 2px 8px rgba(0,0,0,.35)', 'user-select:none',
    ].join(';');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      // 直接 location.reload() 只是白重载一次：新文档照样吃页面 CSP（实测）。
      // 必须让注入器先给这条 target 开 setBypassCSP，再让它重载 —— 只有这个顺序
      // 才 100% 生效，因为 bypass 是 session 级、只对之后创建的文档起作用。
      b.textContent = '正在修复…';
      try {
        if (typeof window.__cwpeHost === 'function') {
          window.__cwpeHost(JSON.stringify({ t: 'repair' }));
          setTimeout(() => {
            if (b.isConnected && window.__CWPE_CSP_BLOCKED__) b.textContent = '修复请求已发出…';
          }, 2500);
          return;
        }
      } catch { /* 没有桥就退回裸重载 */ }
      b.textContent = '正在重载…';
      location.reload();
    });
    document.body.appendChild(b);
    cspChip = b;
  }
  function hideCspChip() {
    if (window.__CWPE_CSP_BLOCKED__ === false && !cspChip) return;
    window.__CWPE_CSP_BLOCKED__ = false;
    if (cspChip) { cspChip.remove(); cspChip = null; }
  }

  /** 原生模式下唯一的入口：左下角一枚半透明小胶囊。inline 样式，不依赖被删掉的样式表。 */
  function buildNativeChip() {
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    if (!document.body) return;
    const b = document.createElement('div');
    b.className = 'cwpe-native-chip';
    b.textContent = '壁纸';
    b.title = '当前是原生界面 · 点一下恢复壁纸引擎';
    b.style.cssText = [
      'position:fixed', 'left:10px', 'bottom:56px', 'z-index:2147483000',
      'padding:3px 9px', 'border-radius:999px',
      'background:rgba(20,20,24,.55)', 'color:#e6e6ea',
      'font:11px/16px system-ui,"Segoe UI",sans-serif',
      'border:1px solid rgba(255,255,255,.18)', 'cursor:pointer',
      'opacity:.3', 'transition:opacity .15s', 'user-select:none',
      'backdrop-filter:none', 'box-shadow:none',
    ].join(';');
    b.addEventListener('mouseenter', () => { b.style.opacity = '.95'; });
    b.addEventListener('mouseleave', () => { b.style.opacity = '.32'; });
    b.addEventListener('click', (e) => { e.stopPropagation(); exitNative(); });
    document.body.appendChild(b);
  }

  /** 一键原生（软）：三个外观层全关，但 🖼 按钮和面板留着 —— 调东西不能有前置条件。 */
  function enterNative() {
    const already = cfg().cwpeWallpaper === false && cfg().glass === false && cfg().cwpeRadius === false;
    if (already) return 'already-native';
    saveCfg({ cwpeWallpaper: false, glass: false, cwpeRadius: false });
    state.native = false;      // 不做「拆 UI」那套，面板必须一直在
    setNativeFlag(false);      // 清掉旧版留下的硬撤标记
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    // 立刻还原 inline 覆盖（不等 enforceGlass 的 2.5 秒轮询）
    restoreInlineOverrides();
    purgeInlineGlass();
    // 同步摘掉壁纸层：refreshAll 是异步的，等它会有 1-2 秒的延迟感
    const layerEl = document.getElementById(LAYER_ID);
    if (layerEl) layerEl.remove();
    document.documentElement.classList.remove('cwpe-on');
    ensureStyle();
    ensureChat();
    refreshAll();
    syncAllPanes();
    window.__CWPE_NATIVE__ = true;
    return 'native';
  }

  /** 回到完整外观：壁纸 + 玻璃 + 圆角全开（幂等，重复调用不报错）。 */
  function exitNative() {
    const wasFull = cfg().cwpeWallpaper !== false && cfg().glass !== false && cfg().cwpeRadius !== false && !state.native;
    saveCfg({ cwpeWallpaper: true, glass: true, cwpeRadius: true });
    state.native = false;
    setNativeFlag(false);
    document.querySelectorAll('.cwpe-native-chip').forEach((n) => n.remove());
    ensureStyle();
    buildUi();
    refreshAll();
    startParallax();
    window.__CWPE_BOOTED__ = true;
    window.__CWPE_NATIVE__ = false;
    return wasFull ? 'already-wallpaper' : 'wallpaper';
  }

  /**
   * 硬撤（逃生口，只在 CLI 用）：把客户端自己从页面里拆干净，连 🖼 按钮都不留，
   * 只留一枚「壁纸」胶囊回来。面板自己做不出来的时候用这条。
   */
  function hardTeardown() {
    state.native = true;
    setNativeFlag(true);
    teardownVisuals();
    buildNativeChip();
    window.__CWPE_NATIVE__ = true;
    return 'hard-native';
  }

  // ── 连接壁纸库 / 首次教程 ────────────────────────────────────────────────
  // 别人装上之后最常见的问题不是功能，而是"我库里怎么一张都没有"：
  //   壁纸不是随包发的，是从他自己的 Steam / Wallpaper Engine 里读的。
  // 所以这里做三件事：体检（连没连上）、选目录（本机对话框）、选完自动重启后回填清单。
  function setWarn(text) {
    const w = panel && panel.querySelector('#cwpe-warn');
    if (!w) return;
    if (!text) { w.hidden = true; w.textContent = ''; return; }
    w.hidden = false;
    w.textContent = text;
  }

  async function fetchPreflight() {
    try {
      const res = await fetch(API('/cwpe/preflight'), { cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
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
      const res = await fetch(API('/cwpe/pick-folder'), { method: 'POST' });
      picked = await res.json();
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
      const res = await fetch(API('/cwpe/connect'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: picked.path }),
      });
      out = await res.json();
    } catch (err) {
      // 连接成功后 host 会主动退出重启，fetch 可能直接断在这里 —— 这不算失败
      out = { ok: true, restart: true };
    }
    if (out && out.ok === false) {
      setWarn('这个目录用不了：' + (out.hint || out.error));
      return;
    }
    setWarn('已连接' + (out.workshopCount ? '（' + out.workshopCount + ' 张壁纸）' : '') + '，壁纸服务重启中…');
    const p = await waitForHost(25000);
    await refreshAll();
    await markTutorialDone();
    hideTutorial(true);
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
    const wrap = document.createElement('div');
    wrap.id = 'cwpe-tut-wrap';
    wrap.innerHTML = TUTORIAL_HTML;
    document.body.appendChild(wrap);
    wrap.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-tut]');
      if (!btn) return;
      const act = btn.getAttribute('data-tut');
      if (act === 'skip') { await markTutorialDone(); hideTutorial(true); return; }
      if (act === 'upload') {
        await markTutorialDone();
        hideTutorial(true);
        if (panel) {
          panel.hidden = false;
          state.panelOpen = true;
          showPane('wall');
          const file = panel.querySelector('#cwpe-file');
          if (file) file.click();
        }
        return;
      }
      if (act === 'connect') {
        btn.disabled = true;
        btn.textContent = '连接中…';
        await connectLibrary();
        btn.disabled = false;
        btn.textContent = '选择 Steam 目录';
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
    // 必须等 complete：Codex 是 React 应用，DOMContentLoaded 之后还会重排 body，
    // 太早挂上去的节点会被整块替换掉（实测 fab 消失、items 归零）。
    if (document.readyState !== 'complete' || !document.body) {
      setTimeout(boot, 300);
      return;
    }
    // 早期调试注入的探针残留（旧版脚本留下的），见到就清掉
    const leftover = document.getElementById('cwpe-probe');
    if (leftover) leftover.remove();
    dropObsoleteKeys();
    // 给外部（CDP 工具 / 桌面快捷方式）留的开关，两种模式下都在
    window.__CWPE_RESTORE_NATIVE__ = enterNative;
    window.__CWPE_RESTORE_WALLPAPER__ = exitNative;
    window.__CWPE_HARD_TEARDOWN__ = hardTeardown;
    // 注入器判定「CSP 把壁纸挡住了」时调这个，挂/撤提示胶囊
    window.__CWPE_CSP_CHIP__ = (on) => { if (on) { showCspChip(); return 'shown'; } hideCspChip(); return 'hidden'; };
    // 调试出口：面板玻璃化的状态在这里能直接看/直接调，省得每次都靠截图猜
    window.__CWPE_DEBUG__ = {
      panels: () => ({
        marked: document.querySelectorAll('[data-cwpe-glass-panel]').length,
        native: state.native,
        glass: cfg().glass,
      }),
      glassify: () => { glassifyPanels(); return 'ran'; },
      restorePanels: () => { restoreAllPanelGlass(); return 'restored'; },
      // 连接壁纸库 / 重看教程（面板按钮走的是同一条路径）
      connect: () => connectLibrary(),
      tutorial: () => { tutorialChecked = false; maybeShowTutorial(true); return 'shown'; },
      preflight: () => fetchPreflight(),
      // 输入框祖先链体检：谁在画实色底，一条命令就能看出来（下次再闪先跑这个）
      ancestors: () => {
        const body = document.querySelector('[class*="ComposerLayoutBody"]');
        if (!body) return 'no-composer';
        const out = [];
        let p = body;
        for (let i = 0; i < 12 && p; i++, p = p.parentElement) {
          const cs = getComputedStyle(p);
          const before = getComputedStyle(p, '::before');
          out.push({
            cls: String(p.className).slice(0, 40),
            bg: cs.backgroundColor,
            img: cs.backgroundImage === 'none' ? '' : 'has-img',
            shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 40),
            pbg: before.backgroundColor,
            pimg: before.backgroundImage === 'none' ? '' : 'has-img',
          });
        }
        return out;
      },
    };
    // 外部改完 localStorage 里的配置（CLI 的 shape/wallpaper 模式）后用它一次性重刷
    window.__CWPE_APPLY_CONFIG__ = () => {
      const c = cfg();
      window.__CWPE_NATIVE__ = c.cwpeWallpaper === false && c.glass === false && c.cwpeRadius === false;
      ensureStyle();
      ensureChat();
      refreshAll();
      return 'applied';
    };
    // 旧版「硬撤」留下的标记：清掉。现在原生只是三个开关全关，页面照常引导航和面板。
    if (nativeWanted()) setNativeFlag(false);
    window.__CWPE_NATIVE__ = cfg().cwpeWallpaper === false && cfg().glass === false && cfg().cwpeRadius === false;
    state.fpsTarget = fpsTargetFrom(cfg().cwpeWallpaperFps);
    ensureStyle();
    buildUi();
    refreshAll();
    startParallax();
    document.addEventListener('visibilitychange', onVisibility);
    window.__CWPE_BOOTED__ = true;
    startDomGuard();
    startPanelObserver();
    hookRouteChanges();
    setTimeout(maybeShowTutorial, 1200);
  }

  // DOM 守护：React 重渲染 / 路由切换会整块替换 body 子节点，把 fab 和 panel 一并带走。
  // 每 3 秒确认一次，缺了就补回去（壁纸层同理）。
  let guardStarted = false;
  function startDomGuard() {
    if (guardStarted) return;
    guardStarted = true;
    every(() => {
      if (!document.body) return;
      if (state.native) return;   // 一键原生：别把刚撤掉的按钮和壁纸层又补回来
      // 「壁纸被 CSP 挡住」的提示同样会被 React 重渲染带走，每轮补一次
      if (window.__CWPE_CSP_BLOCKED__ && !document.querySelector('.cwpe-csp-chip')) showCspChip();
      if (!document.querySelector('.cwpe-fab') || !document.querySelector('.cwpe-panel')) {
        fab = null; panel = null; grid = null; dot = null;
        buildUi();
        syncPlayBtn();
        syncTitle();
        refreshGrid();
      }
      if (state.current && !document.getElementById(LAYER_ID)) render();
    }, 3000);
  }

  if (document.readyState === 'complete') {
    boot();
  } else {
    window.addEventListener('load', () => boot(), { once: true });
    // load 事件可能已经错过（脚本晚注入），boot 自己会轮询 readyState，这里再兜一次
    setTimeout(boot, 800);
  }
})();