// English UI preview on the standard fixture page.
// node tools/preview-local-i18n.mjs [en|zh] [outDir]
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const lang = process.argv[2] === 'zh' ? 'zh' : 'en';
const outDir = process.argv[3] || 'data/i18n-preview';
mkdirSync(outDir, { recursive: true });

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
    const image = new URL(req.url()).pathname.match(/^\/img2([0-5])\.jpg$/);
    if (image) {
      const file = `C:/Windows/Web/Wallpaper/Theme${Number(image[1]) < 4 ? 'A' : 'B'}/img2${image[1]}.jpg`;
      return req.respond(existsSync(file)
        ? { contentType: 'image/jpeg', body: readFileSync(file) }
        : { status: 404 });
    }
    return req.respond({
      contentType: 'text/html',
      body: `<!doctype html><style>*{box-sizing:border-box}body{background:#202122;margin:0;color:white}header{height:40px}aside{width:280px;height:760px;overflow:hidden}nav{width:280px}button{font:inherit;color:inherit}#cwpe-layer{background:#364456!important}</style><div id="root"><header data-app-shell-titlebar="true"></header><aside class="app-shell-left-panel"><nav></nav></aside></div>`,
    });
  });
  await page.goto('http://fixture.test');
  await page.evaluate((lang) => {
    window.__CWPE_LANG__ = lang;
    const titles = ['Mountain Lake', 'Neon City', 'Forest Path', 'Ocean Waves', 'Desert Dusk', 'Pixel Sky'];
    const wallpapers = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      title: titles[i % titles.length],
      preview: `/img2${i % 6}.jpg`,
      type: i % 2 ? 'video' : 'image',
    }));
    window.updateResult = {
      current: '2.3.5', latest: '2.4.0', available: true,
      download: 'https://example.invalid/cwpe-2.4.0-setup.exe',
      notes: 'Added a language picker to the installer. English UI across the app. Bilingual release notes.',
    };
    window.updateState = {
      state: 'idle', current: '2.4.0',
      releaseNotes: 'Added a language picker to the installer.\nEnglish UI across the app.\nBilingual release notes.',
    };
    window.updatePrepare = { ok: true, state: 'downloading', version: '2.4.0', percent: 0 };
    window.updateInstall = { ok: true, state: 'installing', version: '2.4.0', percent: 100, current: '2.3.5' };
    window.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith('/cwpe/update')) return Response.json(window.updateResult);
      if (u.endsWith('/cwpe/update/status')) return Response.json(window.updateState);
      if (u.endsWith('/cwpe/update/prepare')) return Response.json(window.updatePrepare);
      if (u.endsWith('/cwpe/update/install')) return Response.json(window.updateInstall);
      if (u.endsWith('/cwpe/update/apply')) return Response.json({ ok: true, state: 'downloading', version: '2.4.0', percent: 0 });
      return Response.json({ wallpapers, tutorialDone: true });
    };
  }, lang);
  await page.addScriptTag({ path: 'server/wallpaper-page.js' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = (name) => page.screenshot({
    path: join(outDir, `${lang}-${name}.png`),
    clip: { x: 0, y: 40, width: 424, height: 760 },
  });
  await page.waitForSelector('#cwpe-relpop', { timeout: 5000 }).catch(() => null);
  if (await page.$('#cwpe-relpop')) {
    await page.screenshot({ path: join(outDir, `${lang}-release-notes.png`) });
    await page.$eval('.cwpe-rel-btn', (b) => b.click());
    await wait(200);
  }
  await page.evaluate(() => localStorage.setItem('cwpe-release-seen', '2.4.0'));
  await page.$eval('.cwpe-entry', (b) => b.click());
  await page.waitForSelector('#cwpe-panel');
  await wait(500);
  await shot('wallpaper');
  await page.click('[data-tab="look"]');
  await wait(250);
  await shot('appearance');
  await page.click('[data-tab="glass"]');
  await wait(250);
  await shot('glass');
  await page.click('[data-tab="radius"]');
  await wait(250);
  await shot('corners');
  await page.click('[data-tab="wall"]');
  await page.evaluate(() => {
    window.updateState = { state: 'ready', version: '2.4.0', percent: 100, current: '2.3.5', ready: true };
  });
  await page.$eval('.cwpe-check', (b) => b.click());
  await page.waitForSelector('.cwpe-entry--update', { visible: true, timeout: 5000 });
  await wait(300);
  await shot('update-ready');
  const audit = await page.evaluate(() => {
    const text = document.body.innerText + '\n' + [...document.querySelectorAll('[title],[aria-label],[placeholder]')]
      .map((el) => `${el.title}|${el.getAttribute('aria-label')}|${el.placeholder}`).join('\n');
    const cjk = [...text].filter((ch) => /[\u3000-\u9fff\uff00-\uffef]/.test(ch));
    return { cjk: cjk.length, sample: [...new Set(cjk)].slice(0, 30), errors: [] };
  });
  audit.errors = errors;
  console.log(JSON.stringify({ lang, outDir, ...audit }));
} finally {
  await browser.close();
}

