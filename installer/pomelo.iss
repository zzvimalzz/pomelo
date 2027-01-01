; SPDX-License-Identifier: AGPL-3.0-or-later
; Pomelo installer: per-user (no administrator rights), two screens: location and shortcuts.
; Build it with:  npm run package  then  npm run build:installer      (needs Inno Setup 6.3 or later)
; One script, two files, told apart by /DUpdateBuild:
;   Pomelo-Setup-x64.exe    the app and the four engine packs, which it installs from its own copies: no download
;   Pomelo-Update-x64.exe   the app only, for Pomelo's own updater, which fetches the packs that changed after it restarts
;
; Silent install:   Pomelo-Setup-x64.exe /VERYSILENT                  the app and all engines
;                   Pomelo-Setup-x64.exe /VERYSILENT /ENGINES=pdf,pandoc      only those engines; /ENGINES= for none
;                   the exit code is 1 when an engine could not be installed (Pomelo itself is installed), otherwise 0
;                   add /WAITPID=<id> to wait for that process to exit first (Pomelo passes its own when it updates itself)

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define AppName "Pomelo"
#define AppExe "Pomelo.exe"
#define AppUrl "https://github.com/zzvimalzz/pomelo"
#define BuildId "76597e8447ac0831cb436eb6501685f4cb4723d2dbc6d3b80f0da5ad348045f5"

[Setup]
AppId={{6F0C2E4A-3B1D-4D8E-9A57-C1E0B7F5A2D3}
AppName={#AppName}
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
VersionInfoProductTextVersion={#AppVersion}+{#Copy(BuildId, 1, 12)}
AppPublisher=Vimal
AppPublisherURL={#AppUrl}
AppSupportURL={#AppUrl}/issues
AppUpdatesURL={#AppUrl}/releases
DefaultDirName={autopf}\{#AppName}
PrivilegesRequired=lowest
MinVersion=10.0.17763
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableWelcomePage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableDirPage=no
WizardStyle=modern
WizardImageFile=wizard-large.png
WizardSmallImageFile=wizard-small.png
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
OutputDir=..\dist\installer
#ifdef UpdateBuild
OutputBaseFilename=Pomelo-Update-x64
#else
OutputBaseFilename=Pomelo-Setup-x64
#endif
#ifdef FastBuild
Compression=lzma2/fast
#else
Compression=lzma2/max
#endif
SolidCompression=yes

[Files]
Source: "..\dist\Pomelo-win32-x64\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
#ifndef UpdateBuild
; The engine packs are zips already, so they are stored as they are. They go to Setup's own temporary folder, which Windows removes when Setup exits.
Source: "{#EngineZips}\*.zip"; DestDir: "{tmp}\engines"; Flags: nocompression
#endif

[InstallDelete]
; Versions up to 0.2.0 kept the app as thousands of loose files here. app.asar replaces them, so an update removes the folder.
Type: filesandordirs; Name: "{app}\resources\app"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"
Name: "autostart"; Description: "Start Pomelo when Windows starts"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
; The conversion engines are installed from [Code] (InstallBundledEngines) so the wizard can show their progress.
Filename: "{app}\{#AppExe}"; Description: "Launch Pomelo"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{userappdata}\{#AppName}"
; A second try at the engines folder, after Pomelo has stopped (the first is Pomelo.exe --uninstall-engines, in [Code])
Type: filesandordirs; Name: "{localappdata}\{#AppName}\engines"
Type: dirifempty; Name: "{localappdata}\{#AppName}"

[Code]
#include "windows-api.iss"

var
  FailedEngines: String;      // engines that could not be installed (shown on the finish page) or removed (shown after uninstalling)
  Updating: Boolean;          // a copy of Pomelo is already installed: this run replaces its program files and leaves everything else
  InstalledDir, InstalledVersion: String;

// Where the installed copy lives and which version it is. Windows' own record of the install (written by the installer)
// comes first; a copy that has no record (unpacked by hand, record lost) is found by looking in the default folder.
procedure FindInstalled;
var
  Key, Exe: String;
begin
  InstalledDir := '';
  InstalledVersion := '';
  Key := ExpandConstant('Software\Microsoft\Windows\CurrentVersion\Uninstall\{#SetupSetting("AppId")}_is1');
  if not RegQueryStringValue(HKCU, Key, 'Inno Setup: App Path', InstalledDir) then
    if not RegQueryStringValue(HKLM, Key, 'Inno Setup: App Path', InstalledDir) then
      InstalledDir := '';
  if (InstalledDir = '') or not FileExists(AddBackslash(InstalledDir) + '{#AppExe}') then
  begin
    InstalledDir := ExpandConstant('{autopf}\{#AppName}');
    if not FileExists(AddBackslash(InstalledDir) + '{#AppExe}') then
    begin
      InstalledDir := '';
      Exit;
    end;
  end;
  Exe := AddBackslash(InstalledDir) + '{#AppExe}';
  if not GetVersionNumbersString(Exe, InstalledVersion) then InstalledVersion := '';
  // The file version has four parts (0.1.2.0); Pomelo's versions have three.
  if (Length(InstalledVersion) > 2) and (Copy(InstalledVersion, Length(InstalledVersion) - 1, 2) = '.0') then
    Delete(InstalledVersion, Length(InstalledVersion) - 1, 2);
end;

// What Setup is about to do to the copy that is there, in words.
function ExistingCopyText: String;
var
  Have, Mine: Int64;
  Compared: Integer;
  Which: String;
begin
  if InstalledVersion = '' then Which := 'Pomelo' else Which := 'Pomelo ' + InstalledVersion;
  Result := Which + ' is already installed in:' + #13#10 + InstalledDir + #13#10#13#10;
  Compared := 0;
  if StrToVersion(InstalledVersion, Have) and StrToVersion('{#AppVersion}', Mine) then Compared := ComparePackedVersion(Have, Mine);
  if Compared > 0 then
    Result := Result + 'That is newer than this Setup (version {#AppVersion}). Continuing replaces it with the older version.'
  else if (Compared = 0) and (InstalledVersion <> '') then
    Result := Result + 'That is the same version as this Setup. Continuing installs it again over the existing files.'
  else
    Result := Result + 'Setup will update it to version {#AppVersion}.';
  Result := Result + #13#10#13#10 +
#ifdef UpdateBuild
    'The program files are replaced. Your settings, shortcuts and conversion engines are kept. If Pomelo is running, Setup closes it first.';
#else
    'The program files are replaced and the conversion engines are installed or brought up to date. Your settings and shortcuts are kept. If Pomelo is running, Setup closes it first.';
#endif
end;

// When Pomelo updates itself it starts this Setup and then quits; stopping a Pomelo that has not finished quitting would also
// stop this Setup, which is still one of its children. So wait for that process (at most 30 seconds) before doing anything.
procedure WaitForPomeloToQuit;
var
  Pid: Integer;
  Handle: Longint;
begin
  Pid := StrToIntDef(ExpandConstant('{param:WAITPID|0}'), 0);
  if Pid <= 0 then Exit;
  Handle := OpenProcess($00100000, False, Pid);      // SYNCHRONIZE; 0 when the process is already gone
  if Handle = 0 then Exit;
  WaitForSingleObject(Handle, 30000);
  CloseHandle(Handle);
end;

function InitializeSetup: Boolean;
begin
  WaitForPomeloToQuit;
  FindInstalled;
  Updating := InstalledDir <> '';
  Result := True;
end;

procedure InitializeWizard;
begin
  if Updating then
  begin
    CreateOutputMsgPage(wpWelcome, 'Update Pomelo', 'A copy of Pomelo is already installed', ExistingCopyText);
    WizardForm.DirEdit.Text := RemoveBackslashUnlessRoot(InstalledDir);
  end;
end;

#include "engine-step.iss"

#include "stop-pomelo.iss"

// Pomelo cannot be replaced while it runs, and a copy left running would keep answering when the new one is started
// (it holds the lock), so the old version would still be what opens. Better to stop here than to finish like that.
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopPomelo;
  Result := '';
  if LockOwner <> 0 then
    Result := 'Pomelo is still running and Setup could not close it. Quit Pomelo from its tray icon (or end it in Task Manager), then run Setup again.';
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  // An update goes into the folder Pomelo is already in.
  Result := Updating and (PageID = wpSelectDir);
end;

#ifndef UpdateBuild
// Pomelo.exe installs the packs from the zips Setup carries (it skips a pack that is already current) and downloads nothing.
// Returns the engines that failed. /ENGINES= names a subset, or none.
function InstallBundledEngines: String;
var
  Engines: String;
begin
  Result := '';
  Engines := ExpandConstant('{param:ENGINES|pdf,soffice,pandoc,cutout}');
  if Engines <> '' then
    Result := RunEngineStep('--install-engines=' + Engines + ' "--engines-from=' + ExpandConstant('{tmp}\engines') + '"',
      WizardForm.StatusLabel, WizardForm.FilenameLabel, WizardForm.ProgressGauge);
end;
#endif

procedure CurStepChanged(CurStep: TSetupStep);
var
  SettingsFile: String;
begin
  // "Start Pomelo when Windows starts" unticked on a fresh install: start with that setting off. Existing settings are never touched.
  if CurStep = ssInstall then
  begin
    SettingsFile := ExpandConstant('{userappdata}\{#AppName}\settings.json');
    if (not WizardIsTaskSelected('autostart')) and (not FileExists(SettingsFile)) then
    begin
      ForceDirectories(ExtractFileDir(SettingsFile));
      SaveStringToFile(SettingsFile, '{"openAtLogin":false}', False);
    end;
  end;
#ifndef UpdateBuild
  // A failed engine does not fail the install: the finish page says which one to add later.
  if CurStep = ssPostInstall then FailedEngines := InstallBundledEngines;
#endif
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and (FailedEngines <> '') then
    WizardForm.FinishedLabel.Caption := WizardForm.FinishedLabel.Caption + #13#10#13#10 +
      'These conversion engines could not be installed: ' + FailedEngines + '. You can add them later in Pomelo, Settings, Engines.';
end;

// A silent run has no finish page to name the failed engines on, so the exit code says that there were some.
function GetCustomSetupExitCode: Integer;
begin
  if FailedEngines <> '' then Result := 1 else Result := 0;
end;

#include "uninstall.iss"
