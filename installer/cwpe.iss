; cwpe 安装包（Inno Setup 6）
; 这就是 B 站/微信/网易云那类安装包的同类做法：一个 exe 里装文件 + 脚本，
; 打开后是向导（欢迎 → 许可 → 目录 → 选项 → 安装进度 → 完成），
; 装完在「应用和功能」里出现条目，自带卸载器。
;
; 编译：ISCC.exe installer\cwpe.iss
; 带版本（build-release.mjs 就是这么调的）：
;   ISCC.exe /DAppVersion=1.0.12 /DPayload=E:\...\release\cwpe-1.0.12-win64 installer\cwpe.iss
; 产物：release\cwpe-<AppVersion>-setup.exe

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#define AppPublisher "cwpe"
#ifndef Payload
  #define Payload "..\release\cwpe-1.0.0-win64"
#endif

[Setup]
AppId={{5D1B7C2A-9E44-4F61-9A3B-7C0E5A2D1F88}
AppName={cm:CwpeAppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
; 版本信息资源在编译期写入，不能随语言切换；这里固定用英文产品名，避免留空。
VersionInfoProductName=Codex Wallpaper Engine
VersionInfoDescription=Codex Wallpaper Engine Setup
DefaultDirName={autopf}\CodexWallpaper
DefaultGroupName={cm:CwpeAppName}
DisableProgramGroupPage=yes
DisableDirPage=no
DisableWelcomePage=no
UsePreviousAppDir=yes
ShowLanguageDialog=yes
LanguageDetectionMethod=uilanguage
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
UninstallDisplayName={cm:CwpeAppName}
Uninstallable=yes
UninstallDisplayIcon={app}\server\setup\启动Codex.vbs
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
; Name 同时是 /LANG= 参数值和 {cm:}/{language} 的语言前缀，更新器依赖 zh / en。
; 默认语言为列表第一项 zh；首次交互安装始终弹出语言选择框。
Name: "zh"; MessagesFile: "ChineseSimplified.isl"; LicenseFile: "license.txt"
Name: "en"; MessagesFile: "compiler:Default.isl"; LicenseFile: "license.en.txt"

[CustomMessages]
; 安装包自定义文案。语言前缀必须是 [Languages] 里的 Name（zh / en）。
zh.CwpeAppName=Codex 壁纸引擎
en.CwpeAppName=Codex Wallpaper Engine
zh.CwpeLaunchShortcut=Codex（带壁纸）
en.CwpeLaunchShortcut=Codex (with Wallpaper)
zh.CwpeUninstallShortcut=卸载 Codex 壁纸引擎
en.CwpeUninstallShortcut=Uninstall Codex Wallpaper Engine
zh.CwpeRestoreShortcut=恢复 Codex 壁纸（原生模式用）
en.CwpeRestoreShortcut=Restore Codex Wallpaper (after Native Mode)

zh.CwpeTaskAutostart=开机自启（推荐，关掉的话每次开机要手动跑一次）
en.CwpeTaskAutostart=Start with Windows (recommended — if unchecked, launch it manually after each restart)
zh.CwpeTaskStartCodex=安装完成后启动 Codex
en.CwpeTaskStartCodex=Launch Codex after installation
zh.CwpeTaskDesktopIcon=创建「Codex（带壁纸）」桌面快捷方式
en.CwpeTaskDesktopIcon=Create a desktop shortcut for "Codex (with Wallpaper)"

zh.CwpeUninstallButton=卸载
en.CwpeUninstallButton=Uninstall
zh.CwpeNoUninstallerFound=没有找到已安装的 Codex 壁纸引擎（安装记录和默认位置里都没有卸载程序 unins000.exe）。
en.CwpeNoUninstallerFound=No installed Codex Wallpaper Engine was found (no uninstaller unins000.exe in the installation records or default location).
zh.CwpeNoUninstallerHint=不需要卸载：直接点「下一步」继续安装即可。
en.CwpeNoUninstallerHint=No uninstall is needed: click "Next" to continue with the installation.
zh.CwpeConfirmUninstall=卸载 Codex 壁纸引擎？
en.CwpeConfirmUninstall=Uninstall Codex Wallpaper Engine?
zh.CwpeLocation=位置：%1
en.CwpeLocation=Location: %1
zh.CwpeConfirmUninstallDetail=会停掉后台服务、撤掉开机自启；外观设置和缓存会再问你一次保不保留。
en.CwpeConfirmUninstallDetail=This stops the background service and removes auto-start. You will be asked once more whether to keep appearance settings and cache.
zh.CwpeKeepDataQuestion=要保留外观设置和缓存吗？
en.CwpeKeepDataQuestion=Keep appearance settings and cache?
zh.CwpeKeepDataDetail=选「否」会一起删掉 data\ 和 cache\；选「是」下次装回来还是原来的样子。
en.CwpeKeepDataDetail=Select "No" to delete data\ and cache\ as well, or "Yes" to restore everything the next time you install.
zh.CwpeConfiguring=正在配置后台服务并自检…
en.CwpeConfiguring=Configuring background service and running self-check...
zh.CwpeBootstrapLaunchFailed=启动配置脚本失败：%1
en.CwpeBootstrapLaunchFailed=Failed to start the configuration script: %1
zh.CwpeBootstrapIncomplete=安装文件已复制，但自动配置没有完全成功（退出码 %1）。
en.CwpeBootstrapIncomplete=Installation files were copied, but automatic configuration did not fully succeed (exit code %1).
zh.CwpeBootstrapLog=详细日志：%1
en.CwpeBootstrapLog=Detailed log: %1
zh.CwpeBootstrapHint=可以稍后重新运行安装包，或在 Codex 里手动检查。
en.CwpeBootstrapHint=You can run the installer again later or check manually in Codex.

[Tasks]
Name: "autostart"; Description: "{cm:CwpeTaskAutostart}"; Flags: checkedonce
Name: "startcodex"; Description: "{cm:CwpeTaskStartCodex}"; Flags: checkedonce
Name: "desktopicon"; Description: "{cm:CwpeTaskDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Dirs]
Name: "{app}\data"; Permissions: users-modify
Name: "{app}\data\ffmpeg"; Permissions: users-modify
Name: "{app}\cache"; Permissions: users-modify

[Icons]
Name: "{group}\{cm:CwpeLaunchShortcut}"; Filename: "{app}\server\setup\启动Codex.vbs"; WorkingDir: "{app}"
Name: "{group}\{cm:CwpeRestoreShortcut}"; Filename: "{app}\server\setup\恢复壁纸.vbs"; WorkingDir: "{app}"
Name: "{group}\{cm:CwpeUninstallShortcut}"; Filename: "{uninstallexe}"
Name: "{app}\{cm:CwpeUninstallShortcut}"; Filename: "{uninstallexe}"; WorkingDir: "{app}"
Name: "{autodesktop}\{cm:CwpeLaunchShortcut}"; Filename: "{app}\server\setup\启动Codex.vbs"; WorkingDir: "{app}"; Tasks: desktopicon

[InstallDelete]
; 升级时清掉旧版的快捷方式名称（2.3.5 及更早固定中文；2.4.0 起按语言生成），避免新旧并存。
Type: files; Name: "{group}\Codex（带壁纸）.lnk"
Type: files; Name: "{group}\卸载 Codex 壁纸引擎.lnk"
Type: files; Name: "{group}\Codex (with Wallpaper).lnk"
Type: files; Name: "{group}\Uninstall Codex Wallpaper Engine.lnk"
Type: files; Name: "{autodesktop}\Codex（带壁纸）.lnk"
Type: files; Name: "{autodesktop}\Codex (with Wallpaper).lnk"
Type: files; Name: "{app}\卸载 Codex 壁纸引擎.lnk"
Type: files; Name: "{app}\Uninstall Codex Wallpaper Engine.lnk"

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
//
// {app} 要等用户走过「选择安装位置」页才初始化，欢迎页/许可页上还是空的。
// 这个按钮在所有向导页都看得见，所以这里不能用 ExpandConstant('{app}') 定位安装目录
// （否则在欢迎页点它就会弹「内部错误: An attempt was made to expand the "app" constant
// before it was initialized」）。改为先查注册表卸载项，再退到向导目录、默认目录。

function UninstallerInDir(const Dir: String): String;
begin
  Result := '';
  if Dir <> '' then
    if FileExists(AddBackslash(Dir) + 'unins000.exe') then
      Result := AddBackslash(Dir) + 'unins000.exe';
end;

function ExeFromUninstallCommand(const Cmd: String): String;
var
  S: String;
  Quoted: Boolean;
  P: Integer;
begin
  Result := '';
  S := Trim(Cmd);
  if S = '' then Exit;

  Quoted := S[1] = '"';
  if Quoted then
    Delete(S, 1, 1);
  P := Pos('"', S);
  if not Quoted then
    P := Pos(' ', S);
  if P > 0 then
    S := Copy(S, 1, P - 1);

  if (S <> '') and FileExists(S) then
    Result := S;
end;

function UninstallerFromReg(const RootKey: Integer): String;
var
  SubKey, S: String;
begin
  Result := '';
  // 与 [Setup] AppId 的 GUID 一致；Inno 的卸载项后缀固定是 _is1
  SubKey := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\' +
            '{5D1B7C2A-9E44-4F61-9A3B-7C0E5A2D1F88}_is1';
  if RegQueryStringValue(RootKey, SubKey, 'InstallLocation', S) then
    Result := UninstallerInDir(S);
  if (Result = '') and RegQueryStringValue(RootKey, SubKey, 'UninstallString', S) then
    Result := ExeFromUninstallCommand(S);
end;

function FindUninstaller(var Dir: String): String;
begin
  Result := '';
  Dir := '';

  // 1) 注册表：装过的用户一定有卸载项，欢迎页就能读
  Result := UninstallerFromReg(HKLM);
  if Result = '' then
    Result := UninstallerFromReg(HKLM32);

  // 2) 已经走到过选目录页时，向导里填的目录
  if Result = '' then
    Result := UninstallerInDir(WizardForm.DirEdit.Text);

  // 3) 默认安装位置（卸载项被手动删掉时兜底）
  if Result = '' then
  begin
    try
      Result := UninstallerInDir(ExpandConstant('{autopf}\CodexWallpaper'));
    except
      Result := '';
    end;
  end;

  if Result <> '' then
    Dir := ExtractFileDir(Result);
end;

procedure UninstallClick(Sender: TObject);
var
  Uninstaller, Dir: String;
  ResultCode: Integer;
begin
  Uninstaller := FindUninstaller(Dir);
  if Uninstaller = '' then
  begin
    MsgBox(CustomMessage('CwpeNoUninstallerFound') + #13#10 + #13#10 +
           CustomMessage('CwpeNoUninstallerHint'), mbInformation, MB_OK);
    Exit;
  end;
  if MsgBox(CustomMessage('CwpeConfirmUninstall') + #13#10 + #13#10 +
            FmtMessage(CustomMessage('CwpeLocation'), [Dir]) + #13#10 +
            CustomMessage('CwpeConfirmUninstallDetail'),
            mbConfirmation, MB_YESNO) <> IDYES then
    Exit;
  WizardForm.Hide;
  Exec(Uninstaller, '', Dir, SW_SHOW, ewNoWait, ResultCode);
  WizardForm.Close;
end;

procedure InitializeWizard;
begin
  UninstallBtn := TNewButton.Create(WizardForm);
  UninstallBtn.Parent := WizardForm;
  UninstallBtn.Caption := CustomMessage('CwpeUninstallButton');
  // 和右边「下一步 / 取消」同一行、同一高度：直接取它们的几何，不硬编码 Y。
  UninstallBtn.SetBounds(ScaleX(12), WizardForm.CancelButton.Top,
                         ScaleX(88), WizardForm.CancelButton.Height);
  UninstallBtn.OnClick := @UninstallClick;
end;

function PowerShell(): String;
var
  Apps, Candidate: String;
  Found: TFindRec;
begin
  Result := ExpandConstant('{commonpf64}\PowerShell\7\pwsh.exe');
  if FileExists(Result) then Exit;
  Apps := ExpandConstant('{commonpf64}\WindowsApps\');
  if FindFirst(Apps + 'Microsoft.PowerShell_7.*_x64__8wekyb3d8bbwe', Found) then
  begin
    try
      repeat
        Candidate := Apps + Found.Name + '\pwsh.exe';
        if FileExists(Candidate) then
        begin
          Result := Candidate;
          Exit;
        end;
      until not FindNext(Found);
    finally
      FindClose(Found);
    end;
  end;
  Result := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
end;

function KeepDataOnUninstall(): Boolean;
begin
  // 卸载阶段没有 WizardForm，WizardSilent() 会抛 'Cannot call WizardSilent during Uninstall'，必须用 UninstallSilent()
  Result := UninstallSilent() or
    (MsgBox(CustomMessage('CwpeKeepDataQuestion') + #13#10 + #13#10 +
            CustomMessage('CwpeKeepDataDetail'),
            mbConfirmation, MB_YESNO) = IDYES);
end;

procedure WriteUiLanguage;
var
  DataDir: String;
begin
  // 服务端 server/i18n.mjs 读取 {app}\data\ui-language.txt（zh / en），默认中文。
  DataDir := ExpandConstant('{app}\data');
  ForceDirectories(DataDir);
  if SaveStringToFile(AddBackslash(DataDir) + 'ui-language.txt', ActiveLanguage, False) then
    Log('CWPE: ui-language=' + ActiveLanguage)
  else
    Log('CWPE: failed to write data\ui-language.txt for ' + ActiveLanguage);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Params, LogFile: String;
  ResultCode: Integer;
begin
  Log('CWPE: step=' + IntToStr(Ord(CurStep)));
  if CurStep <> ssPostInstall then Exit;
  Log('CWPE: bootstrap start');
  WriteUiLanguage;

  LogFile := ExpandConstant('{tmp}\cwpe-bootstrap.log');
  Params := '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' +
            ExpandConstant('{app}\server\setup\after-install.ps1') + '" -Root "' +
            ExpandConstant('{app}') + '"';
  if not WizardIsTaskSelected('autostart') then
    Params := Params + ' -NoAutoStart';
  if not WizardIsTaskSelected('startcodex') then
    Params := Params + ' -NoStartCodex';

  if not WizardSilent() then
    WizardForm.StatusLabel.Caption := CustomMessage('CwpeConfiguring');
  if not Exec(PowerShell(), Params, ExpandConstant('{app}'), SW_HIDE,
              ewWaitUntilTerminated, ResultCode) then
  begin
    MsgBox(FmtMessage(CustomMessage('CwpeBootstrapLaunchFailed'), [SysErrorMessage(ResultCode)]), mbError, MB_OK);
    Exit;
  end;

  BootCode := ResultCode;
  if ResultCode <> 0 then
    MsgBox(FmtMessage(CustomMessage('CwpeBootstrapIncomplete'), [IntToStr(ResultCode)]) + #13#10 +
           FmtMessage(CustomMessage('CwpeBootstrapLog'), [ExpandConstant('{app}') + '\install.log']) + #13#10 + #13#10 +
           CustomMessage('CwpeBootstrapHint'), mbInformation, MB_OK);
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
