// SPDX-License-Identifier: AGPL-3.0-or-later
// Finding and stopping a running Pomelo.

// The process that owns Pomelo's "only one copy" lock, whatever it is called and wherever it was started from, or 0. Pomelo
// keeps that lock as a hidden window named after its data folder, so a copy that was started from source (electron.exe)
// or from another folder is found just like the installed Pomelo.exe.
function LockOwner: DWORD;
var
  Wnd: Longint;
begin
  Result := 0;
  Wnd := FindWindowEx(-3, 0, 'Chrome_MessageWindow', ExpandConstant('{userappdata}\{#AppName}'));     // -3 = HWND_MESSAGE
  if Wnd <> 0 then GetWindowThreadProcessId(Wnd, Result);
end;

procedure Kill(const Args: String);
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), Args, '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

procedure StopPomelo;
var
  Owner: DWORD;
  Tries: Integer;
begin
  Tries := 0;
  Owner := LockOwner;
  while (Owner <> 0) and (Tries < 5) do
  begin
    Kill('/F /T /PID ' + IntToStr(Owner));
    Sleep(300);
    Owner := LockOwner;
    Tries := Tries + 1;
  end;
  Kill('/F /T /IM {#AppExe}');
  Kill('/F /IM pomelo-input.exe');          // the mouse helper; it can outlive a Pomelo that was ended abruptly
  Kill('/F /IM pomelo-desktop.exe');
end;
