import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const fixture = Buffer.from([0x00, 0x80, 0xff, 0x34, 0x00, 0xff]);
const policy = [
  "default-src 'none'",
  "script-src 'self'",
  "img-src 'self' app: blob: data: https:",
  "frame-src 'self' blob: https://web-sandbox.oaiusercontent.com",
].join('; ');

const media = createServer((req, res) => {
  if (req.url === '/scene') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><p>wallpaper scene</p>');
    return;
  }
  assert.equal(req.headers.range, 'bytes=1-4');
  res.writeHead(206, {
    'Accept-Ranges': 'bytes',
    'Content-Type': 'video/mp4',
    'Content-Length': '4',
    'Content-Range': 'bytes 1-4/6',
  });
  res.end(fixture.subarray(1, 5));
});
const app = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': policy });
  res.end('<!doctype html><title>Codex wallpaper transport fixture</title>');
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => {
  resolve(`http://127.0.0.1:${server.address().port}`);
}));
const [mediaBase, appBase] = await Promise.all([listen(media), listen(app)]);
let browser;
try {
  const response = await fetch(`${mediaBase}/video`, { headers: { Range: 'bytes=1-4' } });
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('content-range'), 'bytes 1-4/6');
  assert.deepEqual(bytes, fixture.subarray(1, 5));
  // The extension HTTP contract serializes a body as text or JSON.
  assert.notDeepEqual(Buffer.from(bytes.toString('utf8')), bytes);
  assert.deepEqual(Buffer.from(bytes.toString('base64'), 'base64'), bytes);

  browser = await puppeteer.launch({
    executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    pipe: true,
  });
  const page = await browser.newPage();
  await page.goto(appBase);
  const blocked = await page.evaluate(base => new Promise(resolve => {
    const timeout = setTimeout(() => resolve(null), 3000);
    document.addEventListener('securitypolicyviolation', event => {
      if (event.effectiveDirective === 'frame-src') {
        clearTimeout(timeout);
        resolve(event.blockedURI);
      }
    });
    const frame = document.createElement('iframe');
    frame.src = `${base}/scene`;
    document.body.append(frame);
  }), mediaBase);
  assert.ok(blocked?.startsWith(mediaBase), `Expected a blocked loopback frame, got ${blocked}`);
  console.log('Transport: standalone preserves HTTP Range bytes; text does not; representative Codex frame policy rejects loopback scenes.');
} finally {
  await browser?.close();
  await Promise.all([media, app].map(server => new Promise(resolve => server.close(resolve))));
}
