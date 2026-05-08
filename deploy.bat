@echo off
chcp 65001 >nul 2>&1
echo ══════════════════════════════════════════════
echo   V-Staff Studio 局域网部署脚本
echo ══════════════════════════════════════════════
echo.

:: 1. 构建前端
echo [1/3] 构建前端...
cd /d e:\project\v-staff-studio
call npm run build
if %ERRORLEVEL% neq 0 (
    echo 前端构建失败！
    pause
    exit /b 1
)
echo 前端构建完成！
echo.

:: 2. 启动后端（如果未运行）
echo [2/3] 检查后端服务...
curl -s http://127.0.0.1:8000/api/health >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo 后端未运行，正在启动...
    start "V-Staff Backend" cmd /c "cd /d e:\project\v-staff-studio\backend && python main.py"
    timeout /t 3 >nul
) else (
    echo 后端已在运行。
)
echo.

:: 3. 检查 nginx
echo [3/3] 检查 nginx...
where nginx >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo nginx 未安装！
    echo.
    echo 请下载 nginx for Windows：https://nginx.org/en/download.html
    echo 解压后：
    echo   1. 将 e:\project\v-staff-studio\nginx.conf 复制为 nginx 的 conf\nginx.conf
    echo   2. 运行 nginx.exe 启动服务
    echo   3. 局域网用户访问 http://你的IP/
    echo.
    pause
    exit /b 1
)

:: 复制配置
echo 更新 nginx 配置...
copy /y e:\project\v-staff-studio\nginx.conf "C:\nginx\conf\nginx.conf" >nul 2>&1

:: 启动或重载 nginx
tasklist /fi "imagename eq nginx.exe" 2>nul | find "nginx.exe" >nul
if %ERRORLEVEL% equ 0 (
    echo 重载 nginx 配置...
    nginx -s reload
) else (
    echo 启动 nginx...
    start nginx
)

echo.
echo ══════════════════════════════════════════════
echo   部署完成！
echo.
echo   局域网访问地址：
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr "IPv4"') do (
    for /f "tokens=1" %%b in ("%%a") do echo   http://%%b/
)
echo.
echo   停止服务：nginx -s quit
echo ══════════════════════════════════════════════
pause
