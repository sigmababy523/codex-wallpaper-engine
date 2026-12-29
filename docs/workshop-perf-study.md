# 工坊性能研究：参考 v1.5.4 vs 我们当前代码

只读研究，未改任何生产文件。快照时间 2026-12-22 22:19；bump 已由后端队友完成（根/`server/package.json` 与 `server/node_modules/dsh-plugin-wallpaper-engine` 均为 **1.5.4**，装于 22:15:59）。UI 队友此刻仍在改 `src/wallpaper-page.src.js`（22:14 的 5323 行 → 22:19 的 6495 行），**行号会继续漂移，动手前按引用的代码片段 grep，不要照抄行号**。

参考包（1.5.4）：
`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\.generations\live\dsh-plugin-wallpaper-engine+1.5.4+784a012ed477\node_modules\dsh-plugin-wallpaper-engine`
我们的包：`E:\AI\DSH\codexwp`（宿主 `server/standalone.mjs` + 自研 `server/transcode.mjs` / `server/wallhaven.mjs` / `server/workshop-proxy.mjs` + 客户端 `src/wallpaper-page.src.js`）。

**版本说明**：任务最初按 1.5.1 下发，后更正为 **1.5.4**。1.5.1 只是中间版本，本文所有参考行号均为 1.5.4；凡 1.5.1 有过、1.5.4 已改掉的结论（如预览代理无流控、media-dirs 去掉 webp、降级缓存 5 分钟）已按 1.5.4 更正。

## 结论先行

1. **bump 到 1.5.4 对我们宿主真正的性能收益只有工坊后端一处**：搜索/详情 TTL 缓存（正常 5 分钟、**降级结果 10 秒**）、详情每批 30 个 id。faststart / startup-sweep / image-preview / frame-store / serve 流 / transcode 并发闸这些 1.5.4 的改动**我们宿主根本没调用**（我们走自研 transcode / 静态服务，只有 `/wallpaper-engine/workshop/*` 走上游）。别把这些当成我们的优化记账。
2. **客户端最大的两处浪费还开着**：Wallhaven 搜索无 abort + 请求前后各整网格重建一次（`searchOnline`）；工坊下载任务每 2 秒轮询成功就无条件重建整张任务列表 + 遍历全部卡片（`wsPollTasks`）。UI 已经落地的懒加载 `<img loading="lazy">`、隐藏页门控、工坊 AbortController/300ms 防抖/16 条缓存不要重做。
3. **参考实现不能照抄的三样**：1 秒搜索防抖（我们本地搜索 140ms、工坊 300ms，改回是回归）；16 combo × 20 页的 `Promise.all` 扇出；5 分钟降级缓存（1.5.4 已自纠为 10s，说明之前那版就是错的）。它的预览代理 1.5.4 已加固（15s 超时 + 8MB 流式上限 + 逐跳私网校验），但**仍无服务端缓存/去重**，我们要做就得补上。

---

## 一、bump 1.5.4 的真实收益映射（对照 1.4.2 旧实装，1.5.1 为中间版本）

| 能力 | 1.4.2 旧实装 | 1.5.4 现状 | 我们宿主是否受益 |
|---|---|---|---|
| mp4 虚拟 faststart（moov 前置） | 已有 `faststart.js` | 1.5.1 仅注释差异；1.5.4 `serve.js` 扩到 923 行（payload 账本、revalidate/ETag `:634-639`、共享 Range/HEAD 实现 `:609`），faststart 本体不变 | **否**：我们不走 `serveFile/serveLayout` |
| startup-sweep（启动 ~3s 清残留） | 已有 79 行版本 | 1.5.4 115 行：追加 image-preview 清理、frames 孤儿清扫、旧 faststart 副本回收，步骤间 `setImmediate` 让路 | **否**；但「每步 setImmediate 让路」的思路可借（我们启动清理若做） |
| 上传图 320px 缩略图 | 已有（宽 320、并发 2、缓存 512、10 分钟 cooldown 预热） | 1.5.4 253 行：预热并发/间隔 env 化、串行带 gap、inventory 后 `warmPreviewThumbs` 触发（`inventory.js:555-556`） | **否**：我们用自己的 preview 管线 |
| transcode 并发闸 / verifiedFfmpeg 记忆 | 1.4.2 已有（`TRANSCODE_MAX_CONCURRENT=2` 在 1.4.2 亦存在） | 1.5.4 811 行，基本无性能变化 | **否**：我们走自研 `server/transcode.mjs` |
| frame-store / cache-keys | 已有 | 1.5.4 未变 | **否** |
| inventory 持久索引 | — | 1.5.4 `INDEX_VERSION=3`，scenePkgBytes 复用同一次 stat，去掉每 scene 同步 `statSync`，命中记忆表零 fs；扫描后预热预览 | **否**：我们宿主不调上游 inventory |
| **工坊后端** `workshop.js` / `routes/workshop.js` / 下载队列 / 二维码 | **无** | 1.5.4：搜索 TTL（`workshop.js:402` 5 分钟）+ **降级 TTL 10s**（`:407`、`:416-420`），detail 批 30（`:38`、`:342-350`），union 16×20（`:32-34`、`:491-493`），无 single-flight；预览代理加固（`routes/workshop.js:45-170`）但无服务端缓存 | **是，唯一的 bump 收益**：同 query 重复请求 5 分钟内命中内存；Steam 详情降级时 10s 后自动重查（不会把坏结果钉 5 分钟） |
| `perf-metrics.js` + `/diag-log?perf=1` | 无 | 1.5.4 59 行，`elapsedNs>0`/`Number.isFinite` 守卫（`routes/diag.js:65,193-194` 返回 `perf`） | 需验证我们宿主是否注册了上游 diag 路由；可用则做性能回归对照 |
| `media-size.js` 宽高探测 | 无 | 1.5.1 引入，1.5.4 未变（`inventory.js:71` 引用、`:286-298` 产出 width/height） | 不直接受益（我们自研 inventory）；若要复用需单独接 |
| media-dirs webp | 已有 webp | 1.5.1 曾移除，**1.5.4 已恢复**（`media-dirs.js:20` `'image/webp':'webp'`） | bump 到 1.5.4 无回归，之前「bump 后 webp 消失」的警告作废 |
| 客户端 `client.js`（1.5.1→1.5.4 渲染代码大改） | — | 1.5.4 新增 `/idle` 路由（`routes/idle.js`，宿主空闲/熄屏/锁屏探测，3s 缓存、长驻 PowerShell 探针不每请求起进程）与 `client.js` 大量 visibility/idle 门控（如 `:17070` visibilitychange、`:29338` hidden 延迟轮换、`:21710`/`:22011-22036` 不可见时不量 DOM、`:14404` `pauseOnHidden: true`）；`client.js` 34876→46518 行 | **否**（客户端不是我们的代码）；但「隐藏/人离开就不干活」的判据值得对照，我们下文 F3/F4 就按这条补 |

埋点校验：`server/standalone.mjs:36` 只 import 上游 stack 的 workshop 路由（`/wallpaper-engine/workshop/*`，`:806-807` 用 `runWorkshopProxyScoped` 包出网）；自研的 `server/transcode.mjs`（`:27 ENCODE_VERSION='q2'`、`:180 fileFor`）、`server/wallhaven.mjs`（`:63 getBuffer`、`:101 searchWallhaven`）仍是热路径。

---

## 二、现在就能落地的改动（按收益/风险排序）

### F1 客户端：Wallhaven 搜索没有 abort，还翻倍 rebuild（`src/wallpaper-page.src.js:4594-4620`）

- **证据（22:19 行号）**：`searchOnline` 先 `:4603` `renderOnlineGrid()`（loading 态整网格重建一次），`fetch(..., { cache:'no-store' })` 在 `:4605` **无 signal**，完成后 `:4618` 又 `renderOnlineGrid()`。旧请求不会被取消，只靠 `token` 丢弃结果；连续输入/切页会并发多组搜索，每组回包都可能各有 24 张卡。对比工坊模块（同文件 `wsSearch` `:5512-5558`）已实现 `AbortController`（`:5517`、`:5526-5533`）、客户端 16 条缓存（`:5466-5476`）、请求前不重建（只在 `:5532` 骨架一次）——**把 `wsSearch` 的形状移植到 `searchOnline` 即可**。
- **收益**：每次搜索从 2 次整网格重建降到 1 次（或 0 次缓存命中）；快速连续键入不再堆积并发请求（Wallhaven 上游 15s 超时、昂贵）。
- **风险**：`AbortError` 不能当错误显示；需要保留 `token` 双保险。
- **改动**（照 `wsSearch` 的写法）：
```js
let onlineToken = 0, onlineCtrl = null, onlineSkel = 0;
async function searchOnline(page) {
  if (!alive()) return;
  const o = state.online;
  const q = String(state.query || '').trim();
  let pg = Math.max(1, Math.floor(Number(page)) || 1);
  if (o.loaded && o.q === q && o.lastPage >= 1 && pg > o.lastPage) pg = o.lastPage;
  if (onlineCtrl) { try { onlineCtrl.abort(); } catch {} onlineCtrl = null; }
  const ctrl = new AbortController(); onlineCtrl = ctrl;
  const token = ++onlineToken;
  if (o.q !== q) { o.items = []; o.loaded = false; o.page = 1; o.lastPage = 1; }
  o.loading = true; o.error = '';
  const visible = () => grid && !panel.hidden && state.pane === 'wall' && state.libFilter === 'online';
  clearTimeout(onlineSkel);
  if (visible()) onlineSkel = setTimeout(() => { if (alive() && token === onlineToken && o.loading && visible()) renderOnlineGrid(); }, 120);
  try {
    const res = await fetch(API('/cwpe/wallhaven/search?q=' + encodeURIComponent(q) + '&page=' + pg), { cache: 'no-store', signal: ctrl.signal });
    let out = {}; try { out = await res.json(); } catch {}
    if (!alive() || token !== onlineToken) return;
    if (!res.ok || out.ok === false) throw new Error(out.error || ('HTTP ' + res.status));
    o.items = Array.isArray(out.items) ? out.items : [];
    o.page = Number(out.page) || pg; o.lastPage = Number(out.lastPage) || 1;
    o.q = q; o.loaded = true; o.loading = false; o.error = '';
  } catch (err) {
    if (ctrl.signal.aborted) return;
    if (!alive() || token !== onlineToken) return;
    o.loading = false; o.error = String((err && err.message) || err);
  } finally {
    if (onlineCtrl === ctrl) onlineCtrl = null;
    clearTimeout(onlineSkel);
  }
  if (visible()) renderOnlineGrid(); else gridDirty = true;
}
```
- **不要动**：本地库输入 `#cwpe-q` 的 140ms 防抖（`:3120-3129`）、工坊 `#cwpe-ws-q` 的 300ms 防抖（`:3114-3119`）。两者都别改大。
- **验证**：Wallhaven 快速输入 5 个字符，Network 里只有最后一个 q 的搜索请求（前面几个为 canceled）；响应正常时骨架只出现一次；切到其它 tab 再回来不会多出一张旧结果网格。

### F2 客户端：工坊任务轮询每 2 秒无条件重建整张任务列表 + 遍历全部卡片（`src/wallpaper-page.src.js:6150-6184`）

- **证据**：`wsPollTasks` 成功分支 `:6162` 写死 `changed = true`，`finally` 后 `:6182-6184` 只要 changed 就调 `wsRenderTasks()`（`:6076-6148`，`box.replaceChildren(frag)` 整棵重建，带 `querySelectorAll` 保输入值、重建每个进度条/按钮）与 `wsSyncCardStates()`（`:5688-5714`，对网格里**每张卡片**做 `querySelectorAll`/读 `wsCardState`（内部 `some` 遍历 `ws.tasks` + `state.inventory.wallpapers`））。工坊页开着、没有任何下载任务时，也会每 2 秒（`wsTick` `:6231` `busy ? 700 : 2000`）重建 + 全卡片扫描；有进行中任务则每 700ms 一次。另外 `wsActive()`（`:5328-5330`）已经含 `!document.hidden`，所以隐藏页没有问题——**问题只在前台空转**。
- **收益**：空闲工坊页从 2000ms 一轮 DOM 重建+全卡扫描降到「任务签名变化才重建」；有下载时只在进度/状态变化时重建（700ms 轮询仍在，但多数轮不再动 DOM）。估算：30 次/分钟 的整表 `replaceChildren` + O(卡片数) 扫描归零。
- **风险**：需保证签名包含影响渲染的字段（`id/status/progress/title/errorMsg/guard`），否则进度条不更新；`ws.tasksBusy` 防重入保持不变；首次 `ws.tasksInit` 必须强制 changed=true 以填充列表。
- **改动**（最小 patch）：
```js
// wsPollTasks 成功分支
let prev = ws.tasksSig || '';
const sig = JSON.stringify(tasks.map((t) => t ? [t.id, t.status, t.progress, t.title, t.errorMsg, t.guard && t.guard.message] : null));
if (sig !== prev) { ws.tasksSig = sig; changed = true; }
else changed = false;
ws.tasks = tasks;                       // 数据仍更新，避免状态判断用旧对象
```
`wsPollTasks` 的 catch 分支保持 `changed=true` 只在错误文本变化时（现有 `:6178` 已这样做）；`wsDownload`/`wsTaskAction` 主动调 `wsSyncCardStates` 的地方不动。
- **验证**：打开工坊页不点下载，DevTools Performance 录制 20s，看不到每秒 0.5 次的任务列表 DOM 重建（可用 MutationObserver 在 `#cwpe-ws-dl` 上观察：空任务时应 0 次 mutation）；发起一个下载，进度条随时间更新，完成后按钮变「已下载」。

### F3 客户端：3 秒守护每拍全量 `markGlassFlags()`（`src/wallpaper-page.src.js:6468-6488` 调 `:2266`）

- **证据**：`startDomGuard` 的 `every(..., 3000)` 在 `:6481` 无条件 `markGlassFlags()`；`markGlassFlags`（`:2266` 起）只做了 `flagFrame` rAF 合并（`:2267-2268`），rAF 里仍对全 `document` 执行多轮 `querySelectorAll`（如 `:2274`、`:2277`、`:2283-2286`、`:2289`、以及后续多处祖先遍历），没有「上次结果签名」也没有隐藏判断。结构变化本由 `panelObserver` / `glassSyncLater` 驱动（`:2380` 附近 `if (glass && flagsNeed) markGlassFlags()` 与 `glassSyncLater`）。
- **收益**：从 20 次/分钟全量扫描降到 2 次/分钟兜底（省 40–70ms/分钟主线程 + 减少样式失效）；隐藏页 rAF 本来不跑，但仍省一次调度。
- **风险**：兜底 30s——Observer 漏掉的变化最晚 30s 补齐；可在首次 tick 先跑一次避免「从未跑到」。若保守用 `% 6`（18s）。
- **改动**：
```js
// startDomGuard 内
let guardTick = 0;
every(() => {
  if (!document.body || state.native) return;
  guardTick++;
  // ...原有 CSP 胶囊 / panel 重建 / ensureNativeEntry / render / refreshAll 逻辑不动...
  if (guardTick === 1 || guardTick % 10 === 0) markGlassFlags();
}, 3000);
```
可选加在 `markGlassFlags` 的 rAF 回调里第一行：`if (!alive() || state.native || document.hidden) return;`（页面隐藏就不扫；visibilitychange / Observer 会再触发）。
- **验证**：开玻璃，切设置/插件页/侧栏 0.5s 内生效；Performance 录 60s 空闲，Scripting 时间下降；`markGlassFlags` 无「一次都没跑」。

### F4 服务端：`/cwpe/transcoded` 每个 Range 请求一次全目录 `readdirSync` + `no-store`（`server/standalone.mjs:623-654`、`server/transcode.mjs:180-186`）

- **证据**：路由 `:628` 每次 `transcode.fileFor(id)`；`transcode.mjs:184` `readdirSync(OUT_DIR).filter(n => n.startsWith(key + '-') ...)`——播放器一个视频会发 3–5 个 Range 请求，每个都全目录列举。`:634` 固定 `Cache-Control: no-store`，而 URL key 已含 `ENCODE_VERSION='q2'`（`transcode.mjs:27`、`:33-34`），产物对同一 URL 不可变。
- **收益**：Range 请求从 O(目录文件数) 降到 O(1) 内存；去掉 no-store 后同 URL 的 Range 片段可被浏览器缓存，重开面板/切回壁纸更快。
- **风险**：产物被清理后若客户端有缓存会播旧字节——但清理只在缓存目录超限/用户删时发生，404 只影响首次请求；用 `private, max-age=3600`（不要 immutable）留余量。将来改编码参数必须同步 `ENCODE_VERSION`（现在 key 自带版本，安全）。
- **改动**：
```js
// server/transcode.mjs（fileFor 上方）
const outDirCache = { at: 0, names: [] };
function listOut() {
  const now = Date.now();
  if (now - outDirCache.at < 3000) return outDirCache.names;
  outDirCache.at = now;
  try { outDirCache.names = existsSync(OUT_DIR) ? readdirSync(OUT_DIR) : []; } catch { outDirCache.names = []; }
  return outDirCache.names;
}
// fileFor 内替换：
const names = listOut().filter(n => n.startsWith(key + '-') && !n.endsWith('.part.mp4'));
```
注意：若 `transcode.mjs` 有写入/删除产物的地方（`renameSync`/`unlinkSync`），写完后把 `outDirCache.at = 0`，避免 3s 内看不到新文件。
```js
// server/standalone.mjs:634
res.setHeader('Cache-Control', 'private, max-age=3600');
```
- **验证**：`curl -sI -H "Range: bytes=0-1" http://127.0.0.1:9327/cwpe/transcoded/<KEY>.mp4` 有 `Cache-Control: private, max-age=3600`；连续 5 次 Range 请求后删掉文件应 404（`fileFor` stat 失败返回 null，`standalone.mjs:629`）。

### F5 服务端：代理环境下 `getBuffer` 每个请求都竞速 fetch 与 curl 子进程（`server/wallhaven.mjs:63-83`）

- **证据**：有系统代理时 `getBuffer` 对**每个**请求同时启动 `fetchDirect` 和 `curlGet`（spawn `curl.exe`），先成功者胜出、另一个 kill。Wallhaven 首屏 = 1 次搜索 + 24 张缩略图 ≈ 25 次额外子进程/TLS 握手；代理环境下每次翻页都重来。
- **收益**：代理环境每页首屏少 ~25 次子进程启停与无效连接；非代理环境已走单通道不受影响。
- **风险**：VPN/代理开关后缓存的胜者可能失效——失败时回退到一次竞速即可；按「缓存胜者 + 失败重赛」实现。
- **改动**：
```js
let proxyWinner = null; // 'fetch' | 'curl'
async function getBuffer(url, timeoutMs) {
  const proxy = systemProxyUrl();
  if (!proxy) return fetchDirect(url, timeoutMs);
  if (proxyWinner === 'fetch') { try { return await fetchDirect(url, timeoutMs); } catch { proxyWinner = null; } }
  else if (proxyWinner === 'curl') { try { return await curlGet(url, timeoutMs); } catch { proxyWinner = null; } }
  // 原有竞速逻辑：改成两个 async 分支返回 { buf, via }，成功后 proxyWinner = via
}
```
- **验证**：设系统代理时首屏搜索 + 滚动加载，任务管理器不再出现一长串一次性 `curl.exe`；首请求后每请求最多一个子进程；关掉代理回归直连。

### F6 服务端：Wallhaven 搜索无缓存无去重（`server/wallhaven.mjs:101-128`）+ 1.5.4 工坊缓存只覆盖工坊

- **证据**：`standalone.mjs:546-557` 每次 `/cwpe/wallhaven/search` 直接 `await searchWallhaven(...)`；`wallhaven.mjs:101` 起无缓存、无 inflight 去重。上游 1.5.4 的工坊搜索有 5 分钟 TTL（`workshop.js:402/410-420`）、降级 10s、detail 批 30（`:38`、`:342-350`），**但也没有 single-flight**——所以工坊本身不替我们做去重，Wallhaven 更没有。
- **收益**：翻页返回、切 Tab、双开面板、刷新重进等 5 分钟内重复请求变内存命中（<5ms）；相同 q 并发只打一次上游。
- **风险**：结果最多陈旧 5 分钟（搜索结果可接受）；错误不缓存；Map 设上限 100；key 要包含 q/page（后续若加 filters 一并进 key）。**注意别缓存「降级/空结果」超过 10s**——照 1.5.4 的做法：`ttl = value.degraded ? 10_000 : 5*60_000`。
- **改动**（包在 `searchWallhaven` 外；工坊新后端若我们自己加缓存也照此结构）：
```js
const searchCache = new Map();      // key -> { at, value, ttl }
const searchInflight = new Map();
const SEARCH_TTL_MS = 5 * 60 * 1000;
const SEARCH_DEGRADED_TTL_MS = 10 * 1000;
const SEARCH_CACHE_MAX = 100;
export function searchWallhaven(q0, page0) {
  const key = JSON.stringify([String(q0 || '').trim().slice(0, 80), Math.min(1000, Math.max(1, Number(page0) | 0))]);
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.value);
  const running = searchInflight.get(key);
  if (running) return running;
  const job = searchWallhavenUncached(q0, page0).then((value) => {
    const ttl = value && value.degraded ? SEARCH_DEGRADED_TTL_MS : SEARCH_TTL_MS;
    searchCache.set(key, { at: Date.now(), value, ttl });
    while (searchCache.size > SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value);
    return value;
  }).finally(() => searchInflight.delete(key));
  searchInflight.set(key, job);
  return job;
}
// 原函数改名为 async function searchWallhavenUncached(query, page)
```
- **验证**：同 URL 连续两次 `curl -w '%{time_total}\n'`，第二次 <10ms（首次上游通常数百 ms）；并发 5 个相同请求，宿主日志/上游侧只看到 1 次。

---

## 三、参考 1.5.4 值得学 / **不该照抄**（每项带 1.5.4 行号）

| 参考做法 | 1.5.4 位置 | 判断 |
|---|---|---|
| 搜索/详情 TTL 缓存（正常 5min、降级 10s、Map>300 清过期） | `workshop.js:402, 407-420, 452-467, 544-549`；`routes/workshop.js:215-218` | **学**：照 F6 补 single-flight + 上限 100；降级短 TTL 这条 1.5.4 刚修对，值得抄 |
| `fetchDetails` 每批 30 个 id | `workshop.js:38, 342-350` | **学**：批量取详情，避免逐卡请求 |
| `searchUnion` 最多 16 combo、每 combo ≤20 页、`Promise.all` | `workshop.js:32-34, 491-493` | **不照抄**：最多 16×N 路并发上游；我们最多单/双 combo，cap 页数 ≤3 |
| 搜索输入防抖 1000ms | `client.js:39528-39533` | **不抄**：我们 140ms（本地）/300ms（工坊）已经更快且不压垮上游 |
| 预览代理 1.5.4 加固（15s 超时、8MB 流式上限、逐跳私网校验、仅 `*.steamusercontent.com`、`Cache-Control: public, max-age=86400`） | `routes/workshop.js:45-170`（超时 `:119-125`、长度预检 `:133`、流式断开 `:153`、白名单 `:232`、缓存头 `:164`） | **学上限/超时/白名单**；**别抄「无服务端缓存、无 single-flight」**——若我们自己做封面中转，加小内存缓存（如 60 条 / 20MB / 1h）+ inflight 去重；同时校验 `Content-Type: image/*` |
| 宿主空闲探测 `/idle`（3s 缓存、在途合并、长驻 PowerShell 探针，不每次请求起 powershell） | `routes/idle.js`（1.5.4，300 行）；`index.js` 注册 | **学思路**：重活别放请求路径；我们 `wallhaven` 的 curl 竞速同属此类（F5）。不引入新探针（我们用不上，且增加进程） |
| 客户端的隐藏/空闲门控（`document.hidden` 不量 DOM、隐藏页延迟轮换、`pauseOnHidden` 默认 true） | `client.js:14404, 17070, 21710, 29338` | **学**：我们 F3 的隐藏判断 + 已有门控（`:2829`、`:2879`、`:5328-5329`、`:5374`）符合这条；**别照抄**它的 1Hz 遮挡 postMessage 等我们不需要的机制 |
| `perf-metrics` 的 CPU 秒快照（`/diag-log?perf=1`） | `perf-metrics.js`（59 行）、`routes/diag.js:65, 193-194` | **可用于回归对照**（若宿主注册了该路由，先验证） |

**已经由 UI 落地、不要重做的**（避免重复建议）：卡片缩略图已改 `<img loading="lazy" decoding="async">`（本地 `:4759-4767`、Wallhaven `:4641-4649`、工坊 `:5604-5613`）；隐藏页跳过转码轮询/幻灯片（`:2829`、`:2879`）；工坊搜索有 AbortController（`:5517-5533`）+ 16 条客户端缓存（`:5466-5476`）+ 300ms 防抖（`:3118`）；工坊 ticker 在 `wsActive()`/`visibilitychange` 已停（`:5328-5329`、`:5372-5378`）。

## 四、明确不要改（保功能/防回归）

1. **不要动** 本地搜索 140ms 防抖（`src:3120-3129`）与工坊 300ms 防抖（`src:3114-3119`）；也不要改回参考的 1000ms。
2. **不要动** 自研 `server/transcode.mjs` 的编码参数（`libx264 preset medium crf 16 aq-mode=3`、`movflags +faststart`）与 `ENCODE_VERSION='q2'`/key 结构——影响画质与缓存命中；F4 只加 readdir 短缓存与 Cache-Control。
3. **不要动** `sendJson` 的 `Cache-Control: no-store`（`standalone.mjs:335-340` 附近）与客户端 JSON 的 `cache:'no-store'`；JSON 必须新鲜；F4 只改视频字节路由。
4. **不要移除** `onVisibility` 的视频 `pauseOnHidden` 逻辑；也不要移除已加的隐藏页跳过（`:2829`、`:2879`、`:5328-5329`）。
5. **不要** 给全屏壁纸层（`#cwpe-wall-layer` / `#cwpe-plate`）的 `<img>` 加 `loading="lazy"`；懒加载只用于卡片缩略图。
6. **不要** 去调上游 `/wallpaper-engine/transcoded` 或 `/media-info`（我们宿主未注册，实测 404）；继续用 `/cwpe/transcoded`。
7. **不要** 移除 `.cwpe-item` 的 `background-color:'#2a2a31'` 占位（img 加载前防闪白）。
8. **不要** 全局替换 `globalThis.fetch` 而不走 `workshop-proxy.mjs` 的 `AsyncLocalStorage` 作用域（`standalone.mjs:708-711`、`:802-807`）：否则更新器/本地路由也会被代理，是功能回归。
9. **不要** 为「优化」去掉工坊 `wsPollTasks` 的 700ms/2000ms 轮询本身或 `ws.tasksBusy` 防重入——F2 只改「无变化不重建」。
10. **不要** 在 `getBuffer` 里给 curl 竞速加「两个通道都常驻」之类的改造；F5 只加胜者缓存。

## 五、验收指标（本地能量出来）

- F1：Wallhaven 快速输入 5 次，Network 仅最后一个 q 的请求，前几个 `canceled`；性能录制搜索一次只有 1 次网格重建。
- F2：工坊页空载 20s，`#cwpe-ws-dl` 上 MutationObserver 记录 0 次 mutation；下载中进度可见、完成后按钮变「已下载」。
- F3：Performance 录 60s 空闲，主线程 Scripting 时间下降；`markGlassFlags` 调用 ≈ 2 次/分钟；玻璃 UI 0.5s 内生效。
- F4：`curl -sI -H "Range: bytes=0-1"` 含 `private, max-age=3600`；删除产物后请求 404；大目录下 Range 响应 <5ms。
- F5：代理环境首屏搜索后不再出现数十个一次性 `curl.exe`。
- F6：同 URL 第二次搜索 `curl -w '%{time_total}'` <0.01s；并发 5 个相同请求只打 1 次上游。
