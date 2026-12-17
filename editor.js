/* Editor für eigene Noten: PDF/Fotos hochladen, sortieren, Zeilen markieren, Ablauf festlegen.
 * PDFs werden im Browser mit pdf.js in Seitenbilder umgewandelt, Fotos verkleinert –
 * der Server (api/api.php) speichert nur noch fertige Bilder.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const API = 'api/api.php';
  const MAX_W = 1800, MAX_H = 5000, QUALITY = 0.85;

  const store = {
    get(k, d) { try { const v = localStorage.getItem('wl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('wl.' + k, JSON.stringify(v)); } catch { } },
  };

  // Zustand des Editors
  let song = null;            // null = neues Lied, sonst Upload-Datensatz vom Server
  let pages = [];             // [{url, w, h, blob?, idx?, cuts:[0..1]}]; idx = Index auf dem Server
  let busy = false, pwNeeded = false;

  const ed = $('#editor');
  function open(raw) {
    window.WL && WL.pause();
    document.body.classList.remove('drawer');
    song = raw || null;
    pages = raw ? raw.views.map((v, k) => ({
      url: WL.asset(v.src), w: v.w, h: v.h, idx: k,
      cuts: (v.sys && v.sys.length > 1) ? v.sys.slice(1).map((r) => r[0]) : [],
    })) : [];
    $('#edTitle').textContent = raw ? 'Lied bearbeiten' : 'Eigene Noten hochladen';
    $('#edName').value = raw ? raw.title : '';
    $('#edBy').value = raw ? raw.by || '' : '';
    $('#edSpeed').value = raw ? raw.speed || 100 : 100; showSpeed();
    $('#edPw').value = store.get('pw', '');
    // Admin-Passwort: Pflicht bei Admin-Liedern (oder wenn die Seite offen ist), sonst optional
    pwNeeded = WL.needAdmin() || !!(raw && raw.admin);
    const showPw = pwNeeded || !raw;
    $('#edPwRow').hidden = !showPw;
    $('#edPwLabel').textContent = pwNeeded ? 'Admin-Passwort' : 'Admin-Passwort (optional)';
    $('#edPwHint').textContent = raw && raw.admin ? 'Dieses Lied hat der Admin hochgeladen – Ändern und Löschen nur mit Admin-Passwort.'
      : pwNeeded ? '' : 'Nur für den Admin: Mit Admin-Passwort hochgeladene Lieder können andere nicht ändern oder löschen.';
    const p = raw && raw.plan || {};
    $('#edSeq').value = (p.seq || []).join(' ');
    $('#edVerses').value = p.verses || 1;
    $('#edRefrain').value = (p.refrain || []).join(' ');
    $('#edPlanBox').open = !!(raw && (raw.plan || raw.views.some((v) => v.sys && v.sys.length > 1)));
    $('#edDelete').hidden = !raw;
    $('#edSave').textContent = raw ? 'Speichern' : 'Hochladen';
    msg('');
    renderPages();
    ed.hidden = false;
    document.body.classList.add('editing');
    setTimeout(() => (raw ? null : $('#edName').focus()), 50);
  }
  function close() {
    if (busy) return;
    ed.hidden = true; document.body.classList.remove('editing');
    pages.forEach((p) => p.blob && URL.revokeObjectURL(p.url));
    pages = [];
  }
  const msg = (t, err = false) => { const m = $('#edMsg'); m.textContent = t; m.classList.toggle('err', err); };
  const showSpeed = () => { $('#edSpeedOut').textContent = $('#edSpeed').value + '%'; };
  $('#edSpeed').addEventListener('input', showSpeed);

  // ---------- Seitenliste (Reihenfolge) ----------
  function renderPages() {
    const box = $('#edPages'); box.textContent = '';
    if (!pages.length) { box.innerHTML = '<p class="ed-empty">Noch keine Seiten. Wähle eine PDF-Datei oder ein oder mehrere Fotos.</p>'; }
    pages.forEach((p, k) => {
      const card = document.createElement('div'); card.className = 'ed-page';
      card.innerHTML = `<div class="ed-thumb"><img alt=""></div><div class="ed-pctl">
        <button class="mv" data-d="-1" aria-label="nach vorne">◀</button><b>${k + 1}</b>
        <button class="mv" data-d="1" aria-label="nach hinten">▶</button>
        <button class="rm" aria-label="entfernen">✕</button></div>`;
      card.querySelector('img').src = p.url;
      card.querySelectorAll('.mv').forEach((b) => b.onclick = () => move(k, +b.dataset.d));
      card.querySelector('.rm').onclick = () => { if (confirmRemove(k)) { pages.splice(k, 1); renderPages(); } };
      box.appendChild(card);
    });
    renderCuts();
  }
  const confirmRemove = () => true;   // bewusst ohne Dialog (Dialoge blockieren auf dem iPad den Ablauf)
  function move(k, d) {
    const j = k + d; if (j < 0 || j >= pages.length) return;
    [pages[k], pages[j]] = [pages[j], pages[k]]; renderPages();
  }

  // ---------- Zeilen markieren ----------
  function renderCuts() {
    const box = $('#edCuts'); box.textContent = '';
    let n = 1;
    pages.forEach((p) => {
      const wrap = document.createElement('div'); wrap.className = 'ed-cutpage';
      const img = new Image(p.w, p.h); img.src = p.url; img.alt = ''; img.draggable = false;   // feste Größe: kein Springen beim Neuzeichnen
      wrap.appendChild(img);
      const bounds = [0, ...p.cuts.slice().sort((a, b) => a - b), 1];
      for (let k = 0; k + 1 < bounds.length; k++) {
        const lab = document.createElement('span'); lab.className = 'ed-lnum';
        lab.style.top = ((bounds[k] + bounds[k + 1]) / 2 * 100) + '%'; lab.textContent = n++;
        wrap.appendChild(lab);
      }
      p.cuts.forEach((c) => {
        const line = document.createElement('div'); line.className = 'ed-cut'; line.style.top = (c * 100) + '%';
        wrap.appendChild(line);
      });
      wrap.addEventListener('click', (e) => {
        const r = wrap.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
        const near = p.cuts.findIndex((c) => Math.abs(c - y) * r.height < 14);
        if (near >= 0) p.cuts.splice(near, 1); else p.cuts.push(Math.round(y * 10000) / 10000);
        p.cuts.sort((a, b) => a - b);
        renderCuts();
      });
      box.appendChild(wrap);
    });
    $('#edSeq').placeholder = `leer = alle ${n - 1} Zeilen der Reihe nach, z. B. 1 1 2 3`;
  }

  // ---------- Dateien einlesen ----------
  $('#edFiles').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    busy = true;
    try {
      for (const f of files) {
        if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) await addPdf(f);
        else if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) await addImage(f);
      }
      msg(`${pages.length} Seite(n) bereit.`);
      if (!$('#edName').value && files[0]) $('#edName').value = files[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    } catch (err) {
      msg('Datei konnte nicht gelesen werden: ' + (err.message || err), true);
    } finally { busy = false; renderPages(); }
  });

  function canvasToPage(canvas) {
    return new Promise((res, rej) => canvas.toBlob((b) => b ? res({ blob: b, url: URL.createObjectURL(b), w: canvas.width, h: canvas.height, cuts: [] }) : rej(new Error('Bild konnte nicht erzeugt werden')), 'image/jpeg', QUALITY));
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
      pages.push(await canvasToPage(c));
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
      pages.push(await canvasToPage(c));
      page.cleanup();
    }
    doc.destroy();
  }

  // ---------- Server ----------
  async function post(action, fields) {
    const fd = new FormData();
    fd.append('password', $('#edPw').value);
    Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
    let r;
    try { r = await fetch(`${API}?action=${action}`, { method: 'POST', body: fd, headers: { 'X-WL': '1' } }); }
    catch { throw new Error('Server nicht erreichbar.'); }
    if (r.status === 401) { location.reload(); throw new Error('Bitte neu anmelden.'); }
    let d = null; try { d = await r.json(); } catch { }
    if (!d) throw new Error(r.status === 404 ? 'api/api.php nicht gefunden – läuft PHP auf dem Server?' : `Serverfehler (${r.status}).`);
    if (!d.ok) throw new Error(d.error || 'Fehler');
    return d;
  }
  const nums = (s) => (s.match(/\d+/g) || []).map(Number).filter((x) => x > 0 && x < 1000);
  function lineCount() { return pages.reduce((a, p) => a + p.cuts.length + 1, 0); }

  $('#edSave').onclick = async () => {
    if (busy) return;
    const title = $('#edName').value.trim();
    if (!title) { msg('Bitte einen Titel eingeben.', true); $('#edName').focus(); return; }
    if (!pages.length) { msg('Bitte mindestens eine Seite hinzufügen.', true); return; }
    if (pwNeeded && !$('#edPw').value) { msg('Bitte das Admin-Passwort eingeben.', true); $('#edPw').focus(); return; }
    const seq = nums($('#edSeq').value), refrain = nums($('#edRefrain').value), max = lineCount();
    const bad = [...seq, ...refrain].find((x) => x > max);
    if (bad) { msg(`Zeile ${bad} gibt es nicht – es sind ${max} Zeilen markiert.`, true); return; }
    busy = true; $('#edSave').disabled = true;
    try {
      let id = song && song.id;
      const existing = song ? song.views.length : 0;
      if (!id) {
        msg('Lied wird angelegt …');
        id = (await post('create', { title, by: $('#edBy').value, speed: $('#edSpeed').value })).id;
      }
      if ($('#edPw').value) store.set('pw', $('#edPw').value);
      // neue Seiten hochladen (werden auf dem Server hinten angehängt)
      let added = 0;
      for (let k = 0; k < pages.length; k++) {
        const p = pages[k];
        if (!p.blob) continue;
        msg(`Seite ${k + 1} von ${pages.length} wird hochgeladen …`);
        await post('page', { id, file: new File([p.blob], `seite-${k + 1}.jpg`, { type: 'image/jpeg' }) });
        p.idx = existing + added++;
      }
      // Reihenfolge, Zeilen und Ablauf speichern
      msg('Wird gespeichert …');
      const verses = Math.max(1, Math.min(20, parseInt($('#edVerses').value, 10) || 1));
      const hasPlan = seq.length || refrain.length || verses > 1;
      await post('save', {
        id, song: JSON.stringify({
          title, by: $('#edBy').value, speed: +$('#edSpeed').value,
          order: pages.map((p) => p.idx),
          sys: pages.map((p) => { const b = [0, ...p.cuts, 1]; return b.slice(0, -1).map((a, k) => [a, b[k + 1]]); }),
          plan: hasPlan ? { seq, verses, refrain } : null,
        }),
      });
      busy = false; $('#edSave').disabled = false;
      close();
      await WL.reload(id);
    } catch (err) {
      msg(err.message || String(err), true);
    } finally { busy = false; $('#edSave').disabled = false; }
  };

  let delArmed = 0;
  $('#edDelete').onclick = async () => {
    if (!song || busy) return;
    if (Date.now() - delArmed > 4000) { delArmed = Date.now(); msg('Zum Löschen noch einmal auf „Löschen“ tippen.', true); return; }
    if (pwNeeded && !$('#edPw').value) { msg('Bitte das Admin-Passwort eingeben.', true); return; }
    busy = true;
    try { await post('delete', { id: song.id }); busy = false; close(); await WL.reload(); }
    catch (err) { msg(err.message, true); } finally { busy = false; }
  };

  $('#edClose').onclick = close; $('#edCancel').onclick = close;
  $('#btnUpload').onclick = () => open(null);
  window.WLEditor = { open };
})();
