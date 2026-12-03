const fs = require('fs');
const files = [
  'C:/Users/1/Desktop/cwpe-portable-20261130/server/wallpaper-page.js',
  'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/client.js',
];
for (const f of files) {
  const t = fs.readFileSync(f, 'utf8');
  const urls = [...new Set((t.match(/['"`]\/[a-z0-9\-/._?=&{}]*['"`]/gi) || []).map((s) => s.slice(1, -1)).filter((s) => s.length > 3))];
  console.log('=== ' + f.split('/').pop());
  console.log(urls.slice(0, 40).join('\n'));
}
