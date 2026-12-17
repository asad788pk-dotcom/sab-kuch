@echo off
title SAB KUCH - INTERNET WALA TEST - AI (Gemini) key check
cd /d "%~dp0..\.."
echo.
echo  Gemini AI key check ho rahi hai (internet wala test chal raha hona chahiye: SAB-KUCH-CHALAEIN.bat mein 1)...
docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\system\docker-compose.online.yml exec api node scripts/gemini-check.js
echo.
pause
