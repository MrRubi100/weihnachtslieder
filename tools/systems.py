#!/usr/bin/env python3
"""Findet in einem Notenbild die Notenzeilen (Systeme) und die Textblöcke darunter.

Ergebnis je Bild: {"staves": [[y_oben, y_unten], ...],
                   "systems": [[y0, y1], ...],   # Ausschnitt inkl. Liedtext unter der Zeile
                   "text": [y0, y1] | None}       # Strophentext nach der letzten Zeile
"""
import numpy as np
import cv2


def find_staff_lines(b):
    h, w = b.shape
    # dünne, unterbrochene Linien (1-Bit-Scan) erst schließen, dann lange waagerechte Striche behalten
    bb = cv2.morphologyEx(b, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (21, 1)))
    k = cv2.getStructuringElement(cv2.MORPH_RECT, (max(40, w // 18), 1))
    hl = cv2.morphologyEx(bb, cv2.MORPH_OPEN, k)
    prof = hl.sum(1)
    rows = prof > w * 0.18
    lines = []
    i = 0
    while i < h:
        if rows[i]:
            j = i
            while j < h and rows[j]: j += 1
            xs = np.where(hl[i:j].any(0))[0]
            lines.append(((i + j - 1) / 2, int(xs.min()), int(xs.max())))
            i = j
        else:
            i += 1
    return lines, hl


def group_staves(lines):
    """5 Linien mit gleichem Abstand = ein Notensystem."""
    staves, cur = [], []
    for ln in lines:
        if cur:
            gap = ln[0] - cur[-1][0]
            sp = (cur[-1][0] - cur[0][0]) / (len(cur) - 1) if len(cur) > 1 else gap
            if gap > max(sp * 1.6, 6) and len(cur) > 1 or len(cur) == 5:
                staves.append(cur); cur = []
        cur.append(ln)
    if cur: staves.append(cur)
    out = []
    for s in staves:
        if len(s) >= 4:
            sp = (s[-1][0] - s[0][0]) / (len(s) - 1)
            out.append({"top": s[0][0], "bot": s[-1][0], "sp": sp,
                        "x0": int(np.median([l[1] for l in s])), "x1": int(np.median([l[2] for l in s]))})
    return out


def connected(b, a, c):
    """Sind zwei Notensysteme links durch einen senkrechten Strich (Klammer/Taktstrich) verbunden?"""
    y0, y1 = int(a["bot"]) + 2, int(c["top"]) - 2
    if y1 <= y0: return True
    x = min(a["x0"], c["x0"])
    for xx in range(max(0, x - 40), x + 25):
        col = b[y0:y1, max(0, xx - 1):xx + 2].max(1)
        if col.mean() > 0.93: return True
    return False


def analyze(img_gray):
    g = np.asarray(img_gray)
    b = (g < 140).astype(np.uint8)
    h, w = b.shape
    lines, _ = find_staff_lines(b)
    staves = group_staves(lines)
    # Systeme bilden
    systems = []
    for st in staves:
        if systems and connected(b, systems[-1][-1], st):
            systems[-1].append(st)
        else:
            systems.append([st])
    ink = b.sum(1).astype(float)
    res_sys = []
    for i, sy in enumerate(systems):
        sp = np.median([s["sp"] for s in sy])
        top = sy[0]["top"]; bot = sy[-1]["bot"]
        res_sys.append({"top": top, "bot": bot, "sp": sp, "n": len(sy)})
    # Grenzen: in der Lücke zwischen zwei Systemen die längste leere Strecke
    def cut(a_bot, b_top, sp):
        lo, hi = int(a_bot + sp * 1.5), int(b_top - sp * 1.2)
        if hi <= lo: return int((a_bot + b_top) / 2)
        seg = ink[lo:hi] <= max(2, w * 0.002)
        best, bs, i = (0, None), None, 0
        for i, v in enumerate(seg):
            if v and bs is None: bs = i
            if (not v or i == len(seg) - 1) and bs is not None:
                e = i if not v else i + 1
                if e - bs >= best[0] * 0.999: best = (e - bs, (bs + e) // 2)
                bs = None
        return lo + best[1] if best[1] is not None else int(lo + (hi - lo) * 0.7)
    out = []
    first_top = int(max(0, res_sys[0]["top"] - res_sys[0]["sp"] * 5)) if res_sys else 0
    for i, s in enumerate(res_sys):
        y0 = first_top if i == 0 else out[-1][1]
        if i + 1 < len(res_sys):
            y1 = cut(s["bot"], res_sys[i + 1]["top"], s["sp"])
        else:
            # Ende der letzten Zeile: nach dem Liedtext die erste größere Lücke
            sp = s["sp"]; y = int(s["bot"] + sp * 1.5); gap = 0; last_ink = y
            limit = min(h, int(s["bot"] + sp * 4 + sp * 3.2 * 8))
            while y < limit:
                if ink[y] > max(2, w * 0.002): last_ink = y; gap = 0
                else: gap += 1
                if gap > sp * 2.2: break
                y += 1
            y1 = min(h, int(last_ink + sp * 0.8))
        out.append([int(y0), int(y1)])
    # Textblock nach der letzten Zeile
    text = None
    if out:
        rest = np.where(ink[out[-1][1]:] > max(3, w * 0.003))[0]
        if len(rest) > 10:
            text = [int(out[-1][1] + rest[0] - 10), int(out[-1][1] + rest[-1] + 12)]
    return {"staves": [[round(s["top"]), round(s["bot"])] for s in staves],
            "systems": out, "nstaves": [s["n"] for s in res_sys], "text": text}
