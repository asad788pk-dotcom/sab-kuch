@echo off
title SAB KUCH - band karein
cd /d "%~dp0.."
docker compose --profile full stop
echo.
echo  Sab band ho gaya. Aap ka data mehfooz hai; START.bat se dobara chalayein.
pause
