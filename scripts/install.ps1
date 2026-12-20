#Requires -Version 5.1
<#
.SYNOPSIS
One-click installer for GlassDeck on Windows 10/11.
Checks Python, creates .venv & installs dependencies, configures the Private-LAN firewall rule,
optionally builds GlassDeck.exe (if Rust/Cargo is available), creates optional Startup/Desktop shortcuts,
and launches GlassDeck.
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  GlassDeck — One-Click Windows Installer" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check Python 3.10+ (offer winget install if missing)
function Test-PythonReady {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $cmd) { return $false }
    try {
        $ver = (& python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null).Trim()
        if ($ver -match '^(\d+)\.(\d+)$') {
            $maj = [int]$Matches[1]; $min = [int]$Matches[2]
            return ($maj -gt 3 -or ($maj -eq 3 -and $min -ge 10))
        }
    } catch {}
    return $false
}

if (-not (Test-PythonReady)) {
    Write-Host "[!] Python 3.10+ was not found on PATH." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        $ans = Read-Host "Install Python 3.12 automatically via winget? (Y/n)"
        if ($ans -eq "" -or $ans -match '^[Yy]') {
            winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
            # Refresh PATH in this session
            $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
        }
    }
    if (-not (Test-PythonReady)) {
        Write-Error "Python 3.10+ is required. Install it from https://www.python.org/downloads/ (check 'Add Python to PATH') and re-run install.bat."
        exit 1
    }
}
Write-Host "[1/5] Python detected." -ForegroundColor Green

# 2. Create .venv, install Python dependencies, generate PWA icons
Write-Host "[2/5] Setting up virtual environment and Python dependencies..." -ForegroundColor Cyan
& (Join-Path $PSScriptRoot "setup.ps1")

# 3. Configure Private-LAN Windows Firewall rule (TCP 8420)
Write-Host "`n[3/5] Configuring Private-LAN Windows Firewall rule (TCP 8420)..." -ForegroundColor Cyan
$fwAns = Read-Host "Add Windows Firewall rule so phones/tablets on your Wi-Fi can connect? (Y/n)"
if ($fwAns -eq "" -or $fwAns -match '^[Yy]') {
    Start-Process -FilePath "powershell.exe" `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'install_firewall.ps1')`"" `
        -Verb RunAs -Wait
} else {
    Write-Host "Skipped firewall rule. You can run scripts\install_firewall.ps1 anytime later." -ForegroundColor Yellow
}

# 4. Build native GlassDeck.exe if Rust/Cargo is installed and binary isn't already present
Write-Host "`n[4/5] Checking native desktop app (GlassDeck.exe)..." -ForegroundColor Cyan
$NativeExe = Join-Path $Root "GlassDeck.exe"
if (Test-Path $NativeExe) {
    Write-Host "GlassDeck.exe is already present." -ForegroundColor Green
} elseif (Get-Command cargo -ErrorAction SilentlyContinue) {
    $buildAns = Read-Host "Rust (cargo) detected! Build native GlassDeck.exe desktop app now? (Y/n)"
    if ($buildAns -eq "" -or $buildAns -match '^[Yy]') {
        & (Join-Path $PSScriptRoot "build_desktop.ps1")
    }
} else {
    Write-Host "Rust not installed — GlassDeck will run via Windows System Tray + your browser (no Rust required)." -ForegroundColor Gray
}

# 5. Optional Desktop & Startup shortcuts
Write-Host "`n[5/5] Shortcuts & Startup..." -ForegroundColor Cyan
$startupAns = Read-Host "Start GlassDeck automatically when Windows signs in? (y/N)"
if ($startupAns -match '^[Yy]') {
    & (Join-Path $PSScriptRoot "install_startup.ps1")
}

$desktopAns = Read-Host "Create a GlassDeck shortcut on your Desktop? (Y/n)"
if ($desktopAns -eq "" -or $desktopAns -match '^[Yy]') {
    $DesktopDir = [Environment]::GetFolderPath("Desktop")
    $ShortcutPath = Join-Path $DesktopDir "GlassDeck.lnk"
    $WshShell = New-Object -ComObject WScript.Shell
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    if (Test-Path $NativeExe) {
        $Shortcut.TargetPath = $NativeExe
        $Shortcut.Arguments = ""
    } else {
        $Shortcut.TargetPath = "wscript.exe"
        $Shortcut.Arguments = "`"$(Join-Path $Root 'start_tray.vbs')`""
    }
    $Shortcut.WorkingDirectory = $Root
    $Shortcut.Description = "GlassDeck"
    $IconPath = Join-Path $Root "desktop\icons\icon.ico"
    if (Test-Path $IconPath) {
        $Shortcut.IconLocation = $IconPath
    }
    $Shortcut.Save()
    Write-Host "Desktop shortcut created: $ShortcutPath" -ForegroundColor Green
}

Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "  GlassDeck installation complete!" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green

$launchAns = Read-Host "Launch GlassDeck now? (Y/n)"
if ($launchAns -eq "" -or $launchAns -match '^[Yy]') {
    if (Test-Path $NativeExe) {
        Start-Process -FilePath $NativeExe -WorkingDirectory $Root
    } else {
        Start-Process -FilePath "wscript.exe" -ArgumentList "`"$(Join-Path $Root 'start_tray.vbs')`"" -WorkingDirectory $Root
        Start-Sleep -Seconds 2
        Start-Process "http://localhost:8420/editor"
    }
}
