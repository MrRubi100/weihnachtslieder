#!/usr/bin/env python3
"""Erzeugt aus weihnachtslieder.pdf + songs.source.json die Notenbilder (scores/*.webp)
und songs.json für die Webseite.

    pip install pymupdf pillow numpy opencv-python-headless
    python3 tools/build.py [pfad/zur.pdf]
"""
import json, sys, pathlib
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


def main():
    pdf_path = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / SRC["pdf"]
    doc = pymupdf.open(pdf_path)
    out_dir = ROOT / "scores"; out_dir.mkdir(exist_ok=True)
    for f in out_dir.glob("*.webp"): f.unlink()
    songs = []
    for si, s in enumerate(SRC["songs"], 1):
        views = []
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
            img = trim(clean(img))
            if img.width > TARGET_W:
                img = img.resize((TARGET_W, round(img.height * TARGET_W / img.width)), Image.LANCZOS)
            name = f"{si:02d}-{vi}.webp"
            img.save(out_dir / name, "WEBP", quality=72, method=6)
            views.append({"src": f"scores/{name}", "w": img.width, "h": img.height, "sec": v["sec"]})
            print(name, img.size, s["title"])
        songs.append({"n": si, "title": s["title"], "by": s.get("by", ""),
                      "voices": s.get("voices", ""), "views": views})
    (ROOT / "songs.json").write_text(json.dumps({"songs": songs}, ensure_ascii=False, indent=1),
                                     encoding="utf-8")
    print(f"{len(songs)} Lieder geschrieben.")


if __name__ == "__main__":
    main()
