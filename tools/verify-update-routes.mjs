import assert from 'node:assert/strict';
import { chooseFastestDownloadRoute, downloadRoutes } from '../server/updates.mjs';

const asset = 'https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v9.9.9/cwpe-9.9.9-setup.exe';
const mirrors = ['https://mirror-a.example/', 'https://mirror-b.example'];
const routes = downloadRoutes(asset, { mirrors, proxy: 'http://127.0.0.1:7890' });

assert.equal(routes.length, 4);
assert.deepEqual(routes.map((route) => route.id), ['direct', 'mirror-0', 'mirror-1', 'proxy']);
assert.equal(routes[0].connections, 4);
assert.equal(routes[1].url, `https://mirror-a.example/${asset}`);
assert.equal(routes[2].url, `https://mirror-b.example/${asset}`);
assert.equal(routes[3].connections, 1);
assert.equal(routes[3].proxy, 'http://127.0.0.1:7890');
assert.equal(downloadRoutes('https://example.com/a.exe', { mirrors, proxy: 'http://127.0.0.1:7890' }).length, 2);
assert.deepEqual(downloadRoutes(''), []);

const probes = new Map();
const probe = async (route, options) => {
  assert.equal(options.bytes, 64 * 1024);
  assert.equal(options.timeoutMs, 4000);
  return probes.get(route.id);
};

probes.set('direct', { ok: true, bytes: 3000, ms: 1000, ranged: true });
probes.set('mirror-0', { ok: true, bytes: 4000, ms: 1000, ranged: true });
probes.set('mirror-1', { ok: false, bytes: 0, ms: 1000, ranged: false });
probes.set('proxy', { ok: true, bytes: 9000, ms: 1000, ranged: false });
let pick = await chooseFastestDownloadRoute(asset, { mirrors, proxy: 'http://127.0.0.1:7890', probe });
assert.equal(pick.chosen?.id, 'mirror-0', 'mirror with four connections should beat a slightly faster proxy');
assert.equal(pick.results[0].id ?? pick.results[0].route.id, 'mirror-0');

probes.set('proxy', { ok: true, bytes: 20000, ms: 1000, ranged: false });
probes.set('mirror-0', { ok: true, bytes: 6000, ms: 1000, ranged: false });
pick = await chooseFastestDownloadRoute(asset, { mirrors, proxy: 'http://127.0.0.1:7890', probe });
assert.equal(pick.chosen?.id, 'proxy', 'a mirror that ignores Range must not enter the parallel race');
assert.equal(pick.results.find((item) => item.route.id === 'mirror-0').score, 0);

for (const route of routes) probes.set(route.id, { ok: false, bytes: 0, ms: 1000 });
pick = await chooseFastestDownloadRoute(asset, { mirrors, proxy: 'http://127.0.0.1:7890', probe });
assert.equal(pick.chosen, null);
assert.equal(pick.results.length, 4);

console.log('update route checks passed: mirrors, proxy, range gating, fastest-route score');
