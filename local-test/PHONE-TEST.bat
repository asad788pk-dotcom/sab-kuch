@echo off
title SAB KUCH - asli phone se test (ghar ka Wi-Fi)
cd /d "%~dp0.."
echo.
echo  ===== Phone test: rider app asli Android phone par =====
echo.
docker info >nul 2>&1
if errorlevel 1 (
  echo  Docker Desktop band hai. Pehle Docker Desktop kholein, phir yeh file dobara chalayein.
  pause
  exit /b 1
)
rem Only the server (port 4000) is opened to the home Wi-Fi; apps and panels stay on this computer.
docker compose -f docker-compose.yml -f local-test/docker-compose.phone.yml --profile full up -d
if errorlevel 1 (
  echo  Kuch masla aaya. Pehle START.bat chala kar sab tayyar karein, phir yeh file.
  pause
  exit /b 1
)
rem Windows firewall: allow port 4000 on the home (private) network. Works only with "Run as administrator";
rem otherwise Windows may ask on its own, or the step below tells what to do.
net session >nul 2>&1
if not errorlevel 1 (
  netsh advfirewall firewall delete rule name="SAB KUCH phone test" >nul 2>&1
  netsh advfirewall firewall add rule name="SAB KUCH phone test" dir=in action=allow protocol=TCP localport=4000 profile=private >nul
  echo  Firewall mein port 4000 ghar ke Wi-Fi ke liye khol diya.
)
echo.
echo  Is computer ka address (phone ki rider app mein yahi likhein):
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL|Docker|Loopback' } | ForEach-Object { '      ' + $_.IPAddress + '    (' + $_.InterfaceAlias + ')' }"
echo.
echo  1) Phone aur computer EK HI Wi-Fi par hon.
echo  2) Phone ke Chrome mein kholein:  http://(upar wala address):4000/v1/health
echo     "ok" likha aaye to raasta khula hai. Na aaye to is file par right-click karke
echo     "Run as administrator" se dobara chalayein (firewall khul jayega).
echo  3) Rider app ka APK phone par install karein, login screen par "Computer ka address"
echo     mein upar wala address likhein, phir rider number se login.
echo  4) Kaam khatam ho to START.bat chalayein: server phir sirf is computer tak band ho jayega.
echo.
pause
