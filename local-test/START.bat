@echo off
title SAB KUCH - local test
cd /d "%~dp0.."
echo.
echo  ===== SAB KUCH apne computer par chal raha hai =====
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
  copy "local-test\env-template.txt" ".env" >nul
  echo  Pehli baar: Notepad mein .env file khul rahi hai.
  echo  GEMINI_API_KEY= ke baad apni key paste karein, ADMIN_PHONE= ke baad apna number,
  echo  phir Save karke Notepad band karein.
  notepad ".env"
)
echo  Server aur apps tayyar ho rahi hain. Pehli baar 10 se 20 minute lag sakte hain...
echo.
docker compose --profile full up -d --build
if errorlevel 1 (
  echo.
  echo  Kuch masla aaya. Is window ka screenshot Claude ko bhej dein.
  pause
  exit /b 1
)
echo.
echo  Server ke jagne ka intezar...
set /a tries=0
:wait
set /a tries+=1
curl -s -f http://localhost:4000/v1/health >nul 2>&1
if not errorlevel 1 goto ready
if %tries% geq 60 (
  echo  Server 5 minute mein nahi jaga. OTP-DEKHEIN.bat ke bajaye yeh command ka screenshot bhejein:
  echo  docker compose logs api
  pause
  exit /b 1
)
timeout /t 5 /nobreak >nul
goto wait
:ready
echo.
echo  Sab tayyar hai! Browser mein yeh khul rahe hain:
echo    Customer app ........ http://localhost:8081
echo    Rider app ........... http://localhost:8082
echo    Pharmacy panel ...... http://localhost:3001
echo    Admin panel ......... http://localhost:3002
echo    Server ki sehat ..... http://localhost:4000/v1/health
echo.
echo  Login code (OTP) dekhne ke liye OTP-DEKHEIN.bat chalayein.
start "" http://localhost:4000/v1/health
start "" http://localhost:8081
start "" http://localhost:3001
start "" http://localhost:8082
start "" http://localhost:3002
echo.
pause
