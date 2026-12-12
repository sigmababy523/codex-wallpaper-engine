import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');

const a = "  function bindEntryTip(b) {\n    // 用属性绑定，后注入的那一代直接覆盖，避免旧一代的闭包抢走点击/悬停\n    b.onclick";
const a2 = "  function bindEntryTip(b) {\n    // 用属性绑定，后注入的那一代直接覆盖，避免旧一代的闭包抢走点击/悬停\n    b.dataset.gen = String(GEN);\n    b.onclick";
if (!s.includes(a)) throw new Error('bind anchor missing');
s = s.replace(a, a2);

const c = "    let b = document.querySelector('.cwpe-entry');\n    if (!b) {";
const c2 = "    let b = document.querySelector('.cwpe-entry');\n    if (b && b.dataset.gen !== String(GEN)) { b.remove(); b = null; }\n    if (!b) {";
if (!s.includes(c)) throw new Error('ensure anchor missing');
s = s.replace(c, c2);

fs.writeFileSync(p, s);
console.log('patched', s.length);