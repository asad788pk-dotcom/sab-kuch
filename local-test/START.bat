@echo off
rem  Sirf aik dafa ke liye: purani UPDATE.bat naya code laane ke baad yeh START.bat chalati hai.
rem  Ab sirf aik file chalani hai: SAB-KUCH-CHALAEIN.bat (menu). Yeh file apna kaam kar ke khud mit jati hai,
rem  aur agli UPDATE.bat ke baad bhi mit jati hai. Ise khud chalane ki zaroorat nahi.
title SAB KUCH - naya intezam
echo.
echo  ==================================================================
echo   Naya code aa gaya. Ab test ke liye SIRF AIK FILE hai:
echo.
echo       SAB-KUCH-CHALAEIN.bat   ^(local-test folder mein^)
echo.
echo   Us par double-click karein:  1 = ghar ka test,  2 = internet wala test  ^(update bhi khud^).
echo     3 = links,  4 = sab band,  5 = aur ^(Wi-Fi phones, admin password, madad^).
echo   Baqi sab woh khud karti hai.
echo   Poori baat: 00-PEHLE-YEH-PARHEIN.txt ^(abhi khul rahi hai^)
echo  ==================================================================
echo.
rem If this PC starts the online test by itself (old TEST-SERVER-PC.bat), point that to the new file.
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SAB KUCH online test.lnk"
if exist "%LNK%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='%~dp02-ONLINE-INTERNET\1-ONLINE-START.bat'; $s.Arguments='auto'; $s.WorkingDirectory='%~dp02-ONLINE-INTERNET'; $s.Save()"
if exist "%~dp000-PEHLE-YEH-PARHEIN.txt" start "" notepad "%~dp000-PEHLE-YEH-PARHEIN.txt"
call "%~dp0UPDATE.bat" --after-update
rem Done: remove this one-time file (it is not needed again).
(goto) 2>nul & del /q "%~f0"
