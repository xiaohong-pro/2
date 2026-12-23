@echo off
rem Launcher for push-to-github.ps1 (ASCII only, no encoding issues in cmd)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0push-to-github.ps1" %*
echo.
pause
