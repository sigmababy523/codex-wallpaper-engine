const fs = require('fs');
const dir = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/';
const t = fs.readFileSync(dir + 'steam-discovery.js', 'utf8');
const lines = t.split('\n');
lines.forEach((l, i) => { if (/steamapps|workshop|431960|libraryfolders|installDir|locateWallpaperEngine/.test(l)) console.log((i + 1) + ': ' + l.trim().slice(0, 150)); });
