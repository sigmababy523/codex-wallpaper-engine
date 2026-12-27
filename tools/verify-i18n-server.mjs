// 服务端双语文案验证：更新说明（中文/英文/标记块/旧格式兼容）、更新页 HTML、上传重命名错误、更新辅助程序语言参数。
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { releaseNotes, releaseInfo, localReleaseNotes, updateStatus, checkUpdate } from '../server/updates.mjs';
import { updatePageHtml } from '../server/update-page.mjs';
import { renameUploadMeta } from '../server/upload-meta.mjs';

const CJK = /[\u4e00-\u9fff]/;

const zhTitle = 'v9.9.9 · 测试版本';
const zhBody = '<!-- cwpe-lang:zh -->\n' + zhTitle + '\n- 中文要点\n<!-- /cwpe-lang:zh -->';
const enBody = '<!-- cwpe-lang:en -->\n' + zhTitle + '\n- English point\n<!-- /cwpe-lang:en -->';

// 1. 标记块：明确指定 lang 参数
const both = releaseNotes(zhBody + '\n' + enBody, 'zh');
assert.match(both, /中文要点/);
assert.doesNotMatch(both, /English point/);
const bothEn = releaseNotes(zhBody + '\n' + enBody, 'en');
assert.match(bothEn, /English point/);
assert.doesNotMatch(bothEn, /中文要点/);
assert.ok(!bothEn.includes('v9.9.9'), '标题行应被去掉');

// 2. 英文块缺失时回退中文块
assert.match(releaseNotes(zhBody, 'en'), /中文要点/);

// 3. 旧格式（无标记）整段按旧逻辑处理
const legacy = releaseNotes('v1.2.3 · 标题\n- **加粗** 与 `code`\n- 第二条', 'en');
assert.ok(legacy.includes('• 加粗 与 code'));
assert.ok(legacy.includes('• 第二条'));

// 4. 截断保持 4000
assert.equal(releaseNotes('x'.repeat(5000), 'zh').length, 4000);

// 5. 环境变量实时生效（不缓存）
process.env.CWPE_UI_LANG = 'zh';
const zhNotes = releaseNotes(zhBody + '\n' + enBody);
assert.match(zhNotes, /中文要点/);
process.env.CWPE_UI_LANG = 'en';
const enNotes = releaseNotes(zhBody + '\n' + enBody);
assert.match(enNotes, /English point/);

// 6. releaseInfo 的 notes 跟随当前语言
const asset = {
  name: 'cwpe-9.9.9-setup.exe', state: 'uploaded', size: 123,
  browser_download_url: 'https://github.com/sigmababy523/codex-wallpaper-engine/releases/download/v9.9.9/cwpe-9.9.9-setup.exe',
};
const release = { tag_name: 'v9.9.9', assets: [asset], body: zhBody + '\n' + enBody };
assert.match(releaseInfo(release, '1.0.0').notes, /English point/);
process.env.CWPE_UI_LANG = 'zh';
assert.match(releaseInfo(release, '1.0.0').notes, /中文要点/);

// 7. localReleaseNotes / updateStatus.releaseNotes 跟随当前语言
process.env.CWPE_UI_LANG = 'en';
const localEn = localReleaseNotes();
process.env.CWPE_UI_LANG = 'zh';
const localZh = localReleaseNotes();
assert.equal(typeof localEn, 'string');
assert.equal(typeof localZh, 'string');
assert.equal(updateStatus().releaseNotes, localZh);
process.env.CWPE_UI_LANG = 'en';
assert.equal(updateStatus().releaseNotes, localEn);
if (localEn && localZh && !CJK.test(localEn)) assert.ok(localEn.length > 0);

// 8. 更新页 HTML：按服务端生成语言输出
process.env.CWPE_UI_LANG = 'en';
const pageEn = updatePageHtml();
assert.match(pageEn, /<html lang="en">/);
assert.match(pageEn, /Codex Wallpaper Engine · Update/);
assert.ok(!CJK.test(pageEn), '英文页不应出现中文');
assert.ok(!pageEn.includes('正在'), '英文页不应有中文状态');
assert.match(pageEn, /Start update/);
process.env.CWPE_UI_LANG = 'zh';
const pageZh = updatePageHtml();
assert.match(pageZh, /<html lang="zh-CN">/);
assert.match(pageZh, /Codex 壁纸引擎 · 更新/);
assert.match(pageZh, /开始更新/);

// 9. upload-meta 错误消息双语
const dir = mkdtempSync(join(tmpdir(), 'cwpe-i18n-'));
try {
  process.env.CWPE_UI_LANG = 'en';
  await assert.rejects(renameUploadMeta(dir, 'up-a1', '   '), /Name cannot be empty/);
  await assert.rejects(renameUploadMeta(dir, 'up-a1', 'x'), /This uploaded wallpaper was not found/);
  process.env.CWPE_UI_LANG = 'zh';
  await assert.rejects(renameUploadMeta(dir, 'up-a1', '   '), /名称不能为空/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// 10. 更新辅助程序启动安装器时带 /LANG=<安装语言>
const helper = readFileSync(new URL('../server/update-helper.mjs', import.meta.url), 'utf8');
assert.match(helper, /\/LANG=\$\{getUiLanguage\(\)\}/);

// 11. 新格式 release：正文只放中文，英文说明来自 cwpe-<ver>-notes.json 附件
{
  const realFetch = globalThis.fetch;
  const calls = [];
  const rel = {
    tag_name: 'v9.9.9',
    assets: [asset, {
      name: 'cwpe-9.9.9-notes.json', state: 'uploaded', size: 80,
      browser_download_url: 'https://example.test/cwpe-9.9.9-notes.json',
    }],
    body: zhTitle + '\n- 中文要点',
  };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/releases/latest')) return new Response(JSON.stringify(rel), { status: 200 });
    if (String(url).includes('-notes.json')) return new Response(JSON.stringify({
      zh: zhTitle + '\n- 中文要点', en: zhTitle + '\n- English point',
    }), { status: 200 });
    throw new Error('unexpected fetch ' + url);
  };
  try {
    process.env.CWPE_UI_LANG = 'en';
    const info = await checkUpdate();
    assert.match(info.notes, /English point/);
    assert.ok(!info.notes.includes('中文要点'));
    assert.ok(calls.some((u) => u.includes('-notes.json')), '英文界面应读取说明附件');
    assert.equal(info.notes.includes('cwpe-lang'), false);
  } finally {
    globalThis.fetch = realFetch;
    process.env.CWPE_UI_LANG = 'zh';
  }
}

console.log('Server i18n checks passed');
