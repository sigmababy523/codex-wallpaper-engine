import assert from 'node:assert/strict';
import { parseProxyServer, systemProxyUrl } from '../server/system-proxy.mjs';

assert.equal(parseProxyServer('http://127.0.0.1:65532'), 'http://127.0.0.1:65532');
assert.equal(parseProxyServer('127.0.0.1:7890'), 'http://127.0.0.1:7890');
assert.equal(parseProxyServer('http=proxy.local:8080;https=https.local:8443'), 'http://https.local:8443');
assert.equal(parseProxyServer('socks=127.0.0.1:1080'), '');

assert.equal(systemProxyUrl({ env: { HTTPS_PROXY: 'http://env-proxy:8080' }, platform: 'linux' }), 'http://env-proxy:8080');
assert.equal(systemProxyUrl({ env: { HTTP_PROXY: 'env-proxy:8080' }, platform: 'linux' }), 'http://env-proxy:8080');
assert.equal(
  systemProxyUrl({
    env: {},
    platform: 'win32',
    readRegistry: (name) => (name === 'ProxyEnable' ? '0x1' : 'http=127.0.0.1:8080;https=127.0.0.1:8443'),
  }),
  'http://127.0.0.1:8443',
);
assert.equal(
  systemProxyUrl({
    env: {},
    platform: 'win32',
    readRegistry: (name) => (name === 'ProxyEnable' ? '0x0' : '127.0.0.1:8080'),
  }),
  '',
);
assert.equal(
  systemProxyUrl({
    env: {},
    platform: 'win32',
    readRegistry: (name) => {
      if (name === 'ProxyEnable') throw new Error('missing');
      return '';
    },
  }),
  '',
);
assert.equal(
  systemProxyUrl({ env: { HTTPS_PROXY: 'http://env-proxy:8080', CWPE_NO_SYSTEM_PROXY: '1' }, platform: 'win32' }),
  '',
);

console.log('system proxy checks passed');
