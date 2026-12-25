@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0Start-CodeForest.ps1" %*
if errorlevel 1 pause
