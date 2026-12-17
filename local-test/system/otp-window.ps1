# SAB KUCH local test: shows each new login code as one clean line. Keep this window open.
$ErrorActionPreference = 'SilentlyContinue'
$Host.UI.RawUI.WindowTitle = 'SAB KUCH - login codes'
Clear-Host
Write-Host ''
Write-Host '  SAB KUCH - LOGIN CODES' -ForegroundColor Yellow
Write-Host '  Yeh window khuli rakhein. App mein "Code bhejein" dabayein, naya code yahan neeche aa jayega.' -ForegroundColor Gray
Write-Host '  ---------------------------------------------------------------------------' -ForegroundColor DarkGray
Write-Host ''
$seen = @{}
$first = $true
$warned = $false
while ($true) {
  try {
    $list = Invoke-RestMethod -Uri 'http://localhost:4000/v1/auth/dev/otp' -TimeoutSec 5
    $warned = $false
    foreach ($o in @($list)) {
      $key = "$($o.phone)|$($o.code)|$($o.at)"
      if ($seen.ContainsKey($key)) { continue }
      $seen[$key] = $true
      $age = ((Get-Date).ToUniversalTime() - ([DateTime]::Parse($o.at)).ToUniversalTime()).TotalSeconds
      if ($first -and $age -gt 300) { continue }   # on opening, show only codes that still work (5 minutes)
      $local = '0' + $o.phone.Substring(3)
      $time = ([DateTime]::Parse($o.at)).ToLocalTime().ToString('h:mm tt')
      Write-Host ''
      Write-Host ("  {0}   ->   " -f $local) -NoNewline -ForegroundColor White
      Write-Host $o.code -NoNewline -ForegroundColor Green
      Write-Host ("      ({0})" -f $time) -ForegroundColor DarkGray
      [console]::beep(880, 150)
    }
    $first = $false
  } catch {
    if (-not $warned) {
      Write-Host '  Server abhi nahi chal raha. Pehle SAB-KUCH-CHALAEIN.bat mein 1 dabayein (Wi-Fi phones: 5 phir 1); yeh window intezar kar rahi hai...' -ForegroundColor Red
      $warned = $true
    }
  }
  Start-Sleep -Seconds 2
}
