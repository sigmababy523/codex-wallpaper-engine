import fs from 'node:fs';
const file = process.argv[2] || 'data/radius-audit-before.json';
const t = fs.readFileSync(file, 'utf8');
const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
const g = new Map();
for (const r of j.rows) {
  const k = r.scope + ' | ' + r.pair;
  if (!g.has(k)) g.set(k, []);
  g.get(k).push(r);
}
for (const [, rs] of g) {
  const a = rs[0];
  console.log([a.scope, a.pair, 'R=' + a.R, 'stroke=' + a.stroke, 'pad=' + a.pad, 'd=' + a.d, 'B=' + a.B, 'r=' + a.r, 'Δ=' + a.delta, a.size.join('x'), 'corners=' + rs.map((x) => x.corner).join(',')].join('  '));
}
console.log('rows=' + j.total + ' pairs=' + g.size);