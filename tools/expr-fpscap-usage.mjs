import fs from 'node:fs';
const dir = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/dsh-plugin-wallpaper-engine/lib/';
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.js')) continue;
  const t = fs.readFileSync(dir + f, 'utf8');
  if (!t.includes('fpsCap')) continue;
  const lines = t.split('\n');
  console.log('=== ' + f);
  lines.forEach((l, i) => { if (l.includes('fpsCap')) console.log('  ' + (i + 1) + ': ' + l.trim().slice(0, 120)); });
}
