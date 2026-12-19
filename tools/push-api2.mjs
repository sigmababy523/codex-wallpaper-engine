/**
 * push-api2.mjs — 上传完整本地 HEAD 树（支持删除文件），用 GitHub REST API。
 * 用法：node tools/push-api2.mjs
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

const OWNER = 'sigmababy523';
const REPO = 'codex-wallpaper-engine';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const gitRaw = (...args) => execFileSync('git', args, { encoding: 'buffer', maxBuffer: 128 << 20 });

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
const tree = git('rev-parse', 'HEAD^{tree}');
const msg = git('log', '-1', '--pretty=%B', head).replace(/\s+$/, '');
const ident = git('log', '-1', '--pretty=%an%n%ae%n%cn%n%ce%n%at', head).split('\n');
const author = { name: ident[0], email: ident[1], date: new Date(Number(ident[4]) * 1000).toISOString() };
const committer = { name: ident[2], email: ident[3], date: author.date };

const ref = await api('GET', '/git/ref/heads/main');
const baseSha = ref.object.sha;
const remoteCommit = await api('GET', `/git/commits/${baseSha}`);
const remoteTree = await api('GET', `/git/trees/${remoteCommit.tree.sha}?recursive=1`);
const remoteBlobs = new Map(remoteTree.tree.filter(e => e.type === 'blob').map(e => [e.sha, true]));
console.log(`local head=${head} tree=${tree}`);
console.log(`remote main=${baseSha} tree=${remoteCommit.tree.sha} (remote ${(remoteCommit.message || '').split('\n')[0]})`);

const raw = gitRaw('ls-tree', '-r', '-z', 'HEAD');
const entries = [];
for (const rec of raw.toString('utf8').split('\0')) {
  if (!rec) continue;
  const tab = rec.indexOf('\t');
  const [mode, type, sha] = rec.slice(0, tab).split(' ');
  const p = rec.slice(tab + 1);
  if (type !== 'blob') { entries.push({ path: p, mode, type, sha }); continue; }
  if (!remoteBlobs.has(sha)) {
    const bytes = gitRaw('cat-file', 'blob', sha);
    const blob = await api('POST', '/git/blobs', { content: bytes.toString('base64'), encoding: 'base64' });
    if (blob.sha !== sha) throw new Error(`blob sha 不一致: ${p} local=${sha} remote=${blob.sha}`);
    console.log(`uploaded ${p} (${bytes.length}B)`);
  }
  entries.push({ path: p, mode, type, sha });
}

// 不用 base_tree：完全按本地 HEAD 建树，删除的文件自然不在树里。
const newTree = await api('POST', '/git/trees', { tree: entries });
console.log(`new tree=${newTree.sha} local=${tree}`);
if (newTree.sha !== tree) throw new Error('tree 不一致，停止');
const commit = await api('POST', '/git/commits', { message: msg, tree: newTree.sha, parents: [baseSha], author, committer });
console.log(`commit ${commit.sha}`);
const upd = await api('PATCH', '/git/refs/heads/main', { sha: commit.sha, force: false });
console.log(`ref main -> ${upd.object.sha}`);
