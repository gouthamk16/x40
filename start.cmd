@echo off
rem Starts x40 on this computer and opens it in the browser. Close this window to stop it.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo x40 needs Node.js 22.12 or newer. Get it from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Setting up x40. This happens once.
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm start
pause
