#Requires -Version 5.1
<#
.SYNOPSIS
Adds Tactil to the current user's Windows Startup folder.
#>
$Root = Split-Path -Parent $PSScriptRoot
$NativeExe = Join-Path $Root "Tactil.exe"
$TrayVbs = Join-Path $Root "start_tray.vbs"
$StartupDir = [Environment]::GetFolderPath("Startup")
$ShortcutPath = Join-Path $StartupDir "Tactil.lnk"

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
if (Test-Path $NativeExe) {
    $Shortcut.TargetPath = $NativeExe
    $Shortcut.Arguments = ""
} else {
    $Shortcut.TargetPath = "wscript.exe"
    $Shortcut.Arguments = "`"$TrayVbs`""
}
$Shortcut.WorkingDirectory = $Root
$Shortcut.Description = "Tactil Native Desktop App"
$Shortcut.Save()

Write-Host "Startup shortcut created at: $ShortcutPath" -ForegroundColor Green
Write-Host "Tactil will now launch automatically when you sign in." -ForegroundColor Cyan
