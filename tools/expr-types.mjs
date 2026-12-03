const r = await fetch('http://127.0.0.1:9327/wallpaper-engine/inventory').catch(() => null);
if (r && r.ok) {
  const j = await r.json();
  const types = {};
  for (const w of j.wallpapers || []) types[w.type] = (types[w.type] || 0) + 1;
  console.log(JSON.stringify(types));
} else console.log('host down');
