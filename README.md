# Weihnachtslieder – Mitsing-Scroller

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
| `index.html`, `style.css`, `app.js` | die Seite selbst (ohne Framework und ohne externe Abhängigkeiten) |
| `songs.json` | wird erzeugt: Lieder, Bilder, Größen, Dauer |
| `scores/*.webp` | wird erzeugt: Notenausschnitte (gedreht, beschnitten, Scanränder entfernt) |
| `songs.source.json` | von Hand gepflegt: welche PDF-Seite, Drehung und Ausschnitt zu welchem Lied gehört |
| `tools/build.py` | erzeugt `scores/` und `songs.json` aus dem PDF |

## Eigene Noten hochladen

Im Verzeichnis unten gibt es **„＋ Eigene Noten hochladen“**:

1. Eine PDF-Datei oder ein oder mehrere Fotos wählen (auf dem iPad auch direkt mit der Kamera). Die Reihenfolge stellt man mit ◀ ▶ ein, ✕ entfernt eine Seite.
2. Titel, optional Komponist und Tempo eintragen, Passwort eingeben, **Hochladen**.
3. Das Lied erscheint im Verzeichnis unter „Eigene Lieder“ und läuft einfach durch.
4. Optional über ✎ → **Wiederholungen & Strophen**:
   - Mit einem Tipp auf die Seite setzt man Trennlinien zwischen den Notenzeilen. Die Zeilen werden über alle Seiten durchnummeriert.
   - Reihenfolge der Zeilen eingeben, z. B. `1 1 2 3`. Eine doppelte Nummer bedeutet eine Wiederholung.
   - Anzahl der Strophen: Der Ablauf läuft so oft durch, mit Anzeige „Strophe 2 · 2. Textzeile“.
   - Optional Refrain-Zeilen, die nach jeder Strophe kommen.

PDFs werden im Browser mit pdf.js (`vendor/pdfjs`) in Seitenbilder umgewandelt, Fotos werden verkleinert. Der Server speichert nur Bilder (`data/uploads/…`) und eine Liste (`data/uploads.json`).

## Auf den Server (z. B. spielegge.de/klavierkaraoke)

1. Den Repo-Inhalt in den Unterordner kopieren. Alle Pfade sind relativ, jeder Ordnername funktioniert.
2. Für Uploads braucht der Server **PHP 7.4 oder neuer**. Passwort festlegen in einer neuen Datei `api/config.local.php`:
   ```php
   <?php
   const UPLOAD_PASSWORD = 'dein-geheimes-passwort';
   ```
   Diese Datei ist nicht im Git-Repo. Ohne sie ist Hochladen gesperrt, Ansehen geht trotzdem.
3. Der Webserver muss im Projektordner den Unterordner `data/` anlegen und beschreiben dürfen. Beim ersten Upload legt `api/api.php` ihn an, zusammen mit einer `.htaccess`, die dort jede Code-Ausführung verbietet.
4. Bei großen Fotos eventuell `upload_max_filesize` erhöhen. Die Bilder werden vorher auf etwa 1 MB verkleinert, normalerweise reicht der Standard.
5. Bei einem Update nur die Programmdateien ersetzen, `data/` und `api/config.local.php` nicht überschreiben.

Lokal testen mit Uploads:

```bash
php -S localhost:8000   # dann http://localhost:8000 öffnen
```

Ohne PHP (`python3 -m http.server`) läuft alles außer dem Hochladen.

## Neu bauen

```bash
pip install pymupdf pillow numpy opencv-python-headless
python3 tools/build.py /pfad/zu/weihnachtslieder.pdf
```

Das PDF selbst ist nicht im Repo (`.gitignore`).

## Nächster Schritt: PDF-Upload

Geplant: Man lädt ein PDF hoch, es wird im Browser mit pdf.js gerendert, und die Titel werden erkannt. Mit `songs.source.json` ist das Datenformat dafür schon da: Ausschnitte, Drehung und Dauer pro Lied.
