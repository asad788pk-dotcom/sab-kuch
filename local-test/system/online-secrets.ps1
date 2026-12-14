# Called by 2-ONLINE-INTERNET\1-ONLINE-START.bat the first time: makes local-test\online\runtime\secrets.env with random secrets
# and a random 6-digit test login code. Kept on this computer only (git ignores the folder). Never send it to anyone.
# Deleting the file makes new ones next time: everyone logs in again and staff re-scan the authenticator QR.
param([string]$Path)
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function NewKey {
  $b = New-Object byte[] 32
  $rng.GetBytes($b)
  return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
$b = New-Object byte[] 4
$rng.GetBytes($b)
$code = 100000 + ([BitConverter]::ToUInt32($b, 0) % 900000)
$lines = @(
  '# SAB KUCH online test server secrets. Made by 1-ONLINE-START.bat. Do not share.',
  "ONLINE_JWT_SECRET=$(NewKey)",
  "ONLINE_OTP_PEPPER=$(NewKey)",
  "ONLINE_TOTP_ENC_KEY=$(NewKey)",
  "ONLINE_TEST_LOGIN_CODE=$code"
)
New-Item -ItemType Directory -Force -Path (Split-Path $Path) | Out-Null
[System.IO.File]::WriteAllLines($Path, $lines, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "  Naye secrets ban gaye (sirf is computer par)." -ForegroundColor Green
