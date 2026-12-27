// node tools/verify-feedback.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 测试不带仓库里真实的 feedback.json（里面是主人的 topic）
process.env.CWPE_FEEDBACK_CONFIG = join(tmpdir(), `cwpe-feedback-missing-${process.pid}.json`);

const seen = [];
let reply = null;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    seen.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
    const r = reply || { status: 200, body: { ok: true } };
    res.writeHead(r.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(r.body));
  });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/hook`;

const { sendFeedback, acceptFeedback, feedbackAvailable, feedbackConfig } = await import('../server/feedback.mjs');

try {
  // 1. 未配置 / 未知渠道 → 不发送
  delete process.env.CWPE_FEEDBACK_PROVIDER;
  delete process.env.CWPE_FEEDBACK_URL;
  delete process.env.CWPE_FEEDBACK_KEY;
  assert.equal(feedbackAvailable(), false, 'no config in repo → unavailable');
  let out = await sendFeedback('你好');
  assert.deepEqual(out, { ok: false, status: 503, error: 'not-configured' });
  process.env.CWPE_FEEDBACK_PROVIDER = 'unknown';
  assert.equal(feedbackAvailable(), false);
  assert.equal((await sendFeedback('你好')).error, 'not-configured');

  // 2. 校验：空 / 超长（1000 字上限按字符算，不是字节）
  process.env.CWPE_FEEDBACK_PROVIDER = 'webhook';
  process.env.CWPE_FEEDBACK_URL = url;
  assert.equal((await sendFeedback('   \n ')).error, 'empty');
  assert.equal((await sendFeedback('字'.repeat(1001))).error, 'too-long');
  assert.equal(seen.length, 0, 'invalid input must not reach the receiver');
  out = await sendFeedback('字'.repeat(1000));
  assert.equal(out.ok, true, 'exactly 1000 chars is allowed');
  assert.equal(seen.length, 1);

  // 3. webhook：正文只有 text，令牌走 Authorization，没有多余身份字段
  seen.length = 0;
  process.env.CWPE_FEEDBACK_KEY = 's3cret';
  reply = { status: 200, body: { ok: true } };
  out = await sendFeedback('  第一行\r\n第二行  ');
  assert.deepEqual(out, { ok: true, status: 200 });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].body, { text: '第一行\n第二行' });
  assert.equal(seen[0].headers.authorization, 'Bearer s3cret');
  assert.equal(seen[0].headers.cookie, undefined);
  assert.equal(seen[0].headers.referer, undefined);
  delete process.env.CWPE_FEEDBACK_KEY;
  await sendFeedback('无令牌');
  assert.equal(seen[1].headers.authorization, undefined);

  // 4. web3forms：access_key + subject + message，success!==true 视为失败
  process.env.CWPE_FEEDBACK_PROVIDER = 'web3forms';
  process.env.CWPE_FEEDBACK_KEY = 'wf-key';
  seen.length = 0;
  reply = { status: 200, body: { success: true } };
  out = await sendFeedback('想要定时换壁纸');
  assert.deepEqual(out, { ok: true, status: 200 });
  assert.deepEqual(seen[0].body, { access_key: 'wf-key', subject: 'Codex Wallpaper Engine feedback', message: '想要定时换壁纸', botcheck: '' });
  assert.equal(seen[0].headers['x-forwarded-for'], undefined);
  reply = { status: 200, body: { success: false } };
  assert.equal((await sendFeedback('失败')).error, 'send-failed');

  // 4b. formsubmit：邮箱直发，正文走 message，默认 URL 由邮箱拼出
  process.env.CWPE_FEEDBACK_PROVIDER = 'formsubmit';
  process.env.CWPE_FEEDBACK_EMAIL = 'owner@example.com';
  delete process.env.CWPE_FEEDBACK_URL;
  delete process.env.CWPE_FEEDBACK_KEY;
  assert.equal(feedbackConfig().url, 'https://formsubmit.co/ajax/owner%40example.com');
  assert.equal(feedbackAvailable(), true);
  process.env.CWPE_FEEDBACK_URL = url;
  seen.length = 0;
  reply = { status: 200, body: { success: 'true', message: 'ok' } };
  out = await sendFeedback('自动换壁纸');
  assert.deepEqual(out, { ok: true, status: 200 });
  assert.deepEqual(seen[0].body, { message: '自动换壁纸', _subject: 'Codex Wallpaper Engine feedback', _captcha: 'false', _template: 'table' });
  reply = { status: 200, body: { success: 'false', message: 'bad' } };
  assert.equal((await sendFeedback('没发出去')).error, 'send-failed');

  // 5. formspree：url + message
  process.env.CWPE_FEEDBACK_PROVIDER = 'formspree';
  process.env.CWPE_FEEDBACK_URL = url;
  reply = { status: 200, body: { ok: true } };
  out = await sendFeedback('加个导出配置');
  assert.equal(out.ok, true);
  assert.equal(seen.at(-1).body.message, '加个导出配置');

  // 6. 接收端 500 / 网络失败 → send-failed
  process.env.CWPE_FEEDBACK_PROVIDER = 'webhook';
  reply = { status: 500, body: { error: 'boom' } };
  assert.equal((await sendFeedback('服务器炸了')).error, 'send-failed');
  process.env.CWPE_FEEDBACK_URL = 'http://127.0.0.1:1/unreachable';
  assert.equal((await sendFeedback('连不上')).error, 'send-failed');

  // 7. 环境变量优先于 feedback.json，subject 可改
  process.env.CWPE_FEEDBACK_PROVIDER = 'webhook';
  process.env.CWPE_FEEDBACK_URL = url;
  const cfg = feedbackConfig();
  assert.equal(cfg.provider, 'webhook');
  assert.equal(cfg.url, url);
  assert.equal(cfg.subject, 'Codex Wallpaper Engine feedback');

  // 8. acceptFeedback：先回执成功，后台再转发（FormSubmit 回执慢不能拖住界面）
  process.env.CWPE_FEEDBACK_PROVIDER = 'webhook';
  process.env.CWPE_FEEDBACK_URL = url;
  reply = { status: 200, body: { ok: true } };
  seen.length = 0;
  const t0 = Date.now();
  out = acceptFeedback('界面应该立刻收到成功');
  assert.deepEqual(out, { ok: true, status: 200 });
  assert.equal(seen.length, 0, '回执时还没转发');
  assert.ok(Date.now() - t0 < 50);
  assert.equal(acceptFeedback('  ').error, 'empty');
  for (let i = 0; i < 50 && seen.length < 1; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].body, { text: '界面应该立刻收到成功' });

  console.log('feedback checks passed');
} finally {
  server.close();
}
