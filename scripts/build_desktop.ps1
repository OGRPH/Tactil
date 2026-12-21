#Requires -Version 5.1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $Root "desktop")

Write-Host "Building hardened GlassDeck native Rust desktop app (Tauri v2)..." -ForegroundColor Cyan

# Strip local username/workspace paths from compiled binary and enforce DEP/ASLR/CFG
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
    "--remap-path-prefix=$Root=/glassdeck"
) -join " "

cargo build --release
Copy-Item "target\release\glassdeck-desktop.exe" (Join-Path $Root "GlassDeck.exe") -Force
Write-Host "`nBuilt successfully: $(Join-Path $Root 'GlassDeck.exe')" -ForegroundColor Green
