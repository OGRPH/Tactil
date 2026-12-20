#Requires -Version 5.1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location (Join-Path $Root "desktop")

Write-Host "Building GlassDeck native Rust desktop app (Tauri v2)..." -ForegroundColor Cyan
cargo build --release
Copy-Item "target\release\glassdeck-desktop.exe" (Join-Path $Root "GlassDeck.exe") -Force
Write-Host "`nBuilt successfully: $(Join-Path $Root 'GlassDeck.exe')" -ForegroundColor Green
