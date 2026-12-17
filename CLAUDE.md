# CLAUDE.md – Klavier-Karaoke (Weihnachtslieder zum Mitsingen)

Kontext für neue Claude-Sessions. Mit dem Nutzer **Deutsch** sprechen, Code-Kommentare und UI-Texte ebenfalls auf Deutsch.

## Worum es geht

Eine Webseite für **iPad** (und Apple TV per Bildschirmsynchronisierung): Notenblätter scrollen langsam nach oben, wie bei einer Karaoke, und alle singen mit. Der Nutzer (Repo-Besitzer) betreibt sie für Freunde auf seinem PHP-Webhosting in einem Unterordner, z. B. `…/klavierkaraoke/`. Neben dem Projekt liegen auf derselben Domain andere Spiele, z. B. `/advent`.

Grundlage sind 29 eingescannte Weihnachtslieder (Chorsätze aus Verlagsausgaben, 1-Bit-Scans, teils schief oder quer). Dazu kommen Uploads von Freunden (PDF/Fotos) und Playlists.

## Architektur (ohne Framework, ohne Build-Schritt fürs Frontend)

| Datei | Aufgabe |
|---|---|
| `index.php` | Login-Gate (Freunde-Passwort), danach liefert es `app.html` aus: setzt `data-protected`/`data-api` am `<html>`, hängt `?v=filemtime` an JS/CSS, setzt CSP-Header |
| `app.html` | Markup: Scroller, Bedien-Elemente, Verzeichnis, Startseite, „Alle Lieder“ (`#lib`), Playlist-Editor, Upload-Editor |
| `app.js` | Kern: Laden, Rendern der Notenzeilen, Zeitleiste/Scrollen, Tempo, Strophen, Zoom, Doppeltipp, Vollbild, Playlists-Daten, `window.WL` (Schnittstelle für die anderen Skripte), `window.WLapi`, `window.WLasset` |
| `home.js` | Startseite (Vorschlag, Playlists, Neue Playlist, Hochladen), „Alle Lieder“ (alle Lieder abspielen, eigene mit ✎ bearbeiten) + Playlist-Editor, nutzt nur `window.WL` |
| `sync.js` | „Gemeinsam spielen“: Hauptgerät teilt per QR-Code, Zuschauer folgen (WebRTC im WLAN, sonst kurze Server-Abfragen) |
| `qr.js` | eigener QR-Code-Erzeuger (Byte-Modus, Fehlerkorrektur M, Version 1–10), `window.WLqr.svg(text)` |
| `editor.js` | Upload-Editor: PDF → Bilder im Browser (pdf.js 3.11 legacy, `vendor/pdfjs`), Fotos verkleinern, Reihenfolge, Trennlinien (Zeilen), Ablauf (Zeilenfolge/Strophen/Refrain) |
| `f.php` | liefert `songs.json`, `scores/*.webp`, `data/uploads/**` nur nach Anmeldung aus (Whitelist-Regex) |
| `api/api.php` | JSON-API: `list`, `playlists`, `check`, `create`, `page`, `save`, `delete`, `plsave`, `pldelete`, `share_open`/`share_host`/`share_peer`/`share_close` |
| `api/lib.php` | Anmeldung (HMAC-signiertes Cookie `wl_auth`), Drosselung, `ensure_data()`, Security-Header |
| `api/config.php` | Konstanten/Limits; Passwörter kommen aus `api/config.local.php` (**gitignored**, nie committen) |
| `.htaccess`, `scores/.htaccess`, `tools/.htaccess` | Apache: sperrt `app.html`, `songs*.json`, `scores/`, `data/`, `tools/`, `.git`, Konfiguration; HTTPS-Umleitung |
| `tools/build.py` | erzeugt aus dem PDF + `songs.source.json` die Bilder `scores/*.webp` und `songs.json` |
| `songs.source.json` | **von Hand gepflegt**: Seiten, Drehung, Ausschnitt, Notenzeilen (`sys`), Textblöcke (`text`), Ablauf (`flow`), Singdauer (`sec`), Vorschlags-Playlist |
| `songs.json` | **generiert** (nicht von Hand ändern) |

## Wichtige Konzepte

- **Zeitleiste:** `layout()` baut aus den gerenderten Elementen (`.part`: Liedkopf, Strophenkopf, Notenzeile) Segmente `{y0,y1,t0,dur,song,kind,meta}`. `t` läuft in Sekunden, `yAt(t)`/`tAt(y)` rechnen um. Die Lesemarke steht bei `opt.anchor`% der Höhe: `scrollTop = yAt(t) - anchorPx()`.
- **Tempo ist absolut:** 100 % = `REF` Notenbreiten/Sekunde, bei jedem Lied gleich. Jedes Lied hat ein empfohlenes Tempo `rec[i]` (aus `sec`-Schätzungen; bei Uploads `speed`). Eigene Werte stehen in localStorage `wl.speedAbs[songId]`. Liedköpfe (`HEAD_SEC`) und Strophenköpfe (`VERSE_SEC`) haben feste Dauern.
- **Übergänge:** Play startet sofort mit weichem Anlauf (`RAMP_MS`). Vor jedem neuen Lied wird abgebremst (`SLOW_SEC`), dann `HOLD_MS` gehalten. Beim Springen steht die erste Notenzeile direkt auf der Lesemarke (`musicT(i)`).
- **Notenzeilen als CSS-Ausschnitte:** `crop()` zeigt dasselbe Bild in einem `div` mit `aspect-ratio`, das `img` ist absolut verschoben. Wiederholungen sind also nur weitere Ausschnitte, es entstehen keine neuen Bilder.
- **Ablauf-Notation** in `songs.source.json`: `"1/2@3"` = Ansicht 1, Zeile 2, gesungen wird die 3. Textzeile. `flow` = Liste von Strophen `{v, items[], text?, hints?, title?}`; `text` verweist auf einen Textblock, der oben eingeblendet wird. Nach Änderungen: `python3 tools/build.py --data-only`.
- **Uploads** (`data/uploads.json`): `views[{src,w,h,sys?,rows?,texts?}]` mit `sys` als Anteile 0..1, `rows` je Notenzeile `{rep?,refrain?,only?}` (`only` fehlt = alle Strophen, `[]` = übersprungen), `texts` = markierte Strophentexte `[x0,y0,x1,y1,strophe]`; `plan{verses,seq,refrain}` (`seq`/`refrain` = alte Schreibweise mit Zeilennummern, `seq` überschreibt `rep`), `admin` (bool). `fromUpload()` in `app.js` macht daraus das interne Format.
- **Hochladen und Bearbeiten** nur über das Pop-up (Startseite → „Noten hochladen“) und „Alle Lieder“ (✎ bei eigenen Noten); in der Playlist-Leiste gibt es keinen Upload-Knopf mehr. Eingebaute Lieder (aus dem Liederbuch-PDF) sind bewusst nicht bearbeitbar; gleiche Titel werden in „Alle Lieder“ als „gibt es doppelt“ markiert. PDFs mit mehreren Liedern: mehrfach hochladen und nicht benötigte Bereiche im Editor ausblenden.
- **Upload-Editor** (`editor.js`): drei Schritte (Seiten → Markieren → Angaben). Der Entwurf samt Bildern liegt bis zum Hochladen in IndexedDB (`wl-editor`/`drafts`, Schlüssel `new` bzw. `edit-<id>`); ✕ behält ihn, „Abbrechen“ (zweimal tippen) verwirft ihn. „Vorschau“ spielt den Entwurf über `WL.preview()` im normalen Player ab (Klasse `previewing`, Leiste `#previewBar`); ein dort geändertes Tempo geht in den Entwurf zurück.
- **Gemeinsam spielen** (`sync.js`): Das Hauptgerät öffnet einen Raum (`data/sync/<raum>.json`, 12 h gültig) und zeigt einen QR-Code `./?s=<raum>.<token>`. `index.php` gibt dafür ein Zuschauer-Cookie `wl_view` aus (nur lesen: `list`, `playlists`, `f.php`, `share_peer` für diesen Raum) und leitet auf `./?watch=<raum>` um (`data-watch`, Klasse `watching`, keine Bedienung). Ausgetauscht wird `cfg` (Liederliste, Strophen, Tempo je Lied, Originalansicht) und `pos` = Segment-Nr. + Anteil + Geschwindigkeit, nicht Pixel (andere Bildschirmgröße/Zoom). Daten laufen per WebRTC-Datenkanal direkt (ohne STUN, also nur im selben Netz); sonst fragt der Zuschauer alle 0,5 s den Server. **Kein Long-Polling/SSE**: Strato begrenzt gleichzeitige PHP-Prozesse, offene Anfragen haben schon andere Seiten (`/advent`) blockiert. Zuschauer gleiten in ~0,35 s auf die Position des Hauptgeräts (`followStep` in `app.js`).
- **IDs:** eingebaute Lieder `b-<slug>` (aus dem Titel in `build.py`), Uploads `u-<10 Zeichen>`, Server-Playlists `p<9 Zeichen>`, lokale Playlists `l…`, virtuell `alle`; die eingebaute Vorschlags-Playlist heißt `vorschlag`.
- **Rechte:** `SITE_PASSWORD` (Freunde) = ansehen, Playlists anlegen/ändern/löschen, hochladen, Nicht-Admin-Lieder ändern/löschen. `ADMIN_PASSWORD` (alter Name `UPLOAD_PASSWORD` geht weiter) = Lieder schützen (`admin: true`), alles ändern. Ist die Seite offen (kein `SITE_PASSWORD`), braucht jeder Upload das Admin-Passwort. POSTs brauchen den Header `X-WL: 1` (CSRF). Nach 8 Fehlversuchen in 15 Minuten wird die IP gesperrt.
- **Ohne PHP** (`python3 -m http.server`, dann `/app.html`): `HAS_API=false` → keine Uploads, Playlists nur in localStorage. Das muss weiter funktionieren.

## Lokal entwickeln und testen

```bash
php -S 0.0.0.0:8000                 # komplette Seite mit Login/API (api/config.local.php anlegen)
python3 -m http.server 8000         # ohne PHP: http://localhost:8000/app.html
node --check app.js home.js editor.js && php -l api/api.php   # schnelle Syntaxprüfung
```

Eine lokale `api/config.local.php` zum Testen sieht z. B. so aus: `<?php const SITE_PASSWORD='freunde'; const ADMIN_PASSWORD='admin';`. Testdaten landen in `data/` (gitignored), danach löschen.

Bisher wurde mit Playwright/Chromium im iPad-Format getestet (820×1180 und 1180×820). Achtung: `php -S` wertet `.htaccess` nicht aus. Direkte Zugriffe auf `data/`/`scores/` sind lokal also offen, das ist normal.

**Noten neu bauen** (nur nötig, wenn sich Seiten oder Ausschnitte ändern; das PDF ist nicht im Repo, `*.pdf` ist gitignored):
```bash
pip install pymupdf pillow numpy opencv-python-headless
python3 tools/build.py /pfad/zu/weihnachtslieder.pdf   # Bilder + songs.json
python3 tools/build.py --data-only                      # nur songs.json
```
Quelle des PDFs: https://ftp.mi.fu-berlin.de/pub/moritz/musik/weihnachtslieder.pdf

## Konventionen

- Plain JS (IIFE, `'use strict'`), keine Abhängigkeiten außer `vendor/pdfjs`. CSS-Variablen in `style.css` (`--pine`, `--gold`, `--berry`, `--paper`).
- iPad zuerst: große Tasten (≥ 52 px), keine `alert/confirm` (blockiert; Löschen per zweitem Tipp), Touch-Gesten mit `passive`-Bedacht.
- Alle Pfade relativ, weil die Seite in einem Unterordner läuft. Bild-URLs immer über `asset()` bzw. `WL.asset()`.
- localStorage immer über das `store`-Objekt (try/catch).
- Commits auf Deutsch, kurze Zusammenfassung plus Stichpunkte.
- Nichts aus `data/` und keine `api/config.local.php` committen.

## Bekannte Grenzen / offene Ideen

- Playlists kann jeder Freund ändern oder löschen (keine Benutzerkonten). Mögliche Idee: Ersteller-Token im Browser.
- Die Tempo-Schätzungen (`sec`) sind grob. Wiederholungen bei „Alle Welt freue sich“ (handschriftlich) sind unsicher.
- Automatische Erkennung von Notenzeilen und Wiederholungen bei Uploads gibt es nicht (das würde ein LLM brauchen, und auf dem Server läuft keins). Das passiert manuell im Editor.
- Pinch-Zoom und Doppeltipp sind nur in Chromium getestet, noch nicht auf einem echten iPad.
- Wake Lock (Bildschirm bleibt an) funktioniert nur über HTTPS.
- Läuft der Hoster mit nginx statt Apache, greifen die `.htaccess`-Sperren nicht (siehe `DEPLOY.md`).

## Deployment

Per FTP, siehe `DEPLOY.md`. Kurz: alles außer `.git/`, lokalem `data/`, `__pycache__` und PDFs hochladen, **inklusive der `.htaccess`-Dateien** und `api/config.local.php`. Auf dem Server `data/` und `config.local.php` bei Updates nie überschreiben.
