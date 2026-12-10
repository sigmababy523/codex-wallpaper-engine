; cwpe 安装包（Inno Setup 6）
; 这就是 B 站/微信/网易云那类安装包的同类做法：一个 exe 里装文件 + 脚本，
; 打开后是向导（欢迎 → 许可 → 目录 → 选项 → 安装进度 → 完成），
; 装完在「应用和功能」里出现条目，自带卸载器。
;
; 编译：ISCC.exe installer\cwpe.iss
; 带版本（build-release.mjs 就是这么调的）：
;   ISCC.exe /DAppVersion=1.0.12 /DPayload=E:\...\release\cwpe-1.0.12-win64 installer\cwpe.iss
; 产物：release\cwpe-<AppVersion>-setup.exe

#define AppName "Codex 壁纸引擎"
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppPublisher "cwpe"
#ifndef Payload
  #define Payload "..\release\cwpe-1.0.0-win64"
#endif

[Setup]
AppId={{5D1B7C2A-9E44-4F61-9A3B-7C0E5A2D1F88}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\CodexWallpaper
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=no
DisableWelcomePage=no
UsePreviousAppDir=yes
LicenseFile=license.txt
PrivilegesRequired=admin
ArchitecturesInstallIn64BitMode=x64compatible
ArchitecturesAllowed=x64compatible
OutputDir=..\release
OutputBaseFilename=cwpe-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
WizardImageFile=wizard.bmp
WizardSmallImageFile=wizard-small.bmp
WizardImageStretch=yes
UninstallDisplayName={#AppName}
Uninstallable=yes
UninstallDisplayIcon={app}\server\setup\启动Codex.vbs
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "cn"; MessagesFile: "ChineseSimplified.isl"

[Tasks]
Name: "autostart"; Description: "开机自启（推荐，关掉的话每次开机要手动跑一次）"; Flags: checkedonce
Name: "startcodex"; Description: "安装完成后启动 Codex"; Flags: checkedonce
Name: "desktopicon"; Description: "创建「Codex（带壁纸）」桌面快捷方式"; Flags: unchecked

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Dirs]
Name: "{app}\data"; Permissions: users-modify
Name: "{app}\data\ffmpeg"; Permissions: users-modify
Name: "{app}\cache"; Permissions: users-modify

[Icons]
Name: "{group}\Codex（带壁纸）"; Filename: "{app}\server\setup\启动Codex.vbs"; WorkingDir: "{app}"
Name: "{group}\卸载 {#AppName}"; Filename: "{uninstallexe}"
Name: "{app}\卸载 {#AppName}"; Filename: "{uninstallexe}"; WorkingDir: "{app}"
Name: "{autodesktop}\Codex（带壁纸）"; Filename: "{app}\server\setup\启动Codex.vbs"; WorkingDir: "{app}"; Tasks: desktopicon

[UninstallDelete]
Type: files; Name: "{app}\*.lnk"
Type: files; Name: "{app}\*.log"
Type: filesandordirs; Name: "{app}\runtime"
Type: files; Name: "{app}\install.log"

[Code]
var
  BootCode: Integer;
  UninstallBtn: TNewButton;

// 安装窗口左下的「卸载」：直接调安装目录里 Inno 自己生成的反安装器 unins000.exe，
// 停服务、撤自启、问保不保留 data 都走原有流程，不另写一套删除逻辑。
procedure UninstallClick(Sender: TObject);
var
  Uninstaller: String;
  ResultCode: Integer;
begin
  Uninstaller := ExpandConstant('{app}\unins000.exe');
  if not FileExists(Uninstaller) then
  begin
    MsgBox('这个位置没有安装记录：' + #13#10 + ExpandConstant('{app}') + #13#10 + #13#10 +
           '把上面的「安装位置」改成实际装过的目录，再点「卸载」。', mbInformation, MB_OK);
    Exit;
  end;
  if MsgBox('卸载 Codex 壁纸引擎？' + #13#10 + #13#10 +
            '会停掉后台服务、撤掉开机自启；外观设置和缓存会再问你一次保不保留。',
            mbConfirmation, MB_YESNO) <> IDYES then
    Exit;
  WizardForm.Hide;
  Exec(Uninstaller, '', ExpandConstant('{app}'), SW_SHOW, ewNoWait, ResultCode);
  WizardForm.Close;
end;

procedure InitializeWizard;
begin
  UninstallBtn := TNewButton.Create(WizardForm);
  UninstallBtn.Parent := WizardForm;
  UninstallBtn.Caption := '卸载';
  // 和右边「下一步 / 取消」同一行、同一高度：直接取它们的几何，不硬编码 Y。
  UninstallBtn.SetBounds(ScaleX(12), WizardForm.CancelButton.Top,
                         ScaleX(88), WizardForm.CancelButton.Height);
  UninstallBtn.OnClick := @UninstallClick;
end;

function PowerShell(): String;
begin
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

function KeepDataOnUninstall(): Boolean;
begin
  // 卸载阶段没有 WizardForm，WizardSilent() 会抛 'Cannot call WizardSilent during Uninstall'，必须用 UninstallSilent()
  Result := UninstallSilent() or
    (MsgBox('要保留外观设置和缓存吗？' + #13#10 + #13#10 +
            '选「否」会一起删掉 data\ 和 cache\；选「是」下次装回来还是原来的样子。',
            mbConfirmation, MB_YESNO) = IDYES);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Params, LogFile: String;
  ResultCode: Integer;
begin
  Log('CWPE: step=' + IntToStr(Ord(CurStep)));
  if CurStep <> ssPostInstall then Exit;
  Log('CWPE: bootstrap start');

  LogFile := ExpandConstant('{tmp}\cwpe-bootstrap.log');
  Params := '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' +
            ExpandConstant('{app}\server\setup\after-install.ps1') + '" -Root "' +
            ExpandConstant('{app}') + '"';
  if not WizardIsTaskSelected('autostart') then
    Params := Params + ' -NoAutoStart';
  if not WizardIsTaskSelected('startcodex') then
    Params := Params + ' -NoStartCodex';

  if not WizardSilent() then
    WizardForm.StatusLabel.Caption := '正在配置后台服务并自检…';
  if not Exec(PowerShell(), Params, ExpandConstant('{app}'), SW_HIDE,
              ewWaitUntilTerminated, ResultCode) then
  begin
    MsgBox('启动配置脚本失败：' + SysErrorMessage(ResultCode), mbError, MB_OK);
    Exit;
  end;

  BootCode := ResultCode;
  if ResultCode <> 0 then
    MsgBox('安装文件已复制，但自动配置没有完全成功（退出码 ' + IntToStr(ResultCode) + '）。' + #13#10 +
           '详细日志：' + ExpandConstant('{app}') + '\install.log' + #13#10 + #13#10 +
           '可以稍后重新运行安装包，或在 Codex 里手动检查。', mbInformation, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Params: String;
  ResultCode: Integer;
begin
  if CurUninstallStep <> usUninstall then Exit;

  Params := '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' +
            ExpandConstant('{app}\server\setup\uninstall-quiet.ps1') + '" -Root "' +
            ExpandConstant('{app}') + '"';
  if KeepDataOnUninstall() then
    Params := Params + ' -KeepData';

  Exec(PowerShell(), Params, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;