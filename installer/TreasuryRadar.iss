; Inno Setup Script for TreasuryRadar (美国财政部发债与回购监控)
#define MyAppName "TreasuryRadar"
#define MyAppDisplayName "TreasuryRadar 美国财政部发债与回购监控"
#define MyAppVersion "1.0.0"
#define MyAppExeName "TreasuryRadar.exe"

[Setup]
AppId={{8F4E2D7A-9B3C-4E1D-A6F5-2C8B9E0D1A34}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher=TreasuryRadar
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
SetupIconFile=..\assets\logo.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
OutputDir=Output
OutputBaseFilename=TreasuryRadar-Setup-v{#MyAppVersion}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式(&D)"; GroupDescription: "附加任务:"

[Files]
Source: "..\dist\TreasuryRadar\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppDisplayName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{group}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppDisplayName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "立即启动 {#MyAppName}"; Flags: nowait postinstall skipifsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  CacheDir: string;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    CacheDir := ExpandConstant('{localappdata}\TreasuryRadar');
    if DirExists(CacheDir) then
    begin
      if MsgBox('是否保留本地历史缓存与日志数据？' + #13#10 + #13#10 +
                '缓存位置：' + CacheDir + #13#10 +
                '选择“是”保留以便重装复用；选择“否”将彻底删除。',
                mbConfirmation, MB_YESNO) = IDNO then
      begin
        DelTree(CacheDir, True, True, True);
      end;
    end;
  end;
end;
