@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0push-to-group-repo.ps1" -NoPause
echo.
pause
