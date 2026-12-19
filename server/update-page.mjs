// 更新进度页：点「立即更新」后由服务端在默认浏览器打开，独立于 Codex 页面显示下载/安装/重启进度。
export function updatePageHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Codex 壁纸引擎 · 更新</title>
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
  <h1>Codex 壁纸引擎</h1>
  <p class="sub">当前版本 <b id="cur">…</b> → 目标版本 <b id="lat">…</b></p>
  <div class="notes" id="notes" hidden></div>
  <div class="msg" id="msg">正在连接壁纸服务…</div>
  <div class="bar"><div class="fill" id="fill"></div></div>
  <div class="meta" id="meta"></div>
  <p class="note" id="note">更新期间壁纸服务会短暂重启，不需要关闭 Codex。</p>
  <div class="actions"><button id="retry" hidden>重试更新</button></div>
</div>
<script>
(function () {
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
        setMsg('无法开始更新：' + ((out && (out.message || out.error)) || '未知错误'), 'err');
        retry.hidden = false;
        retry.textContent = '重试更新';
        return;
      }
      retry.hidden = true;
      poll();
    }).catch(function () {
      busy = false;
      retry.disabled = false;
      setMsg('无法连接壁纸服务，请稍后再试', 'err');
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
      setMsg('更新失败：' + (st.message || '未知错误'), 'err');
      note.textContent = '请检查网络后重试，已下载的部分会自动续传。';
      retry.hidden = false;
      retry.textContent = '重试更新';
      return;
    }
    if (st.state === 'downloading') {
      var pct = Math.max(0, Math.min(100, Number(st.percent) || 0));
      fill.style.width = pct + '%';
      setMsg('正在下载 v' + (st.version || target) + ' … ' + pct + '%');
      meta.textContent = st.total ? fmt(st.received) + ' / ' + fmt(st.total) : '';
      note.textContent = '下载完成后会自动安装并重启壁纸服务，不需要关闭 Codex。';
      retry.hidden = true;
      return;
    }
    if (st.state === 'installing' || st.state === 'restarting') {
      fill.style.width = '100%';
      setMsg(st.state === 'installing' ? '正在安装 v' + (st.version || target) + '…' : '正在重启壁纸服务…');
      meta.textContent = '';
      note.textContent = '马上就好，请不要关闭此页面。';
      retry.hidden = true;
      return;
    }
    if (target && st.current === target) {
      fill.style.width = '100%';
      setMsg('已更新到 v' + target, 'ok');
      meta.textContent = '';
      note.textContent = '更新完成，可以直接关闭此页面。';
      retry.hidden = true;
      return;
    }
    if (st.current && target && st.current !== target) {
      fill.style.width = '0';
      setMsg('有新版本 v' + target + ' 可用');
      meta.textContent = '';
      note.textContent = '';
      retry.hidden = false;
      retry.textContent = '开始更新';
      return;
    }
    setMsg('当前已是最新版本');
    fill.style.width = '100%';
    note.textContent = '不需要更新，可以直接关闭此页面。';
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
      setMsg('正在等待壁纸服务重启…');
      note.textContent = '更新过程中服务会短暂重启，请稍候。';
      if (fails > 300) {
        setMsg('壁纸服务暂时连不上', 'err');
        note.textContent = '请确认壁纸服务已启动，然后刷新本页面。';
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
