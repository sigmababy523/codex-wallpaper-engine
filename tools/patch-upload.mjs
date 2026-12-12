import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');
const must = (needle, label) => { if (!s.includes(needle)) throw new Error('missing: ' + label); };

if (!s.includes('data-act="allon"')) {
  console.log('already patched; skipping');
  process.exit(0);
}

// 1) 工具栏：模式开关在外观页首，这里只留刷新/连接库
const oldActions = `          <div class="cwpe-actions">
            <button class="cwpe-tbtn" data-act="allon">全部开启</button>
            <button class="cwpe-tbtn" data-act="native">一键原生</button>
            <button class="cwpe-tbtn" data-act="refresh">刷新</button>
            <button class="cwpe-tbtn" data-act="connlib" id="cwpe-connlib">连接库</button>
          </div>`;
const newActions = `          <div class="cwpe-actions">
            <button class="cwpe-tbtn" data-act="refresh">刷新</button>
            <button class="cwpe-tbtn" data-act="connlib" id="cwpe-connlib">连接库</button>
          </div>`;
must(oldActions, 'actions');
s = s.replace(oldActions, newActions);

// 2) 库头：全部/收藏/上传 挪到「壁纸库」标题行右侧
const oldHead = `          <div class="cwpe-lh1"><span class="cwpe-sec">壁纸库</span><span class="cwpe-libn" id="cwpe-libn">0</span></div>
          <div class="cwpe-lh2">
            <label class="cwpe-search"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="5.2" cy="5.2" r="3.6"/><path d="M8 8l2.6 2.6"/></svg><input id="cwpe-q" type="search" placeholder="搜索壁纸" autocomplete="off" spellcheck="false"></label>
            <button class="cwpe-tbtn cwpe-filterbtn" data-act="filter" id="cwpe-filterbtn" title="筛选" aria-label="筛选"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M1.4 3h9.2M2.8 6h6.4M4.4 9h3.2"/></svg></button>
          </div>
          <div class="cwpe-lhtabs">
            <button class="cwpe-libt" data-lib="all">全部<i class="cwpe-libn" id="cwpe-alln">0</i></button>
            <button class="cwpe-libt" data-lib="fav">收藏<i class="cwpe-libn" id="cwpe-favn">0</i></button>
            <button class="cwpe-libt" data-lib="up">上传<i class="cwpe-libn" id="cwpe-upn">0</i></button>
          </div>`;
const newHead = `          <div class="cwpe-lh1"><span class="cwpe-sec">壁纸库</span><span class="cwpe-libn" id="cwpe-libn">0</span>
            <div class="cwpe-lhtabs">
              <button class="cwpe-libt" data-lib="all">全部<i class="cwpe-libn" id="cwpe-alln">0</i></button>
              <button class="cwpe-libt" data-lib="fav">收藏<i class="cwpe-libn" id="cwpe-favn">0</i></button>
              <button class="cwpe-libt cwpe-upbtn" data-lib="up" title="上传 / 已上传的壁纸"><i class="cwpe-libn" id="cwpe-upn">0</i>上传</button>
            </div>
          </div>
          <div class="cwpe-lh2">
            <label class="cwpe-search"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="5.2" cy="5.2" r="3.6"/><path d="M8 8l2.6 2.6"/></svg><input id="cwpe-q" type="search" placeholder="搜索壁纸" autocomplete="off" spellcheck="false"></label>
            <button class="cwpe-tbtn cwpe-filterbtn" data-act="filter" id="cwpe-filterbtn" title="筛选" aria-label="筛选"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M1.4 3h9.2M2.8 6h6.4M4.4 9h3.2"/></svg></button>
          </div>`;
must(oldHead, 'lib head');
s = s.replace(oldHead, newHead);

// 3) 补丁 CSS：标签容器靠右、上传标签反序、面板滚动条不占宽度
const cssAnchor = '.cwpe-lh2{';
if (!s.includes(cssAnchor)) throw new Error('lh2 css missing');
s = s.replace(cssAnchor, `.cwpe-lhtabs{margin-left: auto !important;display: flex !important;align-items: center !important;gap: 1px !important;padding: 1px !important;border-radius: 8px !important;background: rgba(255,255,255,.03) !important;}
.cwpe-lhtabs .cwpe-libt{height: 20px !important;padding: 0 6px !important;font-size: 11px !important;}
.cwpe-upbtn .cwpe-libn{margin-left: 0 !important;margin-right: 3px !important;}
.cwpe-lh2{`);

const paneAnchor = '.cwpe-pane{display: flex !important;';
if (s.includes(paneAnchor)) {
  s = s.replace(paneAnchor, '.cwpe-pane{scrollbar-width: none !important;display: flex !important;');
} else {
  throw new Error('pane css missing');
}

fs.writeFileSync(p, s);
console.log('ok', s.length);