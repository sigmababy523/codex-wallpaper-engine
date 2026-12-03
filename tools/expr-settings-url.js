const fs = require('fs');
const p = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/wallpaper-page.js';
const t = fs.readFileSync(p, 'utf8');
const lines = t.split('\n');
lines.forEach((l, i) => {
  if (l.includes('/wallpaper-engine/settings') || l.includes('saveSettings') || l.includes('patchSettings')) {
    console.log((i + 1) + ': ' + l.trim());
  }
});
