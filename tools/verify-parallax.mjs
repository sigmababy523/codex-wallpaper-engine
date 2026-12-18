import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const puppeteer = createRequire(new URL('../data/_min/package.json', import.meta.url))('puppeteer-core');
const browser = await puppeteer.launch({
  executablePath: process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  pipe: true,
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1352, height: 898 });
  await page.setRequestInterception(true);
  page.on('request', r => r.respond({
    contentType: 'text/html',
    body: '<!doctype html><div id="root"><header data-app-shell-titlebar="true"></header><main></main></div>',
  }));
  await page.goto('http://fixture.test');
  await page.evaluate(() => {
    localStorage.setItem('cwpe-config-v1', JSON.stringify({
      cwpeTutorialDone: true, cwpeWallpaperFps: 'max', cwpeParallaxDepth: 24, cwpeParallaxSmooth: 90,
    }));
    window.fetch = async () => Response.json({ wallpapers: [
      { id: 'one', type: 'image', media: '/still.png' },
      { id: 'movie', type: 'video', media: '/motion.webm' },
    ] });
  });
  const movie = process.env.CWPE_TEST_FFMPEG && execFileSync(process.env.CWPE_TEST_FFMPEG, [
    '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${process.env.CWPE_TEST_SIZE || '960x540'}:rate=60`,
    '-t', '1', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '4', '-f', 'webm', 'pipe:1',
  ], { windowsHide: true, maxBuffer: 24 << 20 });
  page.removeAllListeners('request');
  page.on('request', req => req.respond(req.url().endsWith('.webm') ? { contentType: 'video/webm', body: movie } : {
    contentType: 'image/png', body: readFileSync('shots/screenshot.png'),
  }));
  await page.addScriptTag({ path: process.argv[2] === 'bundle' ? 'server/wallpaper-page.js' : 'src/wallpaper-page.src.js' });
  await page.waitForFunction(() => document.querySelector('#cwpe-layer canvas')?.width === 1400);
  if (movie) {
    const track = () => page.evaluate(async () => {
      const layer = document.querySelector('#cwpe-layer');
      const media = layer.querySelector('video,canvas');
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      const move = clientX => document.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY: 300 }));
      const before = media.getVideoPlaybackQuality?.();
      const positions = [], times = [];
      document.dispatchEvent(new PointerEvent('pointerleave'));
      move(200);
      for (let i = 1; i <= 90; i++) {
        move(200 + i * 8);
        times.push(await frame());
        positions.push(media.getBoundingClientRect().left);
      }
      const after = media.getVideoPlaybackQuality?.();
      move(200);
      await new Promise(r => setTimeout(r, 450));
      return {
        media: media.tagName, width: media.videoWidth || media.width, distinct: new Set(positions).size,
        distance: positions[0] - positions.at(-1), elapsed: Math.round(times.at(-1) - times[0]),
        frames: after && after.totalVideoFrames - before.totalVideoFrames,
        dropped: after && after.droppedVideoFrames - before.droppedVideoFrames,
        offset: media.getBoundingClientRect().left,
      };
    });
    const select = async id => page.evaluate(id => {
      document.querySelector('.cwpe-entry').click();
      document.querySelector(`[data-wid="${id}"] .cwpe-pick`).click();
      document.querySelector('.cwpe-entry').click();
    }, id);
    const image = await track();
    await select('movie');
    await page.waitForFunction(() => document.querySelector('#cwpe-layer video')?.currentTime > 0, { timeout: 8000 });
    const video = await track();
    console.log('Same pointer path:', image, video);
    assert.ok(video.frames > 0 && video.distinct >= 85 && Math.abs(video.offset + 24) < 0.1);
    assert.ok(Math.abs(video.distance - image.distance) < 1);
    const bounds = await page.evaluate(async () => {
      const v = document.querySelector('#cwpe-layer video');
      const layer = document.querySelector('#cwpe-layer');
      const offset = () => new DOMMatrixReadOnly(getComputedStyle(v).transform).m41;
      const cfg = JSON.parse(localStorage.getItem('cwpe-config-v1'));
      cfg.cwpeCrops = { movie: { x: 0.6, y: 0.5, w: 0.25, h: 0.35 } };
      localStorage.setItem('cwpe-config-v1', JSON.stringify(cfg));
      window.dispatchEvent(new Event('resize'));
      await new Promise(resolve => requestAnimationFrame(resolve));
      const covers = (d = 0) => {
        const r = v.getBoundingClientRect();
        return r.left <= -d && r.top <= -d && r.right >= innerWidth + d && r.bottom >= innerHeight + d;
      };
      const headroom = covers(24);
      const before = offset();
      document.querySelector('[data-act="play"]').click();
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 900, clientY: 300 }));
      await new Promise(resolve => setTimeout(resolve, 400));
      const pausedMotion = v.paused && offset() < before - 5 && covers();
      document.querySelector('[data-key="cwpeParallax"]').click();
      const off = offset() === 0 && covers();
      document.querySelector('[data-key="cwpeParallax"]').click();
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 300 }));
      await new Promise(resolve => setTimeout(resolve, 400));
      return { direct: v.parentElement === layer, headroom, pausedMotion, off, stationary: offset() === 0 };
    });
    assert.deepEqual(bounds, { direct: true, headroom: true, pausedMotion: true, off: true, stationary: true });
    await select('one');
    await page.waitForFunction(() => document.querySelector('#cwpe-layer canvas')?.width === 1400);
  }
  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('#cwpe-layer canvas');
    const plate = document.querySelector('#cwpe-plate');
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const move = clientX => document.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY: 300 }));
    const pos = () => new DOMMatrixReadOnly(getComputedStyle(canvas).transform).m41;
    move(200);
    await frame();
    const slow = [], targets = [];
    for (let i = 1; i <= 90; ++i) {
      move(200 + i);
      await frame();
      slow.push(pos());
      targets.push(window.__CWPE_PAR__.tx);
    }
    move(1100);
    await new Promise(resolve => setTimeout(resolve, 180));
    const forward = pos();
    const host = canvas.parentElement;
    let burstWrites = 0;
    const monitor = new MutationObserver(records => { burstWrites += records.length; });
    monitor.observe(host, { attributes: true, attributeFilter: ['style'] });
    for (let i = 1; i <= 32; i++) move(1100 + i);
    const burstDeferred = monitor.takeRecords().length === 0;
    await frame();
    burstWrites += monitor.takeRecords().length;
    monitor.disconnect();
    const burstApplied = Math.abs(parseFloat(host.style.getPropertyValue('--cwpe-px')) + 932 * 24 / 1352) < 0.001;
    move(200);
    await new Promise(resolve => setTimeout(resolve, 850));
    const back = pos();
    move(900);
    await frame();
    await frame();
    const beforeCap = pos();
    document.querySelector('[data-fps="30"]').click();
    const capJump = Math.abs(pos() - beforeCap);
    document.querySelector('[data-fps="max"]').click();
    await frame();
    const depth = document.querySelector('[data-key="cwpeParallaxDepth"]');
    depth.value = '3';
    depth.dispatchEvent(new Event('input'));
    await frame();
    const reduced = pos();
    move(1200);
    await frame();
    document.querySelector('[data-key="cwpeParallax"]').click();
    await frame();
    return {
      distinct: new Set(slow).size, targets: new Set(targets).size,
      monotone: slow.every((x, i) => !i || x <= slow[i - 1]),
      forward, back, burstDeferred, burstWrites, burstApplied, capJump, reduced, disabled: pos(), plateLeft: plate.getBoundingClientRect().left,
    };
  });
  console.log('90 single-pixel pointer moves, sampled canvas translation:', result);
  assert.deepEqual(errors, []);
  assert.equal(result.targets, 90);
  assert.ok(result.distinct >= 85 && result.monotone);
  assert.ok(result.forward < -7 && result.forward >= -24 && Math.abs(result.back) < 0.05);
  assert.ok(result.burstDeferred && result.burstApplied && result.burstWrites >= 1 && result.burstWrites <= 2);
  assert.ok(result.capJump < 0.01 && Math.abs(result.reduced) <= 3);
  assert.equal(result.disabled, 0);
  assert.equal(result.plateLeft, 0);
} finally {
  await browser.close();
}
