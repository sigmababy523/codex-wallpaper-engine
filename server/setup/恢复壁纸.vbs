' 从「原生态」切回壁纸：通知本机宿主解除原生态 latch，注入器随后重新注入。
Option Explicit
Dim http, port, ok, status
port = 9327
On Error Resume Next
Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
http.setTimeouts 3000, 3000, 3000, 3000
http.Open "POST", "http://127.0.0.1:" & port & "/cwpe/native", False
http.SetRequestHeader "Content-Type", "application/json"
http.Send "{""on"":false}"
If Err.Number <> 0 Then
  MsgBox "没能连上壁纸引擎宿主（127.0.0.1:" & port & "）。" & vbCrLf & vbCrLf & _
         "请先用「Codex（带壁纸）」启动一次，等它起来后再点这个快捷方式。", 48, "Codex 壁纸引擎"
Else
  status = http.Status
  If status >= 200 And status < 300 Then
    MsgBox "已切回壁纸模式。" & vbCrLf & vbCrLf & _
           "几秒内当前 Codex 窗口会恢复壁纸；没出现的话切一下窗口或重新打开。", 64, "Codex 壁纸引擎"
  Else
    MsgBox "宿主返回 HTTP " & status & "，壁纸模式没有切换。", 16, "Codex 壁纸引擎"
  End If
End If
