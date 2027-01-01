// SPDX-License-Identifier: AGPL-3.0-or-later
// The Windows functions the installer calls, and a wait that keeps its window alive.

type
  TMsg = record
    hwnd: HWND;
    message: UINT;
    wParam: Longint;
    lParam: Longint;
    time: DWORD;
    pt: TPoint;
  end;

function GetTickCount: Cardinal;
  external 'GetTickCount@kernel32.dll stdcall';
function FindWindowEx(Parent, ChildAfter: Longint; ClassName, WindowName: String): Longint;
  external 'FindWindowExW@user32.dll stdcall';
function GetWindowThreadProcessId(Wnd: Longint; var ProcessId: DWORD): DWORD;
  external 'GetWindowThreadProcessId@user32.dll stdcall';
function PeekMessage(var Msg: TMsg; hWnd: HWND; MsgFilterMin, MsgFilterMax, RemoveMsg: UINT): BOOL;
  external 'PeekMessageW@user32.dll stdcall';
function TranslateMessage(const Msg: TMsg): BOOL;
  external 'TranslateMessage@user32.dll stdcall';
function DispatchMessage(const Msg: TMsg): Longint;
  external 'DispatchMessageW@user32.dll stdcall';
function OpenProcess(Access: DWORD; InheritHandle: BOOL; ProcessId: DWORD): Longint;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: Longint; Milliseconds: DWORD): DWORD;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: Longint): BOOL;
  external 'CloseHandle@kernel32.dll stdcall';

// Sleep does not keep the window alive. Without this the wizard shows "Not responding" while the engines install.
procedure PumpMessages;
var
  Msg: TMsg;
begin
  while PeekMessage(Msg, 0, 0, 0, 1) do      // 1 = PM_REMOVE
  begin
    TranslateMessage(Msg);
    DispatchMessage(Msg);
  end;
end;
