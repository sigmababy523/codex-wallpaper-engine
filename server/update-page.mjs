// 更新进度页：点「立即更新」后由服务端在默认浏览器打开，独立于 Codex 页面显示下载/安装/重启进度。
// 页面语言在服务端生成时确定：英文界面用全英文页面，中文界面用全中文页面。
import { getUiLanguage } from './i18n.mjs';

function pageText(lang) {
  if (lang === 'en') {
    return {
      title: 'Codex Wallpaper Engine · Update',
      heading: 'Codex Wallpaper Engine',
      subPre: 'Current version ',
      subMid: ' → Target version ',
      connecting: 'Connecting to the wallpaper service…',
      noteInitial: "The wallpaper service restarts briefly during the update. You don't need to close Codex.",
      retry: 'Retry update',
      start: 'Start update',
      startFailed: 'Could not start the update: ',
      unknownError: 'Unknown error',
      cannotConnect: 'Could not reach the wallpaper service. Please try again later.',
      failed: 'Update failed: ',
      failedNote: 'Check your network and try again. The downloaded part resumes automatically.',
      downloading: 'Downloading v',
      downloadingNote: "Once the download finishes, the update installs and the wallpaper service restarts automatically. You don't need to close Codex.",
      installing: 'Installing v',
      restarting: 'Restarting the wallpaper service…',
      installingNote: 'Almost done. Please keep this page open.',
      updated: 'Updated to v',
      doneNote: 'Update complete. You can close this page.',
      available: 'Version v',
      availableTail: ' is available',
      latest: 'You are on the latest version',
      latestNote: 'No update needed. You can close this page.',
      waiting: 'Waiting for the wallpaper service to restart…',
      waitingNote: 'The service restarts briefly during the update. Please wait.',
      unreachable: 'The wallpaper service is temporarily unreachable',
      unreachableNote: 'Make sure the wallpaper service is running, then refresh this page.',
    };
  }
  return {
    title: 'Codex 壁纸引擎 · 更新',
    heading: 'Codex 壁纸引擎',
    subPre: '当前版本 ',
    subMid: ' → 目标版本 ',
    connecting: '正在连接壁纸服务…',
    noteInitial: '更新期间壁纸服务会短暂重启，不需要关闭 Codex。',
    retry: '重试更新',
    start: '开始更新',
    startFailed: '无法开始更新：',
    unknownError: '未知错误',
    cannotConnect: '无法连接壁纸服务，请稍后再试',
    failed: '更新失败：',
    failedNote: '请检查网络后重试，已下载的部分会自动续传。',
    downloading: '正在下载 v',
    downloadingNote: '下载完成后会自动安装并重启壁纸服务，不需要关闭 Codex。',
    installing: '正在安装 v',
    restarting: '正在重启壁纸服务…',
    installingNote: '马上就好，请不要关闭此页面。',
    updated: '已更新到 v',
    doneNote: '更新完成，可以直接关闭此页面。',
    available: '有新版本 v',
    availableTail: ' 可用',
    latest: '当前已是最新版本',
    latestNote: '不需要更新，可以直接关闭此页面。',
    waiting: '正在等待壁纸服务重启…',
    waitingNote: '更新过程中服务会短暂重启，请稍候。',
    unreachable: '壁纸服务暂时连不上',
    unreachableNote: '请确认壁纸服务已启动，然后刷新本页面。',
  };
}

export function updatePageHtml(lang = getUiLanguage()) {
  const htmlLang = lang === 'en' ? 'en' : 'zh-CN';
  const t = pageText(lang === 'en' ? 'en' : 'zh');
  return `<!doctype html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #0d1117; color: #e6edf3; font: 15px/1.6 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; }
  .wrap { width: min(560px, calc(100vw - 40px)); padding: 32px; background: #161b22; border: 1px solid #30363d;
    border-radius: 14px; box-shadow: 0 12px 40px rgba(0,0,0,.45); }
  h1 { margin: 0 0 4px; font-size: 20px; font-weight: 600; }
  .sub { margin: 0 0 22px; color: #8b949e; font-size: 13px; }
  .sub b { color: #c9d1d9; font-weight: 600; }
  .msg { font-size: 16px; margin-bottom: 12px; min-height: 24px; }
  .bar { height: 8px; background: #21262d; border-radius: 4px; overflow: hidden; }
  .fill { height: 100%; width: 0; background: #2f81f7; border-radius: 4px; transition: width .25s ease; }
  .meta { margin-top: 8px; min-height: 20px; color: #8b949e; font-size: 12px; font-variant-numeric: tabular-nums; }
  .note { margin: 18px 0 0; color: #8b949e; font-size: 13px; }
  .notes { margin: 0 0 18px; padding: 12px 14px; background: #0d1117; border: 1px solid #30363d; border-radius: 10px;
    color: #c9d1d9; font-size: 13px; white-space: pre-line; }
  .notes[hidden] { display: none; }
  .err { color: #ff7b72; }
  .ok { color: #3fb950; }
  .actions { margin-top: 18px; }
  button { background: #238636; color: #fff; border: 1px solid #2ea043; border-radius: 8px; padding: 8px 18px;
    font: inherit; cursor: pointer; }
  button:hover { background: #2ea043; }
  button[hidden] { display: none; }
</style>
</head>
<body>
<div class="wrap">
  <h1>${t.heading}</h1>
  <p class="sub">${t.subPre}<b id="cur">…</b>${t.subMid}<b id="lat">…</b></p>
  <div class="notes" id="notes" hidden></div>
  <div class="msg" id="msg">${t.connecting}</div>
  <div class="bar"><div class="fill" id="fill"></div></div>
  <div class="meta" id="meta"></div>
  <p class="note" id="note">${t.noteInitial}</p>
  <div class="actions"><button id="retry" hidden>${t.retry}</button></div>
</div>
<script>
(function () {
  var T = ${JSON.stringify(t)};
  var cur = document.getElementById('cur');
  var lat = document.getElementById('lat');
  var msg = document.getElementById('msg');
  var fill = document.getElementById('fill');
  var meta = document.getElementById('meta');
  var note = document.getElementById('note');
  var notes = document.getElementById('notes');
  var retry = document.getElementById('retry');
  var target = '';
  var fails = 0;
  var busy = false;
  function setNotes(text) {
    if (!text) return;
    notes.textContent = text;
    notes.hidden = false;
  }
  function fmt(n) {
    if (!n) return '0 MB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function setMsg(text, cls) {
    msg.textContent = text;
    msg.className = 'msg' + (cls ? ' ' + cls : '');
  }
  function jget(url) {
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }
  function start() {
    if (busy) return;
    busy = true;
    retry.disabled = true;
    fetch('/cwpe/update/apply', { method: 'POST' }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (out) {
      busy = false;
      retry.disabled = false;
      if (!out || !out.ok) {
        setMsg(T.startFailed + ((out && (out.message || out.error)) || T.unknownError), 'err');
        retry.hidden = false;
        retry.textContent = T.retry;
        return;
      }
      retry.hidden = true;
      poll();
    }).catch(function () {
      busy = false;
      retry.disabled = false;
      setMsg(T.cannotConnect, 'err');
      retry.hidden = false;
    });
  }
  function render(st) {
    if (st.notes) setNotes(st.notes);
    if (st.current) cur.textContent = st.current;
    if (st.version) { target = st.version; lat.textContent = target; }
    if (st.state === 'error') {
      fill.style.width = '0';
      meta.textContent = '';
      setMsg(T.failed + (st.message || T.unknownError), 'err');
      note.textContent = T.failedNote;
      retry.hidden = false;
      retry.textContent = T.retry;
      return;
    }
    if (st.state === 'downloading') {
      var pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
      fill.style.width = pct + '%';
      setMsg(T.downloading + (st.version || target) + ' … ' + pct + '%');
      meta.textContent = st.total ? fmt(st.received) + ' / ' + fmt(st.total) : '';
      note.textContent = T.downloadingNote;
      retry.hidden = true;
      return;
    }
    if (st.state === 'installing' || st.state === 'restarting') {
      fill.style.width = '100%';
      setMsg(st.state === 'installing' ? T.installing + (st.version || target) + '…' : T.restarting);
      meta.textContent = '';
      note.textContent = T.installingNote;
      retry.hidden = true;
      return;
    }
    if (target && st.current === target) {
      fill.style.width = '100%';
      setMsg(T.updated + target, 'ok');
      meta.textContent = '';
      note.textContent = T.doneNote;
      retry.hidden = true;
      return;
    }
    if (st.current && target && st.current !== target) {
      fill.style.width = '0';
      setMsg(T.available + target + T.availableTail);
      meta.textContent = '';
      note.textContent = '';
      retry.hidden = false;
      retry.textContent = T.start;
      return;
    }
    setMsg(T.latest);
    fill.style.width = '100%';
    note.textContent = T.latestNote;
    retry.hidden = true;
  }
  var timer = null;
  function poll() {
    clearTimeout(timer);
    jget('/cwpe/update/status').then(function (st) {
      fails = 0;
      render(st);
      if (st.state === 'error' || (target && st.current === target)) return;
      timer = setTimeout(poll, 700);
    }).catch(function () {
      fails++;
      var wasRunning = document.getElementById('fill').style.width;
      setMsg(T.waiting);
      note.textContent = T.waitingNote;
      if (fails > 300) {
        setMsg(T.unreachable, 'err');
        note.textContent = T.unreachableNote;
        return;
      }
      timer = setTimeout(poll, 1500);
    });
  }
  retry.addEventListener('click', start);
  jget('/cwpe/update').then(function (info) {
    if (info && info.current) cur.textContent = info.current;
    if (info && info.latest) { target = info.latest; lat.textContent = target; }
    if (info && info.notes) setNotes(info.notes);
  }).catch(function () {}).then(poll);
})();
</script>
</body>
</html>`;
}
