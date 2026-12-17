<?php
/* Liefert geschützte Dateien (Noten, Uploads, songs.json) nur nach Anmeldung aus. */
declare(strict_types=1);
require __DIR__ . '/api/lib.php';
security_headers();

$p = (string)($_GET['p'] ?? '');
if (!preg_match('#^(scores/[\w-]+\.webp|data/uploads/[a-z0-9]{10}/[\w-]+\.(?:jpg|png|webp)|songs\.json)$#', $p)) {
    http_response_code(404); exit;
}
if (!can_read()) { http_response_code(403); exit; }
$file = __DIR__ . '/' . $p;
if (!is_file($file)) { http_response_code(404); exit; }

$types = ['webp' => 'image/webp', 'jpg' => 'image/jpeg', 'png' => 'image/png', 'json' => 'application/json; charset=utf-8'];
$ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
$mtime = filemtime($file); $size = filesize($file);
$etag = '"' . dechex($mtime) . '-' . dechex($size) . '"';
header('Content-Type: ' . $types[$ext]);
header('ETag: ' . $etag);
header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
// Uploads haben zufällige Namen → dürfen ewig im Cache bleiben; Noten und Liste werden neu geprüft
if (strpos($p, 'data/uploads/') === 0) header('Cache-Control: private, max-age=31536000, immutable');
elseif ($ext === 'json') header('Cache-Control: private, no-cache');
else header('Cache-Control: private, max-age=86400');
if (trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) { http_response_code(304); exit; }
header('Content-Length: ' . $size);
readfile($file);
