import fs from 'node:fs';

const p = 'server/wallpaper-page.js';
const src = fs.readFileSync(p, 'utf8');
const lines = src.split('\n');

const anchors = [
  '[class*="ComposerLayoutRoot"]{background: transparent',
  '[class*="surface-nr8PSS"]{background: transparent',
  ':is([class*="ComposerLayoutRoot"], [class*="ComposerFooter"]) [class*="overflow-clip"]{',
  ':is([class*="overflow-clip"][class*="text-default"], [class*="overflow-clip"][class*="min-w-0"]){',
  ':is( [class*="ComposerRegion"], [class*="ComposerPosition"], [class*="ComposerChrome"], [class*="ComposerFooter"], [class*="home-composer-layout"] ){',
  ':has([class*="ComposerLayoutBody"]){background-color: transparent',
  ':has([class*="ComposerLayoutBody"])::before,',
  '[class*="ComposerLayoutBody"]{background: ${cBg}',
  '[class*="ComposerLayoutBody"]::after{content: ""',
  'html.cwpe-switching.cwpe-glass',
];

const moved = [];
const keep = [];
for (const line of lines) {
  if (anchors.some((a) => line.includes(a))) {
    if (!moved.includes(line)) moved.push(line);
    continue;
  }
  keep.push(line);
}
if (moved.length !== anchors.length) {
  console.error('anchor mismatch: moved', moved.length, 'want', anchors.length);
  for (const a of anchors) if (!moved.some((l) => l.includes(a))) console.error('  missing:', a);
  process.exit(1);
}

const body = keep.join('\n');
const cBgLine = '    const cBg = `rgba(${rgb}, ${cAlpha.toFixed(3)})`;';
if (body.indexOf(cBgLine) < 0) { console.error('cBg anchor missing'); process.exit(1); }

const composerConst = [
  cBgLine,
  '    // 输入框玻璃整块在这里：关掉时连「清底」一起撤，原生表面才回得来。',
  "    const composerCss = c.cwpeGlassComposer === false ? '' : `",
  ...moved,
  '`;',
].join('\n');

let out = body.replace(cBgLine, composerConst);

const endMarker = '\n.cwpe-tut-note{margin-top: 14px !important;';
const at = out.indexOf(endMarker);
if (at < 0) { console.error('template tail anchor missing'); process.exit(1); }
out = out.slice(0, at) + '\n${composerCss}' + out.slice(at);

fs.writeFileSync(p, out);
console.log('moved', moved.length, 'rules; size', out.length);