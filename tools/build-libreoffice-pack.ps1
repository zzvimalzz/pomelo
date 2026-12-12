# SPDX-License-Identifier: AGPL-3.0-or-later
# Builds pomelo-libreoffice-x64.zip, which Pomelo installs LibreOffice from: the official MSI unpacked (not installed), without what
# a conversion never uses, with the Visual C++ runtime next to soffice.exe. The zip converts a document before it counts as built.
# Needs an internet connection and no administrator rights.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-libreoffice-pack.ps1 [-OutDir <folder>]
param([string]$OutDir = (Join-Path ([IO.Path]::GetTempPath()) 'pomelo-engine-pack'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$version = '26.8.3.1'
$msiSha256 = '0e6918c273eabbdbbd800ee0dacbbf130a14c13c2e4cec861b06dd59e015bf94'
$release = $version -replace '\.\d+$', ''
# The first address serves only the current releases; the second keeps every release, under the full four-part version.
$msiUrls = @(
    "https://download.documentfoundation.org/libreoffice/stable/$release/win/x86_64/LibreOffice_${release}_Win_x86-64.msi"
    "https://downloadarchive.documentfoundation.org/libreoffice/old/$version/win/x86_64/LibreOffice_${version}_Win_x86-64.msi"
)

# What a conversion never uses, as a folder and a pattern for the names in it: the installer itself, help, the user interface in
# other languages and its icons, spelling dictionaries other than English, clip art, document templates, macros and LibreOffice's
# own Python. Of the templates, "internal" (the one HTML files are opened with) and "l10n" (Japanese and Chinese page defaults) stay.
# Before removing anything more, convert the same documents with and without it and compare the pages.
$unused = @(
    @('.', '\.msi$|^(help|readmes)$'),
    @('program', '^(wizards|python.*)$'),
    @('program\resource', '^(?!common$|en_)'),
    @('share', '^(autotext|basic|gallery|wizards)$'),
    @('share\template\common', '^(?!internal$|l10n$)'),
    @('share\config', '^images_.*\.zip$'),
    @('share\extensions', '^dict-(?!en$)'),
    @('share\registry', '^Langpack-(?!en-)'),
    @('share\registry\res', '^(registry|fcfg_langpack)_(?!en-)')
)

$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
$work = Join-Path ([IO.Path]::GetTempPath()) "pomelo-lo-pack-$PID"
$pack = Join-Path $work 'pack'

try {
    New-Item -ItemType Directory -Force $work, $OutDir | Out-Null

    $msi = Join-Path $work 'libreoffice.msi'
    foreach ($url in $msiUrls) {
        try { Invoke-WebRequest $url -OutFile $msi -UseBasicParsing; break }
        catch { if ($url -eq $msiUrls[-1]) { throw } }
    }
    if ((Get-FileHash $msi -Algorithm SHA256).Hash -ne $msiSha256) { throw 'The LibreOffice installer does not match its checksum' }

    # An administrative image: the files are written out and nothing is installed.
    $u = Start-Process msiexec.exe -ArgumentList "/a `"$msi`" /qn TARGETDIR=`"$pack`"" -Wait -PassThru
    if ($u.ExitCode -ne 0) { throw "LibreOffice could not be unpacked (Windows Installer code $($u.ExitCode))" }

    foreach ($rule in $unused) {
        $folder = Join-Path $pack $rule[0]
        if (Test-Path $folder) { Get-ChildItem $folder | Where-Object Name -Match $rule[1] | Remove-Item -Recurse -Force }
    }
    # A new Windows does not have the Visual C++ runtime that LibreOffice ships in System64.
    $runtime = @(Get-ChildItem (Join-Path $pack 'System64') -Filter *.dll)
    if (-not $runtime) { throw 'The Visual C++ runtime is not in the LibreOffice installer' }
    $runtime | Copy-Item -Destination (Join-Path $pack 'program')

    # LibreOffice's own licence texts (LICENSE.html, NOTICE) are already at the top of the pack.
    $licenses = Join-Path $pack 'LICENSES'
    New-Item -ItemType Directory $licenses | Out-Null
    @(
        'Microsoft Visual C++ Runtime'
        ''
        "$($runtime.Name -join ', ') in the program folder are the Microsoft Visual C++ x64 runtime, copyright"
        'Microsoft Corporation, redistributed unmodified from the LibreOffice installer. They are Distributable Code under the'
        'Microsoft Visual Studio licence terms: https://visualstudio.microsoft.com/license-terms/'
    ) | Set-Content (Join-Path $licenses 'VisualCppRuntime.txt') -Encoding ascii
    @(
        "LibreOffice $version is free software, mainly under the Mozilla Public License 2.0. Its licence texts are LICENSE.html,"
        'license.txt and NOTICE at the top of this archive. Its source code is at'
        "https://download.documentfoundation.org/libreoffice/src/$release/"
    ) | Set-Content (Join-Path $licenses 'LibreOfficeSource.txt') -Encoding ascii

    $name = 'pomelo-libreoffice-x64.zip'
    $zip = Join-Path $OutDir $name
    Remove-Item $zip -ErrorAction SilentlyContinue
    & $tar -a -cf $zip -C $pack @(Get-ChildItem $pack -Name)
    if ($LASTEXITCODE -ne 0) { throw "tar ended with code $LASTEXITCODE" }

    # Try the archive as a user gets it: unpack it and convert a document. HTML needs one of the templates that were kept.
    $unpacked = Join-Path $work 'unpacked'
    New-Item -ItemType Directory $unpacked | Out-Null
    & $tar -xf $zip -C $unpacked
    if ($LASTEXITCODE -ne 0) { throw "tar ended with code $LASTEXITCODE" }
    $sample = Join-Path $work 'sample.html'
    '<h1>Pomelo engine pack</h1>' | Set-Content $sample -Encoding ascii
    $profileUrl = ([Uri](Join-Path $work 'profile')).AbsoluteUri
    $arguments = "-env:UserInstallation=$profileUrl --headless --norestore --convert-to pdf --outdir `"$work`" `"$sample`""
    $c = Start-Process (Join-Path $unpacked 'program\soffice.exe') -ArgumentList $arguments -PassThru
    if (-not $c.WaitForExit(180000)) { $c.Kill(); throw 'LibreOffice did not finish converting the sample document' }
    $converted = Join-Path $work 'sample.pdf'
    if (-not (Test-Path $converted) -or [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($converted)[0..3]) -ne '%PDF') { throw 'LibreOffice did not convert the sample document' }

    $sha256 = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    "$sha256  $name" | Set-Content (Join-Path $OutDir 'SHA256SUMS.txt') -Encoding ascii
    Write-Host "$zip"
    Write-Host "size $((Get-Item $zip).Length)  sha256 $sha256  LibreOffice $version"
} finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
