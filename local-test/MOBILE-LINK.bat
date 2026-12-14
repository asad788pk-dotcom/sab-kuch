@echo off
rem Phone ke liye aik pakka link: ONLINE-TEST.bat ke naye links har dafa aap ki website ke aik page par chale jate hain.
rem Pehli dafa (aur website wali file dobara chahiye ho to) yeh chalayein. Tafseel: MOBILE-PARHEIN.txt
title SAB KUCH - phone ka pakka link
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0mobile-link.ps1" -Root "%CD%" -Mode setup
pause
