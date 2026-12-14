@echo off
rem GHAR KA TEST: owner ka admin panel password, is computer par, SMS code ke baghair (pehli dafa, ya password bhool jayein).
rem Pehle 1-GHAR-START.bat chal raha ho. Password chhupa likha jata hai aur kisi file mein nahi jata.
title SAB KUCH - GHAR KA TEST - admin panel password (owner)
cd /d "%~dp0..\.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\admin-password.ps1" -Mode ghar
echo.
pause
