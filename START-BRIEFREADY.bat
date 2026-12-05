@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title BriefReady - starting
cd /d "%~dp0"

echo.
echo   ============================================================
echo    BriefReady
echo   ============================================================

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo    Node.js is NOT installed.
  echo    Install it once: https://nodejs.org  ^(big green LTS button^)
  echo    Then double-click this file again.
  echo.
  start "" "https://nodejs.org/en/download"
  pause
  exit /b 1
)

rem ---------------------------------------------------------------
rem  IMPORTANT: kill ANY old copy that is holding port 8080.
rem  That is why an old version can keep showing up in the browser.
rem ---------------------------------------------------------------
echo.
echo   Checking port 8080 for an old copy...
set FOUND=0
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr ":8080"') do (
  set FOUND=1
  echo    old copy still running ^(pid %%p^) -^> closing it
  taskkill /f /pid %%p >nul 2>nul
)
if "!FOUND!"=="1" (
  echo    waiting for the port to free up...
  timeout /t 2 >nul
) else (
  echo    port 8080 is free.
)

rem ---------------------------------------------------------------
rem  choose the port: 8080 if free, otherwise the next one
rem ---------------------------------------------------------------
set PORT=8080
for /l %%i in (8080,1,8099) do (
  if not defined PICKED (
    netstat -ano | findstr /r /c:":%%i " | findstr /c:"LISTENING" >nul 2>nul
    if errorlevel 1 (
      set PORT=%%i
      set PICKED=1
    )
  )
)

rem .env PORT= wins if the user set one
if exist ".env" (
  for /f "usebackq tokens=1,2 delims==" %%a in (".env") do (
    if /i "%%a"=="PORT" if not "%%b"=="" set PORT=%%b
  )
)

echo.
if exist ".env" (
  echo    API keys : .env  ^(open in Notepad, save, restart^)
) else (
  echo    API keys : .env missing - rule engine will be used
)
echo    Port     : %PORT%
echo    URL      : http://localhost:%PORT%
echo.
echo    Keeping this black window OPEN keeps the site online.
echo   ============================================================
echo.

set CACHEBUST=%RANDOM%%RANDOM%
start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:%PORT%/?v=%CACHEBUST%"
node server\index.js

echo.
echo   Server stopped. If the browser shows an old site, press Ctrl+F5.
pause
