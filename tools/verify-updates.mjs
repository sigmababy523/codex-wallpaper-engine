import assert from 'node:assert/strict';
import { releaseInfo } from '../server/updates.mjs';

const asset = {
  name: 'cwpe-1.0.27-setup.exe', state: 'uploaded', size: 123,
  browser_download_url: 'https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v1.0.27/cwpe-1.0.27-setup.exe',
};
const release = { tag_name: 'v1.0.27', assets: [asset] };
assert.equal(releaseInfo(release, '1.0.9').download, asset.browser_download_url);
for (const current of ['1.0.27', '1.0.100', '1.1.0', '2.0.0']) {
  assert.equal(releaseInfo(release, current).download, null);
}
for (const change of [{ prerelease: true }, { draft: true }, { tag_name: 'v1.0.27-beta' },
  { assets: [] }, { assets: [{ ...asset, browser_download_url: 'https://example.org/setup.exe' }] }]) {
  assert.throws(() => releaseInfo({ ...release, ...change }, '1.0.26'));
}
console.log('Update version and installer checks passed');
