# Called by 1-GHAR-START.bat in Wi-Fi mode. Checks the two things that stop phones from reaching this computer:
#  1. Windows calls the Wi-Fi "Public"  -> explains the clicks to make it "Private" (we don't change it ourselves).
#  2. No firewall rule for ports 4000 (server) and 8090 (app downloads) -> asks once for admin "Yes" and adds it,
#     for Private networks only.
param([string]$Ip)

$alias = (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $Ip -ErrorAction SilentlyContinue).InterfaceAlias
$prof = Get-NetConnectionProfile -InterfaceAlias $alias -ErrorAction SilentlyContinue
Write-Host ""
if ($prof -and $prof.NetworkCategory -eq 'Public') {
  Write-Host "  ZAROORI: Windows aap ke Wi-Fi ($($prof.Name)) ko 'Public' samajhta hai, is liye phones" -ForegroundColor Yellow
  Write-Host "  computer tak nahi pohanch sakte. Sirf aik dafa yeh karein:" -ForegroundColor Yellow
  Write-Host "    Start > Settings > Network & internet > Wi-Fi > '$($prof.Name)' par click >"
  Write-Host "    'Network profile type' mein 'Private network' chunein. Phir SAB-KUCH-CHALAEIN.bat mein 5 phir 1 dobara."
  Write-Host ""
} elseif ($prof) {
  Write-Host "  Wi-Fi ($($prof.Name)): Private - theek hai." -ForegroundColor Green
}

$rule = Get-NetFirewallRule -DisplayName 'SAB KUCH Wi-Fi' -ErrorAction SilentlyContinue
if (-not $rule) {
  Write-Host "  Firewall mein phones ke liye raasta khol rahe hain. Ek window 'Yes / Haan' poochegi: Yes dabayein." -ForegroundColor Yellow
  $cmd = "New-NetFirewallRule -DisplayName 'SAB KUCH Wi-Fi' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4000,8090 -Profile Private | Out-Null"
  try {
    Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', $cmd
  } catch {
    Write-Host "  'Yes' nahi dabaya gaya. Phones shayad na khol sakein: SAB-KUCH-CHALAEIN.bat mein 5 phir 1 dobara daba kar Yes dabayein." -ForegroundColor Yellow
  }
  if (Get-NetFirewallRule -DisplayName 'SAB KUCH Wi-Fi' -ErrorAction SilentlyContinue) {
    Write-Host "  Firewall: raasta khul gaya (sirf Private Wi-Fi par)." -ForegroundColor Green
  }
} else {
  Write-Host "  Firewall: theek hai." -ForegroundColor Green
}

foreach ($u in @("http://${Ip}:4000/v1/health", "http://${Ip}:8090/")) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 $u
    Write-Host "  Check $u : OK" -ForegroundColor Green
  } catch {
    Write-Host "  Check $u : NAHI KHULA. Screenshot Claude ko bhejein." -ForegroundColor Red
  }
}
