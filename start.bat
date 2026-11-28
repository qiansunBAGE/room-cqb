@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" http://127.0.0.1:8099/
where node >nul 2>nul
if %errorlevel%==0 (
  node serve.js
) else (
  "..\VR OI\node-portable\node.exe" serve.js
)
pause
