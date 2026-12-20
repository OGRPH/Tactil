#Requires -Version 5.1
<#
.SYNOPSIS
Creates a Windows Defender Firewall inbound rule for iPadDeck on PRIVATE networks ONLY.
Automatically prompts for Administrator (UAC) if not already elevated.
#>
param(
    [int]$Port = 8420
)

$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator
)

if (-not $isAdmin) {
    Write-Host "Requesting Administrator privileges (UAC)..." -ForegroundColor Yellow
    $argList = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Port $Port"
    Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait
    exit $LASTEXITCODE
}

$RuleName = "GlassDeck Local LAN (TCP $Port)"

try {
    Remove-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue | Out-Null
    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort $Port `
        -Profile Private `
        -RemoteAddress LocalSubnet `
        -Action Allow `
        -Description "Allows GlassDeck connections from your local Private Wi-Fi/LAN subnet only." | Out-Null
    Write-Host "`n[OK] Windows Firewall rule added via NetSecurity: '$RuleName' (Private Profile + LocalSubnet only)." -ForegroundColor Green
} catch {
    Write-Host "New-NetFirewallRule failed ($($_.Exception.Message)). Falling back to netsh..." -ForegroundColor Yellow
    netsh advfirewall firewall delete rule name="$RuleName" | Out-Null
    netsh advfirewall firewall add rule name="$RuleName" dir=in action=allow protocol=TCP localport=$Port profile=private remoteip=localsubnet
    if ($LASTEXITCODE -eq 0) {
        Write-Host "`n[OK] Windows Firewall rule added via netsh: '$RuleName' (Private Profile + LocalSubnet only)." -ForegroundColor Green
    } else {
        Write-Host "`n[ERROR] Failed to add firewall rule. Exit code: $LASTEXITCODE" -ForegroundColor Red
    }
}

Write-Host "`nPress any key to close..." -ForegroundColor DarkGray
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
