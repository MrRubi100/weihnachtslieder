/* Editor für eigene Noten in drei Schritten:
 *   1 Seiten:     PDF/Bilder wählen oder Fotos aufnehmen, Reihenfolge
 *   2 Markieren:  Notenzeilen trennen (Linien verschiebbar), Zeilen einstellen (wiederholen, Refrain,
 *                 Strophen), Strophentexte markieren
 *   3 Angaben:    Titel, Komponist, Tempo, als Admin hochladen
 * Alles wird als Entwurf im Browser gespeichert (IndexedDB, auch die Bilder), bis „Hochladen“ gedrückt wird.
 * „Vorschau“ spielt den Entwurf im normalen Player ab, ohne etwas hochzuladen.
 * PDFs werden im Browser mit pdf.js in Seitenbilder umgewandelt, Fotos verkleinert –
 * der Server (api/api.php) speichert nur fertige Bilder.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const API = 'api/api.php';
  const MAX_W = 1800, MAX_H = 5000, QUALITY = 0.85;
  const MAX_VERSES = 20;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('wl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('wl.' + k, JSON.stringify(v)); } catch { } },
  };
  // Entwürfe mit Bildern: localStorage ist dafür zu klein → IndexedDB
  const idb = (() => {
    let dbp = null;
    const open = () => dbp ||= new Promise((res, rej) => {
      const r = indexedDB.open('wl-editor', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('drafts');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const run = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => {
        const tx = db.transaction('drafts', mode), q = fn(tx.objectStore('drafts'));
        tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
    };
    return {
      get: (k) => run('readonly', (s) => s.get(k)).catch(() => null),
      put: (k, v) => run('readwrite', (s) => s.put(v, k)).catch(() => false),
      del: (k) => run('readwrite', (s) => s.delete(k)).catch(() => false),
    };
  })();

  // ---------- Zustand ----------
  // d = Entwurf: {key, base, pages:[{blob?|src+idx, w, h, cuts:[0..1], rows:[{rep,refrain,only}], texts:[{x0,y0,x1,y1,v}], url}],
  //               verses, seq, title, by, speed, admin, step}
  let song = null, d = null;
  let step = 1, mode = 'cut', sel = null, busy = false, pwNeeded = false;
  const ed = $('#editor'), body = $('#edBody');
  const msg = (t, err = false) => { const m = $('#edMsg'); m.textContent = t; m.classList.toggle('err', err); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const r4 = (x) => Math.round(x * 10000) / 10000;

  // ---------- Öffnen / Schließen / Speichern ----------
  async function open(raw) {
    window.WL && WL.pause();
    document.body.classList.remove('drawer');
    song = raw || null;
    const key = raw ? 'edit-' + raw.id : 'new';
    const base = raw ? raw.views.map((v) => v.src).join('|') : '';
    const saved = await idb.get(key);
    let restored = false;
    if (saved && saved.base === base) { d = saved; restored = true; } else d = fromRaw(raw, key, base);
    d.pages.forEach((p) => { p.url = p.blob ? URL.createObjectURL(p.blob) : WL.asset(p.src); normRows(p); });
    pwNeeded = WL.needAdmin() || !!(raw && raw.admin);
    if (pwNeeded) d.admin = true;
    step = d.pages.length ? clamp(d.step || 2, 1, 3) : 1;
    mode = d.pages.some((p) => p.cuts.length) ? 'set' : 'cut';
    sel = null;
    $('#edTitle').textContent = raw ? 'Lied bearbeiten' : 'Eigene Noten hochladen';
    $('#edName').value = d.title || ''; $('#edBy').value = d.by || '';
    $('#edSpeed').value = d.speed || 100; showSpeed();
    $('#edSeq').value = d.seq || '';
    $('#edPw').value = store.get('pw', '');
    $('#edAdmin').checked = !!d.admin; $('#edAdmin').disabled = pwNeeded;
    $('#edAdminHint').textContent = raw && raw.admin ? 'Dieses Lied hat der Admin hochgeladen. Ändern und Löschen nur mit Admin-Passwort.'
      : pwNeeded ? 'Hochladen geht hier nur mit Admin-Passwort.' : 'Dann können nur Admins das Lied ändern oder löschen.';
    msg(restored ? 'Dein gespeicherter Entwurf ist wieder da. „Abbrechen“ verwirft ihn.' : '');
    ed.hidden = false;
    document.body.classList.add('editing');
    render();
  }
  function emptyDraft(key, base) { return { key, base, pages: [], verses: 1, seq: '', title: '', by: '', speed: 100, admin: false, step: 1 }; }
  // vorhandenes Lied vom Server → Entwurf
  function fromRaw(raw, key, base) {
    const dr = emptyDraft(key, base);
    if (!raw) return dr;
    Object.assign(dr, { title: raw.title, by: raw.by || '', speed: raw.speed || 100, admin: !!raw.admin, step: 2 });
    dr.pages = raw.views.map((v, k) => ({
      src: v.src, idx: k, w: v.w, h: v.h,
      cuts: (v.sys && v.sys.length > 1) ? v.sys.slice(1).map((r) => r[0]) : [],
      rows: (v.rows || []).map((r) => ({ ...r })),
      texts: (v.texts || []).map(([x0, y0, x1, y1, vv]) => ({ x0, y0, x1, y1, v: vv })),
    }));
    dr.pages.forEach(normRows);
    const p = raw.plan || {};
    dr.verses = clamp(p.verses || 1, 1, MAX_VERSES);
    const rows = dr.pages.flatMap((pg) => pg.rows), n = rows.length;
    const seq = (p.seq || []).filter((x) => x >= 1 && x <= n);
    // alte Reihenfolge in „Wiederholen“ umrechnen, wenn sie nur vorwärts läuft
    if (seq.length) {
      if (seq.every((x, k) => k === 0 || x >= seq[k - 1])) {
        rows.forEach((r, k) => { const c = seq.filter((x) => x === k + 1).length; if (c === 0) r.only = []; else if (c > 1) r.rep = c; });
      } else dr.seq = seq.join(' ');
    }
    (p.refrain || []).forEach((x) => { if (rows[x - 1]) { rows[x - 1].refrain = true; delete rows[x - 1].only; } });
    return dr;
  }
  function normRows(p) {
    p.rows = p.rows || []; p.texts = p.texts || [];
    while (p.rows.length < p.cuts.length + 1) p.rows.push({});
    p.rows.length = p.cuts.length + 1;
  }
  let saveTimer = 0;
  function persist(now = false) {
    if (!d) return;
    clearTimeout(saveTimer);
    const snap = () => {
      if (!d) return Promise.resolve();
      d.step = step;
      const copy = { ...d, pages: d.pages.map(({ url, ...p }) => p) };
      return idb.put(d.key, copy);
    };
    if (now) return snap();
    saveTimer = setTimeout(snap, 300);
  }
  function close() {
    if (busy) return;
    persist(true);
    ed.hidden = true; document.body.classList.remove('editing');
    if (d) d.pages.forEach((p) => p.blob && URL.revokeObjectURL(p.url));
    d = null; song = null;
  }
  async function discard() {
    if (busy || !d) return;
    clearTimeout(saveTimer);
    await idb.del(d.key);
    ed.hidden = true; document.body.classList.remove('editing');
    d.pages.forEach((p) => p.blob && URL.revokeObjectURL(p.url));
    d = null; song = null;
  }

  // ---------- Schritte ----------
  function render() {
    ed.querySelectorAll('.ed-step').forEach((s) => { s.hidden = +s.dataset.step !== step; });
    ed.querySelectorAll('.ed-steps button').forEach((b) => {
      const n = +b.dataset.step;
      b.classList.toggle('on', n === step); b.classList.toggle('done', n < step);
      b.disabled = n > 1 && !d.pages.length;
    });
    const has = d.pages.length > 0;
    $('#edBack').hidden = step === 1;
    $('#edNext').hidden = step === 3;
    $('#edSave').hidden = step !== 3;
    $('#edSave').textContent = song ? 'Speichern' : 'Hochladen';
    $('#edPreview').hidden = !has || step === 1;
    $('#edDelete').hidden = !(song && step === 3);
    $('#edNext').disabled = !has;
    if (step === 1) renderPages();
    if (step === 2) renderMark();
    if (step === 3) $('#edPwRow').hidden = !$('#edAdmin').checked;
  }
  function goStep(n) {
    if (n > 1 && !d.pages.length) { msg('Bitte zuerst eine PDF-Datei oder Fotos hinzufügen.', true); return; }
    step = n; sel = null; cancelArmed = 0; msg('');
    render(); body.scrollTop = 0; persist();
  }
  ed.querySelectorAll('.ed-steps button').forEach((b) => b.onclick = () => goStep(+b.dataset.step));
  $('#edNext').onclick = () => goStep(step + 1);
  $('#edBack').onclick = () => goStep(step - 1);

  // ---------- Schritt 1: Seiten ----------
  function renderPages() {
    const box = $('#edPages'); box.textContent = '';
    if (!d.pages.length) { box.innerHTML = '<p class="ed-empty">Noch keine Seiten. Wähle oben eine PDF-Datei oder Fotos, oder fotografiere die Noten.</p>'; return; }
    d.pages.forEach((p, k) => {
      const card = document.createElement('div'); card.className = 'ed-page';
      card.innerHTML = `<div class="ed-thumb"><img alt=""></div><div class="ed-pctl">
        <button class="mv" data-d="-1" aria-label="nach vorne">◀</button><b>${k + 1}</b>
        <button class="mv" data-d="1" aria-label="nach hinten">▶</button>
        <button class="rm" aria-label="entfernen">✕</button></div>`;
      card.querySelector('img').src = p.url;
      card.querySelectorAll('.mv').forEach((b) => b.onclick = () => move(k, +b.dataset.d));
      card.querySelector('.rm').onclick = () => { const [x] = d.pages.splice(k, 1); if (x.blob) URL.revokeObjectURL(x.url); persist(); render(); };
      box.appendChild(card);
    });
  }
  function move(k, dir) {
    const j = k + dir; if (j < 0 || j >= d.pages.length) return;
    [d.pages[k], d.pages[j]] = [d.pages[j], d.pages[k]]; persist(); render();
  }
  // nacheinander abarbeiten: ein neues Foto während der Verarbeitung geht nicht verloren
  let queue = Promise.resolve();
  const addFiles = (files) => { if (files.length) queue = queue.then(() => addNow(files)); return queue; };
  async function addNow(files) {
    if (!d) return;
    busy = true;
    const before = d.pages.length;
    try {
      for (const f of files) {
        if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) await addPdf(f);
        else if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) await addImage(f);
      }
      if (!d.title && files[0] && !/^image\.\w+$/i.test(files[0].name)) d.title = files[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      $('#edName').value = d.title;
      const n = d.pages.length - before;
      msg(n ? `${n === 1 ? 'Eine Seite' : n + ' Seiten'} hinzugefügt, insgesamt ${d.pages.length}. Weitere hinzufügen oder auf „Weiter“ tippen.` : 'Keine passende Datei gefunden.', !n);
    } catch (err) {
      msg('Datei konnte nicht gelesen werden: ' + (err.message || err), true);
    } finally { busy = false; persist(true); render(); }
  }
  $('#edFiles').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });
  $('#edCam').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); });

  function canvasToPage(canvas) {
    return new Promise((res, rej) => canvas.toBlob((b) => b ? res({ blob: b, url: URL.createObjectURL(b), w: canvas.width, h: canvas.height, cuts: [], rows: [{}], texts: [] }) : rej(new Error('Bild konnte nicht erzeugt werden')), 'image/jpeg', QUALITY));
  }
  function fit(w, h) { const k = Math.min(1, MAX_W / w, MAX_H / h); return [Math.round(w * k), Math.round(h * k)]; }
  async function addImage(file) {
    msg('Foto wird vorbereitet …');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();   // <img> beachtet die Drehung aus dem Foto (EXIF)
      const [w, h] = fit(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
      d.pages.push(await canvasToPage(c));
    } finally { URL.revokeObjectURL(url); }
  }
  let pdfjsReady = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve();
    return pdfjsReady ||= new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/pdfjs/pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js'; res(); };
      s.onerror = () => rej(new Error('pdf.js fehlt (vendor/pdfjs)')); document.head.appendChild(s);
    });
  }
  async function addPdf(file) {
    msg('PDF wird geöffnet …');
    await loadPdfJs();
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    for (let i = 1; i <= doc.numPages; i++) {
      msg(`PDF-Seite ${i} von ${doc.numPages} wird umgewandelt …`);
      const page = await doc.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const scale = Math.min(MAX_W / vp1.width, MAX_H / vp1.height);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      d.pages.push(await canvasToPage(c));
      page.cleanup();
    }
    doc.destroy();
  }

  // ---------- Schritt 2: Markieren ----------
  const HELP = {
    cut: 'Tippe zwischen zwei Notenzeilen, um dort eine Trennlinie zu setzen. Am runden Griff ⇕ kannst du eine Linie nach oben oder unten ziehen, ✕ löscht sie.',
    set: 'Tippe auf eine Zeile, um sie einzustellen: ausblenden, wiederholen, Refrain oder in welchen Strophen sie gesungen wird.',
    text: 'Stehen die Texte der weiteren Strophen unter den Noten? Tippe auf so einen Text, um ihn zu markieren, und zieh die Ränder zurecht. Beim Abspielen wird er in seiner Strophe oben eingeblendet.',
  };
  ed.querySelectorAll('.ed-modes button').forEach((b) => b.onclick = () => { mode = b.dataset.mode; sel = null; renderMark(); });
  $('#edVMinus').onclick = () => setVerses(d.verses - 1);
  $('#edVPlus').onclick = () => setVerses(d.verses + 1);
  function setVerses(n) {
    const used = Math.max(0, ...d.pages.flatMap((p) => p.texts.map((t) => t.v)));
    if (n < used) { msg(`Strophe ${used} hat einen markierten Text. Lösche zuerst diese Markierung.`, true); return; }
    d.verses = clamp(n, 1, MAX_VERSES); msg(''); persist(); renderMark();
  }
  const lineNo = (pi, r) => d.pages.slice(0, pi).reduce((a, p) => a + p.cuts.length + 1, 0) + r + 1;
  const regionAt = (p, y) => p.cuts.filter((c) => c < y).length;
  const bounds = (p) => [0, ...p.cuts, 1];
  function rowBadges(row, nv) {
    const b = [];
    if ((row.rep || 1) > 1) b.push(row.rep + '×');
    if (row.refrain) b.push('Refrain');
    if (Array.isArray(row.only)) b.push(row.only.length ? (nv > 1 ? 'nur Str. ' + row.only.join(', ') : '') : 'ausgeblendet');
    return b.filter(Boolean);
  }

  function renderMark() {
    ed.querySelectorAll('.ed-modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('#edVN').textContent = d.verses;
    $('#edHelp').textContent = HELP[mode];
    const box = $('#edMark'); box.textContent = ''; box.dataset.mode = mode;
    d.pages.forEach((p, pi) => {
      const wrap = document.createElement('div'); wrap.className = 'ed-mpage';
      const img = new Image(p.w, p.h); img.src = p.url; img.alt = ''; img.draggable = false;
      wrap.appendChild(img);
      const b = bounds(p);
      for (let r = 0; r + 1 < b.length; r++) {
        const row = p.rows[r], reg = document.createElement('div');
        reg.className = 'ed-reg'; reg.dataset.r = r;
        reg.style.top = (b[r] * 100) + '%'; reg.style.height = ((b[r + 1] - b[r]) * 100) + '%';
        if (Array.isArray(row.only) && !row.only.length) reg.classList.add('skip');
        if (row.refrain) reg.classList.add('refrain');
        if (sel && sel.type === 'row' && sel.p === pi && sel.r === r) reg.classList.add('sel');
        const lab = document.createElement('span'); lab.className = 'ed-lnum'; lab.textContent = lineNo(pi, r);
        reg.appendChild(lab);
        const badges = rowBadges(row, d.verses);
        if (badges.length) { const bd = document.createElement('span'); bd.className = 'ed-badge'; bd.textContent = badges.join(' · '); reg.appendChild(bd); }
        wrap.appendChild(reg);
      }
      p.cuts.forEach((c, ci) => {
        const line = document.createElement('div'); line.className = 'ed-cut'; line.dataset.c = ci; line.style.top = (c * 100) + '%';
        line.innerHTML = '<button class="x" aria-label="Linie löschen">✕</button><span class="grip" aria-hidden="true">⇕</span>';
        wrap.appendChild(line);
      });
      p.texts.forEach((t, ti) => {
        const tb = document.createElement('div'); tb.className = 'ed-tbox'; tb.dataset.t = ti;
        if (sel && sel.type === 'text' && sel.p === pi && sel.t === ti) tb.classList.add('sel');
        placeBox(tb, t);
        tb.innerHTML = `<span class="tl">Strophe ${t.v}</span><i data-h="n"></i><i data-h="s"></i><i data-h="w"></i><i data-h="e"></i>`;
        wrap.appendChild(tb);
      });
      attach(wrap, p, pi);
      box.appendChild(wrap);
    });
    renderPanel();
  }
  const placeBox = (el, t) => { Object.assign(el.style, { left: t.x0 * 100 + '%', top: t.y0 * 100 + '%', width: (t.x1 - t.x0) * 100 + '%', height: (t.y1 - t.y0) * 100 + '%' }); };

  // Zeiger auf einer Seite: Linien ziehen, Kästen ziehen, Tippen = je nach Modus
  function attach(wrap, p, pi) {
    const pos = (e) => { const r = wrap.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1), h: r.height }; };
    let drag = null, tap = null;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      const x = e.target.closest('.x'), line = e.target.closest('.ed-cut'), tb = e.target.closest('.ed-tbox');
      if (x && line) { e.preventDefault(); removeCut(p, +line.dataset.c); return; }
      if (line && mode !== 'text') {
        e.preventDefault(); wrap.setPointerCapture(e.pointerId);
        drag = { kind: 'line', el: line, c: +line.dataset.c }; line.classList.add('drag'); return;
      }
      if (tb && mode !== 'cut') {
        const t = p.texts[+tb.dataset.t], h = e.target.dataset.h || 'move';
        if (mode === 'set') { tap = { x: e.clientX, y: e.clientY, text: +tb.dataset.t }; return; }
        e.preventDefault(); wrap.setPointerCapture(e.pointerId);
        drag = { kind: 'box', el: tb, t, ti: +tb.dataset.t, h, start: pos(e), orig: { ...t }, moved: false }; return;
      }
      tap = { x: e.clientX, y: e.clientY };
    });
    wrap.addEventListener('pointermove', (e) => {
      if (drag && drag.kind === 'line') {
        const y = pos(e).y, lo = (p.cuts[drag.c - 1] ?? 0) + 0.01, hi = (p.cuts[drag.c + 1] ?? 1) - 0.01;
        p.cuts[drag.c] = r4(clamp(y, lo, hi));
        drag.el.style.top = (p.cuts[drag.c] * 100) + '%';
        const b = bounds(p);
        [drag.c, drag.c + 1].forEach((r) => { const reg = wrap.querySelector(`.ed-reg[data-r="${r}"]`); if (reg) { reg.style.top = (b[r] * 100) + '%'; reg.style.height = ((b[r + 1] - b[r]) * 100) + '%'; } });
      } else if (drag && drag.kind === 'box') {
        const q = pos(e), dx = q.x - drag.start.x, dy = q.y - drag.start.y, o = drag.orig, t = drag.t, m = 0.03;
        if (Math.abs(dy * q.h) > 3 || Math.abs(dx * q.h) > 3) drag.moved = true;
        if (drag.h === 'move') {
          const w = o.x1 - o.x0, h = o.y1 - o.y0;
          t.x0 = clamp(o.x0 + dx, 0, 1 - w); t.x1 = t.x0 + w; t.y0 = clamp(o.y0 + dy, 0, 1 - h); t.y1 = t.y0 + h;
        } else if (drag.h === 'n') t.y0 = clamp(o.y0 + dy, 0, o.y1 - m);
        else if (drag.h === 's') t.y1 = clamp(o.y1 + dy, o.y0 + m, 1);
        else if (drag.h === 'w') t.x0 = clamp(o.x0 + dx, 0, o.x1 - m);
        else if (drag.h === 'e') t.x1 = clamp(o.x1 + dx, o.x0 + m, 1);
        placeBox(drag.el, t);
      } else if (mode === 'set' && e.pointerType === 'mouse') {
        const r = regionAt(p, pos(e).y);
        wrap.querySelectorAll('.ed-reg').forEach((g) => g.classList.toggle('hover', +g.dataset.r === r && !e.target.closest('.ed-tbox')));
      }
    });
    wrap.addEventListener('pointerleave', () => wrap.querySelectorAll('.ed-reg.hover').forEach((g) => g.classList.remove('hover')));
    const end = (e, cancel) => {
      if (drag) {
        const dr = drag; drag = null;
        if (dr.kind === 'line') { p.cuts.sort((a, b) => a - b); dr.el.classList.remove('drag'); }
        if (dr.kind === 'box') {
          ['x0', 'y0', 'x1', 'y1'].forEach((k) => { dr.t[k] = r4(dr.t[k]); });
          if (!dr.moved) sel = { type: 'text', p: pi, t: dr.ti };
        }
        persist(); renderMark(); return;
      }
      if (!tap || cancel) { tap = null; return; }
      const moved = Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 10, tp = tap; tap = null;
      if (moved) return;
      const q = pos(e);
      if (tp.text != null) { sel = { type: 'text', p: pi, t: tp.text }; renderMark(); return; }
      if (mode === 'cut') addCut(p, q.y, q.h);
      else if (mode === 'set') { sel = { type: 'row', p: pi, r: regionAt(p, q.y) }; renderMark(); }
      else if (mode === 'text') addText(p, pi, q.x, q.y);
    };
    wrap.addEventListener('pointerup', (e) => end(e, false));
    wrap.addEventListener('pointercancel', (e) => end(e, true));
  }
  function addCut(p, y, h) {
    if (y * h < 8 || (1 - y) * h < 8) return;
    if (p.cuts.some((c) => Math.abs(c - y) * h < 14)) return;
    const r = regionAt(p, y);
    p.cuts.splice(r, 0, r4(y));
    p.rows.splice(r + 1, 0, { ...p.rows[r] });
    persist(); renderMark();
  }
  function removeCut(p, ci) {
    p.cuts.splice(ci, 1);
    p.rows.splice(ci + 1, 1);
    sel = null; persist(); renderMark();
  }
  function addText(p, pi, x, y) {
    const used = d.pages.flatMap((pg) => pg.texts.map((t) => t.v));
    const v = Math.min(MAX_VERSES, Math.max(1, ...used) + 1);
    const t = { x0: 0.04, x1: 0.96, y0: r4(clamp(y - 0.06, 0, 0.88)), y1: 0, v };
    t.y1 = r4(Math.min(1, t.y0 + 0.12));
    p.texts.push(t);
    if (d.verses < v) d.verses = v;
    sel = { type: 'text', p: pi, t: p.texts.length - 1 };
    persist(); renderMark();
  }

  // Einstellungen für die gewählte Zeile bzw. den gewählten Strophentext
  function renderPanel() {
    const pn = $('#edPanel'); pn.textContent = '';
    if (!sel || step !== 2) { pn.hidden = true; return; }
    const p = d.pages[sel.p];
    if (!p || (sel.type === 'row' && !p.rows[sel.r]) || (sel.type === 'text' && !p.texts[sel.t])) { sel = null; pn.hidden = true; return; }
    pn.hidden = false;
    const head = document.createElement('div'); head.className = 'pn-head';
    const x = document.createElement('button'); x.className = 'pn-x'; x.textContent = '✕'; x.setAttribute('aria-label', 'Schließen');
    x.onclick = () => { sel = null; renderMark(); };
    const chip = (label, on, fn, cls = '') => { const b = document.createElement('button'); b.className = 'chip ' + cls + (on ? ' on' : ''); b.textContent = label; b.onclick = fn; return b; };
    const group = (title, ...els) => { const g = document.createElement('div'); g.className = 'pn-row'; const l = document.createElement('span'); l.className = 'pn-l'; l.textContent = title; const c = document.createElement('div'); c.className = 'pn-c'; c.append(...els); g.append(l, c); return g; };
    const upd = () => { persist(); renderMark(); };

    if (sel.type === 'row') {
      const row = p.rows[sel.r], n = lineNo(sel.p, sel.r), total = lineNo(d.pages.length - 1, d.pages[d.pages.length - 1].cuts.length);
      const prev = chip('◀', false, () => stepSel(-1), 'nav'), next = chip('▶', false, () => stepSel(1), 'nav');
      prev.disabled = n <= 1; next.disabled = n >= total;
      const t = document.createElement('b'); t.textContent = `Zeile ${n}`;
      head.append(prev, t, next, x);
      pn.appendChild(head);
      if ($('#edSeq').value.trim()) { const w = document.createElement('p'); w.className = 'pn-note'; w.textContent = 'Hinweis: Eine eigene Reihenfolge ist eingetragen, „Wiederholen“ gilt deshalb nicht.'; pn.appendChild(w); }
      // Ausblenden: Bereich wird nie angezeigt (z. B. die gedruckten Texte der weiteren Strophen)
      const hidden = Array.isArray(row.only) && !row.only.length;
      pn.appendChild(group('Bereich',
        chip('Anzeigen', !hidden, () => { if (hidden) { delete row.only; upd(); } }),
        chip('Ausblenden', hidden, () => { if (!hidden) { row.only = []; delete row.rep; delete row.refrain; upd(); } }, 'hide')));
      if (hidden) {
        const w = document.createElement('p'); w.className = 'pn-note';
        w.textContent = 'Dieser Bereich wird beim Abspielen nicht angezeigt. Markierte Strophentexte darin werden trotzdem unten eingeblendet.';
        pn.appendChild(w);
        return;
      }
      pn.appendChild(group('Wiederholen', ...[1, 2, 3, 4].map((k) => chip(k === 1 ? 'einmal' : k + '×', (row.rep || 1) === k, () => { if (k === 1) delete row.rep; else row.rep = k; upd(); }))));
      pn.appendChild(group('Refrain',
        chip('Nein', !row.refrain, () => { if (row.refrain) { delete row.refrain; upd(); } }),
        chip('Ja, Refrain', !!row.refrain, () => { if (!row.refrain) { row.refrain = true; upd(); } })));
      if (d.verses > 1) {
        const only = Array.isArray(row.only) ? row.only : null;
        const chips = [chip('alle', !only, () => { delete row.only; upd(); })];
        for (let k = 1; k <= d.verses; k++) {
          chips.push(chip(String(k), !only || only.includes(k), () => {
            let s = only ? only.slice() : Array.from({ length: d.verses }, (_, i) => i + 1);
            s = s.includes(k) ? s.filter((v) => v !== k) : [...s, k].sort((a, b) => a - b);
            if (s.length === d.verses) delete row.only; else row.only = s;
            upd();
          }));
        }
        pn.appendChild(group('In Strophe', ...chips));
      }
      const help = document.createElement('p'); help.className = 'pn-note';
      help.textContent = 'Refrain: wird nach dem Strophentext gesungen, mit dem Text direkt unter den Noten.';
      pn.appendChild(help);
    } else {
      const t = p.texts[sel.t];
      const ttl = document.createElement('b'); ttl.textContent = 'Strophentext';
      head.append(ttl, x); pn.appendChild(head);
      const chips = [];
      for (let k = 2; k <= Math.max(d.verses, 2) + 1 && k <= MAX_VERSES; k++) {
        chips.push(chip(String(k), t.v === k, () => { t.v = k; if (d.verses < k) d.verses = k; upd(); }));
      }
      pn.appendChild(group('Gehört zu Strophe', ...chips));
      const del = chip('Markierung löschen', false, () => { p.texts.splice(sel.t, 1); sel = null; upd(); }, 'danger');
      pn.appendChild(group('', del));
      const help = document.createElement('p'); help.className = 'pn-note';
      help.textContent = 'Den Kasten an den Rändern größer oder kleiner ziehen, in der Mitte verschieben.';
      pn.appendChild(help);
    }
  }
  function stepSel(dir) {
    const all = [];
    d.pages.forEach((p, pi) => p.rows.forEach((_, r) => all.push([pi, r])));
    const k = all.findIndex(([pi, r]) => pi === sel.p && r === sel.r) + dir;
    if (k < 0 || k >= all.length) return;
    sel = { type: 'row', p: all[k][0], r: all[k][1] };
    renderMark();
    const reg = $('#edMark').children[sel.p].querySelector(`.ed-reg[data-r="${sel.r}"]`);
    if (reg) reg.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ---------- Schritt 3: Angaben ----------
  const showSpeed = () => { $('#edSpeedOut').textContent = $('#edSpeed').value + '%'; };
  $('#edSpeed').addEventListener('input', () => { showSpeed(); d.speed = +$('#edSpeed').value; persist(); });
  $('#edName').addEventListener('input', () => { d.title = $('#edName').value; persist(); });
  $('#edBy').addEventListener('input', () => { d.by = $('#edBy').value; persist(); });
  $('#edSeq').addEventListener('input', () => { d.seq = $('#edSeq').value; persist(); });
  $('#edAdmin').addEventListener('change', () => {
    d.admin = $('#edAdmin').checked; $('#edPwRow').hidden = !d.admin; persist();
    if (d.admin) setTimeout(() => $('#edPw').focus(), 50);
  });

  // ---------- Entwurf → Lied ----------
  const nums = (s) => (s.match(/\d+/g) || []).map(Number).filter((x) => x > 0 && x < 1000);
  const lineCount = () => d.pages.reduce((a, p) => a + p.cuts.length + 1, 0);
  function checkSeq() {
    const seq = nums(d.seq || ''), max = lineCount(), bad = seq.find((x) => x > max);
    if (bad) { msg(`Eigene Reihenfolge: Zeile ${bad} gibt es nicht, es sind ${max} Zeilen markiert.`, true); return null; }
    return seq;
  }
  const cleanRow = (r) => { const o = {}; if ((r.rep || 1) > 1) o.rep = r.rep; if (r.refrain) o.refrain = true; if (Array.isArray(r.only)) o.only = r.only.filter((k) => k <= d.verses); return o; };
  function toSong(seq) {
    return {
      title: (d.title || '').trim() || 'Vorschau', by: d.by || '', speed: d.speed || 100,
      views: d.pages.map((p) => ({
        src: p.blob ? p.url : p.src, w: p.w, h: p.h,     // Server-Bilder: Pfad, asset() macht im Player die URL daraus
        sys: bounds(p).slice(0, -1).map((a, k) => [a, bounds(p)[k + 1]]),
        rows: p.rows.map(cleanRow),
        texts: p.texts.map((t) => [t.x0, t.y0, t.x1, t.y1, t.v]),
      })),
      plan: { verses: d.verses, seq, refrain: [] },
    };
  }

  // ---------- Vorschau ----------
  $('#edPreview').onclick = async () => {
    if (busy || !d.pages.length) return;
    const seq = checkSeq(); if (!seq) return;
    await persist(true);
    const keep = { step, top: body.scrollTop };
    ed.hidden = true; document.body.classList.remove('editing');
    WL.preview(toSong(seq), ({ speed }) => {
      if (!d) return;
      if (speed && speed !== d.speed) { d.speed = speed; $('#edSpeed').value = speed; showSpeed(); persist(); }
      ed.hidden = false; document.body.classList.add('editing');
      step = keep.step; render(); body.scrollTop = keep.top;
      msg(speed ? `Tempo aus der Vorschau übernommen: ${speed} %.` : '');
    });
  };

  // ---------- Server ----------
  async function post(action, fields) {
    const fd = new FormData();
    fd.append('password', $('#edAdmin').checked ? $('#edPw').value : '');
    Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
    let r;
    try { r = await fetch(`${API}?action=${action}`, { method: 'POST', body: fd, headers: { 'X-WL': '1' } }); }
    catch { throw new Error('Server nicht erreichbar.'); }
    if (r.status === 401) { location.reload(); throw new Error('Bitte neu anmelden.'); }
    let res = null; try { res = await r.json(); } catch { }
    if (!res) throw new Error(r.status === 404 ? 'api/api.php nicht gefunden – läuft PHP auf dem Server?' : `Serverfehler (${r.status}).`);
    if (!res.ok) throw new Error(res.error || 'Fehler');
    return res;
  }

  $('#edSave').onclick = async () => {
    if (busy) return;
    if (!WL.hasApi()) { msg('Hochladen geht nur auf dem Server. Die Vorschau funktioniert trotzdem.', true); return; }
    const title = $('#edName').value.trim();
    if (!title) { msg('Bitte einen Titel eingeben.', true); $('#edName').focus(); return; }
    if (!d.pages.length) { msg('Bitte mindestens eine Seite hinzufügen.', true); return; }
    const admin = $('#edAdmin').checked;
    if ((admin || pwNeeded) && !$('#edPw').value) { msg('Bitte das Admin-Passwort eingeben.', true); $('#edPwRow').hidden = false; $('#edPw').focus(); return; }
    const seq = checkSeq(); if (!seq) return;
    d.title = title;
    busy = true; $('#edSave').disabled = true;
    try {
      let id = song && song.id;
      const existing = song ? song.views.length : 0;
      if (!id) {
        msg('Lied wird angelegt …');
        id = (await post('create', { title, by: d.by || '', speed: d.speed || 100 })).id;
        song = { id, views: [] };                    // bei einem Fehler danach nicht doppelt anlegen
      }
      if (admin) store.set('pw', $('#edPw').value);
      // neue Seiten hochladen (werden auf dem Server hinten angehängt)
      let added = 0;
      for (let k = 0; k < d.pages.length; k++) {
        const p = d.pages[k];
        if (!p.blob || p.idx != null) continue;
        msg(`Seite ${k + 1} von ${d.pages.length} wird hochgeladen …`);
        await post('page', { id, file: new File([p.blob], `seite-${k + 1}.jpg`, { type: 'image/jpeg' }) });
        p.idx = existing + added++;
      }
      msg('Wird gespeichert …');
      const s = toSong(seq);
      await post('save', {
        id, song: JSON.stringify({
          title, by: s.by, speed: s.speed,
          order: d.pages.map((p) => p.idx),
          sys: s.views.map((v) => v.sys), rows: s.views.map((v) => v.rows), texts: s.views.map((v) => v.texts),
          plan: { verses: d.verses, seq, refrain: [] },
        }),
      });
      await idb.del(d.key);
      busy = false; $('#edSave').disabled = false;
      d.pages.forEach((p) => p.blob && URL.revokeObjectURL(p.url));
      d = null; song = null; ed.hidden = true; document.body.classList.remove('editing');
      await WL.reload(id);
    } catch (err) {
      msg(err.message || String(err), true);
    } finally { busy = false; $('#edSave').disabled = false; }
  };

  let delArmed = 0, cancelArmed = 0;
  $('#edDelete').onclick = async () => {
    if (!song || busy) return;
    if (Date.now() - delArmed > 4000) { delArmed = Date.now(); msg('Zum Löschen des Lieds auf dem Server noch einmal auf „Lied löschen“ tippen.', true); return; }
    if (pwNeeded && !$('#edPw').value) { msg('Bitte das Admin-Passwort eingeben.', true); $('#edPwRow').hidden = false; return; }
    busy = true;
    try { await post('delete', { id: song.id }); await idb.del(d.key); busy = false; close(); await WL.reload(); }
    catch (err) { msg(err.message, true); } finally { busy = false; }
  };
  // Abbrechen verwirft den Entwurf (zweimal tippen), ✕ schließt und behält ihn
  $('#edCancel').onclick = () => {
    if (busy) return;
    const empty = !song && !d.pages.length;
    if (!empty && Date.now() - cancelArmed > 4000) {
      cancelArmed = Date.now();
      msg(song ? 'Noch einmal auf „Abbrechen“ tippen: Deine Änderungen werden verworfen.' : 'Noch einmal auf „Abbrechen“ tippen: Der Entwurf wird gelöscht. Mit ✕ oben bleibt er gespeichert.', true);
      return;
    }
    discard();
  };
  $('#edClose').onclick = close;
  $('#btnUpload').onclick = () => open(null);
  window.WLEditor = { open };
})();
