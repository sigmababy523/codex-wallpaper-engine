import assert from 'node:assert/strict';
import { releaseInfo } from '../server/updates.mjs';

const asset = {
  name: 'cwpe-1.0.27-setup.exe', state: 'uploaded', size: 123,
  browser_download_url: 'https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v1.0.27/cwpe-1.0.27-setup.exe',
};
const release = { tag_name: 'v1.0.27', assets: [asset] };
const info = releaseInfo(release, '1.0.9');
assert.equal(info.download, asset.browser_download_url);
assert.equal(info.size, 123);
assert.equal(info.sha256, null);
assert.equal(releaseInfo({ ...release, assets: [{ ...asset, digest: 'sha256:' + 'A'.repeat(64) }] }, '1.0.9').sha256, 'a'.repeat(64));
for (const current of ['1.0.27', '1.0.100', '1.1.0', '2.0.0']) {
  const none = releaseInfo(release, current);
  assert.equal(none.download, null);
  assert.equal(none.size, null);
  assert.equal(none.sha256, null);
}
for (const change of [{ prerelease: true }, { draft: true }, { tag_name: 'v1.0.27-beta' },
  { assets: [] }, { assets: [{ ...asset, browser_download_url: 'https://example.org/setup.exe' }] }]) {
  assert.throws(() => releaseInfo({ ...release, ...change }, '1.0.26'));
}
console.log('Update version and installer checks passed');
