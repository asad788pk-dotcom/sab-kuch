@echo off
rem Online test server: login codes of real numbers (owner, staff), which have no SMS yet.
rem Test numbers don't need this: they use the fixed test code on the start page.
title SAB KUCH - online login codes (owner)
cd /d "%~dp0.."
:loop
cls
echo  ===== Online test server: aap ke (owner / staff) login codes, pichle 10 minute =====
echo  Yeh codes kisi ko na batayein, sirf us staff member ko jis ka number hai.
echo  Code sirf us number ka banta hai jo admin panel mein staff bana ho. Owner ko code nahi chahiye: ADMIN-PASSWORD.bat
echo.
docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\docker-compose.online.yml logs --no-color --since 10m api 2>&1 | findstr /l /c:"SMS to +92" /c:"no such" /c:"not found" /c:"error"
echo.
echo  (Har 5 second mein taaza hota hai. Band karne ke liye yeh window band kar dein.)
timeout /t 5 /nobreak >nul
goto loop
