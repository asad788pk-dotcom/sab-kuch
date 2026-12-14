@echo off
rem INTERNET WALA TEST band. Data (orders, testers ki shikayatein) mehfooz rehta hai;
rem 1-ONLINE-START.bat dobara chalane par wapas aa jata hai (link naya hoga).
rem "nopause" = doosri file ise chala rahi hai (1-GHAR-OFFLINE\1-GHAR-START.bat), ruk kar na poochein.
title SAB KUCH - INTERNET WALA TEST band
setlocal
cd /d "%~dp0..\.."
if not exist "local-test\online\runtime\secrets.env" (
  echo  Internet wala test server abhi bana hi nahi.
  if /i not "%~1"=="nopause" pause
  exit /b 0
)
echo  Internet wala test band ho raha hai...
docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\system\docker-compose.online.yml --profile full down
echo.
echo  Internet wala test band ho gaya. Testers ka link ab nahi chalega. Data mehfooz hai.
if /i not "%~1"=="nopause" pause
