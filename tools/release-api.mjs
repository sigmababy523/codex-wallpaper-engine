/**
 * release-api.mjs — 建 GitHub Release 并传附件（同 push-api.mjs，走 REST 而非 git 传输）。
 *
 *   node tools/release-api.mjs              # 用 package.json 的 version + release\ 里同版本的两个附件
 *   node tools/release-api.mjs --draft      # 先存草稿
 *
 * 前置：~/.git-credentials 第一行 https://user:token@github.com；release\cwpe-<ver>-win64.zip 与 -setup.exe 已由 build-release.mjs 打好。
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'sigmababy523';
const REPO = 'codex-wallpaper-engine';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const UPLOADS = `https://uploads.github.com/repos/${OWNER}/${REPO}/releases`;
const VER = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const TAG = `v${VER}`;
const DRAFT = process.argv.includes('--draft');

const cred = readFileSync(join(homedir(), '.git-credentials'), 'utf8').split(/\r?\n/).filter(Boolean)[0] || '';
const sec = cred.replace(/^https:\/\//, '').split('@')[0];
const H = { Authorization: 'Basic ' + Buffer.from(sec).toString('base64'), 'User-Agent': 'cwpe', Accept: 'application/vnd.github+json' };

async function call(url, method, body, extraHeaders) {
  const res = await fetch(url, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, H, extraHeaders || {}),
    body: body === undefined ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 400)}`);
  return json;
}

const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const notes = [
  `**${VER}**`,
  '',
  '- 更新进度页：点「立即更新」自动在默认浏览器打开进度页，实时显示下载百分比、安装与重启状态；失败可重试并续传，安装静默进行，无需关闭 Codex',
  '- 自动更新：提示框改为「立即更新」，自动下载校验（断点续传）、静默安装并重启壁纸服务，完成后自动刷新页面',
  '- 框选壁纸：可拖选任意比例区域并按选区裁切显示，窗口变化自动重算',
  '- 上传默认位置：可更改并迁移本地上传目录，可恢复默认',
  '- 视频上传：仅 MP4，≤ 60 秒、≤ 100 MB、≤ 3840×2160，编码限 H.264/H.265/VP9/AV1；图片 JPG/PNG ≤ 50 MB',
  '- 修复安装后自检失败（重注入时缺 `__CWPE_CLIENT_LIVE__` 重置）',
].join('\n');

// 远端 main 的 sha：本地 HEAD 可能因为 API 推送而和远端不同（parent 不一样），target_commitish 必须是 GitHub 认识的提交。
let target = '';
try {
  const ref = await call(`${API}/git/ref/heads/main`, 'GET');
  target = ref.object.sha;
} catch { /* 拿不到就不传，默认落默认分支 */ }

let rel;
try {
  rel = await call(`${API}/releases/tags/${TAG}`, 'GET');
  console.log(`release ${TAG} 已存在: ${rel.html_url}`);
} catch {
  rel = await call(`${API}/releases`, 'POST', {
    tag_name: TAG, target_commitish: target || undefined, name: `Codex 壁纸引擎 ${VER}`, body: notes, draft: DRAFT, prerelease: false,
  });
  console.log(`created release ${rel.html_url}`);
}

// 只传一个 exe：安装窗口里自带「卸载」，不用再发便携 zip。
const assets = [`cwpe-${VER}-setup.exe`];
const have = new Set((rel.assets || []).map((a) => a.name));
for (const name of assets) {
  const p = join(ROOT, 'release', name);
  if (!existsSync(p)) { console.log(`skip ${name}（release 目录里没有）`); continue; }
  if (have.has(name)) { console.log(`skip ${name}（已存在）`); continue; }
  const buf = readFileSync(p);
  const ctype = name.endsWith('.zip') ? 'application/zip' : 'application/octet-stream';
  const up = await call(`${UPLOADS}/${rel.id}/assets?name=${encodeURIComponent(name)}`, 'POST', buf, { 'Content-Type': ctype });
  console.log(`uploaded ${name} (${(statSync(p).size / 1048576).toFixed(1)}MB) -> ${up.browser_download_url}`);
}
console.log(`release page: https://github.com/${OWNER}/${REPO}/releases/tag/${TAG}`);