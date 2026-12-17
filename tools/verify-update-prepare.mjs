/**
 * verify-update-prepare.mjs — 校验收到的更新包只下载、校验，不自动安装。
 * 使用本地 fetch mock，不访问 GitHub、不启动真实安装程序。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'cwpe-update-test-'));
const temp = join(base, 'tmp');
const root = join(base, 'root');
mkdirSync(join(root, 'server'), { recursive: true });
mkdirSync(temp, { recursive: true });
writeFileSync(join(root, 'server', 'update-helper.mjs'), '// test stub\n');

process.env.TEMP = temp;
process.env.TMP = temp;
process.env.CWPE_NO_SYSTEM_PROXY = '1';
process.env.CWPE_NO_MIRROR = '1';

try {
  const payload = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64 * 1024, 0x5a)]);
  const sha256 = createHash('sha256').update(payload).digest('hex');
  const version = '9.9.9';
  const apiUrl = 'https://api.github.com/repos/sigmababy523/codex-wallpaper-engine/releases/latest';
  const downloadUrl = `https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v${version}/cwpe-${version}-setup.exe`;

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u === apiUrl) {
      return Response.json({
        tag_name: `v${version}`, draft: false, prerelease: false,
        assets: [{
          name: `cwpe-${version}-setup.exe`, size: payload.length, state: 'uploaded',
          browser_download_url: downloadUrl, digest: `sha256:${sha256}`,
        }],
      });
    }
    if (u === downloadUrl) {
      const range = String(opts.headers?.Range || '');
      const match = /^bytes=(\d+)-$/.exec(range);
      const start = match ? Number(match[1]) : 0;
      const body = payload.subarray(start);
      return new Response(body, {
        status: start ? 206 : 200,
        headers: {
          'content-length': String(body.length),
          ...(start ? { 'content-range': `bytes ${start}-${payload.length - 1}/${payload.length}` } : {}),
        },
      });
    }
    throw new Error(`unexpected fetch: ${u}`);
  };

  const mod = await import('../server/updates.mjs?verify=' + Date.now());
  const out = await mod.startUpdate(root, { autoInstall: false });
  assert.equal(out.ok, true, 'prepare should start');
  assert.equal(out.state, 'downloading');

  let state;
  for (let i = 0; i < 200; i++) {
    state = mod.updateStatus();
    if (state.state === 'ready' || state.state === 'error') break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(state.state, 'ready', `update should finish in ready: ${JSON.stringify(state)}`);
  assert.equal(state.ready, true);
  const file = join(temp, 'cwpe-update', `cwpe-${version}-setup.exe`);
  assert.equal(existsSync(file), true, 'installer should be cached');
  assert.match(String(state.current), /^\d+\.\d+\.\d+$/);
  console.log('Update prepare checks passed: download + SHA-256 + MZ, no auto-install');
} finally {
  rmSync(base, { recursive: true, force: true });
}
