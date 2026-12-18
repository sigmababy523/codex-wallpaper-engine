// Exercise the real client in a disposable browser, without touching the live library.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
  page.on('pageerror', err => errors.push(err.message));
  await page.setRequestInterception(true);
  let video;
  page.on('request', req => {
    const path = new URL(req.url()).pathname;
    if (path.endsWith('.webm')) return req.respond({ contentType: 'video/webm', body: video });
    if (path.endsWith('.png')) return req.respond({ contentType: 'image/png', body: pixel });
    return req.respond({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' });
  });
  await page.goto('http://127.0.0.1:9327/');
  const { movie, pixelData } = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 160; c.height = 90;
    const ctx = c.getContext('2d');
    const stream = c.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
    const chunks = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    const result = new Promise(resolve => { recorder.onstop = () => resolve(new Blob(chunks)); });
    recorder.start();
    for (let i = 0; i < 12; ++i) {
      ctx.fillStyle = i % 2 ? '#123' : '#abc';
      ctx.fillRect(0, 0, c.width, c.height);
      stream.getVideoTracks()[0].requestFrame();
      await new Promise(r => setTimeout(r, 40));
    }
    recorder.stop();
    const clip = await result;
    stream.getTracks().forEach(track => track.stop());
    localStorage.setItem('cwpe-config-v1', JSON.stringify({ cwpeTutorialDone: true, cwpeWallpaperFps: '30' }));
    const wallpapers = [
      { id: 'video', type: 'video', media: '/video.webm' },
      { id: 'image', type: 'image', media: '/image.png' },
      { id: 'live', type: 'scene', sceneLiveSrc: '/scene' },
      { id: 'slides', type: 'image', slides: '/slides' },
    ];
    window.pending = [];
    window.released = new Set();
    window.fetch = async (url, opts) => {
      const { pathname: path, searchParams } = new URL(url);
      if (path === '/cwpe/transcode' && opts?.method === 'POST' && searchParams.has('release')) {
        released.add(searchParams.get('lease'));
        return new Response(null, { status: 204 });
      }
      if (path === '/slides' || path === '/cwpe/transcode') {
        // Simulate a response already in transit, even after abort.
        return new Promise(resolve => pending.push({
          signal: opts?.signal,
          finish: () => resolve(Response.json(path === '/slides'
            ? { images: [{ url: '/one.png' }, { url: '/two.png' }] }
            : { ready: true, url: '/transcoded.webm' })),
        }));
      }
      return Response.json({ wallpapers });
    };
    return { movie: Array.from(new Uint8Array(await clip.arrayBuffer())), pixelData: c.toDataURL() };
  });
  video = Buffer.from(movie);
  // Some headless sessions emit only a WebM header. Keep testing actual playback.
  if (video.length <= 110 && process.env.CWPE_TEST_FFMPEG) {
    video = execFileSync(process.env.CWPE_TEST_FFMPEG, [
      '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=30',
      '-t', '1', '-c:v', 'libvpx', '-f', 'webm', 'pipe:1',
    ], { windowsHide: true });
  }
  assert.ok(video.length > 110, `empty WebM fixture (${video.length} bytes); set CWPE_TEST_FFMPEG`);
  const pixel = Buffer.from(pixelData.split(',')[1], 'base64');
  await page.addScriptTag({ path: mode === 'bundle' ? 'server/wallpaper-page.js' : 'src/wallpaper-page.src.js' });
  await page.waitForFunction(() => document.querySelector('#cwpe-layer video')?.currentTime > 0, { timeout: 6000 });
  const stats = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const layer = document.querySelector('#cwpe-layer');
    const pick = id => document.querySelector(`[data-wid="${id}"] .cwpe-pick`).click();
    document.querySelector('.cwpe-entry').click();
    const old = layer.querySelector('video');
    document.querySelector('[data-act="crop"]').click();
    const previews = [...document.querySelectorAll('#cwpe-crop video')];
    document.querySelector('[data-crop="cancel"]').click();
    pick('image');
    const still = layer.querySelector('canvas');
    await wait(120);
    const pausedAfterRemoval = old.paused;
    pick('live');
    const frame = layer.querySelector('iframe');
    await wait(80);
    const videos = [old];
    for (let i = 0; i < 10; ++i) {
      pick('slides');
      pick('video');
      videos.push(layer.querySelector('video'));
      pick('image');
    }
    for (const item of pending.reverse()) item.finish();
    await wait(350);
    return {
      pausedAfterRemoval, staleRequests: pending.length,
      released: released.size,
      aborted: pending.filter(p => p.signal?.aborted).length,
      staleSlides: layer.querySelectorAll('.cwpe-slide').length,
      oldVideosPlaying: videos.filter(v => !v.paused).length,
      retainedVideoSources: videos.filter(v => v.hasAttribute('src')).length,
      previews: previews.length, retainedPreviews: previews.filter(v => v.hasAttribute('src')).length,
      frameDetached: !frame.isConnected && !frame.contentWindow,
      oldBitmapPixels: still.width * still.height,
      activeMedia: layer.querySelectorAll('canvas, iframe, video').length,
    };
  });
  console.log(mode, stats);
  assert.deepEqual(errors, []);
  assert.equal(stats.staleRequests, 21);
  assert.equal(stats.released, 11);
  assert.equal(stats.aborted, stats.staleRequests);
  assert.equal(stats.staleSlides, 0);
  assert.equal(stats.oldVideosPlaying, 0);
  assert.equal(stats.retainedVideoSources, 0);
  assert.equal(stats.previews, 2);
  assert.equal(stats.retainedPreviews, 0);
  assert.ok(stats.frameDetached && stats.pausedAfterRemoval);
  assert.equal(stats.oldBitmapPixels, 0);
  assert.equal(stats.activeMedia, 1);

  const pick = id => page.$eval(`[data-wid="${id}"] .cwpe-pick`, el => el.click());
  const playing = () => page.waitForFunction(() => document.querySelector('#cwpe-layer video')?.currentTime > 0, { timeout: 6000 });
  await pick('slides');
  await page.evaluate(() => pending.at(-1).finish());
  await page.waitForFunction(() => document.querySelectorAll('#cwpe-layer .cwpe-slide').length === 2);
  await pick('video');
  await playing();
  await page.evaluate(() => {
    document.querySelector('[data-act="play"]').click();
    pending.at(-1).finish();
  });
  await page.waitForFunction(() => {
    const v = document.querySelector('#cwpe-layer video');
    return v?.currentSrc.endsWith('/transcoded.webm') && v.readyState >= 2;
  }, { timeout: 6000 });
  assert.equal(await page.$eval('#cwpe-layer video', v => v.paused), true);
  await page.$eval('[data-fps="max"]', el => el.click());
  await playing();
  const normal = await page.evaluate(() => {
    const original = document.querySelector('#cwpe-layer video');
    document.querySelector('[data-wid="image"] .cwpe-pick').click();
    document.querySelector('[data-wid="video"] .cwpe-pick').click();
    const active = document.querySelector('#cwpe-layer video');
    window.__CWPE_RESTORE_NATIVE__();
    return [original, active].every(v => v.paused && !v.isConnected && !v.hasAttribute('src'));
  });
  assert.ok(normal, 'original videos were not released on switch and native mode');
  assert.deepEqual(errors, []);
  console.log('Active slides, paused transcode, original playback and native mode passed');
} finally {
  await browser.close();
}
