import { execFileSync } from 'node:child_process';
const script = [
  "$p = Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" -ErrorAction SilentlyContinue |",
  "  Where-Object { $_.CommandLine -notlike '*--type=*' } | Select-Object -First 1",
  'if (-not $p) { "" ; exit }',
  '$age = [int]((Get-Date) - $p.CreationDate).TotalSeconds',
  '"$($p.ProcessId) $age"',
].join('\n');
try {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 12000 });
  console.log('OK:', JSON.stringify(out.trim()));
} catch (e) {
  console.log('ERR:', String(e.message).slice(0, 300));
  console.log('STDERR:', String(e.stderr || '').slice(0, 400));
}


