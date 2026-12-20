#Requires -Version 5.1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "Setting up GlassDeck in $Root..." -ForegroundColor Cyan

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    Write-Error "Python 3.10+ is required on PATH. Install Python from https://www.python.org/downloads/"
    exit 1
}

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Creating Python virtual environment (.venv)..." -ForegroundColor Yellow
    python -m venv .venv
}

Write-Host "Installing dependencies..." -ForegroundColor Yellow
& ".\.venv\Scripts\python.exe" -m pip install --upgrade pip
& ".\.venv\Scripts\pip.exe" install -r requirements.txt

Write-Host "Generating PWA icons..." -ForegroundColor Yellow
& ".\.venv\Scripts\python.exe" -c "from run import ensure_pwa_icons; ensure_pwa_icons()"

Write-Host "`nSetup complete!" -ForegroundColor Green
Write-Host "Run '.\start.bat' to launch with terminal QR code, or double-click 'start_tray.vbs' for system tray mode." -ForegroundColor Cyan
