import { execFileSync } from 'node:child_process';
const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const sample = () => {
  const s = ["$p = Get-Process ChatGPT -ErrorAction SilentlyContinue;", "if (-not $p) { '0 1'; exit }",
    "$t = 0.0; foreach ($x in $p) { $t += $x.TotalProcessorTime.TotalMilliseconds }",
    "$c = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors;", "\"$t $c\""].join(' ');
  const o = execFileSync(ps, ['-NoProfile', '-Command', s]).toString().trim().split(/\s+/);
  return { ms: Number(o[0]) || 0, cores: Number(o[1]) || 1 };
};
const secs = Number(process.argv[2] || 10);
const a = sample();
await new Promise((r) => setTimeout(r, secs * 1000));
const b = sample();
console.log((((b.ms - a.ms) / (secs * 1000) / b.cores) * 100).toFixed(2));
