# Called by 2-ONLINE-INTERNET\1-ONLINE-START.bat (and 2-ONLINE-LINKS.bat): finds the three free Cloudflare tunnel addresses in the
# tunnel logs, checks the server answers through the main one, and writes runtime\links.json (read by the
# testers' start page) and runtime\LINKS.txt. The main link is put on the clipboard to paste in WhatsApp.
param([string]$Root)
Set-Location $Root
$runtime = Join-Path $Root 'local-test\online\runtime'
$compose = @('compose', '-p', 'sabkuch-online', '--env-file', '.env', '--env-file', 'local-test\online\runtime\secrets.env',
  '-f', 'docker-compose.yml', '-f', 'local-test\system\docker-compose.online.yml', '--profile', 'full')

function TunnelUrl([string]$service) {
  $log = (& docker @compose logs --no-color $service 2>&1) -join "`n"
  $m = [regex]::Matches($log, 'https://[a-z0-9-]+\.trycloudflare\.com')
  if ($m.Count -gt 0) { return $m[$m.Count - 1].Value }
  return $null
}

Write-Host '  Internet ke raaste (Cloudflare) ban rahe hain...'
$urls = @{}
for ($i = 0; $i -lt 60; $i++) {
  foreach ($s in 'tunnel-main', 'tunnel-pharmacy', 'tunnel-admin') { if (-not $urls[$s]) { $urls[$s] = TunnelUrl $s } }
  if ($urls['tunnel-main'] -and $urls['tunnel-pharmacy'] -and $urls['tunnel-admin']) { break }
  Start-Sleep -Seconds 3
}
if (-not ($urls['tunnel-main'] -and $urls['tunnel-pharmacy'] -and $urls['tunnel-admin'])) {
  Write-Host '  Cloudflare ke raaste 3 minute mein nahi bane. Internet check karein aur SAB-KUCH-CHALAEIN.bat mein 3 dobara dabayein.' -ForegroundColor Red
  exit 1
}

$code = ''
foreach ($l in Get-Content (Join-Path $runtime 'secrets.env')) { if ($l -match '^ONLINE_TEST_LOGIN_CODE=(\d{6})') { $code = $Matches[1] } }
# Test accounts' password (docker-compose.online.yml: TEST_APP_PASSWORD, default 786786; .env may change it)
$password = '786786'
if (Test-Path '.env') { foreach ($l in Get-Content '.env') { if ($l -match '^\s*TEST_APP_PASSWORD=(\S{6,})') { $password = $Matches[1] } } }
$links = [ordered]@{
  main = $urls['tunnel-main']; pharmacy = $urls['tunnel-pharmacy']; admin = $urls['tunnel-admin']; code = $code; password = $password
  web = (Test-Path (Join-Path $PSScriptRoot '..\web\customer\index.html'))
  startedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $runtime 'links.json'), ($links | ConvertTo-Json), $utf8)
[System.IO.File]::WriteAllLines((Join-Path $runtime 'LINKS.txt'), @(
  "Testers ka page (yehi bhejein): $($links.main)",
  "Customer app computer par (browser, number + password): $($links.main)/customer/",
  "Dukaan / pharmacy / service panel (computer ya phone ke browser mein): $($links.pharmacy)",
  "Admin panel: $($links.admin)",
  "Test accounts ka password: $password  (numbers: local-test\TEST-ACCOUNTS.txt)",
  "Bane: $($links.startedAt)"), $utf8)

Write-Host '  Server internet par check ho raha hai...'
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 10 "$($links.main)/v1/health"; $ok = $r.StatusCode -eq 200 } catch { Start-Sleep -Seconds 4 }
}

Write-Host ''
Write-Host '  ==================================================================' -ForegroundColor Cyan
Write-Host ''
Write-Host '   TESTERS KO YEH LINK BHEJEIN (WhatsApp par paste kar dein, copy ho chuka hai):' -ForegroundColor Cyan
Write-Host ''
Write-Host "        $($links.main)" -ForegroundColor Yellow
Write-Host ''
Write-Host "   Customer (computer) . $($links.main)/customer/"
Write-Host "   Dukaan/pharmacy panel $($links.pharmacy)   (computer ya phone browser)"
Write-Host "   Admin panel ........ $($links.admin)"
Write-Host "   Test password ...... $password   (test numbers: local-test\TEST-ACCOUNTS.txt)"
Write-Host ''
Write-Host '  ==================================================================' -ForegroundColor Cyan
if ($ok) { Write-Host '  Internet se check: server chal raha hai.' -ForegroundColor Green }
else { Write-Host '  Internet se abhi jawab nahi aaya. 2 minute baad link browser mein khol kar dekhein.' -ForegroundColor Yellow }
Write-Host '  Yeh computer aur Docker Desktop on rahein: band hote hi testers ke liye server band.'
Write-Host '  Computer restart ho to SAB-KUCH-CHALAEIN.bat mein 3 dobara dabayein: link NAYA banega, woh dobara bhejein.'
try { Set-Clipboard -Value "SAB KUCH test: $($links.main)" } catch { }
