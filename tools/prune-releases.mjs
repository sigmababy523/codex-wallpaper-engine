/**
 * prune-releases.mjs — 只保留当前 package.json 版本对应的 Release 与 tag，其余全部删除。
 *
 *   node tools/prune-releases.mjs            # 预演，仅列出会删什么
 *   node tools/prune-releases.mjs --yes      # 真的删
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'sigmababy523';
const REPO = 'codex-wallpaper-engine';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const VER = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const KEEP = `v${VER}`;
const YES = process.argv.includes('--yes');

const cred = readFileSync(join(homedir(), '.git-credentials'), 'utf8').split(/\r?\n/).filter(Boolean)[0] || '';
const sec = cred.replace(/^https:\/\//, '').split('@')[0];
const H = { Authorization: 'Basic ' + Buffer.from(sec).toString('base64'), 'User-Agent': 'cwpe', Accept: 'application/vnd.github+json' };

async function call(url, method) {
  const res = await fetch(url, { method, headers: H });
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${url} -> ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 404 ? null : res.json().catch(() => null);
}

const releases = (await call(`${API}/releases?per_page=100`, 'GET')) || [];
const tags = (await call(`${API}/tags?per_page=100`, 'GET')) || [];
const dropRel = releases.filter((r) => r.tag_name !== KEEP);
const dropTags = tags.filter((t) => t.name !== KEEP);

console.log(`保留 ${KEEP}；待删 release ${dropRel.length} 个、tag ${dropTags.length} 个`);
for (const r of dropRel) console.log(`  release ${r.tag_name}`);
for (const t of dropTags) console.log(`  tag     ${t.name}`);

if (!YES) {
  console.log('预演结束，加 --yes 执行');
  process.exit(0);
}
for (const r of dropRel) {
  await call(`${API}/releases/${r.id}`, 'DELETE');
  console.log(`deleted release ${r.tag_name}`);
}
for (const t of dropTags) {
  await call(`${API}/git/refs/tags/${encodeURIComponent(t.name)}`, 'DELETE');
  console.log(`deleted tag ${t.name}`);
}
const left = (await call(`${API}/releases?per_page=100`, 'GET')) || [];
console.log(`剩余 release: ${left.map((r) => r.tag_name).join(', ') || '无'}`);