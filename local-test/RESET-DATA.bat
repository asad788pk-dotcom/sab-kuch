@echo off
title SAB KUCH - sab data mitayein
cd /d "%~dp0.."
echo.
echo  Yeh database ke SAB orders, nuskhe aur test data mita dega aur shuru se test data daal dega.
set /p ok=Pakka? (haan likh kar Enter dabayein): 
if /i not "%ok%"=="haan" (
  echo  Kuch nahi mitaya.
  pause
  exit /b 0
)
docker compose --profile full down -v
echo.
echo  Data saaf ho gaya. Ab START.bat chalayein.
pause
