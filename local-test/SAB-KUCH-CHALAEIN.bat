@echo off
rem Window khula rahe: koi ghalti ho to window band hone ke bajaye ghalti likhi hui nazar aaye.
if /i not "%~1"=="/menu" (
  cmd /k ""%~f0" /menu"
  exit
)
setlocal
rem  SAB-KUCH-CHALAEIN.bat = SAB KUCH test ki AIK file (master). Isi par double-click karein.
rem  1 = ghar ka test, 2 = internet wala test: naya update ho to pehle khud le aate hain, phir test chalate hain.
rem  Baqi files (1-GHAR-OFFLINE, 2-ONLINE-INTERNET waghera) chhupay hue madadgaar hain: yeh file khud unhein chalati hai.
title SAB KUCH - test chalayein
set "LT=%~dp0"
cd /d "%LT%.."
rem Helper folders stay out of sight, so only the master file and the guides show. (Git does not care.)
for %%F in (1-GHAR-OFFLINE 2-ONLINE-INTERNET apk online signing system web) do if exist "%LT%%%F" attrib +h "%LT%%%F" >nul 2>&1
set "PHONE=-f docker-compose.yml -f local-test/system/docker-compose.phone.yml"

rem ---- Naya code GitHub par hai? (sirf dekhna, kuch badalta nahi)
rem Only the newest commit's number is asked for (a few hundred bytes). The old check fetched the whole new
rem code here, every time the menu opened, before the menu even showed; UPDATE.bat brings it when 1 or 2 is pressed.
set UPD=
echo.
echo  GitHub par naya code dekh raha hun...
where git >nul 2>&1
if errorlevel 1 goto upd_done
if not exist ".git" goto upd_done
set GIT_TERMINAL_PROMPT=0
set CUR=
set NEW=
for /f %%a in ('git rev-parse HEAD 2^>nul') do set CUR=%%a
for /f %%a in ('git -c credential.helper^= -c http.lowSpeedLimit^=1000 -c http.lowSpeedTime^=15 ls-remote origin refs/heads/main 2^>nul') do set NEW=%%a
if not defined NEW goto upd_done
if not "%CUR%"=="%NEW%" set UPD=1
:upd_done

:menu
title SAB KUCH - test chalayein
call :status
cls
echo.
echo  ==================================================================
echo                   SAB KUCH  -  test chalayein
echo  ==================================================================
echo.
if not defined UPD goto menu_now
echo   ******************************************************************
echo   *  NAYA UPDATE AAYA HAI.  1 ya 2 dabayein: update bhi, test bhi. *
echo   ******************************************************************
echo.
:menu_now
echo   Abhi:  %NOW%
echo.
echo   1   GHAR KA TEST         sirf yeh computer
echo   2   INTERNET WALA TEST   bahar ke testers ke liye, link banega
echo                            ^(dono naya update ho to pehle khud le aate hain^)
echo.
echo   3   Links aur login codes
echo   4   Band karein   ^(data mehfooz rehta hai^)
echo   5   Aur           ^(Wi-Fi phones, admin password, madad^)
echo   6   Test accounts: 5 pharmacy, 5 dukanein, 5 rider, 5 customer
echo   0   Bahar
echo.
choice /c 1234560 /n /m "  Number dabayein: "
set PICK=%errorlevel%
if "%PICK%"=="1" goto ghar
if "%PICK%"=="2" goto online
if "%PICK%"=="3" goto links
if "%PICK%"=="4" goto stopall
if "%PICK%"=="5" goto aur
if "%PICK%"=="6" goto testaccounts
exit

rem ================================================================== 1, 2 = update + test
:ghar
set MODE=ghar
goto chalayein
:ghar_wifi
set MODE=wifi
goto chalayein
:online
set MODE=online
:chalayein
cls
call :docker_up
if errorlevel 1 goto menu
call :status
rem The two tests never run together: ask before stopping the other one.
if "%MODE%"=="online" (
  if defined HOME_ON goto other_ask
) else (
  if defined ONLINE_ON goto other_ask
)
goto other_clear
:other_ask
echo.
echo  Doosra test abhi chal raha hai. Dono aik saath nahi chalte.
echo  Usay band kar ke yeh wala chalayein? Data dono ka mehfooz rahega.
choice /c HN /n /m "  H = haan,  N = nahi: "
if errorlevel 2 goto menu
if defined HOME_ON call "%LT%1-GHAR-OFFLINE\3-GHAR-STOP.bat" nopause
if defined ONLINE_ON call "%LT%2-ONLINE-INTERNET\3-ONLINE-STOP.bat" nopause
call :status
:other_clear
rem A home test already running with Wi-Fi phones stays with Wi-Fi phones.
if "%MODE%"=="ghar" if defined WIFI_ON set MODE=wifi
if not defined UPD goto no_update
rem UPDATE.bat may replace this very file, so this window closes and UPDATE.bat takes over:
rem it brings the new code, starts this test, then opens this menu again by itself.
start "SAB KUCH - update" "%LT%UPDATE.bat" --start %MODE%
exit
:no_update
set SAME=
if "%MODE%"=="online" if defined ONLINE_ON set SAME=1
if "%MODE%"=="ghar" if defined HOME_ON set SAME=1
if "%MODE%"=="wifi" if defined WIFI_ON set SAME=1
if not defined SAME goto start_it
echo.
echo  Yeh test pehle se chal raha hai aur code sab se naya hai. Links dikha raha hun...
timeout /t 3 /nobreak >nul
goto links
:start_it
if "%MODE%"=="online" call "%LT%2-ONLINE-INTERNET\1-ONLINE-START.bat"
if "%MODE%"=="wifi" call "%LT%1-GHAR-OFFLINE\1-GHAR-START.bat" wifi
if "%MODE%"=="ghar" call "%LT%1-GHAR-OFFLINE\1-GHAR-START.bat"
goto menu

rem ================================================================== 3 = links
:links
cls
call :status
if defined ONLINE_ON goto links_online
if defined HOME_ON goto links_home
echo.
echo  Abhi koi test nahi chal raha. Pehle 1 ya 2 dabayein.
echo.
pause
goto menu
:links_online
start "SAB KUCH - staff codes" "%LT%2-ONLINE-INTERNET\STAFF-CODES.bat"
call "%LT%2-ONLINE-INTERNET\2-ONLINE-LINKS.bat"
goto menu
:links_home
start "SAB KUCH - login codes" "%LT%1-GHAR-OFFLINE\2-LOGIN-CODES.bat"
echo.
echo  Ghar ka test. Is computer ke browser mein:
echo    Pharmacy panel ...... http://localhost:3001
echo    Admin panel ......... http://localhost:3002
echo    Customer app ........ http://localhost:8081
echo    Rider app ........... http://localhost:8082
if not defined WIFI_ON goto links_home_end
set IP=
for /f "usebackq delims=" %%A in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback|VirtualBox|VMware' } | Sort-Object { $_.InterfaceAlias -notmatch 'Wi-?Fi|WLAN' } | Select-Object -First 1).IPAddress"`) do set IP=%%A
echo.
echo  Phone par ^(isi Wi-Fi par^), Chrome mein:   http://%IP%:8090
echo  App mein "Server ka address":              %IP%
:links_home_end
echo.
echo  Login codes ki window khul gayi hai: usay khula rakhein.
echo.
pause
goto menu

rem ================================================================== 4 = stop
:stopall
cls
call :status
if not defined HOME_ON if not defined ONLINE_ON (
  echo.
  echo  Sab pehle se band hai.
  echo.
  pause
  goto menu
)
if defined HOME_ON call "%LT%1-GHAR-OFFLINE\3-GHAR-STOP.bat" nopause
if defined ONLINE_ON call "%LT%2-ONLINE-INTERNET\3-ONLINE-STOP.bat" nopause
echo.
echo  Sab band ho gaya. Data mehfooz hai. Docker Desktop chahein to band kar dein.
echo.
pause
goto menu

rem ================================================================== 5 = aur
:aur
cls
echo.
echo   Aur kaam  ^(kabhi kabhi^)
echo.
echo   1   Ghar ka test, computer + isi Wi-Fi par phones bhi
echo   2   Admin panel ka password banayein ya badlein
echo   3   Madad: yeh sab kaise chalta hai
echo   4   Test numbers aur password
echo   5   Nayi tabdeelian check karne ki list
echo   6   Har karobar ki jaanch ^(kai dukanein ek screen par^)
echo   7   Paanch paanch test accounts ki guide
echo   0   Wapas
echo.
choice /c 12345670 /n /m "  Number dabayein: "
set H=%errorlevel%
if "%H%"=="1" goto ghar_wifi
if "%H%"=="2" goto adminpw
if "%H%"=="3" start "" notepad "%LT%00-PEHLE-YEH-PARHEIN.txt"
if "%H%"=="4" start "" notepad "%LT%TEST-ACCOUNTS.txt"
if "%H%"=="5" start "" notepad "%LT%01-NAYI-TABDEELIAN-CHECK.txt"
if "%H%"=="6" start "" notepad "%LT%MODULE-TEST-PARHEIN.txt"
if "%H%"=="7" start "" notepad "%LT%PANCH-PANCH-TEST.txt"
goto menu

rem ================================================================== 6 = test accounts page
:testaccounts
cls
call :status
if defined ONLINE_ON goto ta_online
if defined HOME_ON goto ta_home
echo.
echo  Abhi koi test nahi chal raha. Pehle 1 ya 2 dabayein, phir 6.
echo.
pause
goto menu
:ta_home
set "TA=http://localhost:3001/test/"
goto ta_open
:ta_online
set TA=
for /f "usebackq delims=" %%A in (`powershell -NoProfile -Command "try { (Get-Content -Raw '%LT%online\runtime\links.json' | ConvertFrom-Json).pharmacy } catch { '' }"`) do set "TA=%%A/test/"
if not defined TA (
  echo.
  echo  Internet wala test abhi link bana raha hai. Thori dair baad 6 dobara dabayein.
  echo.
  pause
  goto menu
)
:ta_open
echo.
echo  Test accounts ka safha khul raha hai:  %TA%
echo  Har "Kholein" button us account ko nayi tab mein khud login kar deta hai.
echo  "Sab 5 kholein" paanchon ko alag alag tabs mein. Browser tabs rokay to
echo  address bar mein pop-up wala nishaan dabayein aur "Always allow" chunein.
echo  Poori guide: 5 Aur, phir 7.
start "" "%TA%"
echo.
pause
goto menu

:adminpw
cls
call :status
if defined ONLINE_ON (
  call "%LT%2-ONLINE-INTERNET\ADMIN-PASSWORD.bat"
  goto menu
)
if defined HOME_ON (
  call "%LT%1-GHAR-OFFLINE\ADMIN-PASSWORD.bat"
  goto menu
)
echo.
echo  Abhi koi test nahi chal raha. Pehle 1 ya 2 dabayein, phir 5 aur 2.
echo  Ghar aur internet wale test ka password alag alag hai: jis test mein kaam karna hai usi mein banayein.
echo.
pause
goto menu

rem ================================================================== madadgaar

:status
set ONLINE_ON=
set HOME_ON=
set WIFI_ON=
set "NOW=koi test nahi chal raha"
docker info >nul 2>&1
if errorlevel 1 (
  set "NOW=Docker Desktop band hai, 1 ya 2 dabane par khud chal jayega"
  exit /b 0
)
for /f %%i in ('docker ps -q --filter "label=com.docker.compose.project=sabkuch-online" 2^>nul') do set ONLINE_ON=1
for /f %%i in ('docker compose ps -q 2^>nul') do set HOME_ON=1
for /f %%i in ('docker compose %PHONE% ps -q apk 2^>nul') do set WIFI_ON=1
if defined WIFI_ON set HOME_ON=1
if defined HOME_ON set "NOW=GHAR KA TEST chal raha hai"
if defined WIFI_ON set "NOW=GHAR KA TEST chal raha hai, Wi-Fi phones ke saath"
if defined ONLINE_ON set "NOW=INTERNET WALA TEST chal raha hai"
exit /b 0

:docker_up
docker info >nul 2>&1
if not errorlevel 1 exit /b 0
where docker >nul 2>&1
if errorlevel 1 goto docker_missing
echo.
echo  Docker Desktop chala raha hun. 1 se 3 minute lag sakte hain...
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
set /a dw=0
:docker_wait
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if not errorlevel 1 goto docker_ready
set /a dw+=1
if %dw% lss 60 goto docker_wait
echo.
echo  Docker Desktop 5 minute mein tayyar nahi hua.
echo  Start menu se "Docker Desktop" khud kholein, neeche "Engine running" aa jaye to dobara 1 ya 2 dabayein.
echo.
pause
exit /b 1
:docker_ready
echo  Docker tayyar hai.
exit /b 0
:docker_missing
echo.
echo  Is computer par Docker Desktop nahi mila. Pehle usay install karna hoga.
echo.
pause
exit /b 1
