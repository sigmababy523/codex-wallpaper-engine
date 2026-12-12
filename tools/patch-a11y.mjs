import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
let s = fs.readFileSync(p, 'utf8');
const rep = (from, to, tag) => {
  if (!s.includes(from)) throw new Error('anchor missing: ' + tag);
  s = s.replace(from, to);
};

// 桌面最小点击目标 28px
rep(`.cwpe-chip{padding: 4px 10px !important;`,
`.cwpe-chip{min-height: 28px !important;padding: 5px 10px !important;`, 'chip');

rep(`.cwpe-seg button{border: 0 !important;background: transparent !important;border-radius: 6px !important;padding: 4px 8px !important;`,
`.cwpe-seg button{border: 0 !important;background: transparent !important;border-radius: 6px !important;padding: 5px 8px !important;min-height: 26px !important;`, 'seg');

rep(`.cwpe-lhtabs .cwpe-libt{height: 20px !important;`, `.cwpe-lhtabs .cwpe-libt{min-height: 24px !important;height: 24px !important;`, 'libt h');

rep(`.cwpe-libt{display: inline-flex !important;`, `.cwpe-libt{min-height: 24px !important;display: inline-flex !important;`, 'libt min');

// 键盘焦点可见
rep(`.cwpe-tab[data-on="1"]{`, `.cwpe-panel button:focus-visible, .cwpe-panel input:focus-visible, .cwpe-panel select:focus-visible{outline: 2px solid rgba(255,255,255,.62) !important;outline-offset: 2px !important;}
.cwpe-tab[data-on="1"]{`, 'focus');

// 尊重系统的减少动态效果
rep(`.cwpe-libtabs{display: inline-flex !important;`,
`@media (prefers-reduced-motion: reduce){.cwpe-panel *, .cwpe-entry, .cwpe-tip, #cwpe-layer *{transition-duration: 1ms !important;animation-duration: 1ms !important;}}
.cwpe-libtabs{display: inline-flex !important;`, 'reduced motion');

fs.writeFileSync(p, s);
console.log('patched', s.length);