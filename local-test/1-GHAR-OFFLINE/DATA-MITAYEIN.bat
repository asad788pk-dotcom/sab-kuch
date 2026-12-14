@echo off
rem Sirf GHAR KE TEST ka data mitata hai. Internet wale test ka data is se nahi mitta.
title SAB KUCH - GHAR KA TEST - sab data mitayein
cd /d "%~dp0..\.."
echo.
echo  Yeh GHAR KE TEST ke SAB orders, nuskhe aur test data mita dega aur shuru se test data daal dega.
echo  (Internet wale test ka data is se nahi mitta.)
set /p ok=Pakka? (haan likh kar Enter dabayein): 
if /i not "%ok%"=="haan" (
  echo  Kuch nahi mitaya.
  pause
  exit /b 0
)
docker compose --profile full down -v
echo.
echo  Data saaf ho gaya. Ab SAB-KUCH-CHALAEIN.bat mein 1 dabayein.
pause
