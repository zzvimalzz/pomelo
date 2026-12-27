# SPDX-License-Identifier: AGPL-3.0-or-later
# Builds pomelo-pdf-engine-x64.zip, which Pomelo installs the PDF, OCR and HEIC engine from: the official Python for Windows, the
# packages of python\requirements.txt as wheels, the Visual C++ runtime they need and the licences of all of it. The pack is
# installed and used once, offline, before it counts as built. Needs Node and an internet connection.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-engine-pack.ps1 [-OutDir <folder>]
param([string]$OutDir = (Join-Path ([IO.Path]::GetTempPath()) 'pomelo-engine-pack'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$pythonVersion = '3.12.10'
$pythonSha256 = '0eb85c2dfccccf1b17352de4c397f69194035b7d37149eacc16f1147d93de3b8'

$repo = Split-Path -Parent $PSScriptRoot
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
$work = Join-Path ([IO.Path]::GetTempPath()) "pomelo-pack-$PID"
$pack = Join-Path $work 'pack'
$env:PYTHONDONTWRITEBYTECODE = '1'

function Invoke-Tool([string]$Exe, [string[]]$Arguments) {
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe ended with code $LASTEXITCODE" }
}

# The same two commands Pomelo runs on the user's PC. Returns the Python of the new environment.
function New-Environment([string]$From, [string]$At) {
    Invoke-Tool (Join-Path $From 'python\python.exe') @('-m', 'venv', $At) | Out-Host
    $envPython = Join-Path $At 'Scripts\python.exe'
    Invoke-Tool $envPython @('-m', 'pip', 'install', '--no-index', '--find-links', (Join-Path $From 'wheels'), '--no-cache-dir', '--disable-pip-version-check', '--no-input', '-r', (Join-Path $From 'requirements.txt')) | Out-Host
    $envPython
}

try {
    New-Item -ItemType Directory -Force $pack, $OutDir | Out-Null

    $nupkg = Join-Path $work 'python.zip'
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/python/$pythonVersion/python.$pythonVersion.nupkg" -OutFile $nupkg -UseBasicParsing
    if ((Get-FileHash $nupkg -Algorithm SHA256).Hash -ne $pythonSha256) { throw 'The Python package does not match its checksum' }
    Invoke-Tool $tar @('-xf', $nupkg, '-C', $work, 'tools')
    Move-Item (Join-Path $work 'tools') (Join-Path $pack 'python')
    $python = Join-Path $pack 'python\python.exe'

    $requirements = Join-Path $pack 'requirements.txt'
    $wheels = Join-Path $pack 'wheels'
    Copy-Item (Join-Path $repo 'python\requirements.txt') $requirements
    Invoke-Tool $python @('-m', 'pip', 'download', '--only-binary=:all:', '--platform', 'win_amd64', '--python-version', '3.12', '--implementation', 'cp',
        '--no-cache-dir', '--disable-pip-version-check', '-d', $wheels, '--require-hashes', '-r', (Join-Path $repo 'tools\requirements.lock'))

    # Installed here only to see which compiled files and licence files the packages bring.
    $venv = Join-Path $work 'venv'
    New-Environment $pack $venv | Out-Null
    $sitePackages = Join-Path $venv 'Lib\site-packages'

    # A new Windows does not have the Visual C++ runtime. Every part of it that a compiled file names goes next to python.exe,
    # where Windows looks before the system folder.
    $latin1 = [Text.Encoding]::GetEncoding(28591)
    $runtime = Get-ChildItem $sitePackages, (Join-Path $pack 'python') -Recurse -Include *.pyd, *.dll, *.exe |
        ForEach-Object { [regex]::Matches($latin1.GetString([IO.File]::ReadAllBytes($_.FullName)), '(?i)(msvcp140(_\w+)?|vcruntime140(_\w+)?|vccorlib140|concrt140|vcomp140)\.dll') } |
        ForEach-Object { $_.Value.ToLower() } | Sort-Object -Unique
    foreach ($name in $runtime) {
        $target = Join-Path $pack "python\$name"
        if (-not (Test-Path $target)) { Copy-Item (Join-Path $env:SystemRoot "System32\$name") $target }
    }
    Write-Host "Visual C++ runtime next to python.exe: $($runtime -join ', ')"

    $licenses = Join-Path $pack 'LICENSES'
    New-Item -ItemType Directory $licenses | Out-Null
    Copy-Item (Join-Path $pack 'python\LICENSE.txt') (Join-Path $licenses 'Python.txt')
    @(
        'Microsoft Visual C++ Runtime'
        ''
        "$($runtime -join ', ') in the python folder are the Microsoft Visual C++ 2015-2022 x64 runtime, copyright"
        'Microsoft Corporation, redistributed unmodified. They are Distributable Code under the Microsoft Visual Studio licence'
        'terms: https://visualstudio.microsoft.com/license-terms/'
        'The conditions for passing them on are in Python.txt, under "Additional Conditions for this Windows binary build".'
    ) | Set-Content (Join-Path $licenses 'VisualCppRuntime.txt') -Encoding ascii
    # METADATA names the licence of a package whose wheel carries no licence file.
    Get-ChildItem $sitePackages -Recurse -File |
        Where-Object { $_.FullName -notlike "$sitePackages\pip*" -and $_.Extension -notin '.py', '.pyc' -and
            ($_.Name -match '^(LICEN[CS]E|COPYING|NOTICE|AUTHORS|THIRD.?PARTY)' -or $_.FullName -match '\.dist-info\\(licenses\\|METADATA$)') } |
        ForEach-Object {
            $to = Join-Path $licenses $_.FullName.Substring($sitePackages.Length + 1)
            New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
            Copy-Item -LiteralPath $_.FullName $to
        }

    $info = @{ python = $pythonVersion; requirements_sha256 = (Get-FileHash $requirements -Algorithm SHA256).Hash.ToLower(); built = (Get-Date -Format 'yyyy-MM-dd') }
    $info | ConvertTo-Json | Set-Content (Join-Path $pack 'pack.json') -Encoding ascii

    $name = 'pomelo-pdf-engine-x64.zip'
    $zip = Join-Path $OutDir $name
    Remove-Item $zip -ErrorAction SilentlyContinue
    Invoke-Tool $tar @('-a', '-cf', $zip, '-C', $pack, 'python', 'wheels', 'LICENSES', 'requirements.txt', 'pack.json')

    # Try the archive as a user gets it: unpack, install with no internet, import everything and convert a PDF.
    $unpacked = Join-Path $work 'unpacked'
    New-Item -ItemType Directory $unpacked | Out-Null
    Invoke-Tool $tar @('-xf', $zip, '-C', $unpacked)
    $envPython = New-Environment $unpacked (Join-Path $work 'trial')
    Push-Location $repo
    $imports = & node -p "require('./src/features/engine-setup/packs').PACKS.python.check"
    Pop-Location
    Invoke-Tool $envPython @('-W', 'ignore', '-c', "import $imports")
    $sample = Join-Path $work 'sample.pdf'
    $text = Join-Path $work 'sample.txt'
    Invoke-Tool $envPython @('-c', "import sys, pymupdf; d = pymupdf.open(); d.new_page().insert_text((72, 72), 'Pomelo engine pack'); d.save(sys.argv[1])", $sample)
    Invoke-Tool $envPython @((Join-Path $repo 'python\pdf_to_text.py'), $sample, $text, 'txt')
    if ((Get-Content $text -Raw) -notmatch 'Pomelo engine pack') { throw 'The text of the sample PDF did not come through' }

    $sha256 = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    "$sha256  $name" | Set-Content (Join-Path $OutDir 'SHA256SUMS.txt') -Encoding ascii
    Write-Host "$zip"
    Write-Host "size $((Get-Item $zip).Length)  sha256 $sha256  requirements $($info.requirements_sha256)"
} finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
