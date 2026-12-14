@echo off
rem  Sirf aik dafa ke liye: purani UPDATE.bat naya code laane ke baad yeh START.bat chalati hai.
rem  Ab files do folder mein hain (1-GHAR-OFFLINE aur 2-ONLINE-INTERNET). Yeh file apna kaam kar ke khud mit jati hai,
rem  aur agli UPDATE.bat ke baad bhi mit jati hai. Ise khud chalane ki zaroorat nahi.
title SAB KUCH - naya intezam
echo.
echo  ==================================================================
echo   Naya code aa gaya. Ab test ki files DO FOLDERS mein hain:
echo.
echo     1-GHAR-OFFLINE ........ ghar ka test, sirf yeh computer ^(offline^)
echo     2-ONLINE-INTERNET ..... internet wala test, testers ke liye ^(online^)
echo.
echo   Har folder mein 1, 2, 3 number wali files: 1 = chalana, 3 = band karna.
echo   Poori baat: 00-PEHLE-YEH-PARHEIN.txt ^(abhi khul rahi hai^)
echo  ==================================================================
echo.
rem If this PC starts the online test by itself (old TEST-SERVER-PC.bat), point that to the new file.
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SAB KUCH online test.lnk"
if exist "%LNK%" powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='%~dp02-ONLINE-INTERNET\1-ONLINE-START.bat'; $s.Arguments='auto'; $s.WorkingDirectory='%~dp02-ONLINE-INTERNET'; $s.Save()"
if exist "%~dp000-PEHLE-YEH-PARHEIN.txt" start "" notepad "%~dp000-PEHLE-YEH-PARHEIN.txt"
start "" explorer "%~dp0."
call "%~dp0UPDATE.bat" --after-update
rem Done: remove this one-time file (it is not needed again).
(goto) 2>nul & del /q "%~f0"
