import { execFileSync } from "node:child_process";
const PS = process.env.SystemRoot + "\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
try {
  const out = execFileSync(PS, ["-NoProfile","-Command","CheckNetIsolation.exe LoopbackExempt -s 2>&1 | Out-String"], { encoding: "utf8", windowsHide: true, timeout: 15000 });
  console.log("len=" + out.length, "hasPkg=" + out.includes("OpenAI.Codex_2p2nqsd0c76g0"));
  console.log(JSON.stringify(out.slice(0, 200)));
} catch (e) { console.log("ERR", String(e.message).slice(0,150)); }
