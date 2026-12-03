const fs = require('fs');
const dir = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/';
for (const f of ['serve.js', 'index.js', 'steam-discovery.js', 'upload-dir.js', 'we-assets.js']) {
  const t = fs.readFileSync(dir + f, 'utf8');
  const routes = [...new Set((t.match(/['"`]\/(upload-dir|we-assets-dir|cache-dir|settings|inventory|we-install|wallpaper-engine)[a-z0-9\-\/._]*['"`]/gi) || []))];
  console.log('=== ' + f + ' -> ' + routes.join(', '));
}
