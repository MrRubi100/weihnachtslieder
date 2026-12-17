# Klavier-Karaoke – Weihnachtslieder zum Mitsingen

Eine statische Webseite für iPad und Browser. Sie zeigt die Notenblätter aus `weihnachtslieder.pdf` untereinander und scrollt sie langsam nach oben, wie bei einer Karaoke zum Mitsingen.

## Bedienung

| Was | Wie |
|---|---|
| Start / Pause | große goldene Taste unten rechts (oder Leertaste). Es geht sofort los, mit kurzem, weichem Anlauf |
| Nächstes Lied | **Doppeltipp auf die rechte Bildschirmhälfte** (oder Pfeil →) |
| Voriges Lied | **Doppeltipp auf die linke Hälfte** (oder Pfeil ←). Mitten im Lied springt der erste Doppeltipp an den Liedanfang |
| Verzeichnis | Taste unten links oder vom linken Rand wischen. Ein Lied antippen startet es sofort |
| Tempo | Regler rechts in der Mitte: ziehen, oder oben − / unten + antippen. **100 % ist bei jedem Lied gleich schnell.** Jedes Lied hat ein empfohlenes Tempo (weißer Punkt am Regler), auf das der Regler beim Liedwechsel springt. ↺ setzt das Lied auf diesen Wert zurück. Eigene Änderungen werden pro Lied gespeichert |
| Vollbild | Taste oben rechts neben dem Zoom (oder F). Fehlt sie, kann der Browser kein Vollbild: dann *Teilen → Zum Home-Bildschirm* |
| Zoom | oben rechts − / +, mit zwei Fingern (Pinch) oder Strg + Mausrad. Ein Tipp auf die Prozentzahl passt die Breite wieder ein |

- Vor jedem neuen Lied bremst die Seite ab, hält 2 Sekunden an und läuft dann weich wieder los.
- Beim Abspielen werden die Bedienelemente gedimmt. Bei Berührung sind sie kurz wieder voll sichtbar.
- Mit dem Finger scrollen ist jederzeit möglich. Danach läuft die Wiedergabe an der neuen Stelle weiter.
- **Einstellungen** (unten im Verzeichnis): Notenbreite, Höhe der Lesemarke, Nachtmodus, „nach jedem Lied anhalten“ und Originalseiten.
- Auf dem iPad über *Teilen → Zum Home-Bildschirm* öffnen, dann läuft die Seite im Vollbild. Der Bildschirm bleibt beim Abspielen an.

## Auf den Fernseher (Apple TV)

Auf dem iPad das Kontrollzentrum öffnen → **Bildschirmsynchronisierung** → Apple TV wählen. Das iPad am besten **quer** halten, dann füllt das Bild den Fernseher fast ganz aus. Hochkant gibt es breite schwarze Ränder. Die Bedienelemente sind beim Abspielen gedimmt, aber auf dem Fernseher mit zu sehen.

## Strophen und Wiederholungen

Jede Seite ist in einzelne Notenzeilen zerlegt. Pro Lied gibt es einen **Ablauf**, in dem die Zeilen in der Reihenfolge stehen, in der sie gesungen werden: Wiederholungen ausgeschrieben, jede Strophe einmal komplett. Man muss also nie zurückspringen.

- Links an der Lesemarke steht die aktuelle Strophe, z. B. „Strophe 2“, und darunter, welche Textzeile unter den Noten gilt.
- Stehen Strophen als Text unter dem Lied, laufen die Noten erneut durch, und der passende Strophentext wird oben eingeblendet.
- **Welche Strophen gesungen werden**, stellt man im Verzeichnis unter jedem Lied ein, mit den Strophen-Chips. Die Auswahl wird gespeichert.
- In den Einstellungen gibt es zusätzlich „Originalseiten“, dann werden die Seiten wie im PDF gezeigt.

Die Zeilengrenzen (`sys`), die Textblöcke (`text`) und den Ablauf (`flow`) pflegt man in `songs.source.json`. Ein Eintrag wie `"1/2@3"` bedeutet: Seite 1, Notenzeile 2, gesungen wird die 3. Textzeile. Nach einer Änderung `python3 tools/build.py --data-only` ausführen.

## Wie das Tempo entsteht

Jeder Notenausschnitt hat in `songs.source.json` eine geschätzte Singdauer für eine Strophe (`sec`). Sie wurde aus Taktzahl, Taktart und üblichem Tempo des Lieds geschätzt. Die Seite verteilt diese Zeit gleichmäßig über die Höhe des Ausschnitts. Daraus folgt:

- Bei vielstimmigen Sätzen (SATB, Orchester) stehen weniger Takte auf einer Bildschirmhöhe. Diese Seiten laufen deshalb schneller durch als einstimmige Melodien.
- Die rote **Lesemarke** links zeigt die Stelle, an der man gerade singen sollte.

Die Schätzungen lassen sich in `songs.source.json` ändern. Danach muss der Build neu laufen (siehe unten). Alternativ passt man das Tempo einfach mit − / + an.

## Dateien

| Datei | Zweck |
|---|---|
| `index.php` | Anmeldung, liefert danach `app.html` aus |
| `app.html`, `style.css`, `app.js`, `home.js`, `editor.js` | die Seite selbst (ohne Framework und ohne externe Abhängigkeiten) |
| `f.php` | liefert Noten, Liste und Uploads nur nach Anmeldung aus |
| `api/` | Backend: Uploads, Playlists, Anmeldung, Einstellungen |
| `songs.json` | wird erzeugt: Lieder, Bilder, Größen, Dauer |
| `scores/*.webp` | wird erzeugt: Notenausschnitte (gedreht, beschnitten, Scanränder entfernt) |
| `songs.source.json` | von Hand gepflegt: welche PDF-Seite, Drehung und Ausschnitt zu welchem Lied gehört |
| `tools/build.py` | erzeugt `scores/` und `songs.json` aus dem PDF |

## Eigene Noten hochladen

Im Verzeichnis unten gibt es **„＋ Eigene Noten hochladen“**:

1. Eine PDF-Datei oder ein oder mehrere Fotos wählen (auf dem iPad auch direkt mit der Kamera). Die Reihenfolge stellt man mit ◀ ▶ ein, ✕ entfernt eine Seite.
2. Titel, optional Komponist und Tempo eintragen, **Hochladen**. Wer das Admin-Passwort mit einträgt, schützt das Lied davor, dass andere es ändern oder löschen.
3. Das Lied erscheint im Verzeichnis unter „Eigene Lieder“ und läuft einfach durch.
4. Optional über ✎ → **Wiederholungen & Strophen**:
   - Mit einem Tipp auf die Seite setzt man Trennlinien zwischen den Notenzeilen. Die Zeilen werden über alle Seiten durchnummeriert.
   - Reihenfolge der Zeilen eingeben, z. B. `1 1 2 3`. Eine doppelte Nummer bedeutet eine Wiederholung.
   - Anzahl der Strophen: Der Ablauf läuft so oft durch, mit Anzeige „Strophe 2 · 2. Textzeile“.
   - Optional Refrain-Zeilen, die nach jeder Strophe kommen.

PDFs werden im Browser mit pdf.js (`vendor/pdfjs`) in Seitenbilder umgewandelt, Fotos werden verkleinert. Der Server speichert nur Bilder (`data/uploads/…`) und eine Liste (`data/uploads.json`).

## Start und Playlists

Beim Öffnen erscheint die Startseite mit drei Möglichkeiten:

- **▶ 10 Weihnachtslieder**: der eingebaute Vorschlag, startet sofort. Mit ✎ daneben wird daraus eine eigene Kopie, die man verändern kann.
- **Playlists**: alle gemeinsamen Playlists, dazu „Alle Lieder“. ▶ spielt eine Playlist ab, ✎ bearbeitet sie.
- **＋ Eigene Playlist erstellen**: links die Bibliothek mit Suche (eingebaute und hochgeladene Lieder), mit ＋ hinzufügen. Rechts stellt man die Reihenfolge mit ▲ ▼ ein.
- **＋ Noten hochladen**: für alle, die angemeldet sind.

Playlists liegen online in `data/playlists.json` und sind für alle sichtbar, die das Freunde-Passwort haben. Alle dürfen sie anlegen und ändern. Ohne PHP (lokal) werden sie nur im Browser gespeichert. Die Startseite erreicht man später über den Playlist-Namen oben im Verzeichnis.

## Online stellen (z. B. spielegge.de/klavierkaraoke)

**Voraussetzung:** Webhosting mit **Apache und PHP 7.4 oder neuer**. Das bieten fast alle Hoster, z. B. all-inkl, Strato, IONOS oder Netcup-Webhosting. Den Schutz der Dateien übernehmen die `.htaccess`-Dateien.

1. Den Repo-Inhalt in den Unterordner kopieren. `tools/`, `songs.source.json` und `README.md` dürfen mit hoch, sie werden gesperrt.
2. Eine Datei **`api/config.local.php`** anlegen:
   ```php
   <?php
   const SITE_PASSWORD  = 'passwort-fuer-freunde';   // Ansehen, Playlists, Noten hochladen
   const ADMIN_PASSWORD = 'nur-fuer-dich';           // eigene Lieder schützen, alles löschen dürfen
   ```
3. Dem Webserver erlauben, im Projektordner `data/` anzulegen. Meist geht das automatisch, sonst den Projektordner auf 755 setzen.
4. **Prüfen**, alle Adressen im privaten Fenster:
   - `…/klavierkaraoke/` zeigt die Anmeldung.
   - `…/klavierkaraoke/songs.json`, `…/scores/01-1.webp`, `…/app.html` und `…/api/config.local.php` geben **403** bzw. keinen Inhalt zurück.
   - `…/klavierkaraoke/data/uploads.json` gibt nach dem ersten Upload **403** zurück.
   - Liefert eine dieser Adressen Inhalt, wertet der Server `.htaccess` nicht aus (z. B. bei nginx). Dann diese Ordner in der Server-Konfiguration sperren: `scores/`, `data/`, `tools/`, `app.html`, `songs*.json`.
5. **Bei Updates** alles ersetzen außer `data/` und `api/config.local.php`.
6. **Backup:** Ab und zu den Ordner `data/` sichern. Darin liegen Uploads, Playlists und der Anmeldeschlüssel.

### Was geschützt ist

- **Anmeldung:** Ohne Freunde-Passwort gibt es nur die Anmeldeseite. Noten, Liste und Uploads liefert `f.php` erst nach der Anmeldung aus, direkte Aufrufe sind gesperrt.
- **Login-Cookie:** Das Cookie ist signiert und gilt 180 Tage, als HttpOnly, SameSite=Lax und über HTTPS als Secure. Wer das Passwort ändert, meldet alle ab.
- **Zwei Passwörter:** Freunde dürfen alles ansehen, Playlists bearbeiten und Noten hochladen. Sie dürfen auch alle Lieder ändern oder löschen, die **nicht** der Admin hochgeladen hat. Lieder, die mit dem Admin-Passwort hochgeladen wurden (🔒 im Verzeichnis), kann nur der Admin ändern oder löschen. Ist die Seite ohne Freunde-Passwort offen, braucht jeder Upload das Admin-Passwort.
- **Gegen Ausprobieren:** Nach 8 falschen Passwörtern innerhalb von 15 Minuten wird die IP gesperrt, für Anmeldung und Upload.
- **Gegen fremde Seiten (CSRF):** Jede Änderung braucht einen eigenen Header, den fremde Seiten nicht mitschicken können.
- **Uploads:** Erlaubt sind nur JPG, PNG und WebP. Der Server prüft das Bild und vergibt zufällige Dateinamen, Code kann in `data/` nicht ausgeführt werden. Fotos werden schon im Browser neu kodiert, dabei fallen EXIF-Daten wie der Aufnahmeort weg. Es gibt Obergrenzen für Seiten, Lieder und Playlists.
- **Sicherheits-Header:** Content-Security-Policy (keine fremden Skripte, kein Einbetten in fremde Seiten), `noindex` und eine `robots.txt` gegen Suchmaschinen, HTTPS-Umleitung.
- **Interne Dateien:** `.git`, `tools/`, die Quelldaten und die Konfiguration sind gesperrt.

**Hinweis zu den Rechten:** Die Scans stammen aus Verlagsausgaben (Bärenreiter, Carus, Oxford …). Deshalb ist die Seite nur mit Passwort für den privaten Kreis erreichbar. Das Passwort sollte nicht öffentlich geteilt werden.

Lokal testen:

```bash
php -S 0.0.0.0:8000          # mit Anmeldung, Uploads, gemeinsamen Playlists
python3 -m http.server 8000  # ohne PHP: http://localhost:8000/app.html, Playlists nur im Browser
```

## Neu bauen

```bash
pip install pymupdf pillow numpy opencv-python-headless
python3 tools/build.py /pfad/zu/weihnachtslieder.pdf
```

Das PDF selbst ist nicht im Repo (`.gitignore`).
