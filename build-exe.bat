@echo off
echo ============================================
echo   V-Staff Studio 单机 EXE 一键构建
echo ============================================
echo.

:: ── 自动选择输出目录（避开被沙箱锁定的 release\win-unpacked）──
set OUT_DIR=release
if exist release\win-unpacked\resources\app.asar (
    echo [警告] release\win-unpacked 被锁定，改用 release-fresh\
    set OUT_DIR=release-fresh
    :: 确保 extraResources 指向新目录
    powershell -Command "(gc package.json) -replace 'release/backend', 'release-fresh/backend' -replace 'release/hermes', 'release-fresh/hermes' | sc package.json"
)

echo 输出目录: %OUT_DIR%
echo.

:: ══════════════════════════════════════════
echo [1/4] 前端构建...
call npx vite build
if %ERRORLEVEL% neq 0 (
    echo 前端构建失败!
    exit /b %ERRORLEVEL%
)

:: ══════════════════════════════════════════
echo.
echo [2/4] Hermes PyInstaller 打包...
call pyinstaller hermes\hermes.spec --distpath %OUT_DIR%\hermes --workpath build\hermes --noconfirm
if %ERRORLEVEL% neq 0 (
    echo Hermes 打包失败!
    exit /b %ERRORLEVEL%
)

:: ══════════════════════════════════════════
echo.
echo [3/4] Backend PyInstaller 打包...
call pyinstaller backend\backend.spec --distpath %OUT_DIR%\backend --workpath build\backend --noconfirm
if %ERRORLEVEL% neq 0 (
    echo Backend 打包失败!
    exit /b %ERRORLEVEL%
)

:: ══════════════════════════════════════════
echo.
echo [4/4] Electron 安装包构建...
call npx electron-builder --win --c.directories.output=%OUT_DIR%
if %ERRORLEVEL% neq 0 (
    echo Electron 打包失败!
    exit /b %ERRORLEVEL%
)

:: ── 恢复 package.json（如果被修改过）──
if "%OUT_DIR%"=="release-fresh" (
    powershell -Command "(gc package.json) -replace 'release-fresh/backend', 'release/backend' -replace 'release-fresh/hermes', 'release/hermes' | sc package.json"
)

echo.
echo ============================================
echo   构建完成!
echo   产物: %OUT_DIR%\V-Staff Studio-*-x64.exe
echo ============================================
pause
