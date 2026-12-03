import fs from 'node:fs';
const dir = 'C:/Users/1/Desktop/cwpe-portable-20261130/server/node_modules/';
const roots = ['dsh-plugin-wallpaper-engine/lib', 'dsh-plugin-wallpaper-engine-media-bridge/lib'];
for (const r of roots) {
  const abs = dir + r;
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) {
    if (!f.endsWith('.js')) continue;
    const t = fs.readFileSync(abs + '/' + f, 'utf8');
    const hits = [...t.matchAll(/path:\s*['"]([^'"]*(media-info|transcod)[^'"]*)['"]/g)].map((m) => m[1]);
    const kind = [...t.matchAll(/(kind:\s*['"](exact|prefix)['"][^}]*path:\s*['"]([^'"]+)['"])/g)].map((m) => m[2]);
    if (hits.length || kind.some((k) => /media|transcod/.test(k))) {
      console.log('=== ' + r + '/' + f);
      if (hits.length) console.log('  media routes: ' + [...new Set(hits)].join(', '));
      const interesting = [...new Set(kind)].filter((k) => /media|transcod|progress/.test(k));
      if (interesting.length) console.log('  routes: ' + interesting.join(', '));
    }
  }
}
