/**
 * connect.mjs — 「连接壁纸库」：探测 Steam / Wallpaper Engine、记住用户选的目录、拉起系统选目录对话框。
 *
 * 为什么单独一层：上游插件（dsh-plugin-wallpaper-engine）只认 **环境变量** DSH_WE_STEAM_ROOT，
 * 而环境变量必须在 import 插件之前设好（插件在模块求值时就读取）。所以：
 *   1. 用户选的目录写进 data/connect.json（我们自己的文件，不动插件配置）；
 *   2. standalone.mjs 在 import 插件**之前**调用 applyConnectEnv() 把它翻译成环境变量；
 *   3. 改完目录要让进程重启一次才生效 —— /cwpe/connect 写完配置后主动退出，supervisor 拉起新进程。
 *
 * 用户机器上没有 Wallpaper Engine 也能用：上传目录（data/uploads）走插件自带的「上传」路径。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { dirname, join, normalize, resolve, sep } from 'node:path';
import { ui } from './i18n.mjs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'data');
const CONF = join(DATA, 'connect.json');
const WE_APPID = '431960';

/** 与插件 steam-discovery.js 的常见 Steam 位置保持一致（用户没自选时的兜底探测）。 */
function commonSteamRoots() {
  const out = [];
  const env = process.env;
  if (env['ProgramFiles(x86)']) out.push(join(env['ProgramFiles(x86)'], 'Steam'));
  if (env.ProgramFiles) out.push(join(env.ProgramFiles, 'Steam'));
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    out.push(`${drive}:\\Steam`, `${drive}:\\SteamLibrary`, `${drive}:\\Games\\Steam`, `${drive}:\\Program Files (x86)\\Steam`);
  }
  if (env.LOCALAPPDATA) out.push(join(env.LOCALAPPDATA, 'Programs', 'Steam'));
  return out;
}

function readVdfLibraries(vdfPath) {
  const out = [];
  let text = '';
  try { text = readFileSync(vdfPath, 'utf8'); } catch { return out; }
  // libraryfolders.vdf 的 "path" "D:\\SteamLibrary" 行；旧版是 "1" "D:\\..."
  const re = /"path"\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1].replace(/\\\\/g, '\\'));
  return out;
}

export function readConnect() {
  try {
    const j = JSON.parse(readFileSync(CONF, 'utf8'));
    return {
      steamRoots: Array.isArray(j.steamRoots) ? j.steamRoots.filter((s) => typeof s === 'string' && s) : [],
      uploadDir: typeof j.uploadDir === 'string' ? j.uploadDir : '',
      sharedDataDir: typeof j.sharedDataDir === 'string' ? j.sharedDataDir : '',
      uploadRecoveryDone: j.uploadRecoveryDone === true,
      tutorialDone: j.tutorialDone === true,
      updatedAt: j.updatedAt || null,
    };
  } catch {
    return { steamRoots: [], uploadDir: '', sharedDataDir: '', uploadRecoveryDone: false, tutorialDone: false, updatedAt: null };
  }
}

export function writeConnect(patch) {
  const cur = readConnect();
  const next = {
    steamRoots: Array.isArray(patch.steamRoots) ? patch.steamRoots : cur.steamRoots,
    uploadDir: patch.uploadDir !== undefined ? patch.uploadDir : cur.uploadDir,
    sharedDataDir: patch.sharedDataDir !== undefined ? patch.sharedDataDir : cur.sharedDataDir,
    uploadRecoveryDone: patch.uploadRecoveryDone !== undefined ? !!patch.uploadRecoveryDone : cur.uploadRecoveryDone,
    tutorialDone: patch.tutorialDone !== undefined ? !!patch.tutorialDone : cur.tutorialDone,
    updatedAt: new Date().toISOString(),
  };
  try {
    mkdirSync(DATA, { recursive: true });
    writeFileSync(CONF, JSON.stringify(next, null, 2), 'utf8');
    return { ok: true, config: next };
  } catch (err) {
    return { ok: false, error: String(err && err.message || err), config: cur };
  }
}

/** 必须在 import 插件之前调用：把我们记住的目录翻译成插件认的环境变量。 */
export function applyConnectEnv() {
  const c = readConnect();
  const roots = c.steamRoots.length ? c.steamRoots : [];
  if (roots.length && !process.env.DSH_WE_STEAM_ROOT) {
    process.env.DSH_WE_STEAM_ROOT = roots.join(';');
  }
  if (c.uploadDir && !process.env.DSH_WE_UPLOAD_DIR) {
    process.env.DSH_WE_UPLOAD_DIR = c.uploadDir;
  }
  return c;
}

/** 一个目录是不是 Steam 根（含 libraryfolders.vdf 或 steamapps/）。 */
function looksLikeSteamRoot(dir) {
  return existsSync(join(dir, 'steamapps'));
}

/** 从用户选的目录推导出 Steam 根；认不出返回 null。 */
function deriveSteamRoot(input) {
  if (!input) return null;
  let dir = resolve(normalize(String(input).replace(/^"|"$/g, '').trim()));
  if (!existsSync(dir)) return null;
  const up = (n) => { for (let i = 0; i < n; i++) dir = dirname(dir); return dir; };
  const isWeContent = (d) => d.endsWith(join('workshop', 'content', WE_APPID));
  const isWorkshop = (d) => d.endsWith(sep + 'workshop') || d.endsWith(join('steamapps', 'workshop'));
  const isCommonWe = (d) => /wallpaper_engine$/i.test(d) && existsSync(join(d, '..', '..', '..'));

  if (isWeContent(dir)) {                       // ...\steamapps\workshop\content\431960
    return up(4);
  }
  if (isWorkshop(dir)) {                        // ...\steamapps\workshop
    return up(2);
  }
  if (looksLikeSteamRoot(dir)) return dir;      // 用户直接选了 Steam 根
  if (/wallpaper_engine$/i.test(dir)) {         // ...\steamapps\common\wallpaper_engine
    const steamApps = up(2);
    return dirname(steamApps);
  }
  return null;
}

function countDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
  } catch { return 0; }
}

/**
 * 体检：现在到底连上没有、连的是哪个库、有几个壁纸。
 * 只读，不写任何文件 —— 面板和首次教程都靠它判断该显示哪一步。
 */
export function preflight() {
  const conf = readConnect();
  const envRoots = String(process.env.DSH_WE_STEAM_ROOT || '').split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  const roots = [...new Set([...conf.steamRoots, ...envRoots])];
  const scanned = [];
  const seen = new Set();
  const push = (r) => { if (r && !seen.has(r)) { seen.add(r); scanned.push(r); } };
  roots.forEach(push);
  if (!scanned.length) {
    for (const r of commonSteamRoots()) if (looksLikeSteamRoot(r)) push(r);
  }
  // 有 libraryfolders.vdf 的库根里还可能有别的库
  for (const r of [...scanned]) {
    for (const lib of readVdfLibraries(join(r, 'steamapps', 'libraryfolders.vdf'))) {
      if (looksLikeSteamRoot(lib)) push(lib);
    }
  }

  const libraries = scanned.map((root) => {
    const weDir = join(root, 'steamapps', 'common', 'wallpaper_engine');
    const content = join(root, 'steamapps', 'workshop', 'content', WE_APPID);
    return {
      steamRoot: root,
      hasWallpaperEngine: existsSync(weDir),
      workshopContent: content,
      hasWorkshop: existsSync(content),
      workshopCount: existsSync(content) ? countDirs(content) : 0,
    };
  });
  const usable = libraries.filter((l) => l.hasWallpaperEngine || l.hasWorkshop);
  const uploadDir = process.env.DSH_WE_UPLOAD_DIR || conf.uploadDir || join(DATA, 'uploads');
  const uploadCount = existsSync(uploadDir)
    ? readdirSync(uploadDir, { withFileTypes: true }).filter((d) => d.isFile()).length
    : 0;

  return {
    ok: true,
    connected: usable.length > 0,
    source: usable.length ? 'steam' : (uploadCount ? 'upload' : 'none'),
    configured: conf.steamRoots,
    libraries,
    uploadDir,
    uploadCount,
    tutorialDone: conf.tutorialDone,
    home: homedir(),
    platform: process.platform,
    weAppId: WE_APPID,
  };
}

/** 把用户选的目录接上；返回是否可用（不可用就不要重启，免得白抖一下）。 */
export function connect(input) {
  const root = deriveSteamRoot(input);
  if (!root) {
    return {
      ok: false,
      error: 'not-a-steam-library',
      hint: ui('请选 Steam 库根目录（含 steamapps 文件夹），或 steamapps\\workshop\\content\\431960。', 'Pick the Steam library root (the folder containing steamapps), or steamapps\\workshop\\content\\431960.'),
    };
  }
  const weDir = join(root, 'steamapps', 'common', 'wallpaper_engine');
  const content = join(root, 'steamapps', 'workshop', 'content', WE_APPID);
  const hasWe = existsSync(weDir);
  const hasWorkshop = existsSync(content);
  if (!hasWe && !hasWorkshop) {
    return {
      ok: false,
      error: 'empty-library',
      hint: ui('这个库里没找到 Wallpaper Engine，也没有已订阅的壁纸（workshop/content/431960）。', 'Wallpaper Engine was not found in this library, and there are no subscribed wallpapers (workshop/content/431960).'),
      root,
    };
  }
  const cur = readConnect();
  const roots = [...new Set([...cur.steamRoots, root])];
  const saved = writeConnect({ steamRoots: roots });
  return {
    ok: saved.ok,
    root,
    hasWe,
    hasWorkshop,
    workshopCount: hasWorkshop ? countDirs(content) : 0,
    config: saved.config,
    restart: true,
  };
}

/**
 * 本机选目录：PowerShell 的 FolderBrowserDialog（必须有 -STA）。
 * 只有 127.0.0.1 能访问这个接口，等于是本机用户自己点的。
 */
export function pickFolder(description) {
  return new Promise((resolveP) => {
    if (process.platform !== 'win32') {
      resolveP({ ok: false, error: 'unsupported-platform' });
      return;
    }
    const desc = String(description || ui('选择 Steam 库文件夹（包含 steamapps）', 'Select the Steam library folder (contains steamapps)')).replace(/'/g, "''");
    const ps = [
      'Add-Type -AssemblyName System.Windows.Forms | Out-Null',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = '${desc}'`,
      '$d.ShowNewFolderButton = $false',
      "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }",
    ].join('; ');
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFile(exe, ['-NoProfile', '-STA', '-Command', ps], { timeout: 180000, windowsHide: false }, (err, stdout) => {
      if (err) { resolveP({ ok: false, error: String(err.message || err) }); return; }
      const path = String(stdout || '').trim();
      if (!path) { resolveP({ ok: false, error: 'cancelled' }); return; }
      resolveP({ ok: true, path });
    });
  });
}