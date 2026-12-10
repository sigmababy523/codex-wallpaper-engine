/**
 * push-api.mjs — 用 GitHub REST API 复现本地 HEAD 提交（git 传输被墙，API 走系统代理可通）。
 * 与 push-api.ps1 等价，改用 node：Windows PowerShell 5.1 会把无 BOM 的 UTF-8 中文注释读错位。
 *
 * 用法：node tools/push-api.mjs
 * 前置：~/.git-credentials 第一行 https://user:token@github.com
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const OWNER = 'sigmababy523';
const REPO = 'codex-wallpaper-engine';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const gitRaw = (...args) => execFileSync('git', args, { encoding: 'buffer', maxBuffer: 64 << 20 });

const cred = readFileSync(join(homedir(), '.git-credentials'), 'utf8')
  .split(/\r?\n/).filter(Boolean)[0] || '';
const sec = cred.replace(/^https:\/\//, '').split('@')[0];
if (!sec.includes(':')) throw new Error('no token in ~/.git-credentials');

const H = {
  Authorization: 'Basic ' + Buffer.from(sec).toString('base64'),
  'User-Agent': 'cwpe',
  Accept: 'application/vnd.github+json',
};

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, H),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const head = git('rev-parse', 'HEAD');
const parent = git('rev-parse', 'HEAD^');
const tree = git('rev-parse', 'HEAD^{tree}');
const msg = git('log', '-1', '--pretty=%B', head).replace(/\s+$/, '');
const ident = git('log', '-1', '--pretty=%an%n%ae%n%cn%n%ce%n%at', head).split('\n');
const author = { name: ident[0], email: ident[1], date: new Date(Number(ident[4]) * 1000).toISOString() };
const committer = { name: ident[2], email: ident[3], date: author.date };
console.log(`local head=${head} parent=${parent} tree=${tree}`);

const ref = await api('GET', '/git/ref/heads/main');
const baseSha = ref.object.sha;
const remoteCommit = await api('GET', `/git/commits/${baseSha}`);
if (baseSha !== parent) console.log(`remote main ${baseSha} != local parent ${parent}; 用远端 sha 作 parent`);

const changed = git('diff', '--name-only', parent, head).split('\n').filter(Boolean);
const exists = new Set(git('ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean));
const files = changed.filter((f) => exists.has(f));
console.log(`changed=${changed.length} uploaded=${files.length}`);

const entries = [];
for (const f of files) {
  const bytes = gitRaw('cat-file', 'blob', `HEAD:${f}`);
  const sha = git('rev-parse', `HEAD:${f}`);
  const blob = await api('POST', '/git/blobs', { content: bytes.toString('base64'), encoding: 'base64' });
  if (blob.sha !== sha) throw new Error(`blob sha 不一致: ${f} local=${sha} remote=${blob.sha}`);
  entries.push({ path: f, mode: '100644', type: 'blob', sha: blob.sha });
  console.log(`blob ${f} = ${blob.sha} (${bytes.length}B)`);
}

const baseTree = remoteCommit.tree.sha;
const newTree = await api('POST', '/git/trees', { base_tree: baseTree, tree: entries });
console.log(`tree local=${tree} remote=${newTree.sha}`);
if (newTree.sha !== tree) throw new Error('tree 不一致，停止（远端 main 与本地 parent 内容不同）');

const commit = await api('POST', '/git/commits', { message: msg, tree: newTree.sha, parents: [baseSha], author, committer });
console.log(`commit ${commit.sha}`);
const upd = await api('PATCH', '/git/refs/heads/main', { sha: commit.sha, force: false });
console.log(`ref main -> ${upd.object.sha}`);