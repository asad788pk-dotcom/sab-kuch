@echo off
rem INTERNET WALA TEST: owner ke banaye hue staff ke pehli dafa wale login codes (SMS abhi nahi).
rem Test numbers ko is ki zaroorat nahi: woh password 786786 se login karte hain (TEST-ACCOUNTS.txt).
title SAB KUCH - INTERNET WALA TEST - staff login codes (owner)
cd /d "%~dp0..\.."
:loop
cls
echo  ===== Internet wala test: aap ke (owner / staff) login codes, pichle 10 minute =====
echo  Yeh codes kisi ko na batayein, sirf us staff member ko jis ka number hai.
echo  Code sirf us number ka banta hai jo admin panel mein staff bana ho. Owner ko code nahi chahiye: SAB-KUCH-CHALAEIN.bat mein 5 phir 2
echo.
docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\system\docker-compose.online.yml logs --no-color --since 10m api 2>&1 | findstr /l /c:"SMS to +92" /c:"no such" /c:"not found" /c:"error"
echo.
echo  (Har 5 second mein taaza hota hai. Band karne ke liye yeh window band kar dein.)
timeout /t 5 /nobreak >nul
goto loop
