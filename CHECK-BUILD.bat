@echo off
chcp 65001 >nul
title BriefReady - which build is running?
cd /d "%~dp0"
echo.
echo   Asking the server on port 8080 (and 8081-8083) what build it is...
echo.
for %%p in (8080 8081 8082 8083) do (
  curl -s -m 2 http://localhost:%%p/api/version >nul 2>nul
  if not errorlevel 1 (
    echo   ---- port %%p ----
    curl -s http://localhost:%%p/api/version
    echo.
  )
)
echo.
echo   If nothing appeared above, no BriefReady server is running -
echo   that means the browser is showing an OLD cached page.
echo   Run START-BRIEFREADY.bat, then press Ctrl+F5 in the browser.
echo.
pause
