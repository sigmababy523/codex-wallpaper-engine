import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildPayload } from '../server/inject-payload.mjs';

const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const code = readFileSync(process.argv[2] === 'source' ? 'src/wallpaper-page.src.js' : 'server/wallpaper-page.js', 'utf8');
const payload = assetKey => buildPayload(code, { assetKey });
const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  pipe: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', r => r.respond({ contentType: 'text/html',
    body: '<!doctype html><div id="root"><header data-app-shell-titlebar="true"></header><main></main></div>' }));
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('cwpe-config-v1', JSON.stringify({ cwpeTutorialDone: true, cwpeParallaxDepth: 24 }));
    window.fetch = async () => Response.json({ wallpapers: [{ id: '1', type: 'image' }] });
    window.counts = { pointermove: 0, resize: 0, visibilitychange: 0 };
    for (const el of [window, document]) {
      const listen = el.addEventListener;
      el.addEventListener = function (type, listener, options) {
        if (type in counts) {
          counts[type]++;
          options?.signal?.addEventListener('abort', () => counts[type]--);
        }
        return listen.call(this, type, listener, options);
      };
    }
  });
  await page.evaluateOnNewDocument(payload('one'));
  await page.goto('http://fixture.test');
  const check = async gen => {
    await page.waitForSelector('#cwpe-layer', { timeout: 3000 });
    assert.deepEqual(await page.evaluate(() => {
      document.dispatchEvent(new PointerEvent('pointerleave'));
      __CWPE_PAR__.x = __CWPE_PAR__.tx = 0;
      for (const clientX of [100, 200]) document.dispatchEvent(new PointerEvent('pointermove', { clientX }));
      return { gen: __CWPE_GEN__, counts, layers: document.querySelectorAll('#cwpe-layer').length,
        tx: __CWPE_PAR__.tx, error: __CWPE_INJECT_ERROR__ };
    }), { gen, counts: { pointermove: 1, resize: 1, visibilitychange: 1 }, layers: 1, tx: -3, error: null });
  };
  await check(1);
  await page.evaluate(payload('one'));
  await check(1);
  await page.evaluate(() => document.getElementById('cwpe-style').remove());
  await page.evaluate(payload('one'));
  await check(2);
  await page.evaluate(payload('two'));
  await check(3);
  assert.equal(await page.evaluate(() => {
    const before = __CWPE_PAR__.tx;
    for (let i = 201; i <= 204; i++) document.dispatchEvent(new PointerEvent('pointermove', { clientX: i }));
    return __CWPE_PAR__.tx < before;
  }), true, 'slow pointer movement must accumulate');
  await page.waitForFunction(() => __CWPE_PAR__.x === __CWPE_PAR__.tx);
  const rates = await page.evaluate(() => {
    const callbacks = new Map();
    let id = 0;
    window.requestAnimationFrame = fn => { callbacks.set(++id, fn); return id; };
    window.cancelAnimationFrame = n => callbacks.delete(n);
    const rates = [];
    const setProperty = CSSStyleDeclaration.prototype.setProperty;
    let writes = 0;
    CSSStyleDeclaration.prototype.setProperty = function (name, ...args) {
      if (name === '--cwpe-px') writes++;
      return setProperty.call(this, name, ...args);
    };
    for (const cap of ['max', '60', '30', '15']) {
      document.querySelector(`[data-fps="${cap}"]`).click();
      writes = 0;
      for (let i = 0; i < 179; i++) {
        document.dispatchEvent(new PointerEvent('pointermove', { clientX: 50 + 7 * Math.abs(89 - i) }));
        const frame = [...callbacks.values()];
        callbacks.clear();
        for (const fn of frame) fn((rates.length * 179 + i + 1) * 1000 / 179);
      }
      rates.push(writes);
    }
    return rates;
  });
  console.log('Reinjection: one active listener per event. Simulated 179 Hz writes:', rates);
  assert.ok(rates.every((n, i) => Math.abs(n - [179, 60, 30, 15][i]) <= 1));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
