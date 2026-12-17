import { execFileSync } from 'node:child_process';

const INTERNET_SETTINGS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';

function normalizeProxyUrl(value) {
  const raw = String(value || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return `http://${raw}`;
  return raw.replace(/\/+$/, '');
}

/** Windows 的 ProxyServer 可能是 host:port，也可能是 "http=...;https=..."。 */
export function parseProxyServer(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (!raw.includes('=')) return normalizeProxyUrl(raw);
  const entries = new Map();
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    entries.set(part.slice(0, index).trim().toLowerCase(), part.slice(index + 1).trim());
  }
  const target = entries.get('https') || entries.get('http');
  return target ? normalizeProxyUrl(target) : '';
}

function registryValue(name) {
  const output = execFileSync('reg', ['query', INTERNET_SETTINGS, '/v', name], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const line = output.split(/\r?\n/).find((item) => new RegExp(`\\b${name}\\b`, 'i').test(item));
  if (!line) return '';
  const match = /\bREG_(?:SZ|EXPAND_SZ|DWORD)\s+(.+)$/i.exec(line);
  return match ? match[1].trim() : '';
}

/**
 * 返回 curl 可直接使用的 HTTP 代理。优先环境变量，其次 Windows 系统代理。
 * PAC 和 SOCKS 不在这里猜测；TUN 模式本来就不需要显式代理。
 */
export function systemProxyUrl({ env = process.env, platform = process.platform, readRegistry = registryValue } = {}) {
  if (env.CWPE_NO_SYSTEM_PROXY === '1') return '';
  const envProxy = parseProxyServer(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy);
  if (envProxy) return envProxy;
  if (platform !== 'win32') return '';
  try {
    if (!/^0x0*1$/i.test(readRegistry('ProxyEnable') || '')) return '';
    return parseProxyServer(readRegistry('ProxyServer'));
  } catch {
    return '';
  }
}
