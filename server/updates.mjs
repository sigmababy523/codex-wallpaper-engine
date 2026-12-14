import { existsSync, readFileSync } from 'node:fs';

const repo = 'sigmababy523/codex-wallpaper-engine';
const versionFile = new URL('./version.json', import.meta.url);
function localVersion() {
  const file = existsSync(versionFile) ? versionFile : new URL('../package.json', import.meta.url);
  return JSON.parse(readFileSync(file, 'utf8')).version;
}

function parts(value) {
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value)) throw new Error('Invalid release version');
  return value.split('.').map(Number);
}

export function releaseInfo(release, current = localVersion()) {
  const latest = release.tag_name?.replace(/^v/, '');
  const local = parts(current);
  const remote = parts(latest);
  if (release.draft || release.prerelease || release.tag_name !== `v${latest}`) throw new Error('Not stable');
  const index = remote.findIndex((n, i) => n !== local[i]);
  const available = index !== -1 && remote[index] > local[index];
  const file = `cwpe-${latest}-setup.exe`;
  const url = `https://github.com/${repo}/releases/download/v${latest}/${file}`;
  if (available && !release.assets?.some(a => a.state === 'uploaded' && a.size > 0 &&
    a.name === file && a.browser_download_url === url)) throw new Error('Installer unavailable');
  return { current, latest, available, download: available ? url : null };
}

let pending;
export function checkUpdate() {
  const version = localVersion();
  // Multiple windows may start together. Share the in-flight request, not a stale result.
  return pending ??= fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `CodexWallpaper/${version}` },
    signal: AbortSignal.timeout(12000),
  }).then(async res => {
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return releaseInfo(await res.json(), version);
  }).finally(() => { pending = undefined; });
}
