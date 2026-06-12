@echo off
echo ============================================
echo   V-Staff Studio 单机 EXE 构建脚本
echo ============================================
echo.

echo [1/4] 前端构建...
call npx vite build
if %ERRORLEVEL% neq 0 (
    echo 前端构建失败!
    exit /b %ERRORLEVEL%
)

echo.
echo [2/4] Hermes PyInstaller 打包...
call pyinstaller hermes\hermes.spec --distpath release\hermes --workpath build\hermes --noconfirm
if %ERRORLEVEL% neq 0 (
    echo Hermes 打包失败!
    exit /b %ERRORLEVEL%
)

echo.
echo [3/4] Backend PyInstaller 打包...
call pyinstaller backend\backend.spec --distpath release\backend --workpath build\backend --noconfirm
if %ERRORLEVEL% neq 0 (
    echo Backend 打包失败!
    exit /b %ERRORLEVEL%
)

echo.
echo [4/4] Electron 安装包构建...
call npx electron-builder --win
if %ERRORLEVEL% neq 0 (
    echo Electron 打包失败!
    exit /b %ERRORLEVEL%
)

echo.
echo ============================================
echo   构建完成!
echo   产物: release\V-Staff Studio-*-x64.exe
echo ============================================
