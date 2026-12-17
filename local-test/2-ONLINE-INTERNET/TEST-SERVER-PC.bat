@echo off
setlocal
rem  TEST-SERVER-PC.bat = is computer ko testing ke dino ka server banata hai:
rem    1. bijli par lage hone tak computer kabhi so (sleep) nahi jayega
rem    2. computer on ho kar sign in hote hi 1-ONLINE-START.bat (isi folder mein) khud chal jayega
rem  Wapas normal karna ho: TEST-SERVER-PC.bat off
title SAB KUCH - test server computer
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\SAB KUCH online test.lnk"
echo.
if /i "%~1"=="off" goto off

echo  ===== Is computer ko test server banana =====
echo.
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
echo  [1] Bijli par lage hone tak computer ab sleep nahi karega. (Screen band ho sakti hai, is se farq nahi parta.)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath='%~dp01-ONLINE-START.bat'; $s.Arguments='auto'; $s.WorkingDirectory='%~dp0'; $s.Save()"
if errorlevel 1 (
  echo  [2] Startup mein shortcut nahi ban saka. Is window ka screenshot Claude ko bhejein.
) else (
  echo  [2] Computer on hone par 1-ONLINE-START.bat ab khud chalega.
)
echo.
echo  Aik kaam aap ne khud karna hai: Docker Desktop kholein, Settings ^(gear^) ^> General mein
echo  "Start Docker Desktop when you sign in to your computer" par tick lagayein, phir Apply.
echo.
echo  Yaad rahe: har baar computer on hone par test ka link badal jata hai.
echo  Naya link dekhne ke liye SAB-KUCH-CHALAEIN.bat mein 2 dabayein aur testers ko bhej dein.
echo.
pause
exit /b 0

:off
if exist "%LNK%" del "%LNK%"
powercfg /change standby-timeout-ac 30
echo  Wapas normal: 1-ONLINE-START.bat ab khud nahi chalega, aur computer 30 minute baad sleep karega.
echo  Server band karna ho to SAB-KUCH-CHALAEIN.bat mein 3 dabayein.
echo.
pause
exit /b 0
