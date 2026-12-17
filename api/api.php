<?php
/* Weihnachtslieder – kleines Backend für eigene Noten.
 *
 *  Alle Aktionen nur nach Anmeldung (Freunde-Passwort, Cookie). POST braucht den Header "X-WL: 1".
 *
 *  GET  api.php?action=list                         → alle hochgeladenen Lieder
 *  GET  api.php?action=playlists                    → alle gemeinsamen Playlists
 *  POST api.php?action=plsave  (playlist=JSON)      → Playlist anlegen/ändern (Freunde dürfen das)
 *  POST api.php?action=pldelete (id)                → Playlist löschen
 *  Noten hochladen dürfen alle Angemeldeten. Lieder, die der Admin (mit Admin-Passwort) hochgeladen hat,
 *  kann nur der Admin ändern oder löschen; alle anderen Lieder dürfen alle Angemeldeten ändern/löschen.
 *  Ist die Seite ohne Freunde-Passwort offen, braucht jeder Upload das Admin-Passwort.
 *  POST api.php?action=check   (password)           → Admin-Passwort prüfen
 *  POST api.php?action=create  (password, title)    → neues Lied, liefert id
 *  POST api.php?action=page    (password, id, file) → eine Seite (Bild) anhängen
 *  POST api.php?action=save    (password, id, song) → Titel/Tempo/Zeilen/Ablauf speichern (JSON)
 *  POST api.php?action=delete  (password, id)       → Lied löschen
 *
 * Gespeichert wird in data/uploads.json und data/uploads/<id>/<n>.jpg|png|webp.
 *
 *  Gemeinsam spielen (ein Hauptgerät führt, andere sehen zu; Daten laufen sonst direkt per WebRTC):
 *  POST api.php?action=share_open                         → Raum öffnen, liefert room, token (für den QR-Code), key
 *  POST api.php?action=share_host  (room, key, state?, answers?) → Lebenszeichen, Stand ablegen, Antworten
 *                                                            für die Verbindungen; liefert offene Anfragen
 *  POST api.php?action=share_peer  (room, pid, mode, offer?) → Zuschauer: Verbindungsanfrage/Lebenszeichen,
 *                                                            liefert Antwort des Hauptgeräts und den letzten Stand
 *  POST api.php?action=share_close (room, key)            → Raum schließen
 *  Alle Anfragen sind sofort fertig (kein Long-Polling), damit keine PHP-Prozesse offen bleiben.
 */
declare(strict_types=1);
require __DIR__ . '/lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
security_headers();

function out(array $data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(string $msg, int $code = 400): void { out(['ok' => false, 'error' => $msg], $code); }

function db_path(string $name = 'uploads'): string { return DATA_DIR . "/$name.json"; }
function db_read(string $name = 'uploads'): array {
    $key = $name === 'uploads' ? 'songs' : 'playlists';
    $f = db_path($name);
    if (!is_file($f)) return [$key => []];
    $d = json_decode((string)file_get_contents($f), true);
    return is_array($d) && isset($d[$key]) ? $d : [$key => []];
}
/** Lesen-Ändern-Schreiben unter Dateisperre. */
function db_update(callable $fn, string $name = 'uploads') {
    ensure_data();
    $lock = fopen(DATA_DIR . '/.lock', 'c');
    flock($lock, LOCK_EX);
    try {
        $db = db_read($name);
        $result = $fn($db);
        $tmp = db_path($name) . '.tmp';
        file_put_contents($tmp, json_encode($db, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
        rename($tmp, db_path($name));
        return $result;
    } finally {
        flock($lock, LOCK_UN); fclose($lock);
    }
}
/** Admin? Leeres Passwort = nein; falsches Passwort = Fehler (mit Drosselung). */
function is_admin(): bool {
    $pw = (string)($_POST['password'] ?? '');
    if ($pw === '' || ADMIN_PASSWORD === '') return false;
    if (throttled()) fail('Zu viele Fehlversuche. Bitte in 15 Minuten noch einmal.', 429);
    if (!check_password(ADMIN_PASSWORD, $pw)) fail('Falsches Admin-Passwort.', 403);
    return true;
}
function can_upload(): bool { return site_protected() || ADMIN_PASSWORD !== ''; }
/** Hochladen: Freunde (angemeldet) dürfen; bei offener Seite nur der Admin. */
function require_upload_right(): bool {
    $admin = is_admin();
    if (!site_protected() && !$admin) fail(ADMIN_PASSWORD === '' ? 'Hochladen ist nicht eingerichtet.' : 'Hochladen nur mit Admin-Passwort.', 403);
    return $admin;
}
/** Ändern/Löschen: Admin-Lieder nur mit Admin-Passwort, alle anderen dürfen alle Angemeldeten. */
function require_edit_right(string $id): void {
    $admin = require_upload_right();
    foreach (db_read()['songs'] as $s) {
        if ($s['id'] === $id && !empty($s['admin']) && !$admin) {
            fail('Dieses Lied hat der Admin hochgeladen – Ändern und Löschen nur mit Admin-Passwort.', 403);
        }
    }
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

$action = (string)($_GET['action'] ?? '');
// Zuschauer (QR-Code) dürfen nur lesen; share_peer prüft seinen Raum weiter unten selbst
if ($action === 'list' || $action === 'playlists') { if (!can_read()) fail('Bitte anmelden.', 401); }
elseif ($action !== 'share_peer' && !auth_ok()) fail('Bitte anmelden.', 401);
if ($action === 'list') out(['ok' => true, 'upload' => can_upload(), 'needAdmin' => !site_protected()] + db_read());
if ($action === 'playlists') out(['ok' => true] + db_read('playlists'));
if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('POST erwartet.', 405);
// Schutz gegen fremde Seiten, die Formulare an uns schicken (CSRF): eigener Header nötig
if (($_SERVER['HTTP_X_WL'] ?? '') !== '1') fail('Ungültige Anfrage.', 400);

switch ($action) {
case 'check':
    out(['ok' => true, 'admin' => is_admin()]);

case 'create':
    $admin = require_upload_right();
    $title = clean_text($_POST['title'] ?? '', 160);
    if ($title === '') fail('Titel fehlt.');
    $id = substr(bin2hex(random_bytes(8)), 0, 10);
    db_update(function (&$db) use ($id, $title, $admin) {
        if (count($db['songs']) >= MAX_UPLOAD_SONGS) fail('Maximale Anzahl eigener Lieder erreicht.');
        $db['songs'][] = [
            'id' => $id, 'title' => $title, 'by' => clean_text($_POST['by'] ?? '', 160),
            'speed' => (int)num($_POST['speed'] ?? 100, 25, 400),
            'views' => [], 'created' => date('c'), 'admin' => $admin,
        ];
    });
    out(['ok' => true, 'id' => $id]);

case 'page':
    $id = valid_id($_POST['id'] ?? '');
    require_edit_right($id);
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
    $id = valid_id($_POST['id'] ?? '');
    require_edit_right($id);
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
        // Einstellungen je Notenzeile: [{rep:1..8, refrain:bool, only:[Strophen]}] (only fehlt = alle, [] = übersprungen)
        if (isset($in['rows']) && is_array($in['rows'])) {
            foreach ($s['views'] as $k => &$v) {
                $rows = $in['rows'][$k] ?? null;
                $clean = []; $any = false;
                foreach (array_slice(is_array($rows) ? $rows : [], 0, 40) as $r) {
                    $o = [];
                    if (is_array($r)) {
                        if (isset($r['rep']) && (int)$r['rep'] > 1) $o['rep'] = min(8, (int)$r['rep']);
                        if (!empty($r['refrain'])) $o['refrain'] = true;
                        if (isset($r['only']) && is_array($r['only'])) {
                            $o['only'] = array_values(array_unique(array_filter(array_map('intval', array_slice($r['only'], 0, 20)), fn($x) => $x >= 1 && $x <= 20)));
                        }
                    }
                    if ($o) $any = true;
                    $clean[] = (object)$o;
                }
                if ($any) $v['rows'] = $clean; else unset($v['rows']);
            }
            unset($v);
        }
        // markierte Strophentexte je Seite: [[x0,y0,x1,y1,strophe], …] als Anteil 0..1
        if (isset($in['texts']) && is_array($in['texts'])) {
            foreach ($s['views'] as $k => &$v) {
                $list = $in['texts'][$k] ?? null;
                $clean = [];
                foreach (array_slice(is_array($list) ? $list : [], 0, 20) as $t) {
                    if (!is_array($t) || count($t) !== 5) continue;
                    [$x0, $y0, $x1, $y1] = array_map(fn($x) => round(num($x, 0, 1), 4), array_slice($t, 0, 4));
                    $vv = (int)num($t[4], 1, 20);
                    if ($x1 - $x0 > 0.01 && $y1 - $y0 > 0.005) $clean[] = [$x0, $y0, $x1, $y1, $vv];
                }
                if ($clean) $v['texts'] = $clean; else unset($v['texts']);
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
    $id = valid_id($_POST['id'] ?? '');
    require_edit_right($id);
    db_update(function (&$db) use ($id) {
        $i = find_song($db, $id);
        foreach ($db['songs'][$i]['views'] as $v) @unlink(__DIR__ . '/../' . $v['src']);
        @rmdir(DATA_DIR . "/uploads/$id");
        array_splice($db['songs'], $i, 1);
    });
    out(['ok' => true]);

case 'plsave':
    $in = json_decode((string)($_POST['playlist'] ?? ''), true);
    if (!is_array($in)) fail('Daten fehlen.');
    $name = clean_text($in['name'] ?? '', 80);
    if ($name === '') fail('Bitte einen Namen eingeben.');
    $ids = [];
    foreach (array_slice(is_array($in['songs'] ?? null) ? $in['songs'] : [], 0, MAX_PLAYLIST_SONGS) as $sid) {
        $sid = (string)$sid;
        if (preg_match('/^(b-[a-z0-9-]{1,60}|u-[a-z0-9]{10})$/', $sid)) $ids[] = $sid;
    }
    $pid = isset($in['id']) && $in['id'] !== '' ? (string)$in['id'] : '';
    if ($pid !== '' && !preg_match('/^p[a-z0-9]{9}$/', $pid)) fail('Ungültige ID.');
    $pid = db_update(function (&$db) use ($pid, $name, $ids) {
        foreach ($db['playlists'] as &$pl) {
            if ($pl['id'] === $pid) { $pl['name'] = $name; $pl['songs'] = $ids; $pl['changed'] = date('c'); return $pid; }
        }
        unset($pl);
        if (count($db['playlists']) >= MAX_PLAYLISTS) fail('Maximale Anzahl Playlists erreicht.');
        $new = 'p' . substr(bin2hex(random_bytes(8)), 0, 9);
        $db['playlists'][] = ['id' => $new, 'name' => $name, 'songs' => $ids, 'changed' => date('c')];
        return $new;
    }, 'playlists');
    out(['ok' => true, 'id' => $pid]);

case 'pldelete':
    $pid = (string)($_POST['id'] ?? '');
    if (!preg_match('/^p[a-z0-9]{9}$/', $pid)) fail('Ungültige ID.');
    db_update(function (&$db) use ($pid) {
        $db['playlists'] = array_values(array_filter($db['playlists'], fn($pl) => $pl['id'] !== $pid));
    }, 'playlists');
    out(['ok' => true]);

case 'share_open':
    $dir = sync_dir();
    $files = glob($dir . '/*.json') ?: [];
    foreach ($files as $f) if (filemtime($f) < time() - SYNC_TTL) @unlink($f);   // alte Räume aufräumen
    if (count(glob($dir . '/*.json') ?: []) >= SYNC_MAX_ROOMS) fail('Zu viele offene Räume. Bitte später noch einmal.');
    do { $room = substr(bin2hex(random_bytes(4)), 0, 6); } while (is_file(room_file($room)));
    $token = bin2hex(random_bytes(8)); $key = bin2hex(random_bytes(16));
    file_put_contents(room_file($room), json_encode(['token' => $token, 'key' => hash('sha256', $key), 'created' => time(),
        'seen' => time(), 'state' => null, 'stateAt' => 0, 'peers' => new stdClass()]), LOCK_EX);
    out(['ok' => true, 'room' => $room, 'token' => $token, 'key' => $key]);

case 'share_host':
case 'share_close':
    $room = (string)($_POST['room'] ?? '');
    if (!valid_room($room)) fail('Ungültiger Raum.');
    $key = hash('sha256', (string)($_POST['key'] ?? ''));
    if ($action === 'share_close') {
        $d = room_read($room);
        if ($d && hash_equals($d['key'], $key)) @unlink(room_file($room));
        out(['ok' => true]);
    }
    $state = null;
    if (isset($_POST['state'])) {
        if (strlen((string)$_POST['state']) > 100000) fail('Zu groß.');
        $state = json_decode((string)$_POST['state'], true);
    }
    $answers = json_decode((string)($_POST['answers'] ?? '{}'), true);
    $res = room_update($room, function (&$d) use ($key, $state, $answers) {
        if (!hash_equals($d['key'], $key)) return 'denied';
        $d['seen'] = time();
        if (is_array($state)) { $d['state'] = $state; $d['stateAt'] = microtime(true); }
        if (!is_array($d['peers'])) $d['peers'] = [];
        if (is_array($answers)) foreach ($answers as $pid => $sdp) {
            if (isset($d['peers'][$pid]) && is_string($sdp) && strlen($sdp) < 20000) $d['peers'][$pid]['answer'] = $sdp;
        }
        $offers = []; $pollers = 0;
        foreach ($d['peers'] as $pid => $p) {
            if (($p['seen'] ?? 0) < time() - 45) { unset($d['peers'][$pid]); continue; }   // Gerät weg
            if (!empty($p['offer']) && empty($p['answer'])) $offers[] = ['pid' => $pid, 'sdp' => $p['offer']];
            if (($p['mode'] ?? '') === 'poll') $pollers++;
        }
        if (!$d['peers']) $d['peers'] = new stdClass();
        return ['offers' => $offers, 'pollers' => $pollers];
    });
    if ($res === null) out(['ok' => true, 'ended' => true]);
    if ($res === 'denied') fail('Kein Zugriff auf diesen Raum.', 403);
    out(['ok' => true] + $res);

case 'share_peer':
    $room = (string)($_POST['room'] ?? '');
    if (!valid_room($room)) fail('Ungültiger Raum.');
    if (!auth_ok() && view_room() !== $room) fail('Bitte anmelden.', 401);
    $pid = (string)($_POST['pid'] ?? '');
    if (!preg_match('/^v[a-z0-9]{8}$/', $pid)) fail('Ungültige Geräte-ID.');
    $mode = in_array($_POST['mode'] ?? '', ['rtc', 'poll', 'wait'], true) ? $_POST['mode'] : 'wait';
    $offer = (string)($_POST['offer'] ?? '');
    if (strlen($offer) > 20000) fail('Zu groß.');
    $res = room_update($room, function (&$d) use ($pid, $mode, $offer) {
        if (!is_array($d['peers'])) $d['peers'] = [];
        if (!isset($d['peers'][$pid]) && count($d['peers']) >= SYNC_MAX_PEERS) return 'full';
        $p = $d['peers'][$pid] ?? [];
        $p['seen'] = time(); $p['mode'] = $mode;
        if ($offer !== '') { $p['offer'] = $offer; unset($p['answer']); }
        $d['peers'][$pid] = $p;
        return ['answer' => $p['answer'] ?? null, 'state' => $d['state'],
                'age' => $d['stateAt'] ? max(0, microtime(true) - $d['stateAt']) : null,
                'host' => $d['seen'] > time() - 20];
    });
    if ($res === null) out(['ok' => true, 'ended' => true]);
    if ($res === 'full') fail('Es sind schon zu viele Geräte verbunden.');
    out(['ok' => true] + $res);

default:
    fail('Unbekannte Aktion.');
}
