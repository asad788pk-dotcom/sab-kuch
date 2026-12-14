<?php
/*
 * SAB KUCH: one fixed phone link to the test server on the owner's computer.
 * The computer's links change on every ONLINE-TEST.bat run; the computer sends them here and this page
 * always shows (or opens) the newest ones. Upload to your own website (cPanel > File Manager), e.g.
 * public_html/sk/index.php. MOBILE-LINK.bat makes this file with the two codes below filled in.
 * Plain PHP 7+, no database. The links are kept in data.php next to this file (not readable from outside).
 */
$KEY_HASH = '__KEY_HASH__';   // sha256 of the computer's secret send code (MOBILE_LINK_KEY in .env)
$VIEW     = '__VIEW_CODE__';  // short code in your phone link (?v=...), so strangers see nothing here

date_default_timezone_set('Asia/Karachi');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
$dataFile = __DIR__ . '/data.php';

function sk_link($u) {
  // Only plain https addresses with no path (a tunnel or a server name), nothing else is stored or opened.
  return (is_string($u) && preg_match('~^https://[a-z0-9.-]+(:[0-9]{2,5})?$~i', $u) && strlen($u) <= 200) ? $u : '';
}

// --- The computer sends new links (POST key, main, pharmacy, admin, startedAt) ---------------------------
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  header('Content-Type: text/plain; charset=utf-8');
  $key = isset($_POST['key']) ? (string)$_POST['key'] : '';
  if (strpos($KEY_HASH, '__') === 0 || $key === '' || !hash_equals($KEY_HASH, hash('sha256', $key))) {
    usleep(500000); http_response_code(403); exit("no\n");
  }
  $d = array(
    'main' => sk_link(isset($_POST['main']) ? $_POST['main'] : ''),
    'pharmacy' => sk_link(isset($_POST['pharmacy']) ? $_POST['pharmacy'] : ''),
    'admin' => sk_link(isset($_POST['admin']) ? $_POST['admin'] : ''),
    'stopped' => !empty($_POST['stopped']),
    'at' => time(),
  );
  $tmp = $dataFile . '.tmp';
  if (file_put_contents($tmp, '<?php return ' . var_export($d, true) . ";\n", LOCK_EX) === false || !rename($tmp, $dataFile)) {
    http_response_code(500); exit("save failed\n");
  }
  exit("ok\n");
}

// --- Phone opens the page --------------------------------------------------------------------------------
$v = isset($_GET['v']) ? (string)$_GET['v'] : '';
if (strpos($VIEW, '__') === 0 || !hash_equals($VIEW, $v)) { http_response_code(404); exit('Not found'); }
$d = is_file($dataFile) ? include $dataFile : array();
if (!is_array($d)) $d = array();
foreach (array('main', 'pharmacy', 'admin') as $k) $d[$k] = isset($d[$k]) ? sk_link($d[$k]) : '';

// ?go=admin|pharmacy|main opens that panel straight away (good for a home-screen shortcut).
$go = isset($_GET['go']) ? (string)$_GET['go'] : '';
if (in_array($go, array('main', 'pharmacy', 'admin'), true) && $d[$go] !== '' && empty($d['stopped'])) {
  header('Location: ' . $d[$go], true, 302); exit;
}

// Ask the server through the main link whether it answers (4 seconds at most).
$alive = null;
if ($d['main'] !== '' && empty($d['stopped'])) {
  $url = $d['main'] . '/v1/health';
  if (function_exists('curl_init')) {
    $c = curl_init($url);
    curl_setopt_array($c, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 4, CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_FOLLOWLOCATION => false));
    curl_exec($c); $code = (int)curl_getinfo($c, CURLINFO_HTTP_CODE); curl_close($c);
    $alive = $code === 200;
  } elseif (ini_get('allow_url_fopen')) {
    $r = @file_get_contents($url, false, stream_context_create(array('http' => array('timeout' => 4, 'ignore_errors' => true))));
    $alive = $r !== false && isset($http_response_header[0]) && strpos($http_response_header[0], ' 200') !== false;
  }
}
$h = function ($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); };
$self = '?v=' . rawurlencode($VIEW);
?><!doctype html>
<html lang="ur" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="theme-color" content="#241a3a">
<title>SAB KUCH</title>
<style>
  body { margin: 0; font-family: system-ui, "Noto Nastaliq Urdu", sans-serif; background: #f7f5fa; color: #1b1430; }
  header { background: #241a3a; color: #fff; padding: 18px 16px; }
  header b { font-size: 22px; letter-spacing: .5px; }
  main { padding: 16px; max-width: 520px; margin: 0 auto; }
  .st { border-radius: 14px; padding: 14px; margin-bottom: 14px; font-weight: 600; line-height: 1.7; }
  .ok { background: #e3f7ee; color: #0f8a5f; } .bad { background: #fdecec; color: #b42318; } .mut { background: #eee; color: #555; }
  a.big { display: block; text-decoration: none; text-align: center; background: #241a3a; color: #fff; border-radius: 14px;
          padding: 16px; margin-bottom: 10px; font-size: 18px; font-weight: 700; }
  a.big.alt { background: #fff; color: #241a3a; border: 1px solid #e7e2ee; }
  .ltr { direction: ltr; unicode-bidi: plaintext; font-size: 12px; color: #777; word-break: break-all; margin: -4px 4px 12px; }
  p.small { font-size: 14px; color: #555; line-height: 1.8; }
</style>
</head>
<body>
<header><b>SAB KUCH</b><div>موبائل سے سسٹم کھولیں</div></header>
<main>
<?php if (empty($d['at'])): ?>
  <div class="st mut">ابھی کمپیوٹر سے کوئی لنک نہیں آیا۔ کمپیوٹر پر ONLINE-TEST.bat چلائیں۔</div>
<?php elseif (!empty($d['stopped'])): ?>
  <div class="st bad">سرور بند کیا گیا ہے (<?= $h(date('d M، h:i A', $d['at'])) ?>)۔ کمپیوٹر پر ONLINE-TEST.bat چلائیں۔</div>
<?php else: ?>
  <?php if ($alive === true): ?>
    <div class="st ok">سرور چل رہا ہے۔<br>لنک بنے: <?= $h(date('d M، h:i A', $d['at'])) ?></div>
  <?php elseif ($alive === false): ?>
    <div class="st bad">سرور جواب نہیں دے رہا۔ کمپیوٹر بند ہے، سو گیا ہے یا انٹرنیٹ نہیں۔<br>آخری لنک بنے: <?= $h(date('d M، h:i A', $d['at'])) ?></div>
  <?php else: ?>
    <div class="st mut">لنک بنے: <?= $h(date('d M، h:i A', $d['at'])) ?></div>
  <?php endif; ?>
  <?php if ($d['admin'] !== ''): ?><a class="big" href="<?= $h($self) ?>&amp;go=admin">ایڈمن پینل</a><div class="ltr"><?= $h($d['admin']) ?></div><?php endif; ?>
  <?php if ($d['pharmacy'] !== ''): ?><a class="big alt" href="<?= $h($self) ?>&amp;go=pharmacy">فارمیسی / پارٹنر پینل</a><div class="ltr"><?= $h($d['pharmacy']) ?></div><?php endif; ?>
  <?php if ($d['main'] !== ''): ?><a class="big alt" href="<?= $h($self) ?>&amp;go=main">ٹیسٹرز کا صفحہ (ایپس)</a><div class="ltr"><?= $h($d['main']) ?></div><?php endif; ?>
<?php endif; ?>
  <p class="small">یہ صفحہ ہمیشہ یہی رہتا ہے۔ اسے فون کی ہوم اسکرین پر لگا لیں (کروم: ⋮ > Add to Home screen، آئی فون سفاری: شیئر > Add to Home Screen)۔
  کمپیوٹر دوبارہ چلنے پر نئے لنک خود یہاں آ جاتے ہیں۔ ایڈمن پینل میں ہر نئے لنک پر ایک بار دوبارہ لاگ ان کرنا ہوگا۔</p>
  <p class="small">یہ لنک کسی کو نہ بھیجیں۔</p>
</main>
</body>
</html>
