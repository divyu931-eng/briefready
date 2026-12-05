@echo off
setlocal enabledelayedexpansion
title BriefReady - stop
cd /d "%~dp0"
echo.
echo   Stopping every BriefReady server on this machine...
set ANY=0
for /l %%i in (8080,1,8100) do (
  for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr ":%%i"') do (
    taskkill /f /pid %%p >nul 2>nul
    if not errorlevel 1 (
      set ANY=1
      echo    closed port %%i  ^(pid %%p^)
    )
  )
)
if "!ANY!"=="0" echo    nothing was running.
echo.
echo   Tip: also close old black "BriefReady" / "node" windows.
echo   Then in the browser press Ctrl+F5 before starting again.
pause
