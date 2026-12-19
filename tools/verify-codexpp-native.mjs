import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const movie = execFileSync(process.env.CWPE_TEST_FFMPEG || 'ffmpeg', [
  '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=60',
  '-t', '1', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8',
  '-threads', '4', '-f', 'webm', 'pipe:1',
], { windowsHide: true, maxBuffer: 24 << 20 }).toString('base64');
const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  pipe: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => request.respond({ contentType: 'text/html', body: '<!doctype html><main id="root"></main>' }));
  await page.goto('http://fixture.test');
  const load = async () => {
    await page.evaluate(() => {
      const undo = [];
      window.stop = () => undo.reverse().forEach(fn => fn());
      window.codexPlus = { extension: apply => apply({
        storage: { get: (_, fallback) => fallback, set() {} },
        effect: fn => undo.push(fn()),
        onScan: fn => { window.scan = fn; },
        listen: (target, type, fn, options) => {
          target.addEventListener(type, fn, options);
          undo.push(() => target.removeEventListener(type, fn, options));
        },
        registerPage: page => page.render({ container: document.querySelector('#root') }),
        toast: text => { throw Error(text); },
      }) };
    });
    await page.addScriptTag({ path: 'codexpp-native/renderer.js' });
  };
  await load();
  await page.evaluate(base64 => {
    const pick = document.querySelector('input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], 'fixture.webm', { type: 'video/webm' }));
    pick.files = transfer.files;
    pick.dispatchEvent(new Event('change'));
  }, movie);
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
  const result = await page.evaluate(async () => {
    const video = document.querySelector('video');
    const width = video.videoWidth;
    const playback = video.getVideoPlaybackQuality();
    const move = x => document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 100 }));
    move(40);
    const positions = new Set();
    for (let i = 1; i <= 45; ++i) {
      for (let j = 1; j <= 8; ++j) move(40 + i * 8 + j);
      await new Promise(requestAnimationFrame);
      positions.add(video.getBoundingClientRect().left);
    }
    const quality = video.getVideoPlaybackQuality();
    const old = document.createElement('div');
    old.id = 'cwpe-layer';
    document.body.append(old);
    window.scan();
    const released = video.paused && !video.hasAttribute('src') && !video.isConnected;
    old.remove();
    const entry = document.createElement('button');
    entry.className = 'cwpe-entry';
    document.body.append(entry);
    window.__CWPE_NATIVE__ = true;
    window.scan();
    return { distinct: positions.size, width, released,
      frames: quality.totalVideoFrames - playback.totalVideoFrames,
      dropped: quality.droppedVideoFrames - playback.droppedVideoFrames };
  });
  assert.ok(result.distinct >= 40 && result.width === 3840 && result.frames > 0 && result.released, JSON.stringify(result));
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
  await page.evaluate(() => { window.stop(); document.querySelector('#root').replaceChildren(); });
  assert.equal(await page.$('.cwpe-native-wall'), null);
  await load();
  await page.waitForFunction(() => document.querySelector('video')?.currentTime > 0);
  await page.click('.cwpe-native-panel button');
  await page.waitForFunction(() => !document.querySelector('video'));
  assert.deepEqual(errors, []);
  console.log('Native 4K60 playback, Legacy exclusion, teardown and persistence:', result);
} finally {
  await browser.close();
}
