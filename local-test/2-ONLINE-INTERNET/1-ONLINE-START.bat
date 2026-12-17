@echo off
setlocal
rem  1-ONLINE-START.bat = INTERNET WALA TEST: SAB KUCH ko internet par test server bana deta hai (muft, Cloudflare ke raaste).
rem  Testers kahin se bhi (doosre shehar se bhi) apps aur panels chala sakte hain, jab tak yeh computer
rem  aur Docker Desktop on hain. Ghar wala test (1-GHAR-OFFLINE) alag rehta hai, us ka data alag. Dono aik saath nahi chalte.
title SAB KUCH - INTERNET WALA TEST (online)
cd /d "%~dp0..\.."
echo.
echo  ===== INTERNET WALA TEST (online): internet par test server =====
echo.
rem  "auto" = started by itself when the test-server computer turns on (TEST-SERVER-PC.bat in this folder): wait for Docker.
if /i "%~1"=="auto" (
  echo  Computer abhi on hua hai. Docker Desktop ke chalne ka intezar ^(10 minute tak^)...
  set /a dw=0
  goto dockerwait
)
goto dockercheck
:dockerwait
docker info >nul 2>&1
if not errorlevel 1 goto dockercheck
set /a dw+=1
if %dw% geq 60 goto dockercheck
timeout /t 10 /nobreak >nul
goto dockerwait
:dockercheck
docker info >nul 2>&1
if errorlevel 1 (
  echo  Docker Desktop band hai. Pehle Start menu se "Docker Desktop" kholein,
  echo  jab neeche "Engine running" likha aa jaye to yeh file dobara chalayein.
  echo.
  pause
  exit /b 1
)
if not exist ".env" (
  copy "local-test\system\env-template.txt" ".env" >nul
  echo  Pehli baar: Notepad mein .env file khul rahi hai.
  echo  GEMINI_API_KEY= ke baad apni key paste karein, ADMIN_PHONE= ke baad apna number,
  echo  phir Save karke Notepad band karein.
  notepad ".env"
)

rem ---- Ghar wala test chal raha ho to pehle usay band karein (dono aik saath nahi).
set HOME_ON=
for /f %%i in ('docker compose ps -q 2^>nul') do set HOME_ON=1
if not defined HOME_ON goto home_clear
if /i "%~1"=="auto" goto home_stop
echo  GHAR WALA TEST abhi chal raha hai (1-GHAR-OFFLINE).
echo  Dono aik saath nahi chalte. Usay band kar ke internet wala test chalana hai?
echo    - Haan: koi bhi button (jaise Enter) dabayein. Ghar wale test ka data mehfooz rahega.
echo    - Nahi: yeh window band kar dein.
pause >nul
:home_stop
call "%~dp0..\1-GHAR-OFFLINE\3-GHAR-STOP.bat" nopause
title SAB KUCH - INTERNET WALA TEST (online)
echo.
:home_clear
if not exist "local-test\online\runtime\secrets.env" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\online-secrets.ps1" -Path "%~dp0..\online\runtime\secrets.env"
  if errorlevel 1 goto failed
)
set ONL=docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\system\docker-compose.online.yml

echo  Server aur panels tayyar ho rahe hain. Pehli baar 10 se 20 minute lag sakte hain. Baad mein sirf badle hue hisse bante hain.
echo.
for %%S in (api pharmacy admin) do (
  call :build %%S
  if errorlevel 1 goto failed
)
%ONL% --profile full up -d
if errorlevel 1 goto failed

echo.
echo  Server ke jagne ka intezar...
set /a tries=0
:wait
set /a tries+=1
curl -s -f http://localhost:8101/v1/health >nul 2>&1
if not errorlevel 1 goto ready
if %tries% geq 60 (
  echo  Server 5 minute mein nahi jaga. Is command ka screenshot bhejein:
  echo  %ONL% logs api
  pause
  exit /b 1
)
timeout /t 5 /nobreak >nul
goto wait

:ready
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\online-links.ps1" -Root "%CD%"
if errorlevel 1 goto failed
echo.
echo  Admin panel (owner): SMS code ki zaroorat nahi. Pehli dafa, ya password bhool jayein to,
echo  SAB-KUCH-CHALAEIN.bat mein 5 phir 2 daba kar apna number aur password banayein.
echo  (Owner ke banaye hue doosre staff ke pehli dafa wale codes menu ke 3 mein aate hain.)
for /f "usebackq tokens=1,* delims=:" %%A in (`findstr /b /c:"Testers ka page" "local-test\online\runtime\LINKS.txt"`) do set MAINLINK=%%B
if defined MAINLINK start "" %MAINLINK%
echo.
echo  Link dobara dekhna ho: SAB-KUCH-CHALAEIN.bat mein 3
echo  Band karna ho: SAB-KUCH-CHALAEIN.bat mein 4  (data mehfooz rehta hai)
echo.
pause
exit /b 0

:build
set /a n=0
:build_again
set /a n+=1
echo  [%1] tayyar ho raha hai (koshish %n% / 3)...
%ONL% --profile full build %1
if not errorlevel 1 exit /b 0
if %n% geq 3 exit /b 1
echo  [%1] internet ka masla lagta hai, 20 second baad dobara koshish...
timeout /t 20 /nobreak >nul
goto build_again

:failed
echo.
echo  Kuch masla aaya. Is window ka screenshot Claude ko bhej dein.
echo  (Aksar internet ki wajah se hota hai: SAB-KUCH-CHALAEIN.bat mein 2 dobara dabayein, jo ban chuka hai woh dobara nahi banega.)
pause
exit /b 1
