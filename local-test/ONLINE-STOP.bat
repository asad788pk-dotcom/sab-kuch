@echo off
rem Internet wala test server band. Data (orders, testers ki shikayatein) mehfooz rehta hai;
rem ONLINE-TEST.bat dobara chalane par wapas aa jata hai (link naya hoga).
title SAB KUCH - online test band
cd /d "%~dp0.."
if not exist "local-test\online\runtime\secrets.env" (
  echo  Online test server abhi bana hi nahi.
  pause
  exit /b 0
)
docker compose -p sabkuch-online --env-file .env --env-file local-test\online\runtime\secrets.env -f docker-compose.yml -f local-test\docker-compose.online.yml --profile full down
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0mobile-link.ps1" -Root "%CD%" -Mode stopped
echo.
echo  Online test server band ho gaya. Testers ka link ab nahi chalega.
pause
