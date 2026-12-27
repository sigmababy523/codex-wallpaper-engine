// 用户建议转发：把使用者在面板里写的那段话交给配置好的接收渠道（邮箱表单 / 自有 webhook）。
// 只转发正文本身：不记录 IP、UA、账号、设备信息，也不落盘任何日志；接收地址只留在服务端。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG_FILE = pick('CWPE_FEEDBACK_CONFIG') || join(dirname(fileURLToPath(import.meta.url)), 'feedback.json');
const MAX_CHARS = 1000;
const TIMEOUT_MS = 15000;
// FormSubmit 从国内提交要 1~2 分钟才回执，单独放宽（回执慢不等于没发出去）。
const SLOW_TIMEOUT_MS = 180000;
const DEFAULT_SUBJECT = 'Codex Wallpaper Engine feedback';

function pick(name) {
  const v = process.env[name];
  return typeof v === 'string' ? v.trim() : '';
}

/** 读取接收渠道配置（server/feedback.json 或 CWPE_FEEDBACK_* 环境变量）。没配置返回 null。 */
export function feedbackConfig() {
  let file = {};
  if (existsSync(CONFIG_FILE)) {
    try { file = JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) || {}; } catch { file = {}; }
  }
  const provider = (pick('CWPE_FEEDBACK_PROVIDER') || String(file.provider || '')).trim().toLowerCase();
  const url = pick('CWPE_FEEDBACK_URL') || String(file.url || '').trim();
  const key = pick('CWPE_FEEDBACK_KEY') || String(file.key || '').trim();
  const email = pick('CWPE_FEEDBACK_EMAIL') || String(file.email || '').trim();
  const subject = String(file.subject || '').trim() || DEFAULT_SUBJECT;

  if (provider === 'formsubmit') {
    if (!email && !url) return null;
    return { provider: 'formsubmit', url: url || `https://formsubmit.co/ajax/${encodeURIComponent(email)}`, email, subject };
  }
  if (provider === 'web3forms' || (!provider && /web3forms\.com/i.test(url))) {
    if (!key) return null;
    return { provider: 'web3forms', url: url || 'https://api.web3forms.com/submit', key, subject };
  }
  if (provider === 'formspree') {
    if (!url) return null;
    return { provider: 'formspree', url, key, subject };
  }
  if (provider === 'webhook' || !provider) {
    if (!url) return null;
    return { provider: 'webhook', url, key, subject };
  }
  return null;
}

export function feedbackAvailable() {
  return feedbackConfig() !== null;
}

/**
 * 收下一条建议就立刻回执，真正的转发丢到后台慢慢做（FormSubmit 回执要 1~2 分钟）。
 * 返回 { ok, status, error? }，与 sendFeedback 同一套错误码。
 */
export function acceptFeedback(raw) {
  const text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').trim();
  if (!text) return { ok: false, status: 400, error: 'empty' };
  if (Array.from(text).length > MAX_CHARS) return { ok: false, status: 413, error: 'too-long' };
  if (!feedbackConfig()) return { ok: false, status: 503, error: 'not-configured' };
  void (async () => {
    // 后台转发失败时再试一次；不阻塞回执，也不留任何日志。
    if (!(await sendFeedback(text)).ok) await sendFeedback(text);
  })().catch(() => {});
  return { ok: true, status: 200 };
}

/** 校验并转发一条建议。返回 { ok, status, error? }，永不抛出。 */
export async function sendFeedback(raw) {
  const text = String(raw == null ? '' : raw).replace(/\r\n/g, '\n').trim();
  if (!text) return { ok: false, status: 400, error: 'empty' };
  if (Array.from(text).length > MAX_CHARS) return { ok: false, status: 413, error: 'too-long' };
  const cfg = feedbackConfig();
  if (!cfg) return { ok: false, status: 503, error: 'not-configured' };

  const base = { 'Content-Type': 'application/json', Accept: 'application/json' };
  let url = cfg.url;
  let headers = base;
  let body;
  if (cfg.provider === 'web3forms') {
    body = { access_key: cfg.key, subject: cfg.subject, message: text, botcheck: '' };
  } else if (cfg.provider === 'formspree') {
    body = { message: text, _subject: cfg.subject };
  } else if (cfg.provider === 'formsubmit') {
    body = { message: text, _subject: cfg.subject, _captcha: 'false', _template: 'table' };
    // FormSubmit 拒收没有来源头的裸请求（403），补上浏览器式来源头才行。
    headers = { ...base, Origin: 'https://example.com', Referer: 'https://example.com/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0' };
  } else {
    if (cfg.key) headers = { ...base, Authorization: `Bearer ${cfg.key}` };
    body = { text };
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(cfg.provider === 'formsubmit' ? SLOW_TIMEOUT_MS : TIMEOUT_MS),
      redirect: 'error',
    });
  } catch {
    return { ok: false, status: 502, error: 'send-failed' };
  }
  if (!res.ok) return { ok: false, status: 502, error: 'send-failed' };
  if (cfg.provider === 'web3forms') {
    let payload = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (!payload || payload.success !== true) return { ok: false, status: 502, error: 'send-failed' };
  }
  if (cfg.provider === 'formsubmit') {
    let payload = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (payload && String(payload.success) === 'false') return { ok: false, status: 502, error: 'send-failed' };
  }
  return { ok: true, status: 200 };
}
