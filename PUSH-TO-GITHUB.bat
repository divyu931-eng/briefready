@echo off
title Push BriefReady to GitHub
cd /d "%~dp0"
echo ============================================
echo   BriefReady  -^>  GitHub
echo ============================================
echo.
set /p USERNAME=GitHub username: 
set /p REPONAME=Repo name (default: briefready): 
if "%REPONAME%"=="" set REPONAME=briefready
echo.
where git >nul 2>nul
if errorlevel 1 (
  echo Git install nahi hai. https://git-scm.com/download/win se install karo,
  echo ya GitHub Desktop use karo - GITHUB-PE-KAISE-DAALNA-HAI.md dekho.
  pause
  exit /b 1
)
git init
git add -A
git commit -m "BriefReady - full app (Vercel + Cloudflare ready)"
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin https://github.com/%USERNAME%/%REPONAME%.git
echo.
echo Ab push hoga. Password ki jagah Personal Access Token daalo.
git push -u origin main
echo.
echo ============================================
echo   Done -^> https://github.com/%USERNAME%/%REPONAME%
echo   .env ya data/ dikhe to turant delete karo.
echo ============================================
pause
