@echo off
setlocal
rem  1-GHAR-START.bat        = GHAR KA TEST (offline): sab kuch sirf is computer par (browser).
rem  1-GHAR-START.bat wifi   = wohi, aur ghar ke Wi-Fi par phones bhi (WIFI-START.bat yehi chalata hai).
rem  Internet wala test (2-ONLINE-INTERNET) alag hai, us ka data alag. Dono aik saath nahi chalte.
title SAB KUCH - GHAR KA TEST (offline)
cd /d "%~dp0..\.."
set MODE=%1
echo.
if /i "%MODE%"=="wifi" (
  echo  ===== GHAR KA TEST: computer + ghar ke Wi-Fi par phones =====
) else (
  echo  ===== GHAR KA TEST ^(offline^): sirf is computer par =====
)
echo.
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

rem ---- Internet wala test chal raha ho to pehle usay band karein (dono aik saath nahi).
set ONLINE_ON=
for /f %%i in ('docker ps -q --filter "label=com.docker.compose.project=sabkuch-online" 2^>nul') do set ONLINE_ON=1
if not defined ONLINE_ON goto online_clear
echo  INTERNET WALA TEST abhi chal raha hai (2-ONLINE-INTERNET).
echo  Dono aik saath nahi chalte. Usay band kar ke ghar wala test chalana hai?
echo    - Haan: koi bhi button (jaise Enter) dabayein. Testers ka link band ho jayega, data mehfooz rahega.
echo    - Nahi: yeh window band kar dein.
pause >nul
call "%~dp0..\2-ONLINE-INTERNET\3-ONLINE-STOP.bat" nopause
title SAB KUCH - GHAR KA TEST (offline)
echo.
:online_clear

set COMPOSE=docker compose
if /i not "%MODE%"=="wifi" goto compose_ready
rem ---- Wi-Fi mode: find this computer's address on the home Wi-Fi.
set IP=
for /f "usebackq delims=" %%A in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware' } | Sort-Object { $_.InterfaceAlias -notmatch 'Wi-?Fi|WLAN' } | Select-Object -First 1).IPAddress"`) do set IP=%%A
if "%IP%"=="" (
  echo  Computer kisi Wi-Fi se juda nahi lagta. Wi-Fi on karke menu mein 5 phir 1 dobara dabayein.
  pause
  exit /b 1
)
rem Photo and voice links must point at this address (not "localhost") so phones can open them.
set PUBLIC_API_URL=http://%IP%:4000
set COMPOSE=docker compose -f docker-compose.yml -f local-test/system/docker-compose.phone.yml
:compose_ready

echo  Server aur apps tayyar ho rahi hain. Pehli baar 10 se 20 minute lag sakte hain. Baad mein sirf badle hue hisse bante hain.
echo.
rem One part at a time, each tried up to 3 times, so a slow or shaky internet doesn't stop everything.
rem A part whose code has not changed since its last build is not built again (see :same_code).
set PROJ=
for /f "tokens=2" %%p in ('docker compose config 2^>nul ^| findstr /b /c:"name:"') do if not defined PROJ set PROJ=%%p
set HASH_EXTRA=
if not exist "local-test\.built" mkdir "local-test\.built" >nul 2>&1
for %%S in (api pharmacy admin) do (
  call :build %%S
  if errorlevel 1 goto failed
)
if /i "%MODE%"=="wifi" (%COMPOSE% --profile full up -d) else (%COMPOSE% --profile full up -d --remove-orphans)
if errorlevel 1 goto failed
goto started

:build
call :same_code %1
if defined SAME_CODE (
  echo  [%1] pehle se tayyar hai: is mein koi tabdeeli nahi, dobara nahi banega.
  exit /b 0
)
set /a n=0
:build_again
set /a n+=1
echo  [%1] tayyar ho raha hai (koshish %n% / 3)...
docker compose --profile full build %1
if not errorlevel 1 goto build_ok
if %n% geq 3 exit /b 1
echo  [%1] internet ka masla lagta hai, 20 second baad dobara koshish...
timeout /t 20 /nobreak >nul
goto build_again
:build_ok
if defined CODE_HASH if defined PROJ >"local-test\.built\%PROJ%-%1.txt" echo %CODE_HASH%
exit /b 0

rem ---- Was this part already built from exactly this code? Then it is not built again. Starting used to
rem run all three builds every time: each one first asks Docker Hub about the base image (internet) and
rem checks every step, minutes on a slow line, for nothing when the code had not changed.
rem The check needs no internet: git gives one fingerprint for the files that go into the part.
:same_code
set SAME_CODE=
set CODE_HASH=
where git >nul 2>&1
if errorlevel 1 exit /b 0
if not exist ".git" exit /b 0
set "SRC=apps/api packages/shared packages/db"
if /i "%1"=="pharmacy" set "SRC=apps/vendor-panel apps/panel.Dockerfile packages/shared"
if /i "%1"=="admin" set "SRC=apps/admin-panel apps/panel.Dockerfile packages/shared"
for /f %%h in ('git ls-tree HEAD -- %SRC% package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .dockerignore docker-compose.yml %HASH_EXTRA% 2^>nul ^| git hash-object --stdin 2^>nul') do set CODE_HASH=%%h
if not defined CODE_HASH exit /b 0
if not defined PROJ exit /b 0
docker image inspect %PROJ%-%1 >nul 2>&1
if errorlevel 1 exit /b 0
set OLDH=
if exist "local-test\.built\%PROJ%-%1.txt" set /p OLDH=<"local-test\.built\%PROJ%-%1.txt"
if "%OLDH%"=="%CODE_HASH%" set SAME_CODE=1
exit /b 0

:failed
echo.
echo  Kuch masla aaya. Is window ka screenshot Claude ko bhej dein.
echo  (Aksar internet ki wajah se hota hai: SAB-KUCH-CHALAEIN.bat mein 1 dobara dabayein ^(Wi-Fi phones wala ho to 5 phir 1^), jo ban chuka hai woh dobara nahi banega.)
pause
exit /b 1

:started
echo.
echo  Server ke jagne ka intezar...
set /a tries=0
:wait
set /a tries+=1
curl -s -f http://localhost:4000/v1/health >nul 2>&1
if not errorlevel 1 goto ready
if %tries% geq 150 (
  echo  Server 5 minute mein nahi jaga. Is command ka screenshot bhejein:
  echo  docker compose logs api
  pause
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto wait
:ready
echo.
echo  Sab tayyar hai! Is computer ke browser mein:
echo    Pharmacy panel ...... http://localhost:3001
echo    Admin panel ......... http://localhost:3002
echo    Customer app ........ http://localhost:8081
echo    Rider app ........... http://localhost:8082
echo.
echo  Login codes ki window bhi khul rahi hai: usay khula rakhein.
echo  Kaam khatam ho to: SAB-KUCH-CHALAEIN.bat mein 4. Links dobara: 3.
start "" "%~dp02-LOGIN-CODES.bat"
start "" http://localhost:3001
start "" http://localhost:3002
if /i "%MODE%"=="wifi" goto wifi_info
start "" http://localhost:8081
start "" http://localhost:8082
echo.
pause
exit /b 0

:wifi_info
rem Phone apps (APKs) come from GitHub's release in their own window, only when a newer one exists.
start "SAB KUCH - phone apps" powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\get-apks.ps1" -Dir "%CD%\local-test\apk"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\system\wifi-check.ps1" -Ip %IP%
echo.
echo  ==================================================================
echo.
echo     PHONE PAR (Chrome) yeh kholein, wahan se apps install karein:
echo.
echo           http://%IP%:8090
echo.
echo     App ke login par "Server ka address" mein likhein:   %IP%
echo.
echo  ==================================================================
echo.
echo  Android apps ^(APK^) alag window mein aa rahi hain: woh window "tayyar" likh kar band ho jaye, phir phone par download karein.
echo  Phone par na khule to 00-PEHLE-YEH-PARHEIN.txt mein "Wi-Fi" wala hissa dekhein (menu mein 5, phir 3).
echo  Kaam khatam: SAB-KUCH-CHALAEIN.bat mein 4. Yeh address dobara: 3.
echo.
pause
exit /b 0
