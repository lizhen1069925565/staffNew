param(
  [switch]$SkipFrontendBuild,
  [switch]$SkipPyInstallerInstall
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Release = Join-Path $Root "release"
$BackendRelease = Join-Path $Release "backend"
$DataDir = Join-Path $Release "data"

Set-Location $Root

Write-Host "[package] Root: $Root"

if (-not $SkipFrontendBuild) {
  Write-Host "[package] Building frontend..."
  npm run build
}

if (-not $SkipPyInstallerInstall) {
  Write-Host "[package] Checking PyInstaller..."
  python -m PyInstaller --version *> $null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "[package] Installing PyInstaller..."
    python -m pip install pyinstaller
  }
}

New-Item -ItemType Directory -Force -Path $Release | Out-Null
New-Item -ItemType Directory -Force -Path $BackendRelease | Out-Null
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

Write-Host "[package] Building backend exe..."
python -m PyInstaller `
  --noconfirm `
  --clean `
  --onedir `
  --name vstaff-backend `
  --paths "$Root\backend" `
  --distpath "$BackendRelease" `
  --workpath "$Root\build\pyinstaller" `
  --specpath "$Root\build\pyinstaller" `
  --collect-submodules routers `
  --collect-submodules modify_backend `
  --collect-submodules uvicorn `
  "$Root\backend\run_server.py"

Write-Host "[package] Copying frontend dist..."
New-Item -ItemType Directory -Force -Path (Join-Path $Release "dist") | Out-Null
Copy-Item -Path "$Root\dist\*" -Destination (Join-Path $Release "dist") -Recurse -Force

if (Test-Path "$Root\backend\.env") {
  Write-Host "[package] Copying backend .env..."
  Copy-Item "$Root\backend\.env" "$Release\.env" -Force
}

$StartBat = @"
@echo off
setlocal
cd /d %~dp0
set VSTAFF_DIST_DIR=%~dp0dist
if not exist data mkdir data
backend\vstaff-backend\vstaff-backend.exe
pause
"@
Set-Content -Path (Join-Path $Release "start.bat") -Value $StartBat -Encoding ASCII

Write-Host "[package] Done. Release directory: $Release"
Write-Host "[package] Start with: $Release\start.bat"
