#!/usr/bin/env python3
"""Erzeugt aus weihnachtslieder.pdf + songs.source.json die Notenbilder (scores/*.webp)
und songs.json für die Webseite.

    pip install pymupdf pillow numpy opencv-python-headless
    python3 tools/build.py [pfad/zur.pdf]   # Bilder + songs.json
    python3 tools/build.py --data-only       # nur songs.json (nach Änderung der Zeilen/Abläufe)
"""
import json, re, sys, pathlib
import numpy as np
import cv2
import pymupdf
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
TARGET_W = 1700          # Pixelbreite der Ausgabe (reicht für iPad-Retina)
SRC = json.loads((ROOT / "songs.source.json").read_text(encoding="utf-8"))


def trim(img: Image.Image) -> Image.Image:
    """Schwarze Scanränder und weiße Ränder abschneiden, etwas Luft lassen."""
    a = np.asarray(img) < 128
    h, w = a.shape
    top, bot, left, right = 0, h, 0, w
    # dunkle Randstreifen (Scannerkante) weg
    changed = True
    while changed and bot - top > h * 0.3 and right - left > w * 0.3:
        changed = False
        sub = a[top:bot, left:right]
        if sub[0].mean() > 0.35: top += 1; changed = True
        if sub[-1].mean() > 0.35: bot -= 1; changed = True
        if sub[:, 0].mean() > 0.35: left += 1; changed = True
        if sub[:, -1].mean() > 0.35: right -= 1; changed = True
    sub = a[top:bot, left:right]
    # Zeilen/Spalten mit echtem Inhalt (Flecken ignorieren)
    rows = np.where(sub.sum(1) > max(3, sub.shape[1] * 0.004))[0]
    cols = np.where(sub.sum(0) > max(3, sub.shape[0] * 0.004))[0]
    if len(rows) and len(cols):
        pad = int(0.025 * (right - left))
        y0 = max(0, top + rows[0] - pad); y1 = min(h, top + rows[-1] + pad)
        x0 = max(0, left + cols[0] - pad); x1 = min(w, left + cols[-1] + pad)
        img = img.crop((x0, y0, x1, y1))
    return img


def deskew(img: Image.Image) -> Image.Image:
    """Schief gescannte Seiten gerade drehen (Notenlinien waagerecht)."""
    small = img.resize((600, max(1, round(img.height * 600 / img.width))))
    a = 255 - np.asarray(small, dtype=np.float32)
    h, w = a.shape
    best, best_ang = -1, 0.0
    for ang in np.arange(-2.0, 2.01, 0.1):
        m = cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1)
        r = cv2.warpAffine(a, m, (w, h))
        score = np.var(r.sum(1))
        if score > best: best, best_ang = score, ang
    if abs(best_ang) < 0.05:
        return img
    g = np.asarray(img)
    m = cv2.getRotationMatrix2D((g.shape[1] / 2, g.shape[0] / 2), best_ang, 1)
    return Image.fromarray(cv2.warpAffine(g, m, (g.shape[1], g.shape[0]), flags=cv2.INTER_LINEAR,
                                          borderMode=cv2.BORDER_CONSTANT, borderValue=255))


def clean(img: Image.Image) -> Image.Image:
    """Große dunkle Flächen (Scannerkanten, Buchfalz-Schatten) weiß machen.
    Noten und Text sind dafür zu klein und zu luftig."""
    g = np.asarray(img)
    dark = (g < 128).astype(np.uint8)
    k = max(15, img.width // 60)
    dens = cv2.blur(dark.astype(np.float32), (k, k))
    mask = (dens > 0.5).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask, 8)
    kill = np.zeros_like(mask)
    for i in range(1, n):
        x, y, w, h, a = st[i]
        if a > 0.004 * mask.size or w > 0.4 * img.width or h > 0.4 * img.height:
            kill[lab == i] = 1
    if kill.any():
        kill = cv2.dilate(kill, np.ones((k, k), np.uint8))
        g = g.copy(); g[kill > 0] = 255
    return Image.fromarray(g)


def render_images():
    pdf_path = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else ROOT / SRC["pdf"]
    doc = pymupdf.open(pdf_path)
    out_dir = ROOT / "scores"; out_dir.mkdir(exist_ok=True)
    for f in out_dir.glob("*.webp"): f.unlink()
    for si, s in enumerate(SRC["songs"], 1):
        for vi, v in enumerate(s["views"], 1):
            page = doc[v["page"] - 1]
            rot = v.get("rot", 0)
            x0, y0, x1, y1 = v.get("crop", [0, 0, 1, 1])
            pw, ph = page.rect.width, page.rect.height
            out_w_pt = (y1 - y0) * ph if rot in (90, 270) else (x1 - x0) * pw
            zoom = TARGET_W / out_w_pt * 1.15
            clip = pymupdf.Rect(x0 * pw, y0 * ph, x1 * pw, y1 * ph)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip,
                                  colorspace=pymupdf.csGRAY)
            img = Image.frombytes("L", (pix.width, pix.height), pix.samples)
            if rot:
                img = img.rotate(-rot, expand=True)   # PIL dreht gegen den Uhrzeigersinn
            img = trim(clean(deskew(img)))
            if img.width > TARGET_W:
                img = img.resize((TARGET_W, round(img.height * TARGET_W / img.width)), Image.LANCZOS)
            name = f"{si:02d}-{vi}.webp"
            img.save(out_dir / name, "WEBP", quality=72, method=6)
            print(name, img.size, s["title"])


def parse_ref(ref):
    """'2/3@1' -> (Seite 2, Zeile 3, Textzeile 1); Zählung ab 1."""
    line = None
    if "@" in ref: ref, line = ref.split("@"); line = int(line)
    v, k = ref.split("/")
    return int(v) - 1, int(k) - 1, line


def first_staff_top(g, y0, y1):
    """Oberste Notenlinie im Bereich y0..y1 (oder None) und Linienabstand."""
    b = (g[y0:y1] < 140).astype(np.uint8)
    w = b.shape[1]
    b = cv2.morphologyEx(b, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (21, 1)))
    hl = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (w // 10, 1)))
    rows = np.where(hl.sum(1) > w * 0.35)[0]
    if len(rows) < 5: return None, None
    lines = [rows[0]]
    for r in rows[1:]:
        if r - lines[-1] > 2: lines.append(r)
    if len(lines) < 5: return None, None
    sp = float(np.median(np.diff(lines[:5])))
    return y0 + int(lines[0]), sp


def tight(g, y0, y1, x0, x1, pad=14):
    """Textblock auf die tatsächliche Schrift zuschneiden."""
    b = g[y0:y1, x0:x1] < 140
    rows = np.where(b.sum(1) > 2)[0]; cols = np.where(b.sum(0) > 2)[0]
    if not len(rows) or not len(cols): return [y0, y1, x0, x1]
    H, W = g.shape
    return [max(0, y0 + int(rows[0]) - pad), min(H, y0 + int(rows[-1]) + pad),
            max(0, x0 + int(cols[0]) - pad), min(W, x0 + int(cols[-1]) + pad)]


def slug(title):
    """Stabile ID aus dem Titel, z. B. 'b-es-ist-ein-ros-entsprungen'."""
    t = title.lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss"), ("ë", "e"), ("é", "e")):
        t = t.replace(a, b)
    t = re.sub(r"[^a-z0-9]+", "-", t).strip("-")
    return "b-" + t[:60]


def write_data():
    """songs.json: Bildgrößen + Notenzeilen (Pixel) + Ablauf (Strophen, Wiederholungen)."""
    songs = []
    for si, s in enumerate(SRC["songs"], 1):
        views = []
        for vi, v in enumerate(s["views"], 1):
            name = f"{si:02d}-{vi}.webp"
            im = Image.open(ROOT / "scores" / name).convert("L")
            w, h = im.size; g = np.asarray(im)
            sys_ = [[round(a * h), round(b * h)] for a, b in v.get("sys", [[0, 1]])]
            # Titel/Kopf über der ersten Notenzeile abschneiden (die Seite zeigt den Titel selbst)
            top, sp = first_staff_top(g, *sys_[0])
            if top is not None:
                sys_[0][0] = max(sys_[0][0], int(top - sp * 4.5))
            text = [tight(g, round(t[0] * h), round(t[1] * h), round(t[2] * w), round(t[3] * w)) for t in v.get("text", [])]
            views.append({"src": f"scores/{name}", "w": w, "h": h, "sec": v["sec"], "sys": sys_, "text": text})
        flow = s.get("flow") or [{"v": "1", "items": [f"{vi}/{k}" for vi, v in enumerate(views, 1)
                                                      for k in range(1, len(v["sys"]) + 1)]}]
        out_flow = []
        for verse in flow:
            items = []
            for j, ref in enumerate(verse["items"]):
                vi, k, line = parse_ref(ref)
                it = {"view": vi, "sys": k}
                if line: it["line"] = line
                hint = (verse.get("hints") or [""] * 99)[j] if j < len(verse.get("hints") or []) else ""
                if hint: it["hint"] = hint
                items.append(it)
            o = {"v": verse["v"], "items": items}
            if verse.get("text"):
                vi, k, _ = parse_ref(verse["text"]); o["text"] = {"view": vi, "idx": k}
            if verse.get("title"): o["title"] = verse["title"]
            out_flow.append(o)
        songs.append({"id": slug(s["title"]), "n": si, "title": s["title"], "by": s.get("by", ""),
                      "voices": s.get("voices", ""), "views": views, "flow": out_flow})
    ids = {x["title"]: x["id"] for x in songs}
    assert len(set(ids.values())) == len(songs), "doppelte Lied-IDs"
    playlists = [{"id": pl["id"], "name": pl["name"], "note": pl.get("note", ""), "builtin": True,
                  "songs": [ids[t] for t in pl["songs"]]} for pl in SRC.get("playlists", [])]
    (ROOT / "songs.json").write_text(json.dumps({"songs": songs, "playlists": playlists}, ensure_ascii=False, separators=(",", ":")),
                                     encoding="utf-8")
    print(f"{len(songs)} Lieder geschrieben.")


def main():
    if "--data-only" not in sys.argv:
        render_images()
    write_data()


if __name__ == "__main__":
    main()
