/**
 * release-api.mjs — 建 GitHub Release 并传附件（同 push-api.mjs，走 REST 而非 git 传输）。
 *
 *   node tools/release-api.mjs              # 用 package.json 的 version + release\ 里同版本的 setup.exe
 *   node tools/release-api.mjs --draft      # 先存草稿
 *
 * 正文来自 RELEASE_NOTES.md（纯中文，兼容 2.3.5 及更早客户端）；英文说明来自 RELEASE_NOTES.en.md，
 * 作为 cwpe-<ver>-notes.json 附件上传，2.4.0+ 服务端按界面语言读取；已存在的 release 不改正文。
 *
 * 前置：~/.git-credentials 第一行 https://user:token@github.com；release\cwpe-<ver>-setup.exe 已由 build-release.mjs 打好。
 */
import { readFileSync, existsSync } from 'node:fs';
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

/** 取更新说明文件里当前版本段落的正文（去掉「## 版本 · 标题」行：标题已含版本号）。 */
function releaseNotesBody(file) {
  if (!existsSync(file)) return '';
  const section = readFileSync(file, 'utf8').split(/^## /m).find(s => s.startsWith(`${VER} `));
  return section ? section.split('\n').slice(1).join('\n').trim() : '';
}

const notes = releaseNotesBody(join(ROOT, 'RELEASE_NOTES.md'));
if (!notes) throw new Error(`缺少 ${VER} 的中文发布说明`);
// 英文段缺失时不写 en 区块，服务端 releaseNotes(body, lang) 会回退到中文。
const notesEn = releaseNotesBody(join(ROOT, 'RELEASE_NOTES.en.md'));
if (!notesEn) console.log(`[release] RELEASE_NOTES.en.md 缺少 ${VER} 的英文说明，正文只带中文`);

// Release 正文保持纯中文，2.3.5 及更早客户端会原样显示它；英文说明作为独立附件随 release 上传，
// 2.4.0+ 服务端在英文界面下读取 cwpe-<ver>-notes.json，避免旧客户端露出语言标记。
const body = notes;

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
    tag_name: TAG, target_commitish: target || undefined, name: `Codex Wallpaper Engine ${VER} / Codex 壁纸引擎`, body, draft: DRAFT, prerelease: false,
  });
  console.log(`created release ${rel.html_url}`);
}

// 安装窗口里自带「卸载」，不用再发便携 zip；英文说明另传一个小附件。
const assets = [{ name: `cwpe-${VER}-setup.exe`, path: join(ROOT, 'release', `cwpe-${VER}-setup.exe`), type: 'application/octet-stream' }];
if (notesEn) {
  assets.push({
    name: `cwpe-${VER}-notes.json`, type: 'application/json',
    data: Buffer.from(JSON.stringify({ zh: notes, en: notesEn }, null, 2), 'utf8'),
  });
}
const have = new Set((rel.assets || []).map((a) => a.name));
for (const item of assets) {
  const name = item.name;
  if (have.has(name)) { console.log(`skip ${name}（已存在）`); continue; }
  let buf = item.data;
  if (!buf) {
    if (!existsSync(item.path)) { console.log(`skip ${name}（release 目录里没有）`); continue; }
    buf = readFileSync(item.path);
  }
  const up = await call(`${UPLOADS}/${rel.id}/assets?name=${encodeURIComponent(name)}`, 'POST', buf, { 'Content-Type': item.type });
  console.log(`uploaded ${name} (${(buf.length / 1048576).toFixed(2)}MB) -> ${up.browser_download_url}`);
}
console.log(`release page: https://github.com/${OWNER}/${REPO}/releases/tag/${TAG}`);
