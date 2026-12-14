# Called by ADMIN-PASSWORD.bat (1-GHAR-OFFLINE or 2-ONLINE-INTERNET): sets the owner's admin-panel password on
# this computer, with no SMS code. -Mode ghar = home test only, -Mode online = online test only, none = both.
# The password is typed here (hidden), sent straight into the running server and kept there only as a hash.
# It is never written to a file, to .env or to GitHub. The authenticator app is still needed to open the panel.
param([string]$Mode = '')
$ErrorActionPreference = 'Continue'
Set-Location (Join-Path $PSScriptRoot '..\..')
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)

function Running([string[]]$composeArgs) {
  try { $id = & docker @composeArgs ps -q api 2>$null } catch { return $false }
  return ($LASTEXITCODE -eq 0) -and ($id -ne $null) -and ("$id".Trim() -ne '')
}

$targets = @()
if (($Mode -ne 'ghar') -and (Test-Path '.env') -and (Test-Path 'local-test\online\runtime\secrets.env')) {
  $onlineArgs = @('compose', '-p', 'sabkuch-online', '--env-file', '.env', '--env-file', 'local-test\online\runtime\secrets.env',
    '-f', 'docker-compose.yml', '-f', 'local-test\system\docker-compose.online.yml')
  if (Running $onlineArgs) { $targets += ,@('internet wala test (2-ONLINE-INTERNET)', $onlineArgs) }
}
$homeArgs = @('compose')
if (($Mode -ne 'online') -and (Running $homeArgs)) { $targets += ,@('ghar ka test (1-GHAR-OFFLINE)', $homeArgs) }
if ($targets.Count -eq 0) {
  Write-Host ''
  if ($Mode -eq 'ghar') { Write-Host ' Ghar ka test chal nahi raha. Pehle isi folder ki 1-GHAR-START.bat chalayein, phir yeh file.' }
  elseif ($Mode -eq 'online') { Write-Host ' Internet wala test chal nahi raha. Pehle isi folder ki 1-ONLINE-START.bat chalayein, jab link aa jaye tab yeh file.' }
  else { Write-Host ' Server chal nahi raha. Pehle 1-GHAR-START.bat ya 1-ONLINE-START.bat chalayein, phir yeh file.' }
  exit 1
}

$default = ''
if (Test-Path '.env') {
  $line = Get-Content '.env' | Where-Object { $_ -match '^\s*ADMIN_PHONE\s*=' } | Select-Object -First 1
  if ($line) { $default = (($line -split '=', 2)[1] -split ',')[0].Trim() }
}

Write-Host ''
Write-Host ' ===== Admin panel: owner ka password ====='
Write-Host ' Yeh password sirf aap ke paas rahe. Kisi ko na batayein, chat mein bhi na likhein.'
Write-Host ''
if ($default) { $phone = Read-Host " Owner ka mobile number (Enter dabayein to $default)" } else { $phone = Read-Host ' Owner ka mobile number (jaise 03001234567)' }
if (-not $phone) { $phone = $default }
$digits = ($phone -replace '\D', '')
if ($digits -notmatch '^(03\d{9}|923\d{9})$') { Write-Host ' Mobile number theek nahi. 03xx xxxxxxx likhein.'; exit 1 }

function Plain($s) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
Write-Host ''
Write-Host ' Naya password: kam az kam 10 harf, English harf aur hindse. Likhte waqt nazar nahi aayega.'
$p1 = Plain (Read-Host ' Password' -AsSecureString)
$p2 = Plain (Read-Host ' Dobara wahi password' -AsSecureString)
if ($p1 -ne $p2) { Write-Host ' Dono password ek jaise nahi. Dobara koshish karein.'; exit 1 }
if ($p1.Length -lt 10) { Write-Host ' Password kam az kam 10 harf ka ho.'; exit 1 }

Write-Host ''
Write-Host ' Authenticator app (Google Authenticator) ka QR dobara scan karna hai?'
Write-Host ' Pehli dafa, ya phone badal gaya ho to Y. Warna N.'
$ans = Read-Host ' Y / N'
$fresh = ($ans -match '^\s*[yY]')

$json = @{ phone = $digits; password = $p1; owner = $true; newAuthenticator = $fresh } | ConvertTo-Json -Compress
$p1 = $null; $p2 = $null
$failed = $false
foreach ($t in $targets) {
  Write-Host ''
  Write-Host (' ' + $t[0] + ':')
  $composeArgs = $t[1]
  $json | & docker @composeArgs exec -T api node scripts/staff-password.js
  if ($LASTEXITCODE -ne 0) { $failed = $true }
}
$json = $null
Write-Host ''
if ($failed) { Write-Host ' Kuch theek nahi hua (upar dekhein). Masla rahe to yeh window ki tasveer bhejein, password ke baghair.'; exit 1 }
Write-Host ' Ab admin panel kholein: mobile number aur yahi password likhein.'
Write-Host ' QR aaye to phone par Google Authenticator app se scan karein, phir us ka 6 hindson wala code likhein.'
