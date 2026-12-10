// 给 webwallgl 渲染页补两段上游没有的能力，幂等：
//   1) 场景画质档：URL 的 `aa` / `post` → createScene({ quality: { antiAliasing, postProcessing } })
//   2) 壁纸属性通道：URL 的 `props`（初值）+ postMessage `__cwpeProps`（热更新）→ inst.setProperties()
//
// 为什么需要这个脚本：渲染页来自 npm 依赖 dsh-plugin-wallpaper-engine 的 lib/webwallgl/renderer.js，
// 上游（1.4.2）这两段都没有；而 server/node_modules 不进仓库，所以补丁只能装完再打。
// 每次宿主启动跑一遍：带 CWPE_PATCH_V1 标记就跳过，依赖升级后自动补回。
//
// 用法：node patch-renderer.mjs   （或从 standalone.mjs 里 patchRenderer() 调用）
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const MARK = 'CWPE_PATCH_V1';

export const RENDERER = process.env.CWPE_RENDERER
  || join(HERE, 'node_modules', 'dsh-plugin-wallpaper-engine', 'lib', 'webwallgl', 'renderer.js');

const QUALITY_BLOCK = `// ${MARK} 质量档（\`aa\`）：引擎的 AA_MODES，缺省 off —— 桌面端不传就是硬锯齿边。
// 后处理档（\`post\`）：off/low/medium/high，缺省 high（= 引擎默认「后处理启用」）。
const AA_MODES = new Set(["off", "fxaa", "msaa2", "msaa4"]);
const POST_QUALITIES = new Set(["off", "low", "medium", "high"]);
const aaParam = String(params.get("aa") || "").toLowerCase();
const postParam = String(params.get("post") || "").toLowerCase();
const qualityOpts = {};
if (AA_MODES.has(aaParam)) qualityOpts.antiAliasing = aaParam;
if (POST_QUALITIES.has(postParam)) qualityOpts.postProcessing = postParam;

`;

const CREATE_SCENE_ANCHOR = 'const inst = createScene(host, {';
const DIAG_ANCHOR = `  onDiagnostic: reportDiag,
});`;

const PROPS_BLOCK = `

// ${MARK} 壁纸属性（project.json 的 general.properties）：URL 带初值，postMessage 热更新 ──
// 宿主页是 app:// 源、本页是 http:// 源，宿主摸不到这里的 __wp，只能靠这两条通道。
// 名字/值原样往场景脚本的 applyUserProperties 送，和 Wallpaper Engine 的属性面板同一语义。
function applyProps(wire) {
  if (!wire) return;
  const flat = {};
  for (const [k, v] of Object.entries(wire)) flat[k] = v && typeof v === "object" ? v.value : v;
  if (!Object.keys(flat).length) return;
  try {
    inst.setProperties(flat);
  } catch (e) {
    console.warn("[webwallgl] 壁纸属性应用失败", e && e.message);
  }
}
const propsParam = params.get("props");
let initialProps = null;
if (propsParam) {
  try {
    initialProps = JSON.parse(decodeURIComponent(propsParam));
  } catch (e) {
    console.warn("[webwallgl] props 参数解析失败", e && e.message);
  }
}
// 场景脚本是异步装载的：构造完立刻 setProperties 会被丢掉，所以按短间隔重放，
// 直到 getProperties() 里能读到同样的值（或重试耗尽）就停。
function settleProps(tries = 8) {
  if (!initialProps || tries <= 0) return;
  applyProps(initialProps);
  let done = false;
  try {
    const cur = typeof inst.getProperties === "function" ? inst.getProperties() : null;
    done = !!cur && Object.keys(initialProps).every((k) => {
      const want = initialProps[k] && typeof initialProps[k] === "object" ? initialProps[k].value : initialProps[k];
      return String(cur[k]) === String(want);
    });
  } catch { done = false; }
  if (!done) setTimeout(() => settleProps(tries - 1), 400);
}
settleProps();
window.addEventListener("message", (e) => {
  const d = e.data;
  if (!d || d.__cwpeProps !== 1) return;
  applyProps(d.props);
});`;

export function patchRenderer({ quiet = false } = {}) {
  const say = (m) => { if (!quiet) console.log('[patch-renderer] ' + m); };
  if (!existsSync(RENDERER)) { say('跳过：找不到 ' + RENDERER); return { status: 'missing' }; }
  const cur = readFileSync(RENDERER, 'utf8');
  if (cur.includes(MARK)) return { status: 'already' };
  if (!cur.includes(CREATE_SCENE_ANCHOR) || !cur.includes(DIAG_ANCHOR)) {
    say('跳过：渲染页结构变了，锚点没命中（' + RENDERER + '）');
    return { status: 'anchor-miss' };
  }

  const backup = RENDERER + '.cwpe-orig';
  if (!existsSync(backup)) copyFileSync(RENDERER, backup);

  let next = cur.replace(CREATE_SCENE_ANCHOR, QUALITY_BLOCK + CREATE_SCENE_ANCHOR);
  next = next.replace(DIAG_ANCHOR, `  ...(Object.keys(qualityOpts).length ? { quality: qualityOpts } : {}),
  onDiagnostic: reportDiag,
});` + PROPS_BLOCK);

  writeFileSync(RENDERER, next, 'utf8');
  say('已写入补丁（质量档 + 属性通道）：' + RENDERER);
  return { status: 'patched' };
}

if (process.argv[1] && process.argv[1].endsWith('patch-renderer.mjs')) {
  const r = patchRenderer();
  console.log(JSON.stringify(r));
}