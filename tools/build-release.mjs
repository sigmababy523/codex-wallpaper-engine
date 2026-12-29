/**
 * build-release.mjs — 打 GitHub Release 用的免安装 zip。
 *
 *   node tools/build-release.mjs                  # 出厂包（不含 node.exe，约 5MB）
 *   node tools/build-release.mjs --with-runtime   # 本地调试用，塞进 runtime\node.exe（+30MB）
 *
 * 出厂包故意不带 Node：安装窗口里让用户选“自动下载 / 用系统已有”，
 * 这样 zip 从 44MB 降到 5MB，实际占多少磁盘由用户自己决定。
 *
 * 包里只有：安装.vbs、卸载.vbs、LICENSE、server\、空 data\、空 cache\。
 * 刻意不进包：shots\（截图只给仓库 README）、tools\（开发脚本）、任何 *.log、
 * data\config.json、README.md（和安装窗口重复）、node_modules 里用不到的依赖。
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const VERSION = process.env.CWPE_VERSION || pkg.version || '1.0.0';
const WITH_RUNTIME = process.argv.includes('--with-runtime');
const NAME = `cwpe-${VERSION}-win64`;
// 输出目录可覆盖：默认 release\。被占用（比如资源管理器停在那个目录）时用
// CWPE_OUT_DIR 指到别处，避免因为删不掉旧目录而整次打包失败。
const OUT_BASE = process.env.CWPE_OUT_DIR || join(ROOT, 'release');
const OUT = join(OUT_BASE, NAME);
const ZIP = join(OUT_BASE, `${NAME}.zip`);

// 装进来但运行时根本不加载的东西：
//   x11                 1.4MB  Linux 专用（遮挡检测的 X11 后端）
//   mediabunny         10.8MB  只有 DSH 宿主那套 /media-info、/now-playing 用得到，我们这边没注册这些路由
//   pet-link/assets    19MB    桌宠素材；包本身必须留着（引擎启动要做子包可解析自检）
const PRUNE_MODULES = new Set(['node_modules/x11', 'node_modules/mediabunny']);
const PRUNE_PATHS = [
  'node_modules/dsh-plugin-wallpaper-engine-pet-link/assets',       // 桌宠素材，我们从不加载那一行
  'node_modules/dsh-plugin-wallpaper-engine/assets/readme',         // 说明文档配图，运行期不会用到
  'node_modules/dsh-plugin-wallpaper-engine/assets/about',          // 同上
];

// 仅处理本项目发布文件。开发目录保持可读，不重写任何第三方依赖。
// terser 解析顺序：仓库根 devDependencies → 旧的本地缓存（data/_min）。npm install 之后干净克隆也能打包。
function resolveTerser() {
  const candidates = [
    join(ROOT, 'node_modules', 'terser', 'package.json'),
    join(ROOT, 'data', '_min', 'node_modules', 'terser', 'package.json'),
  ];
  const pkgFile = candidates.find((p) => existsSync(p));
  if (!pkgFile) {
    console.error('[build] 找不到 terser。在仓库根目录执行 npm install（devDependencies 里有 terser）后再打包。');
    process.exit(1);
  }
  return createRequire(pkgFile)('terser');
}
const { minify } = resolveTerser();
let scriptBytes = 0;

/** 递归复制 server\，rel 是相对 server\ 的路径（剪枝名单按它匹配）。 */
async function copyTree(from, to, rel = '') {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const childRel = rel ? rel + '/' + entry.name : entry.name;
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      if (PRUNE_MODULES.has(childRel) || PRUNE_PATHS.includes(childRel)) continue;
      if (entry.name === '.cache') continue;
      await copyTree(src, dst, childRel);
    } else if (childRel === 'wallpaper-page.js') {
      const packed = brotliCompressSync(readFileSync(src));
      writeFileSync(dst + '.br', packed);
      scriptBytes += packed.length;
    } else if (!childRel.startsWith('node_modules/') && childRel.endsWith('.mjs')) {
      const { code } = await minify(readFileSync(src, 'utf8'), { module: true, compress: { passes: 2 } });
      writeFileSync(dst, code);
      scriptBytes += Buffer.byteLength(code);
    } else if (!entry.name.endsWith('.log')) {
      cpSync(src, dst);
    }
  }
}

console.log(`[build] package: ${OUT}`);

/** PowerShell 5.1 读无 BOM 的 UTF-8 .ps1 会按 ANSI 解码：中文变乱码，还会吃掉引号导致整段解析失败。
 *  构建时统一补 BOM，别指望每个脚本都记得。 */
function ensureScriptBom(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) { ensureScriptBom(p); continue; }
    if (!entry.name.endsWith('.ps1')) continue;
    const buf = readFileSync(p);
    if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) continue;
    const text = buf.toString('utf8');
    if (/[^\x00-\x7F]/.test(text)) writeFileSync(p, '\ufeff' + text, 'utf8');
  }
}
if (existsSync(OUT)) {
  try {
    rmSync(OUT, { recursive: true, force: true });
  } catch (err) {
    console.error('[build] 无法清理旧目录（可能还有进程在跑）。先关掉 Codex 壁纸服务再重试。');
    console.error('        ' + err.message);
    process.exit(1);
  }
}
mkdirSync(OUT, { recursive: true });

// ── 程序本体 ────────────────────────────────────────────────────────────────
await copyTree(join(ROOT, 'server'), join(OUT, 'server'));
console.log(`[build] first-party JS payload: ${scriptBytes} bytes`);
// 反馈渠道配置不进仓库（.gitignore），但发布包必须自带，否则用户点「提建议」只会拿到 503 not-configured。
const feedbackFile = join(OUT, 'server', 'feedback.json');
if (!existsSync(feedbackFile)) {
  console.error('[build] 缺少 server/feedback.json：发布包必须自带反馈渠道配置，否则「提建议」无法使用。');
  console.error('        先放好有效的 feedback.json 再打包（该文件不进 git）。');
  process.exit(1);
}
const feedbackCfg = JSON.parse(readFileSync(feedbackFile, 'utf8'));
if (!feedbackCfg || !feedbackCfg.provider) {
  console.error('[build] server/feedback.json 缺少 provider，反馈渠道不可用。');
  process.exit(1);
}
console.log(`[build] feedback channel: ${feedbackCfg.provider}`);
/** 取 RELEASE_NOTES 里当前版本的段落，转成面板直接显示的纯文本（与 server/updates.mjs 的清理规则一致）。 */
function currentNotes(md) {
  md = md.replace(/\r\n?/g, '\n');
  const section = md.split(/^## /m).find((s) => s.startsWith(`${VERSION} `)) || '';
  return section.split('\n').slice(1).join('\n')
    .replace(/^[-*]\s+/gm, '• ').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim().slice(0, 4000);
}
const notesText = currentNotes(readFileSync(join(ROOT, 'RELEASE_NOTES.md'), 'utf8'));
// 英文说明：文件或当前版本段缺失时 notesEn 留空，由服务端回退中文。
let notesEnText = '';
const notesEnFile = join(ROOT, 'RELEASE_NOTES.en.md');
if (existsSync(notesEnFile)) {
  notesEnText = currentNotes(readFileSync(notesEnFile, 'utf8'));
  if (!notesEnText) console.warn(`[build] !! RELEASE_NOTES.en.md 缺少 ${VERSION} 的发布说明，notesEn 留空`);
} else {
  console.warn('[build] !! 缺少 RELEASE_NOTES.en.md，notesEn 留空');
}
writeFileSync(join(OUT, 'server', 'version.json'), JSON.stringify({ version: VERSION, notes: notesText, notesEn: notesEnText }));
ensureScriptBom(join(OUT, 'server', 'setup'));

// ── 入口与许可 ──────────────────────────────────────────────────────────────
for (const f of ['安装.vbs', '卸载.vbs', 'LICENSE']) {
  const src = join(ROOT, f);
  if (existsSync(src)) cpSync(src, join(OUT, f));
  else console.log(`[build] !! 缺少 ${f}`);
}

// ── 运行时（默认不带）───────────────────────────────────────────────────────
if (WITH_RUNTIME) {
  const node = ['C:\\Program Files\\nodejs\\node.exe', join(ROOT, 'runtime', 'node.exe')].find((p) => existsSync(p));
  if (node) {
    mkdirSync(join(OUT, 'runtime'), { recursive: true });
    cpSync(node, join(OUT, 'runtime', 'node.exe'));
    console.log('[build] runtime/node.exe 已打包（仅调试用）');
  }
}

// ── 空数据目录 ──────────────────────────────────────────────────────────────
mkdirSync(join(OUT, 'data', 'ffmpeg'), { recursive: true });
writeFileSync(join(OUT, 'data', 'README.txt'), [
  '这个目录是运行时数据，别手动改：',
  '  config.json    你的外观设置（面板里改，自动写这里）',
  '  connect.json   壁纸库路径（教程里选 Steam 目录时写这里）',
  '  install.json   安装位置记录（卸载靠它定位）',
  '  ffmpeg\\        想用「帧率 / 画质」抽帧功能，把 ffmpeg.exe 放进来',
].join('\r\n'), 'utf8');
mkdirSync(join(OUT, 'cache'), { recursive: true });

// ── 统计与打包 ──────────────────────────────────────────────────────────────
function dirSize(p) {
  let total = 0;
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const f = join(p, e.name);
    total += e.isDirectory() ? dirSize(f) : statSync(f).size;
  }
  return total;
}
const mb = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';

// ── 安装包（Inno Setup）────────────────────────────────────────────────────
// 先编译 setup.exe：它的 [Files] 指向 OUT（纯便携载荷），所以必须在往 OUT 里塞 setup 之前跑。
const ISCC_CANDIDATES = [
  process.env.ISCC || '',
  join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
];
const iscc = ISCC_CANDIDATES.find((p) => existsSync(p));
const setupExe = join(OUT_BASE, `cwpe-${VERSION}-setup.exe`);
let haveSetup = false;
if (iscc) {
  rmSync(setupExe, { force: true });
  execFileSync(iscc, [`/DAppVersion=${VERSION}`, `/DPayload=${OUT}`, join(ROOT, 'installer', 'cwpe.iss')], { stdio: 'inherit', windowsHide: true, timeout: 600000 });
  haveSetup = existsSync(setupExe);
  if (haveSetup) console.log(`[build] setup: ${setupExe} (${mb(statSync(setupExe).size)})`);
} else {
  console.log('[build] 没找到 Inno Setup（ISCC.exe），跳过安装包。装一个：winget install JRSoftware.InnoSetup');
}

// ── zip（按需）：默认只出 setup.exe —— 安装窗口里自带「卸载」，一个 exe 就够。
// 要便携版（免管理员、解压即用）再加 --zip。
const setupInOut = join(OUT, `cwpe-${VERSION}-setup.exe`);
if (process.argv.includes('--zip')) {
  if (haveSetup) cpSync(setupExe, setupInOut);
  console.log(`[build] 解压后 ${mb(dirSize(OUT))}`);
  execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `Compress-Archive -Path '${OUT}\\*' -DestinationPath '${ZIP}' -CompressionLevel Optimal -Force`,
  ], { windowsHide: true, timeout: 600000 });
  if (haveSetup) rmSync(setupInOut, { force: true });
  console.log(`[build] zip: ${ZIP} (${mb(statSync(ZIP).size)})`);
} else {
  console.log(`[build] 只出安装包，zip 跳过（要便携版加 --zip）`);
}
if (haveSetup) console.log(`[build] Release 只传 ${setupExe}`);
