## 1.0.45 · 高刷视差与长会话性能优化

- 修复页面重复加载壁纸脚本时视差叠加、窗口缩放和可见性事件重复处理的问题。
- 视差的「显示器」档跟随屏幕刷新，保留 15、30、60 帧档；不改变视频原始帧率或玻璃参数。
- 切换会话按新增内容更新玻璃效果，减少重复遍历、后台清单请求和日志写入。
- 切走视频时撤销不再使用的转码任务，保留其他窗口仍需的任务、已完成的副本、上传文件及用户设置。

## 1.0.44 · 壁纸切换与界面性能优化

- 切换壁纸或回到原生模式时，主动卸载旧视频、释放图片画布并停止轮播。关闭裁剪窗口时同步卸载两路预览。
- 取消旧壁纸的转码状态轮询和轮播清单请求，防止迟到的响应重新播放旧视频或叠加旧轮播。暂停后收到转码结果也不会自动播放。
- 包含 1.0.43 的裁剪画布、鼠标视差、长对话和壁纸库优化，可从 1.0.42 直接更新。
- 保留原有画质设置、裁剪记录、上传文件和已生成的转码副本。

## 1.0.43 · 界面性能优化

- 静态壁纸裁剪后只绘制显示区域和视差余量，避免放大整张画布；尺寸和选区不变时跳过重复绘制。
- 鼠标视差改为每帧最多更新一次，修复反复切换原生和壁纸模式后重复监听鼠标的问题。
- 减少调整窗口、拖动滑杆和切换会话时的正文样式检查；顶栏图标不再定时重建，壁纸库按需创建并复用缩略图。
- 保留原有画质设置、裁剪记录和上传文件。

## 1.0.42 · 上传与更新入口修复

- 修复上传图片后第一次选择没有反应、需要再选一次的问题：上传后等壁纸列表刷新拿到新条目，再打开裁剪窗口。
- 裁剪窗口点取消、按 Esc 或点背景不再应用新壁纸，图片和视频都按此处理；点「完成」或「恢复整张」才会应用。
- 有下载好的更新时，右上角壁纸入口直接变成蓝色下载按钮，点击即安装；更新完成或更新状态消失后恢复原来的壁纸图标。
- 只改客户端交互，上传文件、裁剪数据和用户配置保持不变。

## 1.0.41 · 修复部分壁纸出现细线

- 修复大尺寸图片壁纸缩小时，部分壁纸出现横向或纵向 1px 细线的问题：图片壁纸改为先按显示尺寸画进 canvas 再显示，绕开 Chromium 缩放合成时的接缝。
- 裁剪、视差、轮播沿用原有行为；视频壁纸不变。
- 只改客户端绘制方式，上传文件、裁剪数据和用户配置保持不变。

## 1.0.40 · 修复顶部白块

- 修复裁剪过的壁纸顶部露出一条页面底色的问题：裁剪、视差和裁剪预览改为放大图片盒并平移，让裁剪区始终盖满窗口，不再上移露底。
- 修复插件等内页的白色页头背景在毛玻璃壁纸下没有透明的问题：sticky 页头的白色底层改为透明。
- 只改客户端样式与壁纸定位，上传文件、裁剪数据和用户配置保持不变。

## 1.0.39 · 自动选择最快下载线路

- 更新安装包前同时测速 GitHub 直连、公开镜像和系统代理，按实测速度与连接数选择当前最快的线路。
- 直连和镜像使用 4 路分段并发，系统代理使用单路；一条线路失败后自动切换下一条。
- 安装包仍会校验大小、SHA-256 和 MZ 文件头；上传文件、裁剪数据和用户配置保持不变。
- 这次更新本身仍由旧版更新器下载；装好 1.0.39 后，后续自动更新才会自动选择最快线路。

## 1.0.38 · 固定比例裁剪、当前版本与重命名

- 裁剪改为固定为当前窗口比例，只能缩放和拖动位置，不再拖四角改变比例；裁剪和鼠标视差改成同一套变换，避免视差移动时露出选区外内容。
- 「检查更新」旁显示当前版本号，不再需要看安装包或日志确认版本。
- 已上传图片或视频旁增加「重命名」，直接修改壁纸库里的标题；不改文件本身、SHA-256、裁剪记录和评分数据。
- 若当前版本低于 1.0.37，这次仍需手动安装一次；装好 1.0.38 后自动更新会继续使用系统代理和多路下载。

## 1.0.37 · 更新下载走系统代理

- 更新安装包时识别 Windows 系统代理（或 `HTTPS_PROXY` / `HTTP_PROXY`），通过 `curl` 走代理下载并支持断点续传；代理模式下改用单路，避免代理拒绝多个并发连接。
- 没有系统代理时继续使用 4 路分段并发；代理下载失败后会自动回退到直连。
- 1.0.36 及更早版本的更新器本身不读系统代理，因此这一次需要手动安装 1.0.37；之后自动更新才会使用代理。
- 上传文件、裁剪数据和用户配置保持不变。

## 1.0.36 · 上传后选择显示范围、下载加速

- 上传图片或视频成功后自动打开「选择显示范围」；工具栏和文案统一改回「裁剪」，点「完成」保存选区，点「取消」保持整张显示。
- 修复裁剪弹窗在较小窗口里预览列换行、底部「恢复整张 / 取消 / 完成」被挤出屏幕；窗口过窄时隐藏右侧预览，只保留编辑区和底部按钮。
- 更新安装包改为 4 路分段并发下载，支持断点续传和旧分段清理；服务器不支持分段请求时自动回退到单路下载。安装包仍会校验大小、SHA-256 和 MZ 文件头。
- 上传文件、已有裁剪数据和用户配置保持不变。

## 1.0.35 · 上传后直接选择显示边框

- 上传图片或视频壁纸成功后，自动打开显示边框选择；拖框决定画面保留范围，点「完成」保存，点「取消」保持整张显示。
- 壁纸工具栏的「框选」按钮改为「边框」，弹窗文案同步改为「选择显示边框」。
- 只改客户端交互，上传接口、已上传文件和原有框选数据保持兼容。

## 1.0.34 · 更新改为后台下载与一键安装

- 打开 Codex 后自动在后台检查并下载新版安装包，不再打开更新网页。
- 下载完成前不显示安装入口；点「检查更新」时，按钮直接显示下载百分比。
- 下载并校验完成后，壁纸面板和入口旁显示下载图标；点击即可静默安装、重启壁纸服务并刷新页面。
- 下载新版时清理旧安装包，安装成功后删除当前临时安装包；原有配置和用户上传壁纸保持不变。

## 1.0.33 · 修复更新后仍显示 0 张上传壁纸

- 修复 1.0.32 的遗漏：旧更新器把安装目录自己的 `DSH_WE_UPLOAD_DIR` 也传给了新进程，导致它压过共享上传库；现在启动时会丢弃这个安装目录内部的上传路径，重新使用共享库。
- 首次运行 1.0.33 时，把安装目录 `data\uploads` 中的上传文件一次性补回共享库并打标记；只补缺，不覆盖、不删除。
- 更新辅助进程同时携带共享数据目录和已解析的上传目录，后续更新不会再传错。

## 1.0.32 · 修复更新后上传壁纸消失

- 更新后重新从 DSH 用户环境变量（注册表）找回与 DSH 共用的上传库路径；安装目录的 `data\uploads` 不再被当成共享库。
- 首次升级到 1.0.32 时，把旧更新器误落到安装目录 `data\uploads` 的上传文件和 `.meta.json` 一次性合并回原库；只补缺，不覆盖、不删除。
- 更新辅助进程显式携带原共享库路径，后续更新不会再继承安装目录的数据路径。
- 原有配置和壁纸文件只读不改；缺失的上传文件只补不覆盖，也不删除。

## 1.0.31 · 更新进度页

- 点「立即更新」后会自动在默认浏览器打开本地更新进度页（`http://127.0.0.1:9327/cwpe/update/page`），实时显示下载进度、安装和重启状态，完成后提示可关闭页面；不再只靠壁纸面板里的小字。
- 进度页支持在失败后直接点「重试更新」，已下载的部分自动续传；安装包依旧是静默安装，不弹安装向导，不需要关闭 Codex。

## 1.0.30 · 自动更新、框选壁纸与上传增强（附自检修复）

- 自动更新：更新提示里的「下载安装包」改为「立即更新」按钮。点击后自动下载并校验安装包、静默安装、重启壁纸服务，页面在安装完成后自动刷新。安装期间不需要关闭 Codex。
- 框选壁纸：在图上拖出任意比例的选区（拖四角/四边调大小、框内移动）；显示时按选区裁切铺满屏幕，窗口尺寸变化后自动重算；支持清除选区。未框选的壁纸行为不变。
- 上传默认位置：壁纸面板「上传」页签可查看并更改本地上传的默认保存目录，已有文件会一起迁移；「恢复默认」可切回默认目录。
- 视频上传：只接受 MP4，时长 ≤ 60 秒、大小 ≤ 100 MB、分辨率 ≤ 3840×2160，编码限 H.264/H.265/VP9/AV1；图片仍为 JPG/PNG ≤ 50 MB。超限时前端与服务端都会提示。
- 修复安装后自检失败：安装程序走到「配置后台服务并自检」会报「安装文件已复制，但自动配置没有完全成功（退出码 2）」，`install.log` 写着「页面在，但客户端没进来」；`injector.log` 反复出现 `cwpe client: already running in this document`。
- 根因：`server/inject-payload.mjs` 的外壳在重注入时重置了 `__CWPE_ACTIVE__` / `__CWPE_BOOTED__` 并摘掉旧 DOM，但漏了 `__CWPE_CLIENT_LIVE__`。客户端源码开头有 `if (window.__CWPE_CLIENT_LIVE__) throw new Error('cwpe client: already running in this document')` 的自保闸门，于是第二次注入必抛错，页面停在 `booted:false`。
- 改法：`buildPayload` 与 `buildLegacyLoader` 在执行客户端源码前补 `window.__CWPE_CLIENT_LIVE__ = false`。`tools/verify-inject-payload.mjs` 增加对应断言（二次注入不带旧 LIVE 标记、源码执行后 LIVE 置 true）。
- 验证：`npm test` 通过；`node server/setup.mjs --verify` 自检 ok；页面状态 `booted/live/entry/style/layer` 均为 true。

## 1.0.29 · 修复安装向导欢迎页点「卸载」报内部错误

- 启动安装包后，在还没走到「选择安装位置」页时点左下角「卸载」会弹出「内部错误：An attempt was made to expand the "app" constant before it was initialized」——`{app}` 要到选目录那页才初始化。
- 改为按注册表卸载项（`InstallLocation` → `UninstallString`）定位已安装的 `unins000.exe`，再退到向导目录和默认目录，全程不展开 `{app}`；找不到时给提示，不再报错。
- 安装包其余流程不变。

## 1.0.28 · 壁纸预览与移除操作

- 修复壁纸缩略图底部黑色渐变与圆角边框之间的亮缝，保留悬停和选中描边。
- 移除「恢复隐藏」按钮。重新连接壁纸库时保留移除记录，不删除磁盘原文件。

## 1.0.27 · 更新检查与侧栏玻璃优化

- 启动时后台检查 GitHub 正式版，也可在壁纸面板右上角点「检查更新」。发现新版后可选择下载安装包或稍后处理，不会自动运行安装包。
- 优化侧栏开合时的玻璃跟随效果，修复悬停预览淡入期间模糊滞后、壁纸入口偶尔跳到左侧的问题。
- 调整壁纸面板布局、筛选和隐藏恢复操作，修复「全部」与「收藏」切换时列表高度跳动的问题。

旧版用户请先手动下载并运行 `cwpe-1.0.27-setup.exe`，安装后即可使用更新检查。

## 1.0.26 —— 入口启动不再先在左下角闪一下；删掉 264 个一次性探针与 3 处死代码

**症状**：刚打开 Codex 的瞬间，侧栏入口会先出现在左下角，随后才跳到顶栏/头像上方的正确位置。

**根因**：`placeEntry()` 在 `entryPos()` 返回 null 时直接写兜底坐标（`{left:8, top: innerHeight-44-36-8}`）。启动首帧既没有顶栏胶囊、也还没渲染出头像，于是先钉在兜底位，等锚点就绪再跳——观感就是「先闪在左下角」。

**改法**：入口放置改成状态机。锚点未就绪时按钮 `visibility: hidden` 并保持隐藏，锚点出现后一次落笔；`ENTRY_FALLBACK_MS = 6000` 兜底，6 秒还取不到锚点（异常布局）才显示在左下角，按钮不会永久缺席。坐标纠正（容器基准偏移）逻辑保持不变。

**清理**：删除 `src/wallpaper-page.src.js` 里 3 处死代码 —— `ensureFlatPlate()`（动画期平面玻璃，早已被冻结重采样取代）、`footerHost()`（槽位式入口的遗留）、`entrySlotKey` / `entryDelta` 两个无用变量，以及 `'.cwpe-entry-slot'` 的清理循环和重复的 `appendChild`。`tools/` 从 273 个文件降到 9 个：只留 `build-release` / `build-wallpaper` / `squash-css` / `verify-inject-payload` / `cwpe-oracle` / `cdp-target` / `prune-releases` / `release-api` / `push-api`，其余一次性探针（`expr-*`、`cdp-*`、`patch-*`、`img-*`、`measure-*`、`uia-*` 等）全部移除。版本号从 1.0.23 对齐到 1.0.26。

**验证**：`node tools/build-wallpaper.mjs` 出包后部署到 `E:\AI\Codex++\CodexWallpaper`，重载页面时入口直接出现在顶栏胶囊左侧（`gen:1`、`cwpe-on`、单份 `.cwpe-entry`），无左下角中间态；`node tools/verify-inject-payload.mjs` 与 `cwpe-oracle` 均通过。

## 1.0.11 —— 属性区收起成一行：壁纸网格恢复可滚动

**症状**：1.0.10 把属性表直接铺在「壁纸」页顶部，14 行属性把面板撑满，`.cwpe-pane[data-pane="wall"]` 是 `overflow: hidden`、`.cwpe-grid` 又被 `min-height: 110px` 顶着，结果网格被挤出可视区 —— 面板滑不动，换不了壁纸。

**改法**：属性区外面套原生 `<details>`，默认收起，摘要行显示「壁纸属性 · N 项 ▸」；展开后 `.cwpe-props` 自己限高 168px 内部滚动（`overscroll-behavior: contain`，自定义 8px 滚动条）。同时 `.cwpe-grid` 的 `min-height` 由 110px 改 0，`.cwpe-wallbox` 设 `flex: 0 0 auto`，网格按剩余高度伸满。属性行加 `min-height: 22px`，不再挤成一坨。

**验证（本机实测）**：`#cwpe-asset` 键从 `128298:*` 换成 `129714:*`；展开前 `.cwpe-grid` `clientHeight` 从 110 → 260（241 张壁纸，`scrollHeight` 7332，可滚），属性区 383px 内容压进 168px 视口并出现滚动条。截图：`data\_clock\shot-panel-collapsed.png`。

**踩坑**：注入器按 `size:mtime` 缓存 payload，但只在页面「未 booted」时补注入；改完源码后单纯 `location.reload()` 之后页面仍报旧 `__CWPE_ASSET_KEY__`。把 `window.__CWPE_BOOTED__ = false` 置一次，注入器下一轮 probe 就会补注入。

**需求澄清（第二次）**：要的不是我们自己叠一层时钟，也不是按时间段换壁纸，而是 Wallpaper Engine 里**壁纸自身的属性开关** —— 比如那张壁纸自带 `time 时间 1` / `date 日期 1`，在 WE 属性面板里打开它，壁纸就把时间画在自己的画面上。

**新增**：面板「壁纸」组 → 属性区。从 `/wallpaper-engine/props/<token>` 读 `project.json` 的 `general.properties`，按类型画控件：bool → 「开 / 关」chip、combo → 下拉、slider → 滑杆 + 数值、color → 取色器；只读项和不支持的类型跳过。值写进设置的 `userProps[<token>]`（等于默认值就删掉这条覆盖，与 WE 一致），开播时拼进渲染页 URL 的 `props` 参数；改动走 `postMessage({ __cwpeProps: 1, props })` → 渲染页 `inst.setProperties()` → 场景脚本 `applyUserProperties`。

**根因（跨源）**：宿主页是 `app://` 源、渲染页是 `http://127.0.0.1`，父页读 `iframe.contentWindow.__wp` 直接抛 `DOMException SecurityError`。所以渲染页 `lib/webwallgl/renderer.js` 加了两条接收通道：URL `props`（初值）+ `message`（热更新）。

**删除**：`cwpeClock` / `paintClock` / `ensureClock` / `buildClockRow` / `syncClockRow` / `#cwpe-clock` 样式全部移除（`render()` 里残留的一处 `ensureClock()` 调用会让整个客户端抛错，一并清掉）。

**验证（本机实测）**：
- `[4K] CS2`（3455588157）读出 10 行属性（Embers / Day / Clock / Date / Logo / Clock Shake / Day Shake …），点 Clock → 设置里落 `{"clock":false}`。
- 「冰公主 by Wlop」（2802243144）读出 14 行；`time 时间 1` 关掉后壁纸上的大号时间立即消失、面板 chip 变「关」，`date 日期 1` 保持打开；值落盘为 `{"newproperty2":false}`。截图：`data\shot-binggong-on.png` / `data\shot-binggong-time-off.png`。

## 1.0.9 —— 壁纸时间显示（桌面时钟）；移除 1.0.8 误做的「定时切换」

**需求澄清**：1.0.8 里理解的「时间开关」是按时间段自动换壁纸，实际要的是**壁纸上的时间显示** —— Wallpaper Engine 里那种自带大时钟的壁纸（参考图：`2026 12 10 THU / 11:36:45`）。所以这一版把定时切换整块删掉，改成时钟叠加层。

**新增**：面板「壁纸」组 →「时间显示」。打开后一行控件：秒 / 日期 / 24 小时三个开关、字号滑杆（48–240px）、位置下拉（九宫格，默认居中）。时钟挂进壁纸层（`#cwpe-layer`），但 `#${LAYER_ID} > #cwpe-clock` 把 `transform` 固定为 `none`，视差移动时文字不动；`render()` 重建层后 `ensureClock()` 自动重新挂上；关掉开关立刻摘节点。每秒重绘，日期形如 `2026-12-10 周四`。参数存 localStorage（`cwpeClock*`），即时生效。

**删除**：`inSchedWindow` / `schedTick` / `schedNote` / `buildSchedRow` / `syncSchedRow` / `cwpeSched*` 全部移除，`selectWallpaper` 里不再有调度钩子。

**验证**（本机实测）：开关打开后 `#cwpe-clock` 出现在 `#cwpe-layer`，文本 `11:41:12` / `2026-12-10 周四`，`transform:none`；改 150px + 右下 + 关秒 → `11:41`；切到另一张壁纸后时钟仍在；关开关 → 节点消失、行隐藏。

**1.0.8 保留部分**：场景画质的抗锯齿（关 / FXAA / MSAA 2× / MSAA 4×）、渲染倍率（原生 / 1.25× / 1.5× / 2×）、后处理（开 / 中 / 低 / 关）、纹理分辨率（自动 / 全 / 半），以及壁纸节点不再固定放大 120%。
## 1.0.7 —— 重启 Codex 后壁纸不出现（真根因）+ 去掉桌面快捷方式

**问题**：点原生 Codex 图标启动后壁纸不出现，左下角只剩「壁纸未加载 · 点此修复」胶囊；重启电脑、重启 App 都复现。

**根因**：自动修复的闸门写成了「焦点是不是输入框」。Codex 的输入框是常驻 contenteditable 且默认持有焦点，`typing` 恒为 true，于是「先开 bypass 再重载」这条唯一有效的修复路径永远被跳过，只挂胶囊。日志里的指纹是连续多轮 `probe: 页面仍无客户端 … blocked:true` 却从不出现「已重载修复」。

**改法**：

1. `injector.mjs`：`STATE_EXPR` 增加 `draftLen`（焦点元素内实际文字长度），自动修复闸门从 `!typing` 改成 `!draftLen` —— 只有输入框里真有没发出去的草稿时才拒绝自动重载。
2. `injector.mjs`：新增 `firstAttach`，新 target 的第一次接入且已被 CSP 拦住时直接 `repairReload(force)`，不再依赖探测轮的时间窗。
3. `wallpaper-page.js`：`showCspChip()` 内加 `autoRepair()`，被拦时自行通过 `__cwpeHost({t:'repair'})` 请求修复（sessionStorage 30 秒一次，防重载循环），用户不需要再点胶囊。
4. `setup/install-tasks.ps1`：删掉桌面「Codex 壁纸」快捷方式，只保留启动文件夹里的守护快捷方式 —— 点原生 Codex 图标即可。

**验证**：用 AUMID 激活原生 Codex（等同点原生图标）→ 守护 15 秒内带端口重启 → 日志 `已重载修复（首次接入就被拦 age=218916ms，bypass=true）` → `修复结果：新文档已能连到宿主（born 2s 前）` → 页面状态 `layer:true`、`fetchProbe: ok 200`、背景层内 1 个 iframe（1536×1691）。
## 1.0.6 —— 壁纸选择按客户端隔离 + 引擎重启后自愈

**问题**：官方 Codex 和 DSH 桌面的壁纸是共用切换 —— 在一边换壁纸，另一边立刻跟着变。

**根因**：`DSH_WE_DATA_DIR=E:\AI\DSH\.dsh-wallpaper-engine` 是**用户级环境变量**，两个宿主进程都继承它。`standalone.mjs` 里写的是「没设才设」，于是 Codex 侧的数据目录隔离从未生效，两边读同一份 `config.json`，而壁纸选择就是 `settings.id`。

**改法**：`standalone.mjs` 在 import 插件前**无条件**覆盖 `DSH_WE_DATA_DIR` 到引擎自己的 `data/`；首次启动从原共用 config 做一次性种子（保住用户当前壁纸）；`DSH_WE_UPLOAD_DIR` 仍指向共用上传库 —— 换壁纸分开，库还是同一批文件。

**同版本内的耐久性改动**：

1. `supervisor.mjs` 加 9324 单实例锁（第二个守护进程直接退出，不再抢端口）。
2. `launch-codex.mjs` 启动前 `ensureSupervisor()`：桌面快捷方式走一条路就能把守护拉起来，不再赌计划任务还在。
3. `install-tasks.ps1` 补注册启动文件夹 `CodexPP-Supervisor.lnk` 与桌面 `Codex-Wallpaper.lnk`；新增 `launch-codex.vbs`。
4. `injector.mjs` 换 Codex 实例时清空修复账本（`curTargetId` 变化即重置），自触发闸门改成按 `lastRepairDocBorn` 精确比对；`prepare()` 注入后 1.2 秒复查 `blocked`，被拦就地重载修复。

**验收**：双向写入不串 —— 改 9327 的 `scrim=0.61`，50532 保持 `0.20`；改 50532 的 `scrim=0.28`，9327 保持 `0.61`。两边 `settings.id` 仍为同一壁纸，`inventory.uploadDir` 仍指共用库，页面 `layer=true` 且在播。
## 1.0.5 —— 修掉「重启 Codex 后壁纸不注入」：注入器改成单条页面连接

**问题**：每次重启 Codex，注入器日志都刷同一串：`页面 session 已重建（旧的已失效）` → `注入时机错过（bypass 晚于文档创建）` → `binding 注册失败：timeout Runtime.addBinding` → `CSP bypass 失败：timeout Page.setBypassCSP` → `session 不可用，跳过`。壁纸不出现，只剩左下角胶囊。

**根因**：注入器同时开两条连接到同一个页面 target —— 浏览器 ws 上的 flatten session（autoAttach + 手动 attach）和探测时另开的页面 ws。同一个 target 上出现两条 session 后，先拿到的哪怕还活着，命令回复也没人接手：`Target.attachToTarget` 明明成功，之后所有 session 级命令一律超时。于是 bypass 永远设不上，而 bypass 设不上 = 新文档必然被页面 CSP（`default-src 'none'`）拦住。

**改法**：砍掉浏览器 ws 与 session 这一层，注入器只保留一条连接 —— 直接连 `/json/list` 里的 `webSocketDebuggerUrl`。bypass、`Runtime.addBinding`、`Page.addScriptToEvaluateOnNewDocument`、`Runtime.evaluate`、`Page.reload` 全走这一条；回复按 id 对上，不存在 sessionId 抢占。连上就 `Page.setBypassCSP`，把客户端注册进新文档脚本，冷文档（启动 3 分钟内）自动重载一次让新文档带着 bypass 起来；用户在打字（输入框有焦点）或文档超过 3 分钟时绝不自动重载，只挂胶囊。

**验收**（本机实测）：

1. 杀进程模拟注入器晚到 + 页面先建：新进程 1 秒内连上，日志 `probe 补注入` → `已重载修复（冷文档 age=5319ms，bypass=true）` → `修复结果：新文档已能连到宿主`，壁纸回来（video 3840x2160 播放中）。
2. 单条页面 ws 独立验证：`Page.enable` / `setBypassCSP` / `addBinding` / `addScriptToEvaluateOnNewDocument` / `evaluate` / `reload` 全部即时返回、无超时；重载后新文档 `fetch 127.0.0.1:9327` 从 `blocked` 变 `ok 200`，新文档脚本标记生效。
3. 自动重载有上限（单进程 4 次）与 5 分钟冷却，最近一次修复产出的文档不会再触发重载。

**注意**：本版只提交源码，安装包仍是 1.0.0 那次构建。

## 1.0.4 —— 客户端瘦身：2680 行 → 1893 行，行为不变

**问题**：`server/wallpaper-page.js` 一个文件 2680 行 / 134KB，同一件事往往写了两三份（面板玻璃的选择器清单两份、五个设置页各写一遍 build/sync、`render()` 里三段几乎一样的 img 创建），改一处要记得改三处。

**改法**（全部是去重与压缩，没有删功能）：

1. CSS 模板 368 行压到 103 行；用「声明集合比对」证明 419 条声明一条不少、关键元素计算样式逐字相同。
2. 玻璃选择器改成一张 `GLASS_TARGETS` 表，`enforceGlass` 与 `purgeInlineGlass` 共用同一份清单（以前是两份，漏一处就残留 inline 覆盖）。
3. 五个设置页共用一个 `box()` 构建器 + 一个 `syncBox()` 同步器；`addRangeRows()` 统一滑杆行。
4. `render()` 收敛成 video / slides / scene-web / image / preview 五支，图片创建抽成 `mediaEl` / `stillEl`。
5. 面板玻璃化三个函数共用 `glaze()`；监控器改成 `muts.some(...)` 单次扫描。
6. 注释只留「为什么」，删掉复述代码的那些。

**验证**：`npm test` 18 项通过；把新客户端就地注入运行中的页面后 `booted:true`、`err:""`、左上角按钮与面板在、设置面板 DOM 结构零差异、`aside/main/输入框/fab` 的计算样式与改动前逐字相同。

**注意**：本版只提交源码，安装包仍是 1.0.0 那次构建。

## 1.0.3 —— 修掉「一直重载」的死循环

**问题**：1.0.2 的自动修复会自己触发自己。页面上看到的是一遍遍重载，壁纸永远不出来，日志里每 9.5 秒一条「自动 bypass + 重载」。

**根因**：自动修的条件是「文档年龄 < 20 秒」。重载本身就会产出一个刚建的文档，正好满足这个条件 —— 于是重载 → 新文档 → 又满足条件 → 再重载。真正把圈转起来的第二只手是探测间隔算错了：`const fast = Date.now() - startedAt < 120000` 里的 `startedAt` 是单次探测的开始时间，永远算出 5 秒，本该是「进程启动 2 分钟内 5 秒、之后 15 秒」。

**改法**：

1. 修复前先看「这个文档是不是我上次 bypass 之后才建的」。是 → 说明 bypass 已经罩过它还是被拦，再重载没有意义，直接进 5 分钟冷却，只保留胶囊（用户点的那条路不受这个限制）。
2. 修复后不再拿自己的 `bypass=true` 当成功判据，改为等新文档真的落地（`performance.timeOrigin` 变化）再探测页面 fetch，只认 `ok`。以前是重载一受理就去 evaluate，读到的还是旧文档，必然「blocked」。
3. 探测间隔改用进程启动时间，不再用单次耗时。
4. 同一个 target 来了新 session 就接管旧的（以前「有就跳过」，新 session 永远拿不到 bypass 和 binding，日志满屏 `binding 注册失败：timeout`）。
5. 修复动作统一走页面自己的那条 session，不再另开一条 ws 干完就关 —— 另开的连接一关，target 上的 autoAttach session 就僵了。

**注意**：本版只提交源码，安装包仍是 1.0.0 那次构建。

## 1.0.2 —— 「点修复」100% 生效

**问题**：1.0.1 之后胶囊能出现了，但点它经常白点一次 —— 页面重载了，壁纸还是不出来；有时还要等十几秒才看出结果。

**根因**：胶囊点击只是 `location.reload()`。重载出来的新文档照样吃页面 CSP（`connect-src` 不含 `127.0.0.1:9327`），所以是碰运气。实测确认：`Page.setBypassCSP` 对已加载文档无效（before/after 都还是 `Failed to fetch`），但对**之后创建的文档**有效 —— 顺序必须是「先 bypass、再重载」，而页面自己没法先 bypass。

**改法**：

1. 胶囊点击改走 CDP binding（`Runtime.addBinding('__cwpeHost')`）把请求交给注入器；注入器收到后 `Page.setBypassCSP(true)` → `Page.reload`。实测从点击到壁纸回来 1.4 秒，连续两轮都成立。binding 不受页面 CSP 约束，页面里的 fetch 被拦也能用。
2. binding 不跨导航存活（重载后 `window.__cwpeHost` 变 undefined，实测），所以注入器在 `Page.loadEventFired` 上重新注册一次，并在探测循环里兜底补。
3. 冷启动自动修：文档年龄 < 20 秒（Codex 刚启动、没有 turn 在跑）时，注入器自己 bypass + 重载，用户什么都不用点。实测「页面先建、注入器晚到 400ms」的情形，1 秒恢复。
4. 胶囊即时出现：客户端自己的首次拉取失败就挂胶囊（不再等注入器下一轮探测，最多省 15 秒）。
5. 修掉 `Duplicate id in protocol request` / `timeout Runtime.addBinding` 那一串脏日志：session 命令和根命令现在共用一条 id 序列；同一个 target 不再被 autoAttach 和 getTargets 各挂一次（重复 session 发命令一律 timeout）。

**注意**：本版只提交源码，安装包仍是 1.0.0 那次构建。

## 1.0.1 —— 注入时机修复

**问题**：Codex 重启后壁纸没出来，按钮也不见了，`injector.log` 里只剩一串

```
reinstall -> "ERR Failed to fetch (127.0.0.1:9327)"
```

**根因**：注入器连上 CDP 的时间晚于 Codex 页面的创建时间。`Page.setBypassCSP` 只对 bypass 之后新建的文档生效，对已经加载完的文档无效；而旧注入器是在页面里 `fetch('/wallpaper-engine/client.js')` 再 `eval` —— 页面 CSP 是 `default-src 'none'`，这条请求直接被拦。两者叠加，注入器一旦晚到就永久失败，每隔几分钟重试一次、每次都失败，页面上连按钮都不出现。放大这个竞态的三处细节：`new WebSocket` 的 onopen 没有超时；`ws.onmessage` 里 `await preparePage` 堵住整条消息循环；`paused: !!waitingForDebugger || true` 恒真。

**改法**：

1. 注入载荷改成内联执行（`server/inject-payload.mjs`）——把客户端源码当字面量拼进表达式，走 `Runtime.evaluate` / `addScriptToEvaluateOnNewDocument`，不再经过页面网络，也不再依赖页面里的 `eval`（CSP 同样禁它）。载荷在执行前用 `vm.Script` 做语法自检，源码坏了退回旧加载器兜底。
2. 抢时序（`server/injector.mjs` 重写）——`Target.setAutoAttach`（`waitForDebuggerOnStart: true`）是连接后的第一条命令，页面一创建就被暂停在文档起点，bypass 和新文档脚本装好之后再放行，整条路径没有 `Page.reload`。ws 握手加 3 秒超时，`preparePage` 不再堵消息循环，`paused` 用真实值。
3. 兜底可见（`server/wallpaper-page.js`）——真的晚了半步时，客户端挂一枚「壁纸未加载 · 点此修复」的胶囊（`window.__CWPE_CSP_CHIP__`），点一下重载。重载会中断正在生成的回复，所以不做自动重载，只在你点了才动。
4. 单测（`tools/verify-inject-payload.mjs`，`npm test`）——vm 沙箱里钉住载荷的每条约束：可编译、换代先清状态、异常落 `__CWPE_INJECT_ERROR__`、载荷不含 `eval` / `new Function`、assetKey 转义。

**注意**：本版只提交源码修复，安装包仍是 1.0.0 那次构建，下一版一并重打。

## Codex++ 壁纸引擎 1.0.0

给 **Codex 桌面版**加一层壁纸和毛玻璃外观：视频 / 图片 / 场景壁纸铺在最下层，侧边栏、输入框、浮层面板全部半透明玻璃，圆角、模糊、透明度都能自己调。装完 Codex 左下角多一个壁纸按钮，所有设置都在里面。

### 下载

- **`cwpe-1.0.0-setup.exe`** —— 双击安装（推荐）。标准 Windows 向导：许可 → 安装位置 → 附加任务 → 进度 → 完成，装完出现在「设置 → 应用」里，可正常卸载。
- **`cwpe-1.0.0-win64.zip`** —— 便携版，解压即用，不写注册表；**包里也带了 `cwpe-1.0.0-setup.exe`**，只想下一次的话下这个就够。

两个都约 6MB，都不带 Node 运行时：安装时先找系统里的 Node 22+，没有就自动下载官方 win-x64 包（31MB，校验 SHA-256 后只取 `node.exe`）。

### 安装后

1. 第一次进 Codex 会弹教程：点「选择 Steam 目录」，选 `Steam\steamapps\workshop\content\431960`（Wallpaper Engine 创意工坊目录），刷新清单、连接壁纸库。
2. 不接 Steam 也能用：面板「壁纸 → 上传」直接放 mp4 / jpg / png。
3. 面板五个页签：壁纸（帧率 / 画质 / 视差 / 网格）、外观（壁纸·玻璃·圆角总开关、一键原生）、玻璃、圆角、对话。

### 需要

- Windows 10/11 x64
- Codex 桌面版（MSIX 版本）
- 可选：Wallpaper Engine（壁纸来源）、ffmpeg（「帧率 / 画质」抽帧功能，放到 `data\ffmpeg\`）

### 说明

本项目与 OpenAI、Codex、Wallpaper Engine 及其关联方没有任何关系，未获其授权或技术支持。完全免费、无广告、无付费版本，不收集任何数据。软件按「现状」提供，使用后果自负。代码以 MIT 发布。

和 Codex++ 的关系：**可选**。装了 Codex++ 就从 Codex++ 启动 Codex；没装也能用，守护进程会在 Codex 起来后自动补上调试端口。
