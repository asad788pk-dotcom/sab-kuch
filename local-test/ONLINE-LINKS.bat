@echo off
rem Online test server ke maujooda links dobara dikhata hai (aur start page par likh deta hai).
title SAB KUCH - online links
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0online-links.ps1" -Root "%CD%"
pause
