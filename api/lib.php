<?php
/* Gemeinsame Funktionen: Anmeldung (signiertes Cookie), Drosselung, Datenablage. */
declare(strict_types=1);
require __DIR__ . '/config.php';

function ensure_data(): void {
    if (!is_dir(DATA_DIR . '/uploads') && !@mkdir(DATA_DIR . '/uploads', 0755, true)) {
        http_response_code(500); exit('Ordner data/ kann nicht angelegt werden (Schreibrechte?)');
    }
    $ht = DATA_DIR . '/.htaccess';
    if (!is_file($ht)) {
        // data/ ist nie direkt abrufbar – Bilder liefert f.php nach Anmeldung aus.
        file_put_contents($ht, "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n");
    }
}
/** Geheimer Schlüssel des Servers (einmalig erzeugt, liegt in data/). */
function server_secret(): string {
    ensure_data();
    $f = DATA_DIR . '/.secret';
    if (!is_file($f)) file_put_contents($f, bin2hex(random_bytes(32)), LOCK_EX);
    return trim((string)file_get_contents($f));
}
function is_https(): bool {
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
}
function site_protected(): bool { return SITE_PASSWORD !== ''; }
/** Schlüssel hängt am Passwort: Passwort ändern meldet alle ab. */
function auth_key(): string { return hash('sha256', server_secret() . '|' . SITE_PASSWORD); }
function auth_ok(): bool {
    if (!site_protected()) return true;
    $c = (string)($_COOKIE['wl_auth'] ?? '');
    if (!preg_match('/^(\d{10})\.([a-f0-9]{64})$/', $c, $m)) return false;
    if ((int)$m[1] < time()) return false;
    return hash_equals(hash_hmac('sha256', 'auth|' . $m[1], auth_key()), $m[2]);
}
function auth_set(): void {
    $exp = time() + LOGIN_DAYS * 86400;
    $val = $exp . '.' . hash_hmac('sha256', 'auth|' . $exp, auth_key());
    setcookie('wl_auth', $val, ['expires' => $exp, 'path' => cookie_path(), 'secure' => is_https(),
                                'httponly' => true, 'samesite' => 'Lax']);
}
function auth_clear(): void {
    setcookie('wl_auth', '', ['expires' => 1, 'path' => cookie_path(), 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Lax']);
}
/** Cookie nur für den Unterordner der Seite (z. B. /klavierkaraoke/). */
function cookie_path(): string {
    $dir = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/'));
    if (substr($dir, -4) === '/api') $dir = substr($dir, 0, -4);
    return rtrim($dir, '/') . '/';
}

// ---------- Drosselung bei falschen Passwörtern ----------
function throttle_file(): string {
    ensure_data();
    if (!is_dir(DATA_DIR . '/.throttle')) @mkdir(DATA_DIR . '/.throttle', 0755);
    return DATA_DIR . '/.throttle/' . hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '?') . server_secret());
}
function throttle_fails(): array {
    $f = throttle_file();
    $list = is_file($f) ? (json_decode((string)file_get_contents($f), true) ?: []) : [];
    return array_values(array_filter($list, fn($t) => $t > time() - FAIL_WINDOW));
}
function throttled(): bool { return count(throttle_fails()) >= MAX_FAILS; }
function throttle_fail(): void {
    $l = throttle_fails(); $l[] = time();
    file_put_contents(throttle_file(), json_encode($l), LOCK_EX);
    usleep(500000);
}
function throttle_reset(): void { @unlink(throttle_file()); }

/** Prüft ein Passwort mit Drosselung. */
function check_password(string $expected, string $given): bool {
    if ($expected === '' || throttled()) return false;
    if (hash_equals($expected, $given)) { throttle_reset(); return true; }
    throttle_fail();
    return false;
}

function security_headers(): void {
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Frame-Options: DENY');
}
