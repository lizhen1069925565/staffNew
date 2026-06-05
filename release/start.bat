@echo off
setlocal
cd /d %~dp0
set VSTAFF_DIST_DIR=%~dp0dist
if not exist data mkdir data
backend\vstaff-backend\vstaff-backend.exe
pause
