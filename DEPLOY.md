# Online stellen per FTP

## 1. Vorbereiten (auf dem Mac)

```bash
cd weihnachtslieder
git pull
```

Im Ordner `api/` die Datei **`config.local.php`** mit echten Passwörtern anlegen. Sie ist nicht im Git-Repo und kommt nur per FTP auf den Server:

```php
<?php
const SITE_PASSWORD  = 'passwort-fuer-freunde';   // Ansehen, Playlists, Noten hochladen
const ADMIN_PASSWORD = 'nur-fuer-dich';           // eigene Lieder schützen, alles löschen dürfen
```

## 2. Verbinden und Ordner anlegen

- Am Mac mit **Cyberduck** (kostenlos) oder **FileZilla**. Wenn der Hoster es anbietet, **SFTP** oder **FTP-SSL** statt einfachem FTP nehmen.
- In den Web-Ordner wechseln, in dem auch die anderen Projekte liegen (z. B. `advent`). Meist heißt er `htdocs`, `public_html` oder `www`.
- Neuen Ordner anlegen, z. B. `klavierkaraoke`. Die Adresse ist dann `https://<domain>/klavierkaraoke/`.

## 3. Hochladen

- **Versteckte Dateien einblenden**, sonst fehlen die `.htaccess`-Dateien und die Noten wären öffentlich. Cyberduck: Darstellung → „Versteckte Dateien anzeigen“. FileZilla: Server → „Anzeige versteckter Dateien erzwingen“.
- **Hochladen:** alles, inklusive `.htaccess` (im Hauptordner, in `scores/` und in `tools/`) und `api/config.local.php`.
- **Nicht hochladen:** `.git/`, einen lokalen `data/`-Ordner von Tests, `__pycache__/` und PDFs.
- Insgesamt sind das etwa 15 MB.

## 4. Prüfen (im privaten Browserfenster)

1. `https://<domain>/klavierkaraoke/` zeigt die Anmeldeseite.
2. Diese Adressen müssen **„Forbidden“ (403)** zeigen und keinen Inhalt:
   - `…/klavierkaraoke/songs.json`
   - `…/klavierkaraoke/scores/01-1.webp`
   - `…/klavierkaraoke/app.html`
   - `…/klavierkaraoke/api/config.local.php` (leer oder 403)
3. Anmelden, ein Lied abspielen, einmal ein Foto hochladen. Danach muss auch `…/klavierkaraoke/data/uploads.json` 403 zeigen.

## Wenn etwas hakt

| Problem | Lösung |
|---|---|
| „Ordner data/ kann nicht angelegt werden“ | Per FTP selbst einen Ordner `data` in `klavierkaraoke` anlegen und die Rechte auf 755 setzen, notfalls auf 775 |
| Weiße Seite oder Fehler 500 | Im Kundenmenü des Hosters PHP 7.4 oder neuer aktivieren (am besten 8.x) |
| Die 403-Adressen zeigen Inhalt | `.htaccess`-Dateien fehlen oder der Server ist nginx. Bei nginx diese Pfade in der Server-Konfiguration sperren: `scores/`, `data/`, `tools/`, `app.html`, `songs*.json`, `api/config*.php`, `api/lib.php` |
| Upload großer Fotos scheitert | Die Fotos werden im Browser auf ca. 1 MB verkleinert. Sonst beim Hoster `upload_max_filesize` erhöhen |

## Updates

Geänderte Dateien neu hochladen. **Nie überschreiben oder löschen:** `data/` (Uploads, Playlists, Anmeldeschlüssel) und `api/config.local.php`.

## Backup

Ab und zu den Ordner `data/` per FTP herunterladen. Freunde dürfen Nicht-Admin-Lieder löschen, und gelöschte Lieder lassen sich nicht wiederherstellen.

## Passwort ändern

In `api/config.local.php` ändern und hochladen. Ein neues `SITE_PASSWORD` meldet alle Geräte ab.
