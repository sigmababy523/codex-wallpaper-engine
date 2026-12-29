#!/usr/bin/env node
// Generate GIF previews for local wallpaper projects that do not ship preview.gif.
// Video: first ~1.6s, 10fps, 256px wide. Scene: live-rendered 12 frames at 10fps.
// Usage: node tools/generate-local-previews.mjs [--only=id1,id2] [--types=scene,video]
//        [--limit=N] [--force] [--frames=12] [--wait=2500]

import puppeteer from '../data/_min/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = 'E:/AI/DSH/codexwp';
const LIB = 'E:/SteamLibrary/steamapps/workshop/content/431960';
const FFMPEG = ROOT + '/data/ffmpeg/ffmpeg.exe';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:9327';
const TMP = ROOT + '/data/_tmp/preview-gifs';
const argv = process.argv.slice(2);
const arg = (name, fallback = '') => {
  const v = argv.find((x) => x === '--' + name || x.startsWith('--' + name + '='));
  if (!v) return fallback;
  return v.includes('=') ? v.slice(v.indexOf('=') + 1) : 'true';
};
const only = new Set(arg('only').split(',').map((x) => x.trim()).filter(Boolean));
const types = new Set(arg('types', 'scene,video,web').split(',').map((x) => x.trim().toLowerCase()));
const limit = Number(arg('limit', '0')) || Infinity;
const force = argv.includes('--force');
const frameCount = Number(arg('frames', '12')) || 12;
const waitMs = Number(arg('wait', '2500')) || 2500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const palette = 'split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3';
const now = () => new Date().toISOString().slice(11, 19);

async function runFfmpeg(args) {
  await execFileAsync(FFMPEG, args, { windowsHide: true, timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
}

async function encodeVideo(file, out) {
  const base = ['-y', '-hide_banner', '-loglevel', 'error', '-an'];
  for (const seek of [0.8, 0]) {
    const tmp = out + '.tmp.gif';
    try {
      await runFfmpeg([
        ...base, '-ss', String(seek), '-t', '1.6', '-i', file,
        '-filter_complex', '[0:v]fps=10,scale=256:-2:flags=lanczos,' + palette,
        '-loop', '0', tmp,
      ]);
      if (existsSync(tmp) && statSync(tmp).size > 5000) {
        renameSync(tmp, out);
        return statSync(out).size;
      }
    } catch (err) {
      if (seek === 0) throw err;
    }
    rmSync(tmp, { force: true });
  }
  throw new Error('ffmpeg produced no usable gif');
}

async function encodeFrames(pattern, out) {
  const tmp = out + '.tmp.gif';
  try {
    await runFfmpeg([
      '-y', '-hide_banner', '-loglevel', 'error', '-framerate', '10', '-i', pattern,
      '-filter_complex', palette, '-loop', '0', '-an', tmp,
    ]);
    if (!existsSync(tmp) || statSync(tmp).size <= 5000) throw new Error('ffmpeg produced no usable gif');
    renameSync(tmp, out);
    return statSync(out).size;
  } finally {
    rmSync(tmp, { force: true });
  }
}

function launchBrowser() {
  return puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--no-first-run', '--window-size=256,144', '--enable-gpu', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--hide-scrollbars', '--disable-features=Translate,msEdgeTranslate'],
  });
}

async function captureFrames(page, frameDir) {
  const t0 = Date.now();
  for (let i = 0; i < frameCount; i++) {
    const want = t0 + i * 100;
    const delay = want - Date.now();
    if (delay > 0) await sleep(delay);
    await page.screenshot({ path: join(frameDir, 'f-' + String(i).padStart(2, '0') + '.jpg'), type: 'jpeg', quality: 86 });
  }
}

async function sceneUrl(w, mediaBase) {
  const q = new URLSearchParams({
    type: 'scene', fit: 'cover', sceneFps: '15', muted: 'true',
    autoq: '0', src: w.sceneLiveSrc, mediaBase,
  });
  return BASE + '/wallpaper-engine/scene-live/index.html?' + q.toString();
}

function candidateDirs(w) {
  const dir = join(LIB, String(w.id));
  if (!existsSync(join(dir, 'project.json'))) return null;
  let project = {};
  try { project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')); } catch { return null; }
  return { dir, project };
}

function videoFile(w, dir, project) {
  const raw = String(project.file || '').trim();
  if (raw && existsSync(join(dir, raw))) return join(dir, raw);
  const files = readdirSync(dir).filter((f) => /\.(mp4|webm|mov|m4v)$/i.test(f));
  return files.length ? join(dir, files[0]) : '';
}

async function main() {
  const inv = await (await fetch(BASE + '/wallpaper-engine/inventory', { signal: AbortSignal.timeout(30000) })).json();
  const mediaBase = String(inv.sceneMediaBase || BASE).replace(/\/+$/, '') + '/wallpaper-engine/scene-files';
  let items = (inv.wallpapers || []).filter((w) => {
    const type = String(w.type || '').toLowerCase();
    if (!types.has(type) || !/^\d+$/.test(String(w.id))) return false;
    if (only.size && !only.has(String(w.id))) return false;
    const cand = candidateDirs(w);
    if (!cand) return false;
    const out = join(cand.dir, 'preview.gif');
    return force || !existsSync(out);
  }).slice(0, limit);
  console.log(now(), 'candidates', items.length, 'types', [...types].join(','), only.size ? 'only=' + [...only].join(',') : '');
  mkdirSync(TMP, { recursive: true });
  let browser = null;
  let ok = 0, fail = 0, skip = 0;
  try {
    for (const w of items) {
      const cand = candidateDirs(w);
      const out = join(cand.dir, 'preview.gif');
      const type = String(w.type || '').toLowerCase();
      const title = String(w.title || '').slice(0, 50);
      const started = Date.now();
      try {
        if (type === 'video') {
          const file = videoFile(w, cand.dir, cand.project);
          if (!file) { console.log(now(), 'skip video', w.id, 'no video file'); skip++; continue; }
          const size = await encodeVideo(file, out);
          ok++;
          console.log(now(), 'video', w.id, title, '->', out, Math.round(size / 1024) + 'KB', (Date.now() - started) + 'ms');
        } else if (type === 'scene') {
          if (!w.sceneLive || !w.sceneLiveSrc) { console.log(now(), 'skip scene', w.id, 'not live'); skip++; continue; }
          if (!browser) browser = await launchBrowser();
          const page = await browser.newPage();
          const frameDir = join(TMP, String(w.id));
          rmSync(frameDir, { recursive: true, force: true });
          mkdirSync(frameDir, { recursive: true });
          try {
            await page.setViewport({ width: 256, height: 144, deviceScaleFactor: 1 });
            await page.goto(await sceneUrl(w, mediaBase), { waitUntil: 'domcontentloaded', timeout: 30000 });
            await page.waitForSelector('canvas', { timeout: 15000 });
            await sleep(waitMs);
            await captureFrames(page, frameDir);
            const size = await encodeFrames(join(frameDir, 'f-%02d.jpg'), out);
            ok++;
            console.log(now(), 'scene', w.id, title, '->', out, Math.round(size / 1024) + 'KB', (Date.now() - started) + 'ms');
          } finally {
            await page.close().catch(() => {});
            rmSync(frameDir, { recursive: true, force: true });
          }
        } else if (type === 'web') {
          if (!w.webLive || !w.webLiveSrc) { console.log(now(), 'skip web', w.id, 'not live'); skip++; continue; }
          if (!browser) browser = await launchBrowser();
          const page = await browser.newPage();
          const frameDir = join(TMP, String(w.id));
          rmSync(frameDir, { recursive: true, force: true });
          mkdirSync(frameDir, { recursive: true });
          try {
            await page.setViewport({ width: 256, height: 144, deviceScaleFactor: 1 });
            const src = String(w.webLiveSrc).startsWith('http') ? w.webLiveSrc : BASE + w.webLiveSrc;
            await page.goto(src, { waitUntil: 'domcontentloaded', timeout: 30000 });
            await sleep(1500);
            await captureFrames(page, frameDir);
            const size = await encodeFrames(join(frameDir, 'f-%02d.jpg'), out);
            ok++;
            console.log(now(), 'web', w.id, title, '->', out, Math.round(size / 1024) + 'KB', (Date.now() - started) + 'ms');
          } finally {
            await page.close().catch(() => {});
            rmSync(frameDir, { recursive: true, force: true });
          }
        } else {
          skip++;
        }
      } catch (err) {
        fail++;
        console.log(now(), 'FAIL', type, w.id, title, String(err && err.message || err).slice(0, 240));
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  console.log(now(), 'done ok=' + ok + ' fail=' + fail + ' skip=' + skip);
  if (fail) process.exitCode = 2;
}

main().catch((err) => { console.error(err); process.exit(1); });
