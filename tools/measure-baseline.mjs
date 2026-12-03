import { execFileSync } from 'node:child_process';
const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const sample = () => {
  const script = [
    "$p = Get-Process ChatGPT -ErrorAction SilentlyContinue;",
    "if (-not $p) { '0 1'; exit }",
    "$t = 0.0; foreach ($x in $p) { $t += $x.TotalProcessorTime.TotalMilliseconds }",
    "$c = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors;",
    "\"$t $c\"",
  ].join(' ');
  const out = execFileSync(ps, ['-NoProfile', '-Command', script]).toString().trim().split(/\s+/);
  return { ms: Number(out[0]) || 0, cores: Number(out[1]) || 1 };
};
const a = sample();
await new Promise((r) => setTimeout(r, 10000));
const b = sample();
console.log('baseline (当前状态) CPU: ' + (((b.ms - a.ms) / 10000 / b.cores) * 100).toFixed(2) + '% of ' + b.cores + ' cores');
