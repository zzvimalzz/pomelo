// SPDX-License-Identifier: AGPL-3.0-or-later
// What the uninstaller does besides removing the files.

// The debug logs live in the settings folder, which is deleted below. Copy them to a folder of their own first, one per uninstall, so
// the history is still there for a later install and a removal never overwrites an earlier one.
procedure KeepLogs;
var
  Found: TFindRec;
  Source, Target: String;
begin
  Source := ExpandConstant('{userappdata}\{#AppName}\');
  Target := ExpandConstant('{localappdata}\{#AppName}\logs\') + GetDateTimeString('yyyy-mm-dd_hh-nn-ss', '-', #0) + '\';
  if FindFirst(Source + 'debug*.log', Found) then
  begin
    try
      ForceDirectories(Target);
      repeat
        FileCopy(Source + Found.Name, Target + Found.Name, False);
      until not FindNext(Found);
    finally
      FindClose(Found);
    end;
  end;
end;

// The desktop helper puts the user's lid settings back when it starts, and ends at once because it has no input here.
procedure RestoreLid;
var
  Saved: String;
  Code: Integer;
begin
  Saved := ExpandConstant('{userappdata}\{#AppName}\lid.txt');
  if FileExists(Saved) then
    Exec(ExpandConstant('{app}\resources\app.asar.unpacked\native\bin\pomelo-desktop.exe'), '"' + Saved + '"', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  EnginesFolder, Message: String;
begin
  // Stop Pomelo first (and with it any LibreOffice it started, which would keep files locked), then remove the engines
  // Pomelo installed and its "Start with Windows" entry, with progress.
  if CurUninstallStep = usUninstall then
  begin
    UninstallProgressForm.StatusLabel.Caption := 'Stopping Pomelo...';
    StopPomelo;
    FailedEngines := RunEngineStep('--uninstall-engines', UninstallProgressForm.StatusLabel, UninstallProgressForm.StatusLabel, UninstallProgressForm.ProgressBar);
    StopPomelo;      // that Pomelo is still exiting when it reports it is done, and the files it holds would not be deleted
    RestoreLid;
    KeepLogs;
    UninstallProgressForm.StatusLabel.Caption := 'Removing Pomelo...';
  end;
  // Only speak up if something is really still there, and say exactly where.
  if CurUninstallStep = usDone then
  begin
    EnginesFolder := ExpandConstant('{localappdata}\{#AppName}\engines');
    Message := '';
    if DirExists(EnginesFolder) then
      Message := Message + 'LibreOffice and the PDF components are plain folders. To finish, delete this one:' + #13#10 + EnginesFolder + #13#10#13#10;
    if (Pos('Pandoc', FailedEngines) > 0) or (Pos('Python', FailedEngines) > 0) then
      Message := Message + 'Pandoc and Python can be removed in Windows Settings, Apps.';
    if Message <> '' then
      MsgBox('Pomelo is removed, but part of the optional engines is still on this PC.' + #13#10#13#10 + Message, mbInformation, MB_OK);
  end;
end;
