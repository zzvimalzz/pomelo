# SPDX-License-Identifier: AGPL-3.0-or-later
# Installs, updates and uninstalls the real installer, silently, and checks what a person would notice:
#   1. an older Pomelo (built as an app-only update file, so it installs no engines) installs, with its uninstall entry, and starts
#   2. the new Setup updates it in place: the running copy is stopped, the files and the version change, settings and the
#      conversion engines folder are kept, and the engines are installed from the zips Setup carries
#   3. the uninstaller removes the program, its settings and the engines folder
#   4. a fresh install of the new Setup puts the engines in place from its own zips, with no download, then uninstalls
#   5. the last released Pomelo, downloaded from GitHub, updates to the new one and starts
# Needs Inno Setup 6.3+ (ISCC) and a packaged app (npm run package, then npm run build:installer for the new Setup).
# It installs and uninstalls Pomelo for real and deletes %APPDATA%\Pomelo and %LOCALAPPDATA%\Pomelo\engines, so it runs only on a
# CI runner ($env:CI is set) or when -IUnderstand is passed.
#   pwsh tools/installer-e2e.ps1 [-New dist\installer\Pomelo-Setup-x64.exe] [-IUnderstand]
param(
  [string]$New = (Join-Path $PSScriptRoot '..\dist\installer\Pomelo-Setup-x64.exe'),
  [switch]$IUnderstand
)
if (-not $env:CI -and -not $IUnderstand) {
  Write-Host 'Refusing to run: this test installs and uninstalls Pomelo for real and deletes %APPDATA%\Pomelo and %LOCALAPPDATA%\Pomelo\engines. Run it on a throwaway CI runner, or pass -IUnderstand.'
  exit 1
}
$ErrorActionPreference = 'Stop'
trap { Write-Host "::error title=installer test crashed::$($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber)"; exit 1 }
$root = Split-Path -Parent $PSScriptRoot
$new = (Resolve-Path $New).Path
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$work = Join-Path ([IO.Path]::GetTempPath()) "pomelo-e2e-$PID"
$dir = Join-Path $work 'Pomelo'
$appId = '{6F0C2E4A-3B1D-4D8E-9A57-C1E0B7F5A2D3}_is1'
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$appId"
$appData = Join-Path $env:APPDATA 'Pomelo'
$engines = Join-Path $env:LOCALAPPDATA 'Pomelo\engines'
$failed = 0

function Check($name, $ok, $detail = '') {
  if ($ok) { Write-Host "  ok   $name" } else { Write-Host "  FAIL $name  $detail"; Write-Host "::error title=installer::$name $detail"; $script:failed++ }
}
function Run-Setup($exe, $log) {
  $p = Start-Process -FilePath $exe -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/TASKS=', "/DIR=`"$dir`"", "/LOG=`"$log`"") -Wait -PassThru
  return $p.ExitCode
}
function Timed($what, [scriptblock]$step) {
  $watch = [Diagnostics.Stopwatch]::StartNew()
  & $step
  $took = "$what took $([math]::Round($watch.Elapsed.TotalSeconds, 1)) s"
  Write-Host "  $took"
  Write-Host "::notice title=installer::$took"
}
function Wait-Uninstalled {
  $until = (Get-Date).AddSeconds(60)
  while ((Test-Path (Join-Path $dir 'unins000.exe')) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 500 }
}
function Installed-Version() { try { (Get-ItemProperty $key -ErrorAction Stop).DisplayVersion } catch { $null } }

New-Item -ItemType Directory -Force $work | Out-Null

# ---- an older Setup, built from the same files with another version number
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 (ISCC.exe) was not found' }
& $iscc '/DAppVersion=0.0.1' '/DFastBuild' '/DUpdateBuild' "/O$work" '/FPomelo-Setup-old' (Join-Path $root 'installer\pomelo.iss') | Out-Null
$old = Join-Path $work 'Pomelo-Setup-old.exe'
if (-not (Test-Path $old)) { throw 'The older Setup could not be built' }

Write-Host 'a clean machine: install'
Check 'Pomelo is not installed yet' ($null -eq (Installed-Version))
$code = Timed 'install' { Run-Setup $old (Join-Path $work 'old.log') }
Check 'the older Setup exits with 0' ($code -eq 0) "exit $code"
Check 'Pomelo.exe is in the folder that was asked for' (Test-Path (Join-Path $dir 'Pomelo.exe'))
Check 'Windows lists it, as version 0.0.1' ((Installed-Version) -eq '0.0.1') "$(Installed-Version)"
Check 'the uninstaller is there' (Test-Path (Join-Path $dir 'unins000.exe'))
Check 'an app-only Setup installs no engines' (-not (Test-Path $engines))

Write-Host 'something of the user'
New-Item -ItemType Directory -Force $appData, $engines | Out-Null
Set-Content (Join-Path $appData 'settings.json') '{"openAtLogin":false,"key":"alt"}'
Set-Content (Join-Path $engines 'manifest.json') '{"winget":[],"pyenv":false,"soffice":false}'
Set-Content (Join-Path $engines 'keep-me.txt') 'an engine file'
Set-Content (Join-Path $appData 'debug.log') 'a line from the older version'

Write-Host 'the older Pomelo is running'
$proc = Start-Process -FilePath (Join-Path $dir 'Pomelo.exe') -ArgumentList '--hidden' -PassThru
Start-Sleep -Seconds 8
Check 'it started and stayed up' (-not $proc.HasExited)

Write-Host 'update to the new version'
$code = Timed 'update' { Run-Setup $new (Join-Path $work 'new.log') }
Check 'the new Setup exits with 0' ($code -eq 0) "exit $code"
Check "Windows lists it as version $version" ((Installed-Version) -eq $version) "$(Installed-Version)"
Check 'the program files are the new version' (((Get-Item (Join-Path $dir 'Pomelo.exe')).VersionInfo.FileVersion) -like "$version*") "$((Get-Item (Join-Path $dir 'Pomelo.exe')).VersionInfo.FileVersion)"
Check 'the old copy was stopped (it would hold the files and answer for the new one)' ($proc.HasExited -or -not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue))
Check 'it went into the same folder (one copy only)' ((Get-ChildItem $work -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'Pomelo.exe') }).Count -eq 1)
Check 'settings were kept' ((Get-Content (Join-Path $appData 'settings.json') -Raw) -match '"key"\s*:\s*"alt"')
Check 'the conversion engines folder was kept' (Test-Path (Join-Path $engines 'keep-me.txt'))
Check 'the debug log was kept' ((Get-Content (Join-Path $appData 'debug.log') -Raw) -match 'a line from the older version')

Write-Host 'the new Pomelo starts'
$proc = Start-Process -FilePath (Join-Path $dir 'Pomelo.exe') -ArgumentList '--hidden' -PassThru
Start-Sleep -Seconds 8
Check 'it started and stayed up' (-not $proc.HasExited)

Write-Host 'uninstall'
$plan = [regex]::Match((powercfg /getactivescheme), '[0-9a-f-]{36}').Value
powercfg /setacvalueindex $plan SUB_BUTTONS LIDACTION 0
Set-Content -Encoding ascii (Join-Path $appData 'lid.txt') "$plan lid-plugged 1"
$p = Timed 'uninstall' { Start-Process -FilePath (Join-Path $dir 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru }
Check 'the uninstaller exits with 0' ($p.ExitCode -eq 0) "exit $($p.ExitCode)"
Check "the user's own lid setting is back" ((powercfg /qh $plan SUB_BUTTONS LIDACTION | Select-String '0x[0-9a-f]{8}$')[-2].Line -match '0x00000001')
Wait-Uninstalled
Check 'Pomelo is not running' (-not (Get-Process -Name Pomelo -ErrorAction SilentlyContinue))
Check 'Windows no longer lists it' ($null -eq (Installed-Version))
Check 'the program folder is gone' (-not (Test-Path (Join-Path $dir 'Pomelo.exe')))
Check 'its settings are gone' (-not (Test-Path $appData))
Check 'the conversion engines folder is gone' (-not (Test-Path (Join-Path $engines 'keep-me.txt')))
Check 'the debug logs were copied to a folder that stays' (@(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Pomelo\logs') -Recurse -Filter 'debug.log' -ErrorAction SilentlyContinue | Where-Object { (Get-Content $_.FullName -Raw) -match 'a line from the older version' }).Count -ge 1)

Write-Host 'a clean machine: the full Setup brings the engines'
$code = Timed 'fresh install with engines' { Run-Setup $new (Join-Path $work 'fresh.log') }
Check 'the new Setup exits with 0' ($code -eq 0) "exit $code"
$packs = node -p 'JSON.stringify(require(process.argv[1]).PACKS)' (Join-Path $root 'src\features\engine-setup\packs.js') | ConvertFrom-Json
$recorded = (Get-Content (Join-Path $engines 'manifest.json') -Raw | ConvertFrom-Json).packs
foreach ($id in $packs.PSObject.Properties.Name) {
  $pack = $packs.$id
  Check "$($pack.label) is installed, from the pinned zip" ((Test-Path (Join-Path $engines "$($pack.folder)\$($pack.program)")) -and $recorded.$id -eq $pack.zip.sha256)
}
$log = Get-Content (Join-Path $appData 'debug.log') -Raw
Check 'every pack came from Setup and nothing was downloaded' (([regex]::Matches($log, ' from Setup')).Count -eq @($packs.PSObject.Properties).Count -and $log -notmatch 'downloaded ')
Check 'no work files are left in the engines folder' (-not (Test-Path (Join-Path $engines 'downloads')))
$p = Start-Process -FilePath (Join-Path $dir 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
Check 'it uninstalls' ($p.ExitCode -eq 0) "exit $($p.ExitCode)"
Wait-Uninstalled
Check 'the engines folder is gone' (-not (Test-Path $engines))

Write-Host 'update from the last release'
$released = Join-Path $work 'Pomelo-Setup-released.exe'
$repo = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).pomelo.updateRepo
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest "https://github.com/$repo/releases/latest/download/Pomelo-Setup-x64.exe" -OutFile $released
$code = Run-Setup $released (Join-Path $work 'released.log')
Check 'the released Setup exits with 0' ($code -eq 0) "exit $code"
$code = Timed 'update from the last release' { Run-Setup $new (Join-Path $work 'over-released.log') }
Check 'the new Setup exits with 0' ($code -eq 0) "exit $code"
Check 'the app is the new archive' (Test-Path (Join-Path $dir 'resources\app.asar'))
Check 'no loose app files are left from the release' (-not (Test-Path (Join-Path $dir 'resources\app')))
$proc = Start-Process -FilePath (Join-Path $dir 'Pomelo.exe') -ArgumentList '--hidden' -PassThru
Start-Sleep -Seconds 8
Check 'the updated Pomelo starts and gets ready' ((Get-Content (Join-Path $appData 'debug.log') -Raw) -match '(?m) ready\r?$')
$p = Start-Process -FilePath (Join-Path $dir 'unins000.exe') -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') -Wait -PassThru
Check 'it uninstalls' ($p.ExitCode -eq 0) "exit $($p.ExitCode)"
Wait-Uninstalled
$left = @(Get-ChildItem $dir -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 6 -ExpandProperty FullName)
Check 'no program files are left' ($left.Count -eq 0) ($left -join ', ')

Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
if ($failed) { Write-Host "`n$failed failed"; exit 1 }
Write-Host "`nall good"
