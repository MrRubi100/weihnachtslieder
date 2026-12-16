# Weihnachtslieder – Mitsing-Scroller

Eine statische Webseite für iPad und Browser. Sie zeigt die Notenblätter aus `weihnachtslieder.pdf` untereinander und scrollt sie langsam nach oben, wie bei einer Karaoke zum Mitsingen.

## Bedienung

- **Play/Pause**: große goldene Taste, Leertaste oder Tippen auf die kleine Taste unten rechts.
- **Weiter/Zurück**: ⏭ / ⏮ oder die Pfeiltasten. ⏮ springt im Lied zuerst an den Anfang.
- **Zoom**: mit zwei Fingern aufziehen (Pinch), mit den Lupen-Tasten in der Leiste oder am PC mit Strg + Mausrad. Ein Tipp auf die Prozentzahl passt die Breite wieder automatisch ein.
- **Tempo**: − / + ändern das Tempo des aktuellen Lieds in 5-%-Schritten. Ein Tipp auf die Prozentzahl setzt es zurück. Das Tempo wird pro Lied im Browser gespeichert.
- **Verzeichnis**: ☰ antippen oder vom linken Rand wischen. Ein Lied antippen startet es sofort. Zum Schließen nach links wischen.
- Während der Wiedergabe blendet sich die Leiste nach 3 s aus. Ein Tipp auf die Noten holt sie zurück.
- Mit dem Finger scrollen ist jederzeit möglich. Danach läuft die Wiedergabe an der neuen Stelle weiter.
- **Einstellungen** (unten im Verzeichnis): Grundtempo, Notenbreite, Höhe der Lesemarke, Nachtmodus und „nach jedem Lied anhalten“.
- Auf dem iPad über *Teilen → Zum Home-Bildschirm* öffnen, dann läuft die Seite im Vollbild. Der Bildschirm bleibt beim Abspielen an (Wake Lock, ab iPadOS 16.4).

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

## Hochladen

Den ganzen Ordner (außer `tools/` und `songs.source.json`, die stören aber nicht) auf den Webserver kopieren. Fertig. Es gibt kein Backend.

Lokal testen:

```bash
python3 -m http.server 8000   # dann http://localhost:8000 öffnen
```

## Neu bauen

```bash
pip install pymupdf pillow numpy opencv-python-headless
python3 tools/build.py /pfad/zu/weihnachtslieder.pdf
```

Das PDF selbst ist nicht im Repo (`.gitignore`).

## Nächster Schritt: PDF-Upload

Geplant: Man lädt ein PDF hoch, es wird im Browser mit pdf.js gerendert, und die Titel werden erkannt. Mit `songs.source.json` ist das Datenformat dafür schon da: Ausschnitte, Drehung und Dauer pro Lied.
