# SPDX-License-Identifier: AGPL-3.0-or-later
# Installs the PDF engine (PyMuPDF, python-docx, RapidOCR) and HEIC export from PyPI into vendor\pyenv. Needs a standard x64 Python 3.12 or 3.13 on PATH.
#   npm run setup:pdf
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env = Join-Path $root 'vendor\pyenv'
$py = Join-Path $env 'Scripts\python.exe'

function Assert-Done([string]$What) {
    if ($LASTEXITCODE -ne 0) { throw "$What ended with code $LASTEXITCODE" }
}

if (-not (Test-Path $py)) {
    Write-Host 'Creating Python environment in vendor\pyenv ...'
    python -m venv $env
    Assert-Done 'venv'
}
Write-Host 'Installing PyMuPDF, python-docx, RapidOCR and pillow-heif ...'
& $py -m pip install --quiet --upgrade --require-hashes -r (Join-Path $root 'tools\requirements.lock')
Assert-Done 'pip'
& $py -W ignore -c "import pymupdf, docx, pillow_heif, rapidocr; print('PDF, OCR and HEIC engines ready')"
Assert-Done 'The import check'
