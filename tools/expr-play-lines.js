const fs = require('fs');
const L = fs.readFileSync('C:/Users/1/Desktop/cwpe-portable-20261130/server/wallpaper-page.js', 'utf8').split('\n');
L.forEach((l, i) => {
  if (/buildWallBox|cwpe-play|syncPlayBtn|function togglePlay|state\.paused|playBar|play-bar/.test(l)) console.log((i + 1) + ': ' + l.trim().slice(0, 130));
});
