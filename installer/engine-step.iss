// SPDX-License-Identifier: AGPL-3.0-or-later
// Installing or removing the engines through Pomelo.exe, with its progress on the page.

// Pomelo.exe keeps its progress in a small text file of key=value lines; this reads one value.
function ProgressField(const Text, Name: String): String;
var
  P, EndCr, EndLf: Integer;
  S: String;
begin
  Result := '';
  P := Pos(#10 + Name + '=', #10 + Text);
  if P = 0 then Exit;
  S := Copy(Text, P + Length(Name) + 1, MaxInt);
  EndCr := Pos(#13, S);
  EndLf := Pos(#10, S);
  if (EndCr = 0) or ((EndLf > 0) and (EndLf < EndCr)) then EndCr := EndLf;
  if EndCr = 0 then Result := S else Result := Copy(S, 1, EndCr - 1);
end;

function ElapsedText(Since: Cardinal): String;
var
  Seconds: Cardinal;
  Rest: String;
begin
  Seconds := (GetTickCount - Since) div 1000;
  Rest := IntToStr(Seconds mod 60);
  if Length(Rest) < 2 then Rest := '0' + Rest;
  Result := IntToStr(Seconds div 60) + ':' + Rest;
end;

// Runs Pomelo.exe with an engine switch and mirrors its progress into the given labels and bar until it says it is done.
// Returns the engines that failed, as text ('' when all went well).
function RunEngineStep(const Switch: String; Status, Detail: TNewStaticText; Bar: TNewProgressBar): String;
var
  ProgressFile, Text: String;
  Raw: AnsiString;
  Code: Integer;
  Started, LastRead: Cardinal;
  OldMin, OldMax, OldPosition: Longint;
  Seen, Finished: Boolean;
begin
  Result := '';
  Finished := False;
  ProgressFile := ExpandConstant('{tmp}\pomelo-progress.txt');
  DeleteFile(ProgressFile);
  OldMin := Bar.Min;
  OldMax := Bar.Max;
  OldPosition := Bar.Position;
  Bar.Min := 0;
  Bar.Max := 1000;
  Bar.Position := 0;
  Status.Caption := 'Starting...';
  if Detail <> Status then Detail.Caption := '';
  if Exec(ExpandConstant('{app}\{#AppExe}'), Switch + ' "--progress-file=' + ProgressFile + '"', '', SW_HIDE, ewNoWait, Code) then
  begin
    Started := GetTickCount;
    LastRead := 0;
    Seen := False;
    while (not Finished) and ((GetTickCount - Started) < 3600000) do
    begin
      PumpMessages;
      Sleep(40);
      if (GetTickCount - LastRead) < 250 then Continue;
      LastRead := GetTickCount;
      if LoadStringFromFile(ProgressFile, Raw) then
      begin
        Seen := True;
        Text := String(Raw);
        Bar.Position := StrToIntDef(ProgressField(Text, 'permille'), Bar.Position);
        Status.Caption := ProgressField(Text, 'text') + '  ' + IntToStr(Bar.Position div 10) + '%  (' + ElapsedText(Started) + ')';
        if Detail <> Status then Detail.Caption := ProgressField(Text, 'detail');
        if ProgressField(Text, 'done') = '1' then
        begin
          Finished := True;
          Result := ProgressField(Text, 'failed');
        end;
      end
      else if (not Seen) and ((GetTickCount - Started) > 120000) then
        Break;                // Pomelo never reported anything: stop waiting
    end;
  end;
  // Pomelo did not start, went quiet or never said it was done: that is not a success.
  if not Finished then Result := 'any that did not finish';
  Bar.Min := OldMin;
  Bar.Max := OldMax;
  Bar.Position := OldPosition;
end;
