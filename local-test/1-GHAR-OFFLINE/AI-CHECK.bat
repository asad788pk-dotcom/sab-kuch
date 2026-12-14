@echo off
title SAB KUCH - GHAR KA TEST - AI (Gemini) key check
cd /d "%~dp0..\.."
echo.
echo  Gemini AI key check ho rahi hai (ghar ka test chal raha hona chahiye: SAB-KUCH-CHALAEIN.bat mein 1)...
docker compose exec api node scripts/gemini-check.js
echo.
pause
