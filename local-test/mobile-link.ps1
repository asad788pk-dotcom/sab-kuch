# SAB KUCH: one fixed phone link (MOBILE-LINK.bat). The test server's links change on every ONLINE-TEST.bat run,
# so this computer sends the newest links to a small page on your own website (deploy\mobile-link\index.php),
# and your phone always opens that one page. Settings stay on this computer only:
#   local-test\online\runtime\mobile-link.txt  (website address, secret send code, phone view code)
# -Mode setup   : make codes, make the page file to upload, ask the website address, send the links, show the phone link
# -Mode send    : send the current links (called by online-links.ps1 after ONLINE-TEST.bat / ONLINE-LINKS.bat)
# -Mode stopped : tell the page the server was stopped (called by ONLINE-STOP.bat)
param([string]$Root, [string]$Mode = 'send')
Set-Location $Root
$runtime = Join-Path $Root 'local-test\online\runtime'
$cfgFile = Join-Path $runtime 'mobile-link.txt'
$utf8 = New-Object System.Text.UTF8Encoding($false)
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

function ReadCfg {
  $c = @{}
  if (Test-Path $cfgFile) { foreach ($l in Get-Content $cfgFile) { if ($l -match '^([A-Z_]+)=(.*)$') { $c[$Matches[1]] = $Matches[2].Trim() } } }
  return $c
}
function SaveCfg($c) {
  New-Item -ItemType Directory -Force -Path $runtime | Out-Null
  $lines = @('# SAB KUCH mobile link settings (MOBILE-LINK.bat). Do not share.')
  foreach ($k in 'URL', 'KEY', 'VIEW') { if ($c[$k]) { $lines += "$k=$($c[$k])" } }
  [System.IO.File]::WriteAllLines($cfgFile, $lines, $utf8)
}
function RandomText([int]$n) {
  $chars = 'abcdefghijkmnpqrstuvwxyz23456789'
  $b = New-Object byte[] $n
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return -join ($b | ForEach-Object { $chars[$_ % $chars.Length] })
}
function PhoneLink($c) { return "$($c['URL'])?v=$($c['VIEW'])" }

function Send([hashtable]$c, [bool]$stopped) {
  if (-not ($c['URL'] -and $c['KEY'])) { return }
  $body = @{ key = $c['KEY'] }
  if ($stopped) { $body['stopped'] = '1' }
  else {
    $lj = Join-Path $runtime 'links.json'
    if (-not (Test-Path $lj)) { Write-Host '  Mobile link: abhi server ke links nahi bane (ONLINE-TEST.bat chalayein).'; return }
    $j = Get-Content $lj -Raw -Encoding UTF8 | ConvertFrom-Json
    $body['main'] = $j.main; $body['pharmacy'] = $j.pharmacy; $body['admin'] = $j.admin
  }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Method Post -TimeoutSec 20 -Uri $c['URL'] -Body $body
    if ("$($r.Content)".Trim() -eq 'ok') { Write-Host '  Mobile link: naye links aap ki website par chale gaye. Phone wala link wohi hai.' -ForegroundColor Green }
    else { Write-Host "  Mobile link: website ne ajeeb jawab diya: $("$($r.Content)".Trim())" -ForegroundColor Yellow }
  } catch {
    $code = $null; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
    if ($code -eq 403) { Write-Host '  Mobile link: website ne code nahi mana. MOBILE-LINK.bat dobara chala kar nayi file upload karein.' -ForegroundColor Yellow }
    else { Write-Host "  Mobile link: website tak nahi pohncha ($($_.Exception.Message)). Server phir bhi chal raha hai." -ForegroundColor Yellow }
  }
}

$c = ReadCfg
if ($Mode -eq 'send') { Send $c $false; exit 0 }
if ($Mode -eq 'stopped') { Send $c $true; exit 0 }

# ---- setup --------------------------------------------------------------------------------------------
Write-Host ''
Write-Host '  SAB KUCH: phone ke liye aik pakka link' -ForegroundColor Cyan
Write-Host ''
if (-not $c['KEY']) { $c['KEY'] = RandomText 32 }
if (-not $c['VIEW']) { $c['VIEW'] = RandomText 10 }
SaveCfg $c
$sha = [System.Security.Cryptography.SHA256]::Create()
$hash = -join ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($c['KEY'])) | ForEach-Object { $_.ToString('x2') })
$tpl = [System.IO.File]::ReadAllText((Join-Path $Root 'deploy\mobile-link\index.php'), $utf8)
$page = $tpl.Replace('__KEY_HASH__', $hash).Replace('__VIEW_CODE__', $c['VIEW'])
$outDir = Join-Path $runtime 'mobile-link'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
[System.IO.File]::WriteAllText((Join-Path $outDir 'index.php'), $page, $utf8)
Write-Host '  1. Upload ki file tayyar hai (folder abhi khul raha hai):'
Write-Host "     $outDir\index.php" -ForegroundColor Yellow
Write-Host '     cPanel > File Manager > public_html mein naya folder "sk" banayein aur yeh index.php us mein Upload karein.'
Write-Host '     (Pehle upload ki thi? Wohi purani file is nayi se badal dein. Codes wohi rehte hain.)'
try { Start-Process explorer.exe $outDir } catch { }
Write-Host ''
$def = $c['URL']
if (-not $def) { $def = 'https://khawajatraders.pk/sk/' }
$ans = Read-Host "  2. Upload ke baad us folder ka pata likhein aur Enter dabayein [$def]"
if (-not $ans) { $ans = $def }
$ans = $ans.Trim()
if ($ans -notmatch '^https?://') { $ans = 'https://' + $ans }
if (-not $ans.EndsWith('/') -and -not $ans.EndsWith('.php')) { $ans += '/' }
$c['URL'] = $ans
SaveCfg $c
Write-Host ''
Write-Host '  3. Links bhej raha hoon...'
Send $c $false
$phone = PhoneLink $c
Write-Host ''
Write-Host '  ==================================================================' -ForegroundColor Cyan
Write-Host '   AAP KA PHONE WALA PAKKA LINK (copy ho chuka hai, WhatsApp par apne aap ko bhej dein):' -ForegroundColor Cyan
Write-Host ''
Write-Host "        $phone" -ForegroundColor Yellow
Write-Host ''
Write-Host '   Phone par khol kar Home screen par laga lein. Yeh link kisi aur ko na bhejein.'
Write-Host '  ==================================================================' -ForegroundColor Cyan
try { Set-Clipboard -Value $phone } catch { }
