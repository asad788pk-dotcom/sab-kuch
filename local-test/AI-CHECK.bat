@echo off
title SAB KUCH - AI (Gemini) key check
cd /d "%~dp0.."
echo.
echo  Gemini AI key check ho rahi hai (server chal raha hona chahiye: START.bat)...
docker compose exec api node scripts/gemini-check.js
echo.
pause
