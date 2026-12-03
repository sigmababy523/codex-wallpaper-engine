const fs = require('fs');
const p = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/steam-discovery.js';
const t = fs.readFileSync(p, 'utf8');
const lines = t.split('\n');
lines.forEach((l, i) => { if (/process\.env|STEAM_PROBE_DIRS|DSH_WE_/.test(l)) console.log((i + 1) + ': ' + l.trim().slice(0, 140)); });
