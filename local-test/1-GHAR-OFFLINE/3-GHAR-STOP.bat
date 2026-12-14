@echo off
rem GHAR KA TEST band. Data mehfooz rehta hai; 1-GHAR-START.bat se dobara chalayein.
rem "nopause" = doosri file ise chala rahi hai (2-ONLINE-INTERNET\1-ONLINE-START.bat), ruk kar na poochein.
title SAB KUCH - GHAR KA TEST band
setlocal
cd /d "%~dp0..\.."
echo  Ghar ka test band ho raha hai...
docker compose --profile full stop
rem The Wi-Fi download page (apk) is only in the phone file: stop it too, if it is running.
docker compose -f docker-compose.yml -f local-test/system/docker-compose.phone.yml --profile full stop apk >nul 2>&1
echo.
echo  Ghar ka test band ho gaya. Aap ka data mehfooz hai; SAB-KUCH-CHALAEIN.bat se dobara chalayein.
if /i not "%~1"=="nopause" pause
