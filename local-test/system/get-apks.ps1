# Brings the newest phone apps (customer, rider, partner APKs) from the GitHub release into local-test\apk,
# for the Wi-Fi page (http://<computer>:8090) and the online test page (/apk/).
# The APKs are no longer inside the code on GitHub: each update used to download ~160 MB of new APKs even
# when nobody needed them. Now they come only when a phone test starts, and only when a newer build exists.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File get-apks.ps1 -Dir <local-test\apk>
param([Parameter(Mandatory = $true)][string]$Dir)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Repo = 'asad788pk-dotcom/sab-kuch'
# Release file name -> name the download pages link to
$Files = [ordered]@{
  'SAB-KUCH-customer.apk' = 'SAB-KUCH-customer_app-phone-test.apk'
  'SAB-KUCH-rider.apk'    = 'SAB-KUCH-rider_app-phone-test.apk'
  'SAB-KUCH-partner.apk'  = 'SAB-KUCH-partner_app-phone-test.apk'
}
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$stampFile = Join-Path $Dir 'RELEASE.txt'
try {
  $rel = Invoke-RestMethod -UseBasicParsing -Headers @{ 'User-Agent' = 'sabkuch-local-test' } -Uri "https://api.github.com/repos/$Repo/releases/latest"
} catch {
  Write-Host ' GitHub se phone apps ki maloomat nahi mili (internet?). Purani apps (agar hain) hi chalengi.'
  exit 0
}
$tag = [string]$rel.tag_name
$have = if (Test-Path $stampFile) { (Get-Content $stampFile -Raw).Trim() } else { '' }
$missing = @($Files.Values | Where-Object { -not (Test-Path (Join-Path $Dir $_)) })
if ($have -eq $tag -and $missing.Count -eq 0) { Write-Host " Phone apps pehle se sab se nayi hain ($tag)."; exit 0 }
Write-Host " Phone apps ka naya version ($tag) aa raha hai. Teen apps, takreeban 160 MB: internet ke hisaab se kuch minute."
foreach ($name in $Files.Keys) {
  $asset = $rel.assets | Where-Object { $_.name -eq $name } | Select-Object -First 1
  if (-not $asset) { Write-Host "  $name is release mein nahi mila, chhor diya."; continue }
  $dst = Join-Path $Dir $Files[$name]
  $part = "$dst.part"
  Write-Host "  $($Files[$name]) ..."
  # curl.exe is in Windows 10 and shows its own progress; it is much faster than PowerShell for big files.
  & curl.exe -L --fail --retry 3 --retry-delay 5 -o $part $asset.browser_download_url
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $part)) { Write-Host '  Download poora nahi hua. Agli dafa phone test chalane par dobara koshish hogi.'; exit 0 }
  Move-Item -Force $part $dst
}
Set-Content -Path $stampFile -Value $tag -Encoding ASCII
Write-Host " Phone apps tayyar ($tag)."
Start-Sleep -Seconds 8
