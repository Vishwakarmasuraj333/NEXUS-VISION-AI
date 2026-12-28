# NEXUS VISION AI - One-Command Windows Launcher
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if (!(Test-Path "$Root\.venv\Scripts\python.exe")) {
    Write-Host "Virtual environment not found. Create it with: python -m venv .venv" -ForegroundColor Red
    exit 1
}

if (!(Test-Path "$Root\frontend\dist\index.html")) {
    Write-Host "Building frontend..." -ForegroundColor Cyan
    Push-Location "$Root\frontend"
    npm.cmd run build
    Pop-Location
}

Write-Host "Starting NEXUS VISION AI on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
& "$Root\.venv\Scripts\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
