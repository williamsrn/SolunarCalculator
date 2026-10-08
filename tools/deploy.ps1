# Deploys the static site to the server over SSH.
# Usage (from anywhere):  powershell -ExecutionPolicy Bypass -File tools\deploy.ps1
# Streams a compressed tar over one ssh connection, so you get a single password prompt.
# Only overwrites/adds files; it does not delete anything already on the server.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$configPath = Join-Path $PSScriptRoot "deploy.config.ps1"
if (-not (Test-Path $configPath)) {
    Write-Host "Missing tools\deploy.config.ps1. Copy tools\deploy.config.example.ps1 to it and fill it in." -ForegroundColor Red
    exit 1
}
. $configPath

# .htaccess: the caching rules (browsers check for newer pages and scripts after an upload)
$items = ".htaccess", "index.html", "about.html", "references.html", "style.css", "js", "data"
foreach ($i in $items) {
    if (-not (Test-Path $i)) { Write-Host "Missing $i - run from the project folder." -ForegroundColor Red; exit 1 }
}

Write-Host "Deploying to $User@${HostName}:$Remote ..." -ForegroundColor Cyan

# A temp .cmd file avoids PowerShell mangling the binary pipe and the nested quotes.
$cmdFile = Join-Path $env:TEMP "solunar-deploy.cmd"
$line = "tar -czf - --exclude=data/README.md $($items -join ' ') | ssh -p $Port $User@$HostName ""mkdir -p '$Remote' && tar -xzf - -C '$Remote'"""
Set-Content -Path $cmdFile -Value "@echo off`r`n$line" -Encoding ASCII

& cmd /c $cmdFile
$code = $LASTEXITCODE
Remove-Item $cmdFile -ErrorAction SilentlyContinue

if ($code -eq 0) { Write-Host "Done." -ForegroundColor Green } else { Write-Host "Deploy failed (exit $code)." -ForegroundColor Red }
exit $code
