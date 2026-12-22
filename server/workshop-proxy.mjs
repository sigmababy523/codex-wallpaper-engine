/**
 * workshop-proxy.mjs — 让创意工坊的出网请求按需走系统代理，其它请求保持直连。
 *
 * 背景：Node 24 的全局 fetch 默认不读 HTTP(S)_PROXY；插件 1.5.x 的
 * workshop.js / depotdl.js 用的是裸 fetch。用 `--use-env-proxy` 会作用于整个
 * 进程，把 updates.mjs 自己的「直连 / 代理线路测速」也一并改写；而本地路由本身
 * 是 node:http，不经过 fetch。所以这里只给 /wallpaper-engine/workshop/* 的请求
 * （以及请求内派生的下载/登录任务，AsyncLocalStorage 会带上）装代理，其它场景
 * 继续用原始 fetch。
 *
 * 代理地址来自 system-proxy.mjs（环境变量优先，其次 Windows 系统代理）；
 * NO_PROXY 命中的主机和回环地址永远直连。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { systemProxyUrl } from './system-proxy.mjs';

/** 只有在这层作用域里发起的 fetch 才会考虑代理。 */
export const workshopProxyScope = new AsyncLocalStorage();

const LOOPBACK = ['127.0.0.1', 'localhost', '::1', '[::1]'];

export function parseNoProxy(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** NO_PROXY 语义：精确主机、子域（.example.com 或 example.com 后缀）以及 *。 */
export function hostMatchesNoProxy(host, entries) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  for (const entry of entries) {
    if (entry === '*') return true;
    const e = entry.startsWith('.') ? entry.slice(1) : entry;
    if (!e) continue;
    if (h === e || h.endsWith('.' + e)) return true;
  }
  return false;
}

/**
 * 安装按作用域生效的 fetch 代理。没有可用代理时什么都不做（不包装 fetch）。
 * @returns {{ installed: boolean, proxyUrl: string, close: () => Promise<void> | void }}
 */
export function installWorkshopProxyFetch({ env = process.env, proxyResolver = systemProxyUrl } = {}) {
  let proxyUrl = '';
  try {
    proxyUrl = proxyResolver({ env });
  } catch {
    proxyUrl = '';
  }
  if (!proxyUrl) return { installed: false, proxyUrl: '', close() {} };

  const agent = new ProxyAgent(proxyUrl);
  const baseFetch = globalThis.fetch;
  const bypass = [...LOOPBACK, ...parseNoProxy(env.NO_PROXY || env.no_proxy)];

  const wrapped = (input, init) => {
    if (!workshopProxyScope.getStore()) return baseFetch(input, init);
    // 仅处理字符串 / URL 形式的请求；Request 对象（工坊插件不会用）保持原样。
    let url;
    if (typeof input === 'string') url = new URL(input);
    else if (input instanceof URL) url = new URL(input.href);
    else return baseFetch(input, init);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return baseFetch(input, init);
    if (hostMatchesNoProxy(url.hostname, bypass)) return baseFetch(input, init);
    return undiciFetch(url, {
      ...(init || {}),
      dispatcher: agent,
    });
  };
  globalThis.fetch = wrapped;
  return {
    installed: true,
    proxyUrl,
    close() {
      try { return agent.close(); } catch { return undefined; }
    },
  };
}

/** 用创意工坊代理作用域执行路由处理器。 */
export function runWorkshopProxyScoped(fn) {
  return workshopProxyScope.run(true, fn);
}
