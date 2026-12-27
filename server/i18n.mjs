/**
 * 界面语言：安装时写入 data/ui-language.txt，默认简体中文。
 *
 * 取值只认 zh / en；其它内容一律回落到 zh。开发或测试用 CWPE_UI_LANG
 * 覆盖文件（读取优先级：环境变量 > 安装文件 > zh）。
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const UI_LANGUAGE_FILE = join(ROOT_DIR, 'data', 'ui-language.txt');

export function normalizeUiLanguage(value) {
  const lang = String(value || '').trim().toLowerCase();
  if (lang === 'en' || lang === 'en-us' || lang === 'en-gb' || lang === 'english') return 'en';
  if (lang === 'zh' || lang === 'zh-cn' || lang === 'zh-hans' || lang === 'cn' || lang === 'chinese') return 'zh';
  return '';
}

let fileLangCache = { sig: '', lang: 'zh' };

export function getUiLanguage() {
  const fromEnv = normalizeUiLanguage(process.env.CWPE_UI_LANG);
  if (fromEnv) return fromEnv;
  try {
    const st = statSync(UI_LANGUAGE_FILE);
    const sig = `${st.mtimeMs}:${st.size}`;
    if (sig === fileLangCache.sig) return fileLangCache.lang;
    const fromFile = normalizeUiLanguage(readFileSync(UI_LANGUAGE_FILE, 'utf8'));
    fileLangCache = { sig, lang: fromFile || 'zh' };
    return fileLangCache.lang;
  } catch {
    fileLangCache = { sig: '', lang: 'zh' };
  }
  return 'zh';
}

/** 按当前界面语言取文案。 */
export function ui(zh, en) {
  return getUiLanguage() === 'en' ? en : zh;
}
