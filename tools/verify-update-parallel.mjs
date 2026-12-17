import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mode = process.argv.includes('--fallback') ? 'fallback' : 'parallel';
const temp = mkdtempSync(join(tmpdir(), 'cwpe-update-test-'));
process.env.TEMP = temp;
process.env.TMP = temp;
process.env.TMPDIR = temp;
process.env.CWPE_NO_SYSTEM_PROXY = '1';
process.env.CWPE_NO_MIRROR = '1';
if (tmpdir() !== temp) throw new Error('TEMP isolation failed');

const root = join(temp, 'root');
mkdirSync(join(root, 'server'), { recursive: true });
writeFileSync(join(root, 'server', 'update-helper.mjs'), '// test helper\n');

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const [major, minor, patch] = pkg.version.split('.').map(Number);
const version = [major, minor, patch + (mode === 'parallel' ? 1 : 2)].join('.');
const file = `cwpe-${version}-setup.exe`;
const size = 2 * 1024 * 1024 + 12345;
const payload = Buffer.alloc(size);
for (let i = 0; i < payload.length; i++) payload[i] = (i * 31 + 7) & 0xff;
payload[0] = 0x4d; // MZ
payload[1] = 0x5a;
const sha256 = createHash('sha256').update(payload).digest('hex');
const url = `https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v${version}/${file}`;
const release = {
  tag_name: `v${version}`,
  draft: false,
  prerelease: false,
  assets: [{ state: 'uploaded', size, name: file, browser_download_url: url, digest: `sha256:${sha256}` }],
};

let rangeRequests = 0;
let fullRequests = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const target = String(input);
  if (target.startsWith('https://api.github.com/')) {
    return new Response(JSON.stringify(release), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (target === url) {
    const range = init.headers?.Range || init.headers?.range;
    if (range && mode === 'parallel') {
      rangeRequests++;
      const m = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!m) return new Response('bad range', { status: 416 });
      const start = Number(m[1]);
      const end = Math.min(Number(m[2]), size - 1);
      return new Response(payload.subarray(start, end + 1), {
        status: 206,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(end - start + 1),
          'content-range': `bytes ${start}-${end}/${size}`,
          'accept-ranges': 'bytes',
        },
      });
    }
    fullRequests++;
    return new Response(payload, {
      status: 200,
      headers: { 'content-type': 'application/octet-stream', 'content-length': String(size) },
    });
  }
  return realFetch(input, init);
};

try {
  const updates = await import('../server/updates.mjs');
  const started = await updates.startUpdate(root, { autoInstall: false });
  if (!started.ok) throw new Error(`start failed: ${JSON.stringify(started)}`);

  let status;
  for (let i = 0; i < 300; i++) {
    status = updates.updateStatus();
    if (status.state === 'ready' || status.state === 'error') break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!status || status.state !== 'ready') throw new Error(`not ready: ${JSON.stringify(status)}`);
  if (status.version !== version) throw new Error('unexpected version');
  if (rangeRequests === 0 && fullRequests === 0) throw new Error('no download request observed');
  if (mode === 'parallel' && rangeRequests < 2) throw new Error(`expected multiple range requests, got ${rangeRequests}`);
  if (mode === 'fallback' && rangeRequests !== 0) throw new Error('fallback unexpectedly used range');

  const exe = join(temp, 'cwpe-update', file);
  if (!existsSync(exe)) throw new Error('installer missing');
  if (statSync(exe).size !== size) throw new Error('installer size mismatch');
  if (createHash('sha256').update(readFileSync(exe)).digest('hex') !== sha256) throw new Error('installer digest mismatch');
  if (existsSync(`${exe}.parts`)) throw new Error('parts directory was not cleaned');
  if (status.percent !== 100) throw new Error('percent not 100');

  console.log(`update download ${mode}: ok; rangeRequests=${rangeRequests}; fullRequests=${fullRequests}; bytes=${size}`);
} finally {
  globalThis.fetch = realFetch;
  rmSync(temp, { recursive: true, force: true });
}
