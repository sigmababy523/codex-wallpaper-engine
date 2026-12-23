/**
 * pages.mjs — 从 CDP 的 /json/list 里挑出「该注入的那个页面」。
 *
 * 为什么需要排序：Codex++ 的虚拟账号模式会多开窗口（detached-window、宠物/头像浮层、
 * 插件市场窗），/json/list 的顺序就是连接顺序，不保证主窗在前。原来直接取 pages[0]，
 * 结果注入器连到 detached-window，主窗反而没有壁纸。
 *
 * 第二个用途：识别登录/授权页。Codex 掉登录态时界面会落到「连接我的 GitHub 账号」，
 * 在这种页面上做 CSP 修复重载会打断登录跳转，所以只许就地注入，不许重载。
 */

const MAIN_SHELL = /^(app:\/\/-\/index\.html|file:\/\/.*?(\/|\\)index\.html)/i;
const LOCAL_WEB = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i;
const SECONDARY = /detached-window|avatar-overlay|(^|[/?&=])pet([/?&=]|$)|overlay/i;
const NEVER_HOST = /avatar-overlay|(^|[/?&=])pet([/?&=]|$)/i;
const NEVER = /^(devtools:|chrome-extension:|chrome:|about:|data:|blob:)/i;

/**
 * 排序后的候选页面：主窗（app://-/index.html 或 file://…index.html）第一，
 * 其它 app:// 页其次，https://localhost 的内嵌页垫后（Codex++ 的插件市场就在这），
 * detached-window / 浮层类窗口一律最后。
 *
 * 不按 scheme 一票否决：四种账号/供应商模式下 Codex 的壳来源可能不同（app:// 或 file://），
 * 但注入用的都是 CDP，与 scheme 无关；只有 devtools/扩展/data 这些页面永远不是主界面。
 */
export function rankCodexPages(list) {
  const scored = [];
  let hasShellPage = false;
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || t.type !== 'page' || typeof t.url !== 'string' || !t.webSocketDebuggerUrl) continue;
    if (NEVER.test(t.url)) continue;
    // 头像/宠物浮层永远不是壁纸宿主：否则它先于主窗出现时会被当成主窗注入，
    // 页面 fetch 被 CSP 挡住后在左下角留下「壁纸未加载」胶囊。它们也不该当 satellite。
    let hostUrl = t.url;
    try { hostUrl = decodeURIComponent(t.url); } catch { /* keep raw */ }
    if (NEVER_HOST.test(hostUrl)) continue;
    let score = 0;
    if (SECONDARY.test(t.url)) score = 0;
    else if (MAIN_SHELL.test(t.url)) score = 100;
    else if (t.url.startsWith('app://')) score = 60;
    else if (LOCAL_WEB.test(t.url)) score = 40;
    else score = 20;
    if (score >= 60) hasShellPage = true;
    scored.push({ score, page: t });
  }
  // 只在「一个壳页面都没有」时才把 https://localhost 的内嵌页当候选。
  // 四种账号/供应商模式下 Codex 的壳始终是 app://（实测），localhost 页是 Codex++ 的
  // 插件市场 / 内嵌面板；壳在的时候别把壁纸注进去，否则会在别人的 webview 上糊一层。
  const kept = hasShellPage ? scored.filter((x) => x.score >= 60) : scored;
  return kept.sort((a, b) => b.score - a.score).map((x) => x.page);
}
