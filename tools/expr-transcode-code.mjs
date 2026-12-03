import fs from 'node:fs';
const p = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/client.js';
const L = fs.readFileSync(p, 'utf8').split('\n');
const show = (a, b) => { for (let i = a; i <= b; i++) console.log(i + ': ' + L[i - 1].trim().slice(0, 150)); };
console.log('--- media-info / transcode 判定 ---'); show(16080, 16125);
console.log('--- transcodedUrlFor / capNeedsTranscode ---');
L.forEach((l, i) => { if (/function transcodedUrlFor|function capNeedsTranscode/.test(l)) { show(i + 1, i + 16); } });
