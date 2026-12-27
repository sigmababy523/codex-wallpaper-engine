# Codex 壁纸引擎（cwpe）

简体中文 | [English](#english)

把 Wallpaper Engine 接进 Codex 桌面版：订阅的动态壁纸铺在窗口底层，侧栏、消息气泡和输入框透出壁纸，圆角、模糊、透明度都能调。

![Codex 壁纸引擎界面示意](shots/hero.jpg)

> 图片为界面示意，演示壁纸取自作者自己的壁纸库。

## 核心功能

### 接入 Wallpaper Engine

- 自动识别常见 Steam 安装位置和其他 Steam 库；也可以手动选择 Steam 目录或 `steamapps\workshop\content\431960`。
- 直接读取已订阅壁纸，视频、场景、图片、网页四类都会列出来；不内置、不分发壁纸资源。
- 刷新、按类型与分级筛选、收藏，选中即生效；支持上一张 / 暂停 / 下一张。
- 视频壁纸可调帧率和画质；场景壁纸可调抗锯齿、渲染倍率、后处理和纹理分辨率。
- 支持壁纸自带属性（时间、日期、雪花、镜头抖动等），以及鼠标视差、裁剪和重命名。
- 没装 Wallpaper Engine 也能用：上传 MP4（≤60 秒、≤100 MB）或 JPG / PNG（≤50 MB），上传后可裁剪。

### 内置 Wallhaven 搜图

- 面板新增 Wallhaven 页签：关键词搜索，只展示 SFW 内容。
- 16:9 双列卡片，支持翻页和输入页码跳转。
- 点击「下载」即可保存到「我的」壁纸并切换为当前壁纸。
- 换壁纸后，玻璃和强调色会跟随壁纸自动取色。

![Wallhaven 搜图](shots/wallhaven.jpg)

## 全部功能一览

| 模块 | 功能 |
|---|---|
| 壁纸来源 | Wallpaper Engine 订阅；Wallhaven 下载；上传 MP4 / JPG / PNG |
| 画面 | 上一张 / 暂停 / 下一张、裁剪、鼠标视差、视频帧率与画质、场景画质、壁纸属性 |
| 外观 | 铺壁纸 / 玻璃填充 / 圆角开关；一键原生；玻璃透明色、透明度、雾化、保真度；消息气泡和输入框单独设置；四组圆角 |
| 壁纸库 | 类型与分级筛选、收藏、上传、重命名、刷新、移除 |
| 其他 | 简体中文 / English 界面与安装语言选择、更新提示与说明双语、深色 / 浅色背景提示、自动检查更新、后台下载更新、更新说明弹窗、文字反馈 |

![原生外观与液态玻璃对比](shots/native-vs-glass.jpg)

![玻璃设置](shots/glass.jpg)

![外观和圆角设置](shots/look-radius.jpg)

## 下载与安装

[下载最新版](https://github.com/sigmababy523/codex-wallpaper-engine/releases/latest) · [完整更新说明](RELEASE_NOTES.md) · [English release notes](RELEASE_NOTES.en.md)

- 单个安装包，约 8 MB；安装和卸载都在里面。
- 安装程序提供 **简体中文 / English** 语言选择：安装与卸载向导跟随所选语言；选择 English 后，客户端面板、内置更新页、更新提示和发布说明都以英文显示（英文说明暂取不到时回退中文）。
- 支持 Windows 10/11 x64，需先安装 Codex 桌面版（MSIX）。
- 安装时自动检测 Node 22+，没有会自动下载；可勾选开机自启、安装后启动 Codex 和桌面快捷方式。
- 默认安装到 `C:\Program Files\CodexWallpaper`。

## 开始使用

1. 双击安装包，选择安装语言（简体中文 / English），按向导完成安装。
2. 启动 Codex，点击顶栏右侧的壁纸入口。
3. 选择 Steam 目录 → 刷新 → 连接壁纸库 → 选一张壁纸。

面板分为 **壁纸、外观、玻璃、圆角** 四个页签。每个滑杆末尾都有重置按钮，点一下回到推荐值。

## 还原与卸载

- **暂时还原**：面板「外观 → 一键原生」，壁纸层撤走，界面回到原装样子；再点「回到壁纸」即可恢复。
- **卸载**：从 Windows 设置、开始菜单，或再次运行安装包里的卸载入口；卸载时会询问是否保留配置和缓存。
- 安装不会修改 Codex 本体安装包；壁纸与玻璃样式在运行时注入。会创建开机自启计划任务（`CodexPP-Supervisor`），并为 Codex 添加本地回环访问豁免。

## 兼容性

支持 Codex 桌面版，也适配 Codex++。

## 常见问题

- **找不到壁纸入口？** 重启一次 Codex。
- **视频是黑的？** 换成 H.264 编码的 MP4 试试。
- **觉得卡？** 在面板里降低画质或帧率，或直接暂停壁纸。
- **只想改圆角？** 在「外观」里只开圆角开关即可。

## 许可

源代码以 [MIT](LICENSE) 发布。本项目与 OpenAI、Codex、Wallpaper Engine 无关联，未获其授权；不收费、无广告，不收集账号信息；「提建议」只转发你填写的正文。

壁纸素材来自你自己的 Wallpaper Engine 库、你的上传或 Wallhaven 公开搜索。

## English

**Codex Wallpaper Engine (cwpe)** puts your Wallpaper Engine wallpapers behind the Codex desktop app, with adjustable glass transparency, blur and corner radius. No wallpaper files are bundled.

[Download the latest release](https://github.com/sigmababy523/codex-wallpaper-engine/releases/latest) · [English release notes](RELEASE_NOTES.en.md)

- One installer for Windows 10/11 x64 (Codex desktop app required). Choose **English** in the installer; the panel, update page and release notes then use English (English notes fall back to Chinese if they cannot be fetched).
- Run the installer, start Codex, click the wallpaper button on the right side of the top bar, then choose your Steam folder → Refresh → Connect library → pick a wallpaper.
- For full documentation, see the Chinese section above.

Source code: [MIT](LICENSE). Not affiliated with OpenAI, Codex or Wallpaper Engine.
