/**
 * inject-payload.mjs — 注入载荷的唯一来源。
 *
 * 把 wallpaper-page.js 的源码搓成一条可以直接交给 `Runtime.evaluate` 或
 * `Page.addScriptToEvaluateOnNewDocument` 的表达式：先摘掉上一代实例，再原地执行源码。
 *
 * 为什么是这个形状（三条硬约束）：
 *   1. 源码必须以字面量出现在表达式里，不能走 `eval`。页面 CSP 是
 *      `default-src 'none'`，页面里的 eval 被禁；而 CDP 注入的表达式本身不受 CSP 管。
 *   2. 同一份表达式两处复用：新文档脚本（文档起点执行）和已加载页面的就地注入。
 *      客户端自己会等到 `document.readyState === 'complete'` 再挂 DOM（见 boot()），
 *      外层不需要再判就绪。
 *   3. 失败必须留痕：源码抛错时写 `window.__CWPE_INJECT_ERROR__`，注入器靠它区分
 *      「没注入」和「注入了但客户端自己报错」，不用去猜。
 *
 * 旧实现是「页面里 fetch /wallpaper-engine/client.js 再 eval」，那条路依赖页面网络，
 * 而 CSP bypass 只对 bypass 之后创建的文档生效 —— 注入器晚到一步就永久失败。
 */

import { existsSync, readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { join } from 'node:path';

// 升级目录可能还留有旧版 .js，优先选择这一版安装包携带的 .br。
export function clientFile(dir) {
  const file = join(dir, 'wallpaper-page.js');
  return existsSync(file + '.br') ? file + '.br' : file;
}
export function readClient(file) {
  const bytes = readFileSync(file);
  return (file.endsWith('.br') ? brotliDecompressSync(bytes) : bytes).toString('utf8');
}

// 兼容没有释放钩子的旧版本。
const RESET_SELECTORS = [
  '#cwpe-layer', '#cwpe-style', '#cwpe-chat',
  '.cwpe-fab', '.cwpe-panel', '.cwpe-native-chip', '.cwpe-native-chip-tip', '.cwpe-csp-chip',
];
const resetClient = `
    window.__CWPE_DISPOSE__?.();
    window.__CWPE_ACTIVE__ = undefined;
    window.__CWPE_BOOTED__ = false;
    window.__CWPE_CLIENT_LIVE__ = false;
    for (const sel of ${JSON.stringify(RESET_SELECTORS)}) {
      document.querySelectorAll(sel).forEach((n) => n.remove());
    }`;

/**
 * @param {string} source wallpaper-page.js 的全文
 * @param {{assetKey?: string, lang?: 'zh' | 'en'}} [opts] assetKey 写进页面，注入器用它判断「页面里是不是这一版」
 * @returns {string} 可直接执行的表达式
 */
export function buildPayload(source, { assetKey = '', lang = 'zh' } = {}) {
  if (typeof source !== 'string' || !source.trim()) throw new Error('empty client source');
  const uiLang = lang === 'en' ? 'en' : 'zh';
  return `(() => {
  try {
    const key = ${JSON.stringify(String(assetKey))};
    // 同一份源码已经在这个文档里跑着就别再起一代：窗口变量各世界不互通，
    // 只能靠文档上的标记判重，否则每注一次就多一个实例，入口被互相摘来摘去。
    const docEl = document.documentElement;
    // 判重要连「装没装」一起看：只比 key 会在页面被清空后直接返回，
    // 结果是样式和面板都删了、新的一份又不跑，页面永远裸着。
    const live = !!(document.getElementById('cwpe-style') && document.querySelector('.cwpe-entry'));
    if (key && window.__CWPE_ASSET_KEY__ === key && window.__CWPE_DISPOSE__ &&
        !window.__CWPE_BOOTED__ && document.readyState !== 'complete') return;
    if (key && live && (docEl?.getAttribute('data-cwpe-client') === key ||
        (window.__CWPE_ASSET_KEY__ === key && window.__CWPE_BOOTED__))) return;
    ${resetClient}
    if (docEl && key) docEl.setAttribute('data-cwpe-client', key);
    window.__CWPE_ASSET_KEY__ = key;
    window.__CWPE_INJECT_TS__ = Date.now();
    window.__CWPE_INJECT_ERROR__ = null;
    window.__CWPE_LANG__ = ${JSON.stringify(uiLang)};
${source}
  } catch (e) {
    window.__CWPE_INJECT_ERROR__ = String((e && e.stack) || e);
  }
})();`;
}

/**
 * 兜底加载器：读不到或编译不了 wallpaper-page.js 时用。
 * 它依赖页面能 fetch 到宿主（只在 CSP bypass 已生效的文档里可用），
 * 存在的意义是「源码文件坏了也别把整个注入链断掉」。
 */
export function buildLegacyLoader(base, lang = 'zh') {
  const uiLang = lang === 'en' ? 'en' : 'zh';
  return `(async () => {
  try {
    const res = await fetch(${JSON.stringify(String(base) + '/wallpaper-engine/client.js')} + '?_=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return 'HTTP ' + res.status;
    const src = await res.text();
    ${resetClient}
    window.__CWPE_LANG__ = ${JSON.stringify(uiLang)};
    (0, eval)(src);
    return 'ok ' + src.length;
  } catch (e) {
    return 'ERR ' + (e && e.message);
  }
})()`;
}
