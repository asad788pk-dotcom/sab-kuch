@echo off
rem GHAR KA TEST: apps aur panels ke login codes (SMS nahi aata, code yahan aata hai). Yeh window khuli rakhein.
title SAB KUCH - GHAR KA TEST - login codes (yeh window khuli rakhein)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\otp-window.ps1"
pause
