@echo off
title SAB KUCH - naya code lena
rem  UPDATE.bat = GitHub se naya code. SAB-KUCH-CHALAEIN.bat ke menu mein 1 bhi yehi chalata hai (--start ke saath).
rem  Jo test chal raha ho, update ke baad wohi naye code se dobara chalta hai. Koi na chal raha ho aur --start ho,
rem  to wohi test chalta hai jo menu mein chuna tha. Phir menu khud khul jata hai. Data kabhi nahi mitta.
rem  "--after-update" = sirf update ke baad wala hissa (purani UPDATE.bat ke baad START.bat isay chalati hai).
if /i "%~1"=="--after-update" (
  set "HERE=%~dp0."
  goto after_update
)
rem This file is replaced by the update itself, so it runs from a temporary copy.
if /i not "%~1"=="--copy" (
  copy /y "%~f0" "%TEMP%\sabkuch-update.bat" >nul
  call "%TEMP%\sabkuch-update.bat" --copy "%~dp0." %1
  exit /b
)
set "HERE=%~f2"
set "THEN=%~3"
cd /d "%HERE%\.."
rem Branch with the latest tested work. (This file updates itself, so this line can change later.)
set BRANCH=main
set REPO=https://github.com/asad788pk-dotcom/sab-kuch.git
echo.
echo  ===== SAB KUCH: naya code GitHub se =====
echo  Sirf badli hui files aayengi, poora zip dobara nahi.
echo.

where git >nul 2>&1
if errorlevel 1 (
  echo  Is computer par "Git" nahi hai. Aik dafa install karna hai, muft hai:
  echo    1. Yeh link khulega: https://git-scm.com/download/win
  echo    2. "Click here to download" par click karein, phir Next, Next, Install.
  echo    3. Install ke baad UPDATE.bat dobara chalayein.
  start "" https://git-scm.com/download/win
  echo.
  pause
  exit /b 1
)

if not exist ".git" (
  echo  Pehli dafa: is folder ko GitHub se jor raha hun...
  git init -q
  git remote add origin %REPO%
)
rem Keep files exactly as on GitHub (the .bat files get Windows line endings via .gitattributes)
git config core.autocrlf false

set /a n=0
:fetch_again
set /a n+=1
echo  GitHub se naya code aa raha hai (koshish %n% / 3)...
echo  (Pehli dafa browser mein GitHub login ka page khul sakta hai: apne GitHub account se "Sign in" karein.)
git fetch --depth 1 origin %BRANCH%
if not errorlevel 1 goto fetched
if %n% geq 3 goto failed
echo  Internet ka masla lagta hai, 20 second baad dobara...
timeout /t 20 /nobreak >nul
goto fetch_again

:fetched
rem Your .env (Gemini key, number) is not on GitHub and stays as it is.
git checkout -q -f -B sabkuch FETCH_HEAD
if errorlevel 1 goto failed
echo.
echo  Naya code aa gaya:
git log -1 --format="    %%s  (%%cd)" --date=format-local:"%%d-%%m-%%Y %%H:%%M"
echo.
rem The old file name START.bat at the top is only for updating from the old layout (see that file). Not needed now.
if exist "%HERE%\START.bat" del /q "%HERE%\START.bat" >nul 2>&1

:after_update
cd /d "%HERE%\.."
rem Restart whichever test is running, so it uses the new code. Never both at once.
set ONLINE_ON=
set HOME_ON=
for /f %%i in ('docker ps -q --filter "label=com.docker.compose.project=sabkuch-online" 2^>nul') do set ONLINE_ON=1
for /f %%i in ('docker compose ps -q 2^>nul') do set HOME_ON=1
set GMODE=
for /f %%i in ('docker compose -f docker-compose.yml -f local-test/system/docker-compose.phone.yml ps -q apk 2^>nul') do set GMODE=wifi
if defined GMODE set HOME_ON=1
if defined ONLINE_ON (
  echo  Internet wala test chal raha tha: naye code se dobara chal raha hai...
  echo  ^(Sirf badle hue hisse dobara bante hain, pehli dafa se bohat kam waqt.^)
  echo.
  call "%HERE%\2-ONLINE-INTERNET\1-ONLINE-START.bat"
  start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
  exit /b 0
)
if defined HOME_ON (
  echo  Ghar ka test chal raha tha: naye code se dobara chal raha hai...
  echo  ^(Sirf badle hue hisse dobara bante hain, pehli dafa se bohat kam waqt.^)
  echo.
  call "%HERE%\1-GHAR-OFFLINE\1-GHAR-START.bat" %GMODE%
  start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
  exit /b 0
)
rem Menu 1 (--start): nothing was running, so start the test the owner chose in the menu.
if /i not "%THEN%"=="--start" goto menu_only
set MODE=
if exist "%HERE%\online\runtime\TEST-MODE.txt" set /p MODE=<"%HERE%\online\runtime\TEST-MODE.txt"
if "%MODE%"=="online" (
  echo  Ab internet wala test naye code se chal raha hai...
  echo.
  call "%HERE%\2-ONLINE-INTERNET\1-ONLINE-START.bat"
  start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
  exit /b 0
)
if "%MODE%"=="wifi" (
  echo  Ab ghar ka test ^(Wi-Fi phones ke saath^) naye code se chal raha hai...
  echo.
  call "%HERE%\1-GHAR-OFFLINE\1-GHAR-START.bat" wifi
  start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
  exit /b 0
)
if "%MODE%"=="ghar" (
  echo  Ab ghar ka test naye code se chal raha hai...
  echo.
  call "%HERE%\1-GHAR-OFFLINE\1-GHAR-START.bat"
  start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
  exit /b 0
)
:menu_only
echo  Update mukammal. Ab SAB KUCH ka menu khul raha hai: wahan 1 dabayein.
timeout /t 3 /nobreak >nul
start "" "%HERE%\SAB-KUCH-CHALAEIN.bat"
exit /b 0

:failed
echo.
echo  Naya code nahi aa saka. Is window ka screenshot Claude ko bhej dein.
echo  (Aksar internet ya GitHub login ki wajah se hota hai: UPDATE.bat dobara chalayein.)
pause
exit /b 1
