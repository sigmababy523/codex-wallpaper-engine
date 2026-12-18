// npm install --prefix data/_min --ignore-scripts puppeteer-core terser
// node tools/verify-wallpaper-ui.mjs [source|bundle]
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
import assert from 'node:assert/strict';
const mode = process.argv[2] || 'source';
const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  pipe: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 950, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const image = new URL(req.url()).pathname.match(/^\/img(2[0-5])\.jpg$/);
    if (image) {
      const file = `C:/Windows/Web/Wallpaper/Theme${Number(image[1]) < 24 ? 'A' : 'B'}/img${image[1]}.jpg`;
      return req.respond(
        existsSync(file) ? { contentType: 'image/jpeg', body: readFileSync(file) } : { status: 404 },
      );
    }
    return req.respond({
      contentType: 'text/html',
      body: `<!doctype html><style>*{box-sizing:border-box}body{background:#202122;margin:0;color:white}header{height:40px}aside{width:280px;height:760px;overflow:hidden}nav{width:280px}button{font:inherit;color:inherit}#cwpe-layer{background:#364456!important}</style><div id="root"><header data-app-shell-titlebar="true"></header><aside class="app-shell-left-panel"><nav></nav></aside></div>`,
    });
  });
  await page.goto('http://fixture.test');
  await page.evaluate(() => {
    const wallpapers = Array.from({ length: 242 }, (_, i) => ({
      id: i === 6 ? 'up-test-0006' : String(i),
      title: `风景 0${i + 1}`,
      preview: `/img2${i % 6}.jpg`,
      type: i % 2 ? 'video' : 'image',
    }));
    window.updateResult = { current: '1.0.26', latest: '1.0.27', available: true,
      download: 'https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v1.0.27/cwpe-1.0.27-setup.exe' };
    window.updatePrepare = { ok: true, state: 'downloading', version: '1.0.27', percent: 0 };
    window.updateInstall = { ok: true, state: 'installing', version: '1.0.27', percent: 100, current: '1.0.26' };
    window.updateState = { state: 'idle', current: '1.0.26' };
    window.updateCalls = [];
    window.renameCalls = [];
    window.fetch = async (url, opts) => {
      const u = String(url);
      if (u.endsWith('/cwpe/rename')) {
        const body = JSON.parse((opts && opts.body) || '{}');
        const item = wallpapers.find((x) => x.id === body.id);
        if (!item) return Response.json({ ok: false, error: 'not found' }, { status: 404 });
        item.title = body.title;
        window.renameCalls.push(body);
        return Response.json({ ok: true, id: body.id, title: body.title });
      }
      if (u.endsWith('/cwpe/update')) {
        if (!window.updateResult) throw new Error('offline');
        return Response.json(window.updateResult);
      }
      if (u.endsWith('/cwpe/update/prepare')) {
        window.updateCalls.push('prepare');
        return Response.json(window.updatePrepare);
      }
      if (u.endsWith('/cwpe/update/install')) {
        window.updateCalls.push('install');
        return Response.json(window.updateInstall);
      }
      if (u.endsWith('/cwpe/update/apply')) {
        window.updateCalls.push('apply');
        return Response.json({ ok: true, state: 'downloading', version: '1.0.27', percent: 0 });
      }
      if (u.endsWith('/cwpe/update/status')) return Response.json(window.updateState);
      return Response.json({ wallpapers, tutorialDone: true });
    };
  });
  await page.addScriptTag({
    path: mode === 'bundle' ? 'server/wallpaper-page.js' : 'src/wallpaper-page.src.js',
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(250);
  const click = (sel) => page.$eval(sel, (b) => b.click());
  const openCrop = async (label) => {
    await page.click('.cwpe-tbtn[data-act="crop"]');
    await page.waitForSelector('#cwpe-crop');
    await page.waitForFunction(() => {
      const img = document.querySelector('#cwpe-crop-stage img');
      const wrap = document.querySelector('#cwpe-crop-wrap');
      return img && img.complete && img.naturalWidth > 0 && wrap && wrap.offsetWidth > 0;
    }, { timeout: 5000 });
    const metrics = await page.evaluate(() => {
      const box = document.querySelector('#cwpe-crop > div');
      const foot = box.lastElementChild;
      const stage = document.querySelector('#cwpe-crop-stage');
      const side = stage.nextElementSibling;
      const br = box.getBoundingClientRect();
      const fr = foot.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      return {
        footTop: fr.top, footBottom: fr.bottom,
        boxTop: br.top, boxBottom: br.bottom,
        stageW: sr.width, stageH: sr.height,
        side: getComputedStyle(side).display,
        vw: innerWidth, vh: innerHeight,
      };
    });
    assert.ok(metrics.footTop >= metrics.boxTop - 0.5, `${label}: crop footer above box ${JSON.stringify(metrics)}`);
    assert.ok(metrics.footBottom <= metrics.boxBottom + 0.5, `${label}: crop footer clipped by box ${JSON.stringify(metrics)}`);
    assert.ok(metrics.footBottom <= metrics.vh + 0.5, `${label}: crop footer off-screen ${JSON.stringify(metrics)}`);
    assert.equal(metrics.side, 'flex', `${label}: crop preview column hidden`);
    const fixed = await page.evaluate(() => {
      const fr = document.querySelector('#cwpe-crop-frame').getBoundingClientRect();
      const handles = document.querySelectorAll('#cwpe-crop .cwpe-crop-handle').length;
      const zoom = document.querySelector('#cwpe-crop-zoom');
      return { ratio: fr.width / fr.height, handles, hasZoom: !!zoom, zoomMax: zoom && zoom.max };
    });
    assert.equal(fixed.handles, 0, `${label}: fixed crop must not expose resize handles`);
    assert.equal(fixed.hasZoom, true, `${label}: fixed crop needs zoom slider`);
    assert.equal(fixed.zoomMax, '8', `${label}: fixed crop zoom range`);
    assert.ok(Math.abs(fixed.ratio - metrics.vw / metrics.vh) < 0.01, `${label}: crop frame ratio not window ratio ${JSON.stringify(fixed)}`);
    console.log('crop dialog', label, metrics, fixed);
  };
  const closeCrop = async () => {
    await page.click('[data-crop="cancel"]');
    await page.waitForFunction(() => !document.querySelector('#cwpe-crop'));
  };
  assert.equal(await page.$('.cwpe-item'), null, 'hidden library built tiles at startup');
  await click('.cwpe-entry');
  const firstTile = await page.waitForSelector('[data-wid="0"]');
  await click('.cwpe-entry');
  await click('.cwpe-entry');
  assert.equal(await firstTile.evaluate(el => el.isConnected), true, 'unchanged library rebuilt on reopen');
  await wait(250);
  await page.mouse.click(190, 65);
  const shot = async (name) =>
    page.screenshot({ path: `data/${mode}-${name}.png`, clip: { x: 0, y: 40, width: 424, height: 760 } });
  await shot('wall');
  // A bright thumbnail must not leak through the last row below the caption.
  const tile = await page.$('[data-wid="1"]');
  const previous = await tile.evaluate(el => {
    const css = el.style.cssText;
    el.style.setProperty('background', 'white', 'important');
    return css;
  });
  const box = await tile.boundingBox();
  const edge = await page.screenshot({clip: {
    x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height) - 2, width: 4, height: 2,
  }});
  await tile.evaluate((el, css) => { el.style.cssText = css; }, previous);
  const brightness = await page.evaluate(async bytes => {
    const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(4, 2).getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [0, 1].map(y => ctx.getImageData(0, y, 1, 1).data[0]);
  }, Array.from(edge));
  console.log('caption bottom rows', brightness);
  assert.ok(brightness.every(v => v < 90), 'white thumbnail leaked below caption');
  // 打开 Codex 时只静默准备更新，不弹网页；下载完成前不显示下载图标。
  assert.equal(await page.$('#cwpe-update'), null);
  await page.waitForFunction(() => window.updateCalls.includes('prepare'), { timeout: 5000 });
  assert.equal(await page.$eval('#cwpe-panel .cwpe-dl', (el) => el.hidden), true);
  assert.equal(await page.$('#cwpe-update-dl'), null);
  await page.evaluate(() => { window.updateState = { state: 'downloading', version: '1.0.27', percent: 42, current: '1.0.26' }; });
  await page.click('.cwpe-check');
  await page.waitForFunction(() => document.querySelector('.cwpe-check').textContent.includes('下载中 42%'));
  assert.equal(await page.$eval('#cwpe-ver', (el) => el.textContent), 'v1.0.26');
  await page.evaluate(() => { window.updateResult = null; });
  await page.click('.cwpe-check');
  await page.waitForFunction(() => document.querySelector('.cwpe-check').textContent.includes('检查失败'));
  await page.evaluate(() => { window.updateResult = { current: '1.0.26', latest: '1.0.23', available: false }; });
  await page.click('.cwpe-check');
  await page.waitForFunction(() => document.querySelector('.cwpe-check').textContent.includes('无需更新'));
  await page.evaluate(() => {
    window.updateResult = { current: '1.0.26', latest: '1.0.27', available: true, download: 'x' };
    window.updateState = { state: 'downloading', version: '1.0.27', percent: 42, current: '1.0.26' };
  });
  await page.click('.cwpe-check');
  await page.waitForFunction(() => document.querySelector('.cwpe-check').textContent.includes('下载中 42%'));
  await page.evaluate(() => { window.updateState = { state: 'ready', version: '1.0.27', percent: 100, current: '1.0.26', ready: true }; });
  await page.waitForSelector('.cwpe-entry--update[data-version="1.0.27"]', { visible: true, timeout: 8000 });
  assert.equal(await page.$('#cwpe-update-dl'), null);
  assert.equal(await page.$eval('.cwpe-entry', el => el.getAttribute('aria-label')), '安装更新');
  assert.equal(await page.$eval('#cwpe-panel .cwpe-dl', (el) => el.hidden), false);
  assert.equal(await page.$('#cwpe-update'), null);
  await page.click('.cwpe-entry--update');
  await page.waitForFunction(() => window.updateCalls.includes('install'));
  assert.ok(!(await page.evaluate(() => window.updateCalls.includes('apply'))), 'new client must not open the update webpage');
  await page.evaluate(() => { window.updateState = { state: 'installing', version: '1.0.27', current: '1.0.26' }; });
  await page.waitForFunction(() => document.querySelector('.cwpe-check').textContent.includes('正在安装'));
  await page.evaluate(() => { window.updateState = { state: 'error', current: '1.0.26' }; });
  await page.waitForSelector('.cwpe-entry[aria-label="壁纸"]:not(.cwpe-entry--update)', { timeout: 4000 });
  assert.equal(await page.$eval('#cwpe-panel .cwpe-dl', el => el.hidden), true);
  await page.click('[data-tab="glass"]');
  await shot('glass');
  const panes = await page.$$eval('[data-pane]', (els) =>
    els.filter((el) => el.offsetHeight).map((el) => el.dataset.pane),
  );
  await click('[data-tab="wall"]');
  await page.setViewport({ width: 950, height: 420 });
  const favorites = ['239', '240', '241'];
  for (const id of favorites) await click(`[data-wid="${id}"] .cwpe-star`);
  await click('[data-lib="fav"]');
  assert.deepEqual(await page.$$eval('.cwpe-item', (els) => els.map(el => el.dataset.wid)), favorites);
  await click('[data-lib="all"]');
  await wait(100);
  const position = await page.$eval('[data-pane="wall"]', el => [el.scrollTop, el.scrollHeight > el.clientHeight]);
  assert.deepEqual(position, [0, true], 'switching libraries must not follow the favorite into All');
  const libraryPosition = () => page.$eval('[data-lib="fav"]', el => {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, document.querySelector('#cwpe-grid').getBoundingClientRect().top];
  });
  await page.$eval('[data-pane="wall"]', el => {
    el.scrollTop = el.querySelector('[data-lib="fav"]').getBoundingClientRect().top - el.getBoundingClientRect().top - 20;
  });
  const beforeSwitch = await libraryPosition();
  for (const kind of ['fav', 'all']) {
    await page.click(`[data-lib="${kind}"]`);
    await wait(100);
    assert.deepEqual(await libraryPosition(), beforeSwitch, `library moved switching to ${kind}`);
  }
  await page.setViewport({ width: 1021, height: 938 });
  await page.$eval('[data-pane="wall"]', el => el.scrollTop = 96);
  const tallPosition = await libraryPosition();
  for (const kind of ['fav', 'all']) {
    await page.click(`[data-lib="${kind}"]`);
    await wait(100);
    assert.equal(await page.$eval('[data-pane="wall"]', el => el.scrollTop), 96);
    assert.deepEqual(await libraryPosition(), tallPosition, `tall window moved switching to ${kind}`);
  }
  await page.$eval('[data-pane="wall"]', el => el.scrollTop = 0);
  await page.setViewport({ width: 950, height: 800 });
  await click('#cwpe-filterbtn');
  await click('[data-fv="image"]');
  const filtered = await page.$$eval('.cwpe-item', (els) => els.length);
  await page.click('#cwpe-filterbtn');
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('#cwpe-fpop', (el) => getComputedStyle(el).display), 'none');
  await page.click('[data-del="0"]');
  assert.equal(await page.$$eval('.cwpe-item', els => els.length), 120);
  assert.equal(await page.$('[data-act="restore-hidden"]'), null);
  await click('[data-act="refresh"]');
  await click('[data-lib="fav"]');
  await click('[data-lib="all"]');
  assert.equal(await page.$('[data-wid="0"]'), null);
  assert.equal(await page.$eval('#cwpe-alln', el => el.textContent), '241');
  await page.click('[data-wid="2"] .cwpe-pick');
  assert.equal(await page.$eval('.cwpe-item.cur', (el) => el.dataset.wid), '2');
  await openCrop('950x800');
  await closeCrop();
  await page.$eval('[data-wid="up-test-0006"] .cwpe-pick', (el) => el.click());
  await page.waitForSelector('.cwpe-ren');
  await page.$eval('.cwpe-ren', (el) => el.click());
  await page.waitForSelector('#cwpe-rename');
  await page.$eval('#cwpe-rename input', (el) => { el.value = ''; });
  await page.type('#cwpe-rename input', '测试重命名');
  await page.$eval('#cwpe-rename button:last-child', (el) => el.click());
  await page.waitForFunction(() => !document.querySelector('#cwpe-rename') && document.querySelector('#cwpe-hero .nm').textContent === '测试重命名');
  assert.deepEqual(await page.evaluate(() => window.renameCalls), [{ id: 'up-test-0006', title: '测试重命名' }]);
  await page.waitForFunction(() => document.querySelector('[data-wid="up-test-0006"]') && document.querySelector('[data-wid="up-test-0006"]').textContent.includes('测试重命名'));
  await page.click('.cwpe-adjust summary');
  await page.click('[data-fps="pause"]');
  assert.equal(await page.$eval('[data-fps="pause"]', (b) => b.getAttribute('aria-pressed')), 'true');
  await page.click('[data-key="cwpeParallax"]');
  assert.equal(await page.$eval('#cwpe-plate', (p) => p.getBoundingClientRect().left), 0);
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('.cwpe-panel', (el) => el.hidden), true);
  const frames = await page.evaluate(async () => {
    const a = document.querySelector('aside'),
      p = document.querySelector('#cwpe-plate');
    const result = [];
    for (const width of [220, 102, 23, 5, 0, 4, 70, 160, 80, 280]) {
      await new Promise((resolve) =>
        requestAnimationFrame(() => {
          a.style.width = width + 'px';
          resolve();
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      result.push([width, p.style.clipPath]);
    }
    return result;
  });
  assert.deepEqual(panes, ['glass']);
  assert.equal(filtered, 121);
  for (const [w, path] of frames) assert.ok(w ? path.includes(`0 0 0 ${w} `) : !path.includes('800'), path);
  await page.evaluate(() => {
    const a = document.querySelector('aside');
    a.style.transition = 'transform 180ms linear';
    a.style.transform = 'translateX(-140px)';
  });
  await page.waitForFunction(
    () => document.querySelector('#cwpe-plate').style.clipPath.includes('0 0 0 140 '),
    { timeout: 2000 },
  );
  await page.evaluate(() => {
    const a = document.querySelector('aside');
    const copy = a.cloneNode(true);
    copy.style.cssText = 'width:191px';
    a.replaceWith(copy);
  });
  await page.waitForFunction(
    () => document.querySelector('#cwpe-plate').style.clipPath.includes('0 0 0 191 '),
    { timeout: 500 },
  );
  // Collapsed Codex still has a transcript nav. Hover mounts a separate floating aside.
  await page.evaluate(() => {
    document.querySelector('aside').remove();
    document.querySelector('header').innerHTML = `<div class="Toolbar-test" style="display:flex;width:100%">
      <div style="flex:1"></div><div class="ms-auto" style="width:244px;display:flex;justify-content:end">
      <div class="capsule-test"><button style="width:32px;height:32px"></button></div></div></div>`;
    document.body.insertAdjacentHTML('beforeend', `
      <nav style="position:absolute;right:10px;width:36px"></nav>
      <aside id="peek" style="position:fixed;top:36px;left:0;background:white">
        <div class="sidebar-navigation"><nav class="sidebar-foreground"></nav></div>
      </aside>`);
    window.dispatchEvent(new Event('resize'));
  });
  await wait(200);
  const platePath = () => page.$eval('#cwpe-plate', (el) => el.style.clipPath);
  const entryLeft = () => page.$eval('.cwpe-entry', (b) => b.getBoundingClientRect().left);
  assert.ok(!(await platePath()).includes('800'), 'preview must not extend the wallpaper plate');
  assert.match(await page.$eval('#peek', (el) => getComputedStyle(el).backdropFilter), /blur/);
  assert.equal(await entryLeft(), 950 - 32 - 44);
  // Freeze the native floating wrapper mid-fade. A descendant blur cannot see past its opacity.
  const firstFrame = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="stripes" style="position:fixed;inset:0;background:repeating-linear-gradient(90deg,black 0 5px,white 5px 10px)"></div>
      <div id="motion" class="fixed bottom-0 left-0 pointer-events-none"
        style="position:fixed;top:36px;bottom:0;left:0;opacity:.75;transform:translateX(-4px)">
        <div class="contents" style="display:contents"></div>
      </div>`);
    const peek = document.querySelector('#peek');
    peek.style.position = 'static';
    document.querySelector('#motion .contents').append(peek);
    return [getComputedStyle(document.querySelector('#motion')).backdropFilter, getComputedStyle(peek).backdropFilter];
  });
  const stripe = await page.screenshot({ clip: { x: 100, y: 300, width: 40, height: 4 } });
  const contrast = await page.evaluate(async (bytes) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(40, 4).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const red = ctx.getImageData(0, 0, 40, 4).data.filter((_, i) => i % 4 === 0);
    return Math.max(...red) - Math.min(...red);
  }, Array.from(stripe));
  console.log('mid-fade stripe contrast', contrast, firstFrame);
  assert.ok(contrast < 100, 'stripes must already be blurred during fade');
  assert.match(firstFrame[0], /blur/);
  assert.equal(firstFrame[1], 'none');
  await page.evaluate(() => {
    document.querySelector('#motion').remove();
    document.querySelector('#stripes').remove();
    document.querySelector('header').replaceChildren();
    window.dispatchEvent(new Event('resize'));
  });
  await wait(100);
  assert.equal(await entryLeft(), 950 - 32 - 44);
  assert.ok(!(await platePath()).includes('800'));
  await page.setViewport({ width: 320, height: 640 });
  await click('.cwpe-entry');
  await wait(250);
  for (const name of ['wall', 'look', 'glass', 'radius']) {
    await page.click(`[data-tab="${name}"]`);
    assert.equal(await page.$eval(`[data-pane="${name}"]`, (el) => el.scrollWidth - el.clientWidth), 0, name);
    await page.screenshot({ path: `data/${mode}-compact-${name}.png` });
  }
  for (const [width, height] of [[800, 600], [981, 920]]) {
    await page.setViewport({ width, height });
    await page.click('[data-tab="wall"]');
    await page.$eval('[data-wid="2"] .cwpe-pick', (el) => el.click());
    await openCrop(`${width}x${height}`);
    await page.screenshot({ path: `data/${mode}-crop-${width}.png` });
    await closeCrop();
  }
  assert.deepEqual(errors, []);
  console.log(
    mode,
    frames.length,
    'sidebar samples; tabs, filters, removal, playback, keyboard and compact layout passed',
  );
} finally {
  await browser.close();
}
