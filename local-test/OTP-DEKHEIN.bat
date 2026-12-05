@echo off
title SAB KUCH - login codes
cd /d "%~dp0.."
echo.
echo  Pichle 30 minute ke login codes (sab se neeche wala sab se naya hai):
echo.
docker compose logs api --since 30m --no-log-prefix 2>nul | findstr /C:"SMS to"
echo.
echo  Har line mein: [SMS to +92300xxxxxxx] Your SAB KUCH code is 123456
echo.
pause
