@echo off
rem GHAR KA TEST band. Data mehfooz rehta hai; 1-GHAR-START.bat se dobara chalayein.
rem "nopause" = doosri file ise chala rahi hai (2-ONLINE-INTERNET\1-ONLINE-START.bat), ruk kar na poochein.
title SAB KUCH - GHAR KA TEST band
setlocal
cd /d "%~dp0..\.."
echo  Ghar ka test band ho raha hai...
docker compose --profile full stop
echo.
echo  Ghar ka test band ho gaya. Aap ka data mehfooz hai; 1-GHAR-START.bat se dobara chalayein.
if /i not "%~1"=="nopause" pause
