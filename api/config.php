<?php
// Einstellungen für Uploads. NICHT hier das Passwort eintragen, sondern in
// api/config.local.php (wird nicht ins Git-Repo übernommen):
//
//   <?php
//   const UPLOAD_PASSWORD = 'dein-geheimes-passwort';
//
if (is_file(__DIR__ . '/config.local.php')) require __DIR__ . '/config.local.php';
if (!defined('UPLOAD_PASSWORD')) define('UPLOAD_PASSWORD', '');   // leer = Hochladen gesperrt

const DATA_DIR = __DIR__ . '/../data';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 60;
