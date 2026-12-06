@echo off
title SAB KUCH - naya code lena
rem This file is replaced by the update itself, so it runs from a temporary copy.
if /i not "%~1"=="--copy" (
  copy /y "%~f0" "%TEMP%\sabkuch-update.bat" >nul
  call "%TEMP%\sabkuch-update.bat" --copy "%~dp0."
  exit /b
)
set "HERE=%~f2"
cd /d "%HERE%\.."
rem Branch with the latest tested work. (This file updates itself, so this line can change later.)
set BRANCH=claude/project-thread-q8ptna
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
echo  Ab sirf badle hue hisse dobara ban rahe hain (pehli dafa se bohat kam waqt)...
call "%HERE%\START.bat"
exit /b 0

:failed
echo.
echo  Naya code nahi aa saka. Is window ka screenshot Claude ko bhej dein.
echo  (Aksar internet ya GitHub login ki wajah se hota hai: UPDATE.bat dobara chalayein.)
pause
exit /b 1
