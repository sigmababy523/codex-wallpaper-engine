param(
  [Parameter(Mandatory = $true)][string]$Aumid,
  [string]$Arguments = ''
)
# 用 Windows 官方的 AppX 激活接口启动应用（等同于点开始菜单图标），
# 参数原样带进命令线 —— 「带调试端口 + 仍然是本体实例」只有这一条正路。
# 直接跑 WindowsApps 里的 exe 会绕开激活：没有包身份，用户点图标时会另起实例，
# 还会弹 "Connection for host ID local not found"。

$ErrorActionPreference = 'Stop'

if (-not ('CwpeAppx' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IApplicationActivationManager
{
    int ActivateApplication(
        [MarshalAs(UnmanagedType.LPWStr)] string appUserModelId,
        [MarshalAs(UnmanagedType.LPWStr)] string arguments,
        int options,
        out uint processId);
    int ActivateForFile(
        [MarshalAs(UnmanagedType.LPWStr)] string appUserModelId,
        IntPtr itemArray,
        [MarshalAs(UnmanagedType.LPWStr)] string verb,
        out uint processId);
    int ActivateForProtocol(
        [MarshalAs(UnmanagedType.LPWStr)] string appUserModelId,
        IntPtr itemArray,
        out uint processId);
}

public static class CwpeAppx
{
    // AO_NONE = 0
    public static string Activate(string aumid, string arguments)
    {
        Type t = Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C"));
        object inst = Activator.CreateInstance(t);
        IApplicationActivationManager mgr = (IApplicationActivationManager)inst;
        uint processId;
        int hr = mgr.ActivateApplication(aumid, arguments ?? string.Empty, 0, out processId);
        if (hr < 0) return "ERR 0x" + hr.ToString("X8");
        return "OK " + processId;
    }
}
'@
}

Write-Output ([CwpeAppx]::Activate($Aumid, $Arguments))