<?php
/* Weihnachtslieder – kleines Backend für eigene Noten.
 *
 *  GET  api.php?action=list                         → alle hochgeladenen Lieder
 *  POST api.php?action=check   (password)           → Passwort prüfen
 *  POST api.php?action=create  (password, title)    → neues Lied, liefert id
 *  POST api.php?action=page    (password, id, file) → eine Seite (Bild) anhängen
 *  POST api.php?action=save    (password, id, song) → Titel/Tempo/Zeilen/Ablauf speichern (JSON)
 *  POST api.php?action=delete  (password, id)       → Lied löschen
 *
 * Gespeichert wird in data/uploads.json und data/uploads/<id>/<n>.jpg|png|webp.
 */
declare(strict_types=1);
require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function out(array $data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(string $msg, int $code = 400): void { out(['ok' => false, 'error' => $msg], $code); }

function ensure_data(): void {
    if (!is_dir(DATA_DIR . '/uploads') && !mkdir(DATA_DIR . '/uploads', 0755, true)) fail('Ordner data/ kann nicht angelegt werden (Schreibrechte?)', 500);
    $ht = DATA_DIR . '/.htaccess';
    if (!is_file($ht)) {
        // In data/ darf nie Code ausgeführt werden, und es gibt keine Ordnerlisten.
        file_put_contents($ht, "Options -Indexes -ExecCGI\n<FilesMatch \"\\.(php\\d?|phtml|phar|cgi|pl|py|sh)$\">\n  Require all denied\n</FilesMatch>\n");
    }
}
function db_path(): string { return DATA_DIR . '/uploads.json'; }
function db_read(): array {
    $f = db_path();
    if (!is_file($f)) return ['songs' => []];
    $d = json_decode((string)file_get_contents($f), true);
    return is_array($d) && isset($d['songs']) ? $d : ['songs' => []];
}
/** Lesen-Ändern-Schreiben unter Dateisperre. */
function db_update(callable $fn) {
    ensure_data();
    $lock = fopen(DATA_DIR . '/.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        $db = db_read();
        $result = $fn($db);
        $tmp = db_path() . '.tmp';
        file_put_contents($tmp, json_encode($db, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
        rename($tmp, db_path());
        return $result;
    } finally {
        flock($lock, LOCK_UN); fclose($lock);
    }
}
function require_password(): void {
    if (UPLOAD_PASSWORD === '') fail('Hochladen ist noch nicht eingerichtet: Passwort in api/config.local.php setzen.', 403);
    $pw = (string)($_POST['password'] ?? '');
    if (!hash_equals(UPLOAD_PASSWORD, $pw)) { usleep(400000); fail('Falsches Passwort.', 403); }
}
function clean_text($s, int $max): string {
    $s = trim(preg_replace('/[\x00-\x1F\x7F]/u', ' ', (string)$s) ?? '');
    return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
}
function valid_id($id): string {
    $id = (string)$id;
    if (!preg_match('/^[a-z0-9]{10}$/', $id)) fail('Ungültige ID.');
    return $id;
}
function find_song(array &$db, string $id): int {
    foreach ($db['songs'] as $i => $s) if ($s['id'] === $id) return $i;
    fail('Lied nicht gefunden.', 404);
}
function num($v, float $min, float $max): float {
    if (!is_numeric($v)) fail('Ungültige Zahl.');
    return max($min, min($max, (float)$v));
}

$action = $_GET['action'] ?? '';
if ($action === 'list') out(['ok' => true] + db_read());
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('POST erwartet.', 405);

switch ($action) {
case 'check':
    require_password();
    out(['ok' => true]);

case 'create':
    require_password();
    $title = clean_text($_POST['title'] ?? '', 160);
    if ($title === '') fail('Titel fehlt.');
    $id = substr(bin2hex(random_bytes(8)), 0, 10);
    db_update(function (&$db) use ($id, $title) {
        $db['songs'][] = [
            'id' => $id, 'title' => $title, 'by' => clean_text($_POST['by'] ?? '', 160),
            'speed' => (int)num($_POST['speed'] ?? 100, 25, 400),
            'views' => [], 'created' => date('c'),
        ];
    });
    out(['ok' => true, 'id' => $id]);

case 'page':
    require_password();
    $id = valid_id($_POST['id'] ?? '');
    $f = $_FILES['file'] ?? null;
    if (!$f || ($f['error'] ?? 1) !== UPLOAD_ERR_OK) fail('Datei fehlt oder ist zu groß (Server-Limit upload_max_filesize).');
    if ($f['size'] > MAX_IMAGE_BYTES) fail('Bild ist zu groß.');
    $info = @getimagesize($f['tmp_name']);
    $types = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
    if (!$info || !isset($types[$info[2]])) fail('Nur JPG, PNG oder WebP.');
    [$w, $h] = $info;
    if ($w < 50 || $h < 50 || $w > 6000 || $h > 12000) fail('Ungewöhnliche Bildgröße.');
    $ext = $types[$info[2]];
    $res = db_update(function (&$db) use ($id, $f, $w, $h, $ext) {
        $i = find_song($db, $id);
        $n = count($db['songs'][$i]['views']) + 1;
        if ($n > MAX_PAGES) fail('Zu viele Seiten.');
        $dir = DATA_DIR . "/uploads/$id";
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        $name = sprintf('%02d-%s.%s', $n, substr(bin2hex(random_bytes(3)), 0, 6), $ext);
        if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) fail('Speichern fehlgeschlagen.', 500);
        $db['songs'][$i]['views'][] = ['src' => "data/uploads/$id/$name", 'w' => $w, 'h' => $h];
        return $n;
    });
    out(['ok' => true, 'page' => $res]);

case 'save':
    require_password();
    $id = valid_id($_POST['id'] ?? '');
    $in = json_decode((string)($_POST['song'] ?? ''), true);
    if (!is_array($in)) fail('Daten fehlen.');
    db_update(function (&$db) use ($id, $in) {
        $i = find_song($db, $id);
        $s = &$db['songs'][$i];
        if (isset($in['title'])) { $t = clean_text($in['title'], 160); if ($t !== '') $s['title'] = $t; }
        if (isset($in['by'])) $s['by'] = clean_text($in['by'], 160);
        if (isset($in['speed'])) $s['speed'] = (int)num($in['speed'], 25, 400);
        // Reihenfolge der Seiten (Liste alter Indizes) – Seiten können so umsortiert/entfernt werden
        if (isset($in['order']) && is_array($in['order'])) {
            $old = $s['views']; $new = [];
            foreach ($in['order'] as $k) { $k = (int)$k; if (isset($old[$k])) $new[] = $old[$k]; }
            if ($new) {
                // entfernte Bilder löschen
                $keep = array_column($new, 'src');
                foreach ($old as $v) if (!in_array($v['src'], $keep, true)) @unlink(__DIR__ . '/../' . $v['src']);
                $s['views'] = $new;
            }
        }
        // Zeilen je Seite: [[y0,y1], ...] als Anteil 0..1
        if (isset($in['sys']) && is_array($in['sys'])) {
            foreach ($s['views'] as $k => &$v) {
                $rows = $in['sys'][$k] ?? null;
                if (!is_array($rows) || !$rows) { unset($v['sys']); continue; }
                $clean = [];
                foreach (array_slice($rows, 0, 40) as $r) {
                    if (!is_array($r) || count($r) !== 2) continue;
                    $a = num($r[0], 0, 1); $b = num($r[1], 0, 1);
                    if ($b - $a > 0.005) $clean[] = [round($a, 4), round($b, 4)];
                }
                if ($clean) $v['sys'] = $clean; else unset($v['sys']);
            }
            unset($v);
        }
        // Ablauf: {seq:[Zeilennummern], verses:n, refrain:[Zeilennummern]}
        if (array_key_exists('plan', $in)) {
            $p = $in['plan'];
            if (!is_array($p)) unset($s['plan']);
            else {
                $ints = fn($a) => array_values(array_map('intval', array_slice(is_array($a) ? $a : [], 0, 200)));
                $s['plan'] = ['seq' => $ints($p['seq'] ?? []), 'verses' => (int)num($p['verses'] ?? 1, 1, 20),
                              'refrain' => $ints($p['refrain'] ?? []), 'first' => (int)num($p['first'] ?? 1, 1, 20)];
            }
        }
    });
    out(['ok' => true]);

case 'delete':
    require_password();
    $id = valid_id($_POST['id'] ?? '');
    db_update(function (&$db) use ($id) {
        $i = find_song($db, $id);
        foreach ($db['songs'][$i]['views'] as $v) @unlink(__DIR__ . '/../' . $v['src']);
        @rmdir(DATA_DIR . "/uploads/$id");
        array_splice($db['songs'], $i, 1);
    });
    out(['ok' => true]);

default:
    fail('Unbekannte Aktion.');
}
