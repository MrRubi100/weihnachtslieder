<?php
// Einstellungen. NICHT hier Passwörter eintragen, sondern in api/config.local.php
// (wird nicht ins Git-Repo übernommen, bei Updates nicht überschreiben):
//
//   <?php
//   const SITE_PASSWORD  = 'passwort-fuer-freunde';   // Ansehen, Playlists, Noten hochladen (leer = Seite offen)
//   const ADMIN_PASSWORD = 'nur-fuer-dich';           // eigene Lieder schützen, alles löschen dürfen
//
if (is_file(__DIR__ . '/config.local.php')) require __DIR__ . '/config.local.php';
if (!defined('SITE_PASSWORD')) define('SITE_PASSWORD', '');
// UPLOAD_PASSWORD = alter Name für ADMIN_PASSWORD
if (!defined('ADMIN_PASSWORD')) define('ADMIN_PASSWORD', defined('UPLOAD_PASSWORD') ? UPLOAD_PASSWORD : '');

const DATA_DIR = __DIR__ . '/../data';
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PAGES = 60;            // Seiten pro Lied
const MAX_UPLOAD_SONGS = 300;    // eigene Lieder insgesamt
const MAX_PLAYLISTS = 200;
const MAX_PLAYLIST_SONGS = 300;
const LOGIN_DAYS = 180;          // so lange bleiben Freunde angemeldet
const MAX_FAILS = 8;             // Fehlversuche …
const FAIL_WINDOW = 900;         // … pro 15 Minuten und IP
const SYNC_TTL = 43200;          // Gemeinsam spielen: Raum verfällt 12 h nach dem letzten Lebenszeichen des Hauptgeräts
const SYNC_MAX_ROOMS = 40;
const SYNC_MAX_PEERS = 30;       // Zuschauer-Geräte pro Raum
