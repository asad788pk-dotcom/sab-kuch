@echo off
rem INTERNET WALA TEST: maujooda links dobara dikhata hai (aur testers ke start page par likh deta hai).
title SAB KUCH - INTERNET WALA TEST - links
cd /d "%~dp0..\.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\online-links.ps1" -Root "%CD%"
pause
