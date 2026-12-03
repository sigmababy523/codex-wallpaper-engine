param([string]$Filter = "ChatGPT|Codex")
# 枚举顶层窗口（不依赖 MainWindowHandle），看 Codex 窗口到底还在不在。
$sig = @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static System.Collections.Generic.List<string> List() {
    var outp = new System.Collections.Generic.List<string>();
    EnumWindows((h, l) => {
      var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
      var cn = new StringBuilder(256); GetClassName(h, cn, 256);
      uint pid; GetWindowThreadProcessId(h, out pid);
      outp.Add(h.ToInt64() + "|" + pid + "|" + (IsWindowVisible(h) ? "vis" : "hid") + "|" + (IsIconic(h) ? "min" : "norm") + "|" + cn + "|" + sb);
      return true;
    }, IntPtr.Zero);
    return outp;
  }
}
'@
Add-Type -TypeDefinition $sig
[Win]::List() | Where-Object { $_ -match $Filter }