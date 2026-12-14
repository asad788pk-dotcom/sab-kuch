@echo off
rem INTERNET WALA TEST: owner ka admin panel password, is computer par, SMS code ke baghair (pehli dafa, ya password bhool jayein).
rem Pehle 1-ONLINE-START.bat chal raha ho. Password chhupa likha jata hai aur kisi file mein nahi jata.
title SAB KUCH - INTERNET WALA TEST - admin panel password (owner)
cd /d "%~dp0..\.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\admin-password.ps1" -Mode online
echo.
pause
