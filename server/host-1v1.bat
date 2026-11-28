@echo off
chcp 65001 >nul 2>&1
title ROOM CQB · 1v1 单挑联机服务端
echo ============================================
echo   ROOM CQB · 1v1 单挑联机服务端
echo ============================================
echo.
echo   默认端口 8080。房主运行本文件后，把本机局域网
echo   地址（或房间号）告诉对手，对方在游戏里加入即可。
echo.
echo   ⚠ 不要关闭此窗口！关闭即断开所有联机对局。
echo.
echo   启动中...
echo.

set "PORT=8080"
if exist "%~dp0node-portable\node.exe" (
  "%~dp0node-portable\node.exe" "%~dp0server\cqb-server.js" --port=%PORT%
) else (
  node "%~dp0server\cqb-server.js" --port=%PORT%
)

echo.
echo   服务端已停止。
pause
