const fs = require('fs');
const L = fs.readFileSync('C:/Users/1/Desktop/cwpe-portable-20261130/server/wallpaper-page.js', 'utf8').split('\n');
const hits = [];
L.forEach((l, i) => {
  if (/function startParallax|function onParallax|function syncPlayBtn|function togglePause|state\.paused|requestAnimationFrame|function render\(|function startParallax/.test(l)) hits.push((i + 1) + ': ' + l.trim());
});
console.log(hits.join('\n'));
