@echo off
rem Owner's admin-panel password, set on this computer with no SMS code (testing period, or a forgotten password).
rem The server (ONLINE-TEST.bat or START.bat) must be running. The password is typed hidden and is not saved in any file.
title SAB KUCH - admin panel password (owner)
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0admin-password.ps1"
echo.
pause
