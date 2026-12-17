<?php
/* Einstieg: Anmeldung für Freunde, danach die App (app.html). */
declare(strict_types=1);
require __DIR__ . '/api/lib.php';
security_headers();

if (isset($_GET['logout'])) { auth_clear(); header('Location: ./'); exit; }

$error = '';
// QR-Code vom Hauptgerät (Gemeinsam spielen): ?s=<raum>.<schlüssel> → nur ansehen, ohne Passwort
if (isset($_GET['s'])) {
    if (throttled()) $error = 'Zu viele Versuche. Bitte in 15 Minuten noch einmal.';
    elseif (preg_match('/^([a-z0-9]{6})\.([a-f0-9]{16})$/', (string)$_GET['s'], $m)
        && ($room = room_read($m[1])) && hash_equals((string)$room['token'], $m[2]) && $room['seen'] > time() - SYNC_TTL) {
        if (!auth_ok()) view_set($m[1]);
        header('Location: ./?watch=' . $m[1]); exit;
    } else { throttle_fail(); $error = 'Dieser QR-Code gilt nicht mehr. Bitte am Klavier einen neuen zeigen lassen.'; }
}
$watch = (string)($_GET['watch'] ?? '');
if (!valid_room($watch) || !is_file(room_file($watch))) {
    if (valid_room($watch) && view_room() === $watch) $error = 'Das gemeinsame Spielen ist beendet.';
    $watch = '';
}
$viewer = $watch !== '' && view_room() === $watch;     // Zuschauer ohne Passwort, nur für diesen Raum
if (site_protected() && !auth_ok() && !$viewer) {
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        if (throttled()) $error = 'Zu viele Versuche. Bitte in 15 Minuten noch einmal.';
        elseif (check_password(SITE_PASSWORD, (string)($_POST['password'] ?? ''))) { auth_set(); header('Location: ./'); exit; }
        else $error = 'Das Passwort stimmt nicht.';
    }
    header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    header('Cache-Control: no-store');
    ?><!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Klavier-Karaoke – Anmelden</title>
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="stylesheet" href="login.css">
</head>
<body>
<form class="login" method="post" action="./">
  <img src="icon.svg" alt="" width="72" height="72">
  <h1>Weihnachtslieder</h1>
  <p>Zum Mitsingen – nur für Freunde. Bitte das Passwort eingeben.</p>
  <input type="password" name="password" autocomplete="current-password" autofocus required aria-label="Passwort">
  <?php if ($error): ?><p class="err"><?= htmlspecialchars($error, ENT_QUOTES, 'UTF-8') ?></p><?php endif; ?>
  <button type="submit">Los geht’s</button>
</form>
</body>
</html><?php
    exit;
}

// angemeldet (oder Seite offen): App ausliefern, Dateien mit Versionsnummer gegen alte Caches
$html = (string)file_get_contents(__DIR__ . '/app.html');
$html = preg_replace_callback('/(href|src)="((?:app|editor|home|sync|qr)\.js|style\.css)"/', function ($m) {
    $v = @filemtime(__DIR__ . '/' . $m[2]) ?: 0;
    return $m[1] . '="' . $m[2] . '?v=' . $v . '"';
}, $html);
$attrs = ' data-protected="' . (site_protected() ? '1' : '0') . '" data-api="1"'
       . ($watch !== '' ? ' data-watch="' . $watch . '"' : '');
$html = preg_replace('/<html lang="de"/', '<html lang="de"' . $attrs, $html, 1);
header("Content-Security-Policy: default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'");
header('Cache-Control: no-cache');
echo $html;
