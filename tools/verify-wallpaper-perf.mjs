// Same local Edge / puppeteer-core setup as verify-wallpaper-ui.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const mode = process.argv[2] || 'source';
const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  pipe: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 720, height: 480 });
  await page.setRequestInterception(true);
  page.on('request', req => req.respond({
    contentType: 'text/html', body: '<!doctype html><div id="root"><header data-app-shell-titlebar="true"></header><main></main></div>',
  }));
  await page.goto('http://127.0.0.1:9327/');
  await page.evaluate(() => {
    const main = document.querySelector('main');
    main.innerHTML = '<p><span>test</span></p>'.repeat(1000);
    const image = document.createElement('canvas');
    image.width = 1400;
    image.height = 1000;
    const ctx = image.getContext('2d');
    ctx.fillStyle = 'blue';
    ctx.fillRect(0, 0, 1400, 1000);
    ctx.fillStyle = 'red';
    ctx.fillRect(1050, 0, 350, 250);
    window.fixture = image.toDataURL();
    localStorage.setItem('cwpe-config-v1', JSON.stringify({
      cwpeCrops: { still: { x: .75, y: 0, w: .25, h: .25 } }, cwpeTutorialDone: true,
    }));
    window.fetch = async () => Response.json({
      wallpapers: [{ id: 'still', type: 'image', media: '/test.png' }, { id: 'other', type: 'image', media: '/other.png' }],
    });
    window.stats = { paints: 0, iconChanges: 0, styleReads: 0, listeners: 0, offsetWrites: 0 };
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args) {
      stats.paints++;
      return draw.apply(this, args);
    };
    const style = window.getComputedStyle;
    window.getComputedStyle = function (el, pseudo) {
      if (main.contains(el)) stats.styleReads++;
      return style(el, pseudo);
    };
    const listen = document.addEventListener;
    document.addEventListener = function (type, ...args) {
      if (type === 'pointermove') stats.listeners++;
      return listen.call(this, type, ...args);
    };
    const set = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function (name, ...args) {
      if (name === '--cwpe-px') stats.offsetWrites++;
      return set.call(this, name, ...args);
    };
  });
  const fixture = await page.evaluate(() => window.fixture);
  page.removeAllListeners('request');
  page.on('request', req => req.respond({
    contentType: 'image/png', body: Buffer.from(fixture.split(',')[1], 'base64'),
  }));
  await page.addScriptTag({ path: mode === 'bundle' ? 'server/wallpaper-page.js' : 'src/wallpaper-page.src.js' });
  await page.waitForFunction(() => stats.paints > 0);
  const initial = await page.evaluate(async () => {
    const canvas = document.querySelector('#cwpe-layer canvas');
    const entry = document.querySelector('.cwpe-entry');
    new MutationObserver(records => stats.iconChanges += records.length).observe(entry, { childList: true });
    const ctx = canvas.getContext('2d');
    const r = canvas.getBoundingClientRect();
    const red = (x, y) => ctx.getImageData((x - r.left) * canvas.width / r.width, (y - r.top) * canvas.height / r.height, 1, 1).data[0];
    const corners = [red(0, 0), red(719, 479)];
    const paints = stats.paints;
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event('resize'));
    stats.offsetWrites = 0;
    for (const x of [300, 500]) document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 250 }));
    await new Promise(resolve => setTimeout(resolve, 1250));
    return { ...stats, width: canvas.width, height: canvas.height, corners, redundantPaints: stats.paints - paints };
  });
  const routeReads = await page.evaluate(async () => {
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    stats.styleReads = 0;
    const blur = document.querySelector('[data-key="glassBlur"]');
    blur.value = '18';
    blur.dispatchEvent(new Event('input'));
    await nextFrame();
    const slider = stats.styleReads;
    history.pushState(null, '', '/test');
    history.replaceState(null, '', '/test/2');
    document.body.insertAdjacentHTML('beforeend', '<div class="ComposerLayoutBody"></div>');
    await nextFrame();
    const route = stats.styleReads - slider;
    document.querySelector('main').insertAdjacentHTML('beforeend', '<div id="late" style="background:#282828"></div>');
    return { slider, route };
  });
  assert.deepEqual(routeReads, { slider: 0, route: 0 });
  await page.waitForFunction(() => stats.styleReads > 0, { timeout: 3000 });
  await new Promise(resolve => setTimeout(resolve, 1150));
  assert.equal(await page.evaluate(() => stats.styleReads), 1, 'only the new node needs a style read');
  const late = await page.$eval('#late', el => ({
    inline: el.style.cssText, color: getComputedStyle(el).backgroundColor,
  }));
  assert.equal(late.color, 'rgba(0, 0, 0, 0)', late.inline);
  const switchReads = await page.evaluate(() => {
    document.querySelector('.cwpe-entry').click();
    stats.styleReads = 0;
    document.querySelector('[data-wid="other"] .cwpe-pick').click();
    document.querySelector('[data-wid="still"] .cwpe-pick').click();
    document.querySelector('.cwpe-entry').click();
    return stats.styleReads;
  });
  assert.equal(switchReads, 0, 'switching media should not rescan chat');
  await page.setViewport({ width: 800, height: 480, deviceScaleFactor: 1.5 });
  await page.waitForFunction(() => document.querySelector('#cwpe-layer canvas').width === 1380, { timeout: 3000 });
  assert.equal(await page.$eval('#cwpe-layer canvas', c => c.height), 900);
  const listeners = await page.evaluate(() => stats.listeners);
  assert.equal(listeners, 1);
  assert.ok(await page.evaluate(() => Math.abs(__CWPE_PAR__.tx - __CWPE_PAR__.x) < 0.05));
  // 一键原生 = 深退场：控件、样式、类名、--cwpe-* 变量、挂在 window 上的全局全清掉，
  // 只留注入器的 __cwpeHost（宿主自己会解绑）和与玻璃模式同一颗的壁纸入口（右上 36×36 图标按钮）。
  const residue = await page.evaluate(async () => {
    window.__CWPE_RESTORE_NATIVE__();
    await new Promise(resolve => setTimeout(resolve, 50));
    const chip = document.querySelector('.cwpe-native-chip');
    return {
      client: !!window.__CWPE_BOOTED__,
      layer: !!document.querySelector('#cwpe-layer'),
      panel: !!document.querySelector('.cwpe-panel'),
      entry: !!document.querySelector('.cwpe-entry'),
      style: !!document.getElementById('cwpe-style'),
      globals: Object.getOwnPropertyNames(window).filter(k => /^__cwpe/i.test(k) && k !== '__cwpeHost'),
      nodes: document.querySelectorAll('[id^="cwpe-"], [class*="cwpe-"]').length,
      vars: Array.from(document.querySelectorAll('*')).filter(el => Array.from(el.style || []).some(p => p.startsWith('--cwpe-'))).length,
      htmlClass: document.documentElement.className,
      nativeFlag: localStorage.getItem('cwpe-native'),
      mode: JSON.parse(localStorage.getItem('cwpe-config-v1') || '{}').cwpeMode,
      chipTag: chip ? chip.tagName : '',
      chipLabel: chip ? chip.getAttribute('aria-label') : '',
      chipIcon: !!(chip && chip.querySelector('svg')),
      chipText: chip ? chip.textContent : '',
    };
  });
  assert.deepEqual(residue, {
    client: false, layer: false, panel: false, entry: false, style: false, globals: [],
    nodes: 1, vars: 0, htmlClass: '', nativeFlag: '1', mode: 'native',
    chipTag: 'BUTTON', chipLabel: '壁纸', chipIcon: true, chipText: '',
  });
  console.log(mode, { ...initial, listeners });
  assert.deepEqual(errors, []);
  assert.deepEqual(initial.corners, [255, 255]);
  assert.deepEqual([initial.width, initial.height], [840, 600]);
  assert.equal(initial.redundantPaints, 0);
  assert.equal(initial.iconChanges, 0);
  assert.equal(initial.styleReads, 2000);
  assert.ok(initial.offsetWrites > 0 && initial.offsetWrites <= 125);
} finally {
  await browser.close();
}
