#Requires -Version 5.1
<#
.SYNOPSIS
Builds a fully standalone Windows installer (Tactil_<version>_x64-setup.exe)
with the Python FastAPI backend bundled as a PyInstaller sidecar (no Python required on target PC).
#>
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$PyExe = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $PyExe)) {
    Write-Error "Virtual environment not found. Run scripts\setup.ps1 first."
    exit 1
}

# 1. Ensure PyInstaller is installed in .venv
& $PyExe -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing PyInstaller into .venv..." -ForegroundColor Yellow
    & $PyExe -m pip install pyinstaller --quiet
}

# 2. Bundle Python backend + frontend/ into a single self-contained sidecar exe
Write-Host "[1/2] Bundling standalone Python backend sidecar (PyInstaller)..." -ForegroundColor Cyan
$BinDir = Join-Path $Root "desktop\binaries"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$SidecarName = "tactil-agent-x86_64-pc-windows-msvc"
& $PyExe -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --noconsole `
    --name $SidecarName `
    --distpath $BinDir `
    --workpath (Join-Path $Root "build\pyinstaller") `
    --specpath (Join-Path $Root "build") `
    --add-data "$(Join-Path $Root 'frontend');frontend" `
    --collect-all uvicorn `
    --collect-all websockets `
    --collect-all sounddevice `
    --collect-all _sounddevice_data `
    --collect-all soundfile `
    --collect-all _soundfile_data `
    --collect-all pycaw `
    --collect-all comtypes `
    --collect-all winrt `
    --hidden-import backend.main `
    --hidden-import backend.actions `
    --hidden-import backend.config_store `
    --hidden-import backend.now_playing `
    --hidden-import backend.obs_client `
    --hidden-import backend.soundboard `
    --hidden-import backend.sys_monitor `
    --hidden-import backend.tray `
    --hidden-import backend.updater `
    --hidden-import backend.vault `
    --hidden-import backend.workspace_store `
    --hidden-import backend.workflow_engine `
    --hidden-import backend.plugin_runtime `
    --hidden-import yaml `
    --hidden-import backend.win_audio `
    --hidden-import backend.win_input `
    --hidden-import backend.win_window `
    run.py

$SidecarExe = Join-Path $BinDir "$SidecarName.exe"
if (-not (Test-Path $SidecarExe)) {
    Write-Error "PyInstaller failed to produce $SidecarExe"
    exit 1
}
Write-Host "Sidecar built: $SidecarExe ($([math]::Round((Get-Item $SidecarExe).Length / 1MB, 1)) MB)" -ForegroundColor Green

# 3. Build hardened Tauri v2 NSIS Windows installer (.exe)
Write-Host "`n[2/2] Building hardened Tauri v2 Windows installer (NSIS .exe)..." -ForegroundColor Cyan
Set-Location (Join-Path $Root "desktop")

$UserHome = $env:USERPROFILE
$CargoHome = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $UserHome ".cargo" }
$env:RUSTFLAGS = @(
    "-C control-flow-guard",
    "-C link-arg=/NXCOMPAT",
    "-C link-arg=/DYNAMICBASE",
    "-C link-arg=/HIGHENTROPYVA",
    "-C link-arg=/GUARD:CF",
    "--remap-path-prefix=$CargoHome=/cargo",
    "--remap-path-prefix=$UserHome=/user",
    "--remap-path-prefix=$Root=/tactil"
) -join " "

npx --yes @tauri-apps/cli@2 build --bundles nsis
if ($LASTEXITCODE -ne 0) {
    Write-Error "Tauri NSIS build failed (close any running Tactil window and retry)."
    exit $LASTEXITCODE
}

$NsisDir = Join-Path $Root "desktop\target\release\bundle\nsis"
$SetupExe = Get-ChildItem -Path $NsisDir -Filter "*-setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $SetupExe) {
    Write-Error "NSIS installer was not found in $NsisDir"
    exit 1
}

$OutDir = Join-Path $Root "dist"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$DestSetup = Join-Path $OutDir $SetupExe.Name
Copy-Item $SetupExe.FullName $DestSetup -Force

$Hash = (Get-FileHash $DestSetup -Algorithm SHA256).Hash
Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host "  Standalone Windows Installer Built Successfully!" -ForegroundColor Green
Write-Host "  File   : $DestSetup" -ForegroundColor Green
Write-Host "  Size   : $([math]::Round((Get-Item $DestSetup).Length / 1MB, 1)) MB" -ForegroundColor Green
Write-Host "  SHA256 : $Hash" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
