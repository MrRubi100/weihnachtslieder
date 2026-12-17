/* Weihnachtslieder – Mitsing-Scroller
 * Jede Notenseite hat eine geschätzte Singdauer (songs.json → views[].sec).
 * Daraus entsteht eine Zeitleiste: Pixel pro Sekunde passen sich an die Seite an,
 * dichte Chorsätze (viele Stimmen pro Takt) laufen also schneller durch als
 * einstimmige Melodien. Die "Lesemarke" zeigt, wo man gerade sein sollte.
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const scroller = $('#scroller'), sheet = $('#sheet'), body = document.body;
  const HEAD_SEC = 2.5;        // Überschrift zwischen zwei Liedern zügig durchlaufen
  const VERSE_SEC = 1.2;       // kurze Zwischenzeile vor jeder Strophe
  const REF = 0.0234;          // 100 % = 0,0234 Notenbreiten pro Sekunde (überall gleich schnell)
  const SLOW_SEC = 1.6;        // vor einem neuen Lied abbremsen …
  const HOLD_MS = 2000;        // … kurz anhalten und dann weiter
  const RAMP_MS = 1500;        // weicher Anlauf nach Play
  const SP_MIN = 25, SP_MAX = 400; // Tempo-Regler, logarithmisch, 100 % in der Mitte

  // ---------- gespeicherte Einstellungen ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('wl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('wl.' + k, JSON.stringify(v)); } catch { /* privat-Modus */ } },
  };
  const opt = {
    zoom: store.get('zoom', 0) /* 0 = automatisch einpassen */, anchor: store.get('anchor', 30),
    marker: store.get('marker', true), stop: store.get('stop', false), night: store.get('night', false),
    orig: store.get('orig', false),
  };
  let verseSel = store.get('verses', {});       // gewählte Strophen je Lied, Schlüssel = Titel
  let songSpeed = store.get('speedAbs', {});    // vom Nutzer gewähltes Tempo je Lied in %, Schlüssel = Titel
  let rec = [];                                  // empfohlenes Tempo je Lied in % (aus den Schätzungen)

  // ---------- Zustand ----------
  let songs = [], segs = [], songStart = [], total = 0, textBlocks = [];
  let t = 0, playing = false, cur = 0, rampStart = 0, holdUntil = 0;
  let userScroll = false, userTimer = 0, lastSet = -1, lastTs = 0, wakeLock = null, lastRate = 0;

  // ---------- Laden ----------
  // Online (index.php mit Anmeldung) kommen Noten und Liste über f.php, lokal direkt.
  const ROOT = document.documentElement;
  const PROTECTED = ROOT.dataset.protected === '1', HAS_API = ROOT.dataset.api === '1';
  const WATCH = ROOT.dataset.watch || '';       // Zuschauer (QR-Code „Gemeinsam spielen“): nur ansehen
  if (WATCH) body.classList.add('watching');
  const asset = (p) => PROTECTED && !/^(blob:|data:)/.test(p) ? 'f.php?p=' + encodeURIComponent(p) : p;
  window.WLasset = asset;
  async function api(action, fields) {
    const opts = { cache: 'no-store' };
    if (fields) {
      const fd = new FormData(); Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
      Object.assign(opts, { method: 'POST', headers: { 'X-WL': '1' }, body: fd });
    }
    const r = await fetch('api/api.php?action=' + action, opts);
    if (r.status === 401) { location.reload(); throw new Error('Bitte anmelden.'); }
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Fehler');
    return d;
  }
  window.WLapi = api;

  let builtin = [], library = [], builtinPl = [], serverPl = null, canUpload = false, needAdmin = false;
  let activePl = store.get('pl', 'vorschlag');
  fetch(asset('songs.json')).then((r) => { if (r.status === 403) { location.reload(); } return r.json(); }).then(async (d) => {
    builtin = d.songs; builtinPl = d.playlists || [];
    library = builtin.concat(await fetchUploads());
    await fetchPlaylists();
    songs = resolvePl(activePl);
    build();
  }).catch(() => { sheet.innerHTML = '<p style="padding:20vh 8%;font:20px Georgia">Die Lieder konnten nicht geladen werden. Die Seite muss über einen Webserver laufen.</p>'; });

  function build() {
    $('#tail').textContent = 'Frohe Weihnachten ✶';
    const h = parseInt(location.hash.slice(1), 10);
    renderSheet(); applyOpts(); layout(); buildList();
    $('#plName').textContent = currentPl().name;
    $('#logout').hidden = !PROTECTED;
    $('#btnShare').hidden = !HAS_API;
    jump(h >= 1 && h <= songs.length ? h - 1 : 0, false);
    requestAnimationFrame(tick);
    if (WATCH) { window.WLSync && WLSync.watch(WATCH); return; }
    window.WLHome && WLHome.start(!(h >= 1));
    window.WLSync && WLSync.resume();
  }

  // ---------- Playlists ----------
  // "alle" = ganze Bibliothek; eingebaute (songs.json); gemeinsame auf dem Server (oder lokal ohne PHP)
  const localPl = () => store.get('playlists', []);
  async function fetchPlaylists() {
    if (!HAS_API) { serverPl = null; return; }
    try { serverPl = (await api('playlists')).playlists || []; } catch { serverPl = null; }
  }
  function allPlaylists() {
    const own = serverPl || localPl();
    return [...builtinPl, ...own, { id: 'alle', name: 'Alle Lieder', builtin: true, songs: library.map((x) => x.id) }];
  }
  function resolvePl(id) {
    const pl = allPlaylists().find((p) => p.id === id) || allPlaylists()[0];
    activePl = pl.id;
    const byId = new Map(library.map((x) => [x.id, x]));
    const list = pl.songs.map((sid) => byId.get(sid)).filter(Boolean);
    return (list.length ? list : library).map((x, k) => ({ ...x, n: k + 1 }));
  }
  async function savePlaylist(pl) {
    if (serverPl) {
      const d = await api('plsave', { playlist: JSON.stringify({ id: pl.id || '', name: pl.name, songs: pl.songs }) });
      await fetchPlaylists(); return d.id;
    }
    const list = localPl(), id = pl.id || 'l' + Date.now().toString(36);
    const i = list.findIndex((p) => p.id === id), rec = { id, name: pl.name, songs: pl.songs };
    if (i >= 0) list[i] = rec; else list.push(rec);
    store.set('playlists', list); return id;
  }
  async function deletePlaylist(id) {
    if (serverPl) { await api('pldelete', { id }); await fetchPlaylists(); return; }
    store.set('playlists', localPl().filter((p) => p.id !== id));
  }
  function setPlaylist(id, play = true) {
    endPreview(true);
    if (playing) setPlaying(false);
    songs = resolvePl(id); store.set('pl', activePl);
    renderSheet(); layout(); buildList();
    jump(0, false);
    $('#plName').textContent = currentPl().name;
    if (play) setTimeout(() => setPlaying(true), 250);
  }
  const currentPl = () => allPlaylists().find((p) => p.id === activePl) || allPlaylists()[0];
  // ein Lied abspielen: in der aktuellen Playlist, sonst in „Alle Lieder“
  function playSong(id) {
    if (!songs.some((s) => s.id === id)) setPlaylist('alle', false);
    const i = songs.findIndex((s) => s.id === id);
    if (i >= 0) jump(i, false);
    setTimeout(() => setPlaying(true), 250);
  }

  // ---------- Eigene (hochgeladene) Lieder ----------
  async function fetchUploads() {
    if (!HAS_API) return [];
    try {
      const d = await api('list');
      canUpload = !!d.upload; needAdmin = !!d.needAdmin;
      return (d.songs || []).filter((u) => u.views && u.views.length).map((u, k) => fromUpload(u, builtin.length + k + 1));
    } catch { return []; }
  }
  // Upload-Format → internes Format (Zeilen in Pixeln, Ablauf aus "plan" und den Zeilen-Einstellungen)
  //  views[k].sys   = [[y0,y1], …] Anteile 0..1 (Notenzeilen der Seite)
  //  views[k].rows  = [{rep, refrain, only}, …] je Notenzeile: wie oft, Refrain?, nur in bestimmten Strophen
  //  views[k].texts = [[x0,y0,x1,y1,strophe], …] markierte Strophentexte (werden oben eingeblendet)
  //  plan = {verses, seq?, refrain?}  (seq/refrain: alte Schreibweise mit Zeilennummern, geht weiter)
  function fromUpload(u, n) {
    const views = u.views.map((v) => ({
      src: v.src, w: v.w, h: v.h, sec: 60,
      sys: (v.sys && v.sys.length ? v.sys : [[0, 1]]).map(([a, b]) => [Math.round(a * v.h), Math.round(b * v.h)]),
      text: (v.texts || []).map(([x0, y0, x1, y1]) => [Math.round(y0 * v.h), Math.round(y1 * v.h), Math.round(x0 * v.w), Math.round(x1 * v.w)]),
    }));
    const lines = [], textOf = {};
    views.forEach((v, vi) => v.sys.forEach((_, k) => lines.push({ view: vi, sys: k, set: (u.views[vi].rows || [])[k] || {} })));
    u.views.forEach((v, vi) => (v.texts || []).forEach((t, idx) => { if (!textOf[t[4]]) textOf[t[4]] = { view: vi, idx }; }));
    const p = u.plan || {};
    const pick = (nums) => nums.map((x) => lines[x - 1]).filter(Boolean);
    const base = p.seq && p.seq.length ? pick(p.seq)
      : lines.flatMap((l) => Array(Math.max(1, Math.min(8, l.set.rep || 1))).fill(l));
    const refrain = pick(p.refrain || []);
    const nv = Math.max(1, p.verses || 1, ...Object.keys(textOf).map(Number));
    const flow = [];
    for (let k = 1; k <= nv; k++) {
      const items = [];
      base.forEach((l) => {
        if (Array.isArray(l.set.only) && !l.set.only.includes(k)) return;
        if (l.set.refrain) items.push({ view: l.view, sys: l.sys, hint: 'Refrain' });
        else items.push({ view: l.view, sys: l.sys, ...(nv > 1 && !textOf[k] ? { line: k } : {}) });
      });
      refrain.forEach((l) => items.push({ view: l.view, sys: l.sys, hint: 'Refrain' }));
      if (items.length) flow.push({ v: String(k), items, ...(textOf[k] ? { text: textOf[k] } : {}) });
    }
    if (!flow.length) flow.push({ v: '1', items: lines.map((l) => ({ view: l.view, sys: l.sys })) });
    return { n, id: 'u-' + u.id, uploadId: u.id, upload: true, title: u.title, by: u.by || '', voices: 'eigene Noten', speed: u.speed || 100, views, flow, raw: u };
  }
  // ---------- Vorschau aus dem Editor (Entwurf, noch nicht hochgeladen) ----------
  let preview = null;
  function startPreview(u, onExit) {
    if (playing) setPlaying(false);
    if (!preview) preview = { back: cur };
    preview.onExit = onExit;
    delete songSpeed['u-preview']; store.set('speedAbs', songSpeed);
    const s = fromUpload({ ...u, id: 'preview' }, 1);
    s.upload = false;                                 // kein Bearbeiten-Knopf im Verzeichnis
    songs = [s];
    body.classList.add('previewing');
    renderSheet(); layout(); buildList();
    $('#plName').textContent = 'Vorschau';
    jump(0, false);
    setTimeout(() => setPlaying(true), 400);
  }
  // quiet = ohne zurück in den Editor (z. B. wenn eine Playlist gewählt wurde)
  function endPreview(quiet) {
    if (!preview) return;
    const p = preview, speed = pctOf(0);
    preview = null;
    if (playing) setPlaying(false);
    delete songSpeed['u-preview']; store.set('speedAbs', songSpeed);
    body.classList.remove('previewing');
    if (quiet) return;
    songs = resolvePl(activePl);
    renderSheet(); layout(); buildList();
    $('#plName').textContent = currentPl().name;
    jump(Math.min(p.back, songs.length - 1), false);
    p.onExit && p.onExit({ speed });
  }
  $('#btnPreviewEnd').onclick = () => endPreview(false);
  // Schnittstelle für Editor und Startseite
  window.WL = {
    async reload(focusUploadId) {
      library = builtin.concat(await fetchUploads());
      await fetchPlaylists();
      // neues Lied: in "Alle Lieder" zeigen, wenn es in der aktuellen Playlist fehlt
      if (focusUploadId && !currentPl().songs.includes('u-' + focusUploadId)) activePl = 'alle';
      songs = resolvePl(activePl); store.set('pl', activePl);
      renderSheet(); layout(); buildList();
      $('#plName').textContent = currentPl().name;
      const i = focusUploadId ? songs.findIndex((x) => x.uploadId === focusUploadId) : -1;
      jump(i >= 0 ? i : Math.min(cur, songs.length - 1), false);
    },
    pause() { if (playing) setPlaying(false); },
    library: () => library, playlists: allPlaylists, current: currentPl,
    setPlaylist, savePlaylist, deletePlaylist, playSong,
    shared: () => !!serverPl, hasApi: () => HAS_API, canUpload: () => canUpload, needAdmin: () => needAdmin,
    asset, preview: startPreview, endPreview,
    sync: { cfg: syncCfg, pos: syncPos, applyCfg, follow: (p) => { fpos = p; }, toast, watch: WATCH },
  };

  // ---------- Gemeinsam spielen (sync.js) ----------
  // Ausgetauscht wird nicht die Pixel-Position (jedes Gerät hat eine andere Breite/Zoom), sondern
  // „Segment Nr. + Anteil darin“ und die aktuelle Geschwindigkeit. Die Segmente sind auf allen
  // Geräten gleich, wenn Liederliste, Strophen, Tempo und Ansicht gleich sind (das ist die "cfg").
  function syncCfg() {
    if (preview || !songs.length) return null;
    return {
      ids: songs.map((s) => s.id), name: currentPl().name, orig: opt.orig,
      verses: Object.fromEntries(songs.filter((s) => s.flow.length > 1).map((s) => [s.id, versesOf(s)])),
      speeds: Object.fromEntries(songs.map((s, i) => [s.id, pctOf(i)])),
    };
  }
  function syncPos() {
    if (preview || !segs.length) return null;
    // läuft die Hauptschleife gerade nicht (Seite im Hintergrund), steht das Blatt
    const auto = playing && !userScroll && performance.now() - lastTs < 300;
    const tt = playing && !userScroll ? t : tAt(scroller.scrollTop + anchorPx());
    let k = segs.findIndex((x) => tt < x.t0 + x.dur); if (k < 0) k = segs.length - 1;
    const s = segs[k];
    return { seg: k, f: Math.round(Math.min(1, Math.max(0, (tt - s.t0) / s.dur)) * 1e4) / 1e4, rate: auto ? Math.round(lastRate * 1000) / 1000 : 0 };
  }
  // Zuschauer: Liederliste, Strophen, Tempo und Ansicht vom Hauptgerät übernehmen (nicht speichern)
  async function applyCfg(c) {
    let byId = new Map(library.map((x) => [x.id, x]));
    if (c.ids.some((id) => !byId.has(id))) {          // neu hochgeladenes Lied? Liste neu holen
      library = builtin.concat(await fetchUploads());
      byId = new Map(library.map((x) => [x.id, x]));
    }
    const list = c.ids.map((id) => byId.get(id)).filter(Boolean);
    if (!list.length) return;
    songs = list.map((x, k) => ({ ...x, n: k + 1 }));
    verseSel = c.verses || {}; songSpeed = c.speeds || {}; opt.orig = !!c.orig;
    renderSheet(); layout(); buildList();
    $('#plName').textContent = c.name || '';
    followT = null; shownSeg = null; $('#textPanel').dataset.key = '';
    if (cur >= songs.length) cur = 0;
    setCur(cur);
  }
  // Zuschauer: weich dem Hauptgerät hinterher (kleine Abweichungen in ~0,35 s aufholen, große springen)
  let fpos = null, followT = null;
  const tOfPos = (p) => { const s = segs[Math.min(p.seg, segs.length - 1)]; return s ? s.t0 + s.dur * p.f : 0; };
  function followStep(dt) {
    if (!fpos || !segs.length) return;
    const el = Math.min(2, Math.max(0, (performance.now() - fpos.at) / 1000));
    const target = Math.min(total, tOfPos(fpos) + fpos.rate * el);
    if (followT == null || Math.abs(target - followT) > 4) followT = target;
    else followT += fpos.rate * dt + (target - followT) * (1 - Math.exp(-dt / 0.35));
    t = Math.max(0, Math.min(total, followT));
    const i = songAt(t);
    if (i !== cur) { setCur(i); if (fpos.rate > 0) flashTitle(); }
    body.classList.toggle('playing', fpos.rate > 0);
    setScroll(yAt(t) - anchorPx());
  }

  const keyOf = (s) => s.id || s.title;                  // Speicher-Schlüssel je Lied
  const versesOf = (s) => {
    const all = s.flow.map((f) => f.v), sel = verseSel[keyOf(s)];
    const v = sel ? all.filter((x) => sel.includes(x)) : all;
    return v.length ? v : all.slice(0, 1);
  };
  // Ausschnitt eines Notenbilds als Element (gleiches Bild, per CSS beschnitten)
  function crop(v, y0, y1, x0 = 0, x1 = v.w, cls = 'clip') {
    const d = document.createElement('div');
    d.className = cls;
    d.style.aspectRatio = `${x1 - x0} / ${y1 - y0}`;
    const img = new Image(v.w, v.h);
    img.decoding = 'async'; img.alt = ''; img.src = asset(v.src);
    img.style.width = (v.w / (x1 - x0) * 100) + '%';
    img.style.left = (-x0 / (x1 - x0) * 100) + '%';
    img.style.top = (-y0 / (y1 - y0) * 100) + '%';
    d.appendChild(img);
    return d;
  }
  function renderSheet() {
    sheet.textContent = '';
    const frag = document.createDocumentFragment();
    songs.forEach((s, i) => {
      const sec = document.createElement('section');
      sec.className = 'song'; sec.dataset.i = i;
      sec.innerHTML = `<div class="song-head part" data-dur="head"><span class="no">${s.n}</span><div><h2></h2><small></small></div></div>`;
      sec.querySelector('h2').textContent = s.title;
      sec.querySelector('small').textContent = [s.by, s.voices].filter(Boolean).join(' · ');
      if (opt.orig) {
        s.views.forEach((v, k) => {
          const img = new Image(v.w, v.h);
          img.className = 'view part'; img.alt = `${s.title} – Seite ${k + 1}`;
          img.decoding = 'async'; img.loading = i < 2 ? 'eager' : 'lazy'; img.src = asset(v.src);
          img._meta = { dur: v.sec };
          sec.appendChild(img);
        });
      } else {
        const chosen = versesOf(s), multi = s.flow.length > 1;
        s.flow.filter((f) => chosen.includes(f.v)).forEach((f) => {
          const label = f.title || (/^\d+$/.test(f.v) ? `Strophe ${f.v}` : f.v);
          if (multi || f.title) {
            const vh = document.createElement('div');
            vh.className = 'verse-head part'; vh.textContent = label;
            vh._meta = { dur: VERSE_SEC, verse: label };
            sec.appendChild(vh);
          }
          f.items.forEach((it) => {
            const v = s.views[it.view], [y0, y1] = v.sys[it.sys];
            const sumH = v.sys.reduce((a, [p, q]) => a + q - p, 0);
            const el = crop(v, y0, y1, 0, v.w, 'clip part');
            const tag = [multi ? label : '', it.line && (multi || s.flow[0].items.some((x) => x.line > 1)) ? `${it.line}. Textzeile` : '',
              f.text && !(s.uploadId && it.hint === 'Refrain') ? 'Text unten ↓' : '', it.hint || ''].filter(Boolean);
            if (tag.length) {
              const b = document.createElement('span'); b.className = 'tag'; b.textContent = tag.join(' · ');
              el.appendChild(b);
            }
            el._meta = { dur: v.sec * (y1 - y0) / sumH, verse: multi ? label : '', line: it.line, hint: it.hint, text: s.uploadId && it.hint === 'Refrain' ? null : f.text, song: s };
            sec.appendChild(el);
          });
        });
      }
      frag.appendChild(sec);
    });
    sheet.appendChild(frag);
  }

  // Zeitleiste aus der tatsächlichen Höhe der Elemente.
  // Innerhalb eines Lieds läuft alles mit derselben Geschwindigkeit (px/s aus dem Prozentwert).
  function layout() {
    segs = []; songStart = []; let acc = 0, prevEnd = null;
    const W = sheet.clientWidth || innerWidth;
    sheet.querySelectorAll('.song').forEach((sec, i) => {
      songStart[i] = acc;
      const parts = [...sec.querySelectorAll('.part')];
      // empfohlenes Tempo: Notenhöhe (in Notenbreiten) / geschätzte Singdauer
      let H = 0, D = 0;
      parts.forEach((el) => { if (el._meta && !el.classList.contains('verse-head')) { H += el.offsetHeight / W; D += el._meta.dur; } });
      rec[i] = songs[i].speed || (D ? Math.max(SP_MIN, Math.min(SP_MAX, Math.round(H / D / REF * 100 / 5) * 5)) : 100);
      const v = pctOf(i) / 100 * REF * W;                 // px pro Sekunde
      parts.forEach((el, k) => {
        const kind = el.dataset.dur === 'head' ? 'head' : el.classList.contains('verse-head') ? 'verse' : 'music';
        const y0 = prevEnd ?? el.offsetTop;               // lückenlos: Abstand vor dem Lied gehört zur Überschrift
        const y1 = k + 1 < parts.length ? parts[k + 1].offsetTop : el.offsetTop + el.offsetHeight;
        const dur = kind === 'head' ? HEAD_SEC : kind === 'verse' ? VERSE_SEC : Math.max(0.05, (y1 - y0) / v);
        segs.push({ y0, y1: Math.max(y1, y0 + 1), t0: acc, dur, song: i, kind, meta: el._meta || null });
        acc += dur; prevEnd = Math.max(y1, y0 + 1);
      });
    });
    total = acc;
    // Strophen mit eingeblendetem Text: Bereich von Strophenkopf bis letzte Zeile
    textBlocks = [];
    for (const sg of segs) {
      const m = sg.meta; if (!m || !m.verse) continue;
      let b = textBlocks[textBlocks.length - 1];
      if (!b || b.song !== sg.song || b.verse !== m.verse) textBlocks.push(b = { song: sg.song, verse: m.verse, y0: sg.y0, y1: sg.y1, text: null });
      b.y1 = sg.y1; if (!b.text && m.text) b.text = m.text;
    }
    textBlocks = textBlocks.filter((b) => b.text);
  }
  // Neu aufbauen (Strophenwahl, Ansicht) und dabei im aktuellen Lied bleiben
  function rerender() {
    const i = cur, rel = t - (songStart[i] || 0);
    renderSheet(); layout();
    const end = (songStart[i + 1] ?? total) - 0.01;
    t = Math.max(musicT(i), Math.min(songStart[i] + rel, end));
    setScroll(yAt(t) - anchorPx());
  }
  const yAt = (tt) => {
    for (const s of segs) if (tt < s.t0 + s.dur) return s.y0 + (s.y1 - s.y0) * Math.max(0, tt - s.t0) / s.dur;
    const l = segs[segs.length - 1]; return l ? l.y1 : 0;
  };
  const tAt = (y) => {
    for (const s of segs) if (y < s.y1) return s.t0 + s.dur * Math.max(0, (y - s.y0) / (s.y1 - s.y0));
    return total;
  };
  const songAt = (tt) => { let i = 0; while (i + 1 < songStart.length && songStart[i + 1] <= tt) i++; return i; };
  const anchorPx = () => scroller.clientHeight * opt.anchor / 100;
  const pctOf = (i) => (songs[i] && songSpeed[keyOf(songs[i])]) || rec[i] || 100;

  // ---------- Hauptschleife ----------
  function tick(ts) {
    const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0; lastTs = ts;
    lastRate = 0;
    if (WATCH) followStep(dt);
    else if (playing && !userScroll && segs.length) {
      // weicher Anlauf: sofort Bewegung, nach RAMP_MS volles Tempo
      const r = Math.max(0, Math.min(1, (ts - rampStart) / RAMP_MS));
      let rate = ts < holdUntil ? 0 : 0.2 + 0.8 * r * r * (3 - 2 * r);
      // vor dem nächsten Lied abbremsen, anhalten, dann weich weiter
      const stop = cur + 1 < songs.length ? musicT(cur + 1) : Infinity;
      if (stop - t < SLOW_SEC) rate *= Math.max(0.12, (stop - t) / SLOW_SEC);
      t += dt * rate; lastRate = rate;
      if (t >= stop) {
        t = stop; setCur(cur + 1);
        if (opt.stop) setPlaying(false);
        else { holdUntil = ts + HOLD_MS; rampStart = holdUntil; }
      }
      if (t >= total) { t = total; setPlaying(false); }
      setScroll(yAt(t) - anchorPx());
    }
    updateVerseUI();
    updateTextPanel();
    requestAnimationFrame(tick);
  }
  // ---------- Strophen-Anzeige + eingeblendeter Strophentext ----------
  let shownSeg = null;
  function segAt(tt) { for (const sg of segs) if (tt < sg.t0 + sg.dur) return sg; return segs[segs.length - 1]; }
  function updateVerseUI() {
    // nicht abspielend: Anzeige folgt der Lesemarke
    const tt = playing && !userScroll ? t : tAt(scroller.scrollTop + anchorPx());
    const sg = segAt(tt);
    if (!sg || sg === shownSeg) return;
    shownSeg = sg;
    const m = sg.meta || {}, badge = $('#verseBadge'), panel = $('#textPanel');
    const main = m.verse || '', sub = [m.line && main ? `${m.line}. Textzeile` : '', m.hint || ''].filter(Boolean).join(' · ');
    badge.querySelector('b').textContent = main;
    badge.querySelector('span').textContent = sub;
    badge.classList.toggle('on', !!(main || sub) && !opt.orig);
  }
  // Strophentext unten: die Strophe an der Lesemarke, sonst schon die nächste,
  // sobald sie mindestens zur Hälfte zu sehen ist (zum Vorauslesen)
  function updateTextPanel() {
    const panel = $('#textPanel'), top = scroller.scrollTop, H = scroller.clientHeight, ym = top + anchorPx();
    let b = null;
    if (!opt.orig) {
      b = textBlocks.find((x) => ym >= x.y0 && ym < x.y1)
        || textBlocks.find((x) => x.y0 >= ym && Math.min(x.y1, top + H) - Math.max(x.y0, top) >= 0.5 * Math.min(x.y1 - x.y0, H))
        || null;
    }
    const key = b ? `${b.song}:${b.verse}:${b.text.view}:${b.text.idx}` : '';
    if (panel.dataset.key !== key) {
      panel.dataset.key = key;
      if (b) {
        panel.textContent = '';
        const v = songs[b.song].views[b.text.view], [y0, y1, x0, x1] = v.text[b.text.idx];
        const c = crop(v, y0, y1, x0, x1, 'tclip');
        // unten über die volle Breite, höchstens ein knappes Drittel der Höhe (darüber laufen die Noten)
        const maxH = Math.max(80, innerHeight * 0.28 - 40), maxW = innerWidth - 32;
        const ar = (x1 - x0) / (y1 - y0);
        c.style.width = Math.min(maxW, maxH * ar) + 'px';
        const lab = document.createElement('div'); lab.className = 'tlabel'; lab.textContent = b.verse;
        panel.append(lab, c);
      }
    }
    panel.classList.toggle('on', !!b);
    body.classList.toggle('text-on', !!b);
  }
  // Höhe des eingeblendeten Texts: Knöpfe und Tempo-Regler weichen nach oben aus
  if (window.ResizeObserver) new ResizeObserver(() => body.style.setProperty('--tp-h', $('#textPanel').offsetHeight + 'px')).observe($('#textPanel'));
  function setScroll(y) {
    lastSet = y;
    if (Math.abs(scroller.scrollTop - y) >= 0.5) scroller.scrollTop = y;
  }
  function setCur(i) {
    const changed = cur !== i; cur = i;
    $('#nowNum').textContent = songs[i].n;
    $('#nowTitle').textContent = songs[i].title;
    showSpeed();
    if (playing && changed) flashTitle();
    document.querySelectorAll('#list li').forEach((li, k) => li.classList.toggle('cur', k === i));
    history.replaceState(null, '', '#' + songs[i].n);
  }
  function updateProgress() {
    const i = cur, a = songStart[i], b = songStart[i + 1] ?? total;
    $('#progress div').style.width = (b > a ? Math.min(100, Math.max(0, (t - a) / (b - a) * 100)) : 0) + '%';
  }
  setInterval(updateProgress, 250);

  // ---------- Bedienung ----------
  function setPlaying(p) {
    playing = p; body.classList.toggle('playing', p);
    if (p) { syncFromScroll(); rampStart = performance.now(); lockWake(); } else releaseWake();
    activity();
  }
  // Zeitpunkt, an dem in Lied i die erste Notenzeile beginnt
  const musicT = (i) => { const sg = segs.find((x) => x.song === i && x.kind === 'music'); return sg ? sg.t0 : songStart[i]; };
  // Springen: erste Notenzeile steht sofort auf der Lesemarke, es geht ohne Wartezeit los
  function jump(i, play = true) {
    i = Math.max(0, Math.min(songs.length - 1, i));
    t = musicT(i); holdUntil = 0;
    setCur(i); setScroll(yAt(t) - anchorPx());
    if (play) setPlaying(true); else if (playing) rampStart = performance.now();
  }
  function syncFromScroll() {
    // nach Hand-Scrollen: Zeit an die aktuelle Position anpassen
    const top = scroller.scrollTop;
    if (Math.abs(top - lastSet) < 2) return;          // haben wir selbst gesetzt
    t = tAt(top + anchorPx()); lastSet = top;
    setCur(songAt(t));
  }
  // ---------- Tempo (je Lied, absolut: 100 % ist bei jedem Lied gleich schnell) ----------
  const spToPos = (v) => Math.log(v / SP_MIN) / Math.log(SP_MAX / SP_MIN);
  const posToSp = (p) => SP_MIN * Math.pow(SP_MAX / SP_MIN, p);
  const curSpeed = () => pctOf(cur);
  function showSpeed() {
    if (!songs[cur]) return;
    const v = curSpeed(), r = rec[cur] || 100;
    $('#speedVal').textContent = v + '%';
    $('#speedThumb').style.top = (spToPos(v) * 100) + '%';
    $('#speedRec').style.top = (spToPos(r) * 100) + '%';
    $('#speedTrack').setAttribute('aria-valuenow', v);
    $('#btnReset').textContent = '↺ ' + r + '%';
    $('#btnReset').classList.toggle('off', v === r);
  }
  function setSpeed(v) {
    v = Math.max(SP_MIN, Math.min(SP_MAX, Math.round(v / 5) * 5));
    const k = keyOf(songs[cur]), r = rec[cur];
    if (v === curSpeed()) { showSpeed(); return; }
    if (v === r) delete songSpeed[k]; else songSpeed[k] = v;
    store.set('speedAbs', songSpeed);
    relayoutKeep(); showSpeed();
  }
  const changeSpeed = (d) => { setSpeed(curSpeed() + d); listDirty = true; };
  const resetSpeed = () => { delete songSpeed[keyOf(songs[cur])]; store.set('speedAbs', songSpeed); relayoutKeep(); showSpeed(); listDirty = true; };
  let listDirty = false;
  function relayoutKeep() {
    // Position halten, wenn sich Tempo/Größe ändert
    const frac = segs.length ? (() => { const s = segs.find((x) => t < x.t0 + x.dur) || segs[segs.length - 1]; return [segs.indexOf(s), Math.min(1, (t - s.t0) / s.dur)]; })() : [0, 0];
    layout();
    const s = segs[frac[0]]; if (s) t = s.t0 + s.dur * frac[1];
    setScroll(yAt(t) - anchorPx());
  }
  // Regler ziehen
  const track = $('#speedTrack');
  let dragging = false;
  const fromPointer = (e) => { const r = track.getBoundingClientRect(); setSpeed(posToSp(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)))); };
  track.addEventListener('pointerdown', (e) => { dragging = true; track.setPointerCapture(e.pointerId); fromPointer(e); activity(); });
  track.addEventListener('pointermove', (e) => { if (dragging) { fromPointer(e); activity(); } });
  track.addEventListener('pointerup', () => { dragging = false; listDirty = true; });
  track.addEventListener('pointercancel', () => { dragging = false; });
  track.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') { changeSpeed(-5); e.preventDefault(); } if (e.key === 'ArrowDown') { changeSpeed(5); e.preventDefault(); } });
  $('#btnReset').onclick = () => { resetSpeed(); activity(); };

  $('#btnPlay').onclick = () => setPlaying(!playing);
  $('#btnFaster').onclick = () => { changeSpeed(+5); activity(); };
  $('#btnSlower').onclick = () => { changeSpeed(-5); activity(); };
  $('#btnList').onclick = () => openDrawer(true);
  $('#plSwitch').onclick = () => { openDrawer(false); window.WLHome && WLHome.open(); };
  $('#btnHome').onclick = () => { openDrawer(false); window.WLHome && WLHome.open(); };
  $('#btnClose').onclick = () => openDrawer(false);
  $('#scrim').onclick = () => openDrawer(false);

  // ---------- Doppeltipp: links = zurück, rechts = weiter ----------
  let tapStart = null, lastTap = null;
  scroller.addEventListener('pointerdown', (e) => { tapStart = { x: e.clientX, y: e.clientY, t: Date.now() }; });
  scroller.addEventListener('pointerup', (e) => {
    if (!tapStart || WATCH) return;
    const moved = Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y), short = Date.now() - tapStart.t < 300;
    tapStart = null;
    if (moved > 12 || !short || pinch) { lastTap = null; return; }
    const side = e.clientX < innerWidth / 2 ? 'l' : 'r', now = Date.now();
    if (lastTap && lastTap.side === side && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 60) {
      lastTap = null;
      side === 'r' ? goNext() : goPrev();
    } else lastTap = { side, t: now, x: e.clientX, y: e.clientY };
  });
  function goNext() {
    if (cur >= songs.length - 1) { toast('Letztes Lied'); return; }
    tapFx('r'); jump(cur + 1, playing);
    toast(songs[cur].title, `▶︎ Weiter · ${songs[cur].n}`);
  }
  function goPrev() {
    tapFx('l');
    // mitten im Lied: erst an den Anfang, sonst zum vorigen Lied
    if (t - musicT(cur) > 5 || cur === 0) { jump(cur, playing); toast(songs[cur].title, '↺ Zum Liedanfang'); }
    else { jump(cur - 1, playing); toast(songs[cur].title, `◀︎ Zurück · ${songs[cur].n}`); }
  }
  let fxT = 0, toastT = 0, titleT = 0, actT = 0;
  function tapFx(side) {
    const el = $('#tapFx'); el.className = side + ' on';
    clearTimeout(fxT); fxT = setTimeout(() => { el.className = side; }, 120);
  }
  function toast(text, small = '') {
    const el = $('#toast'); el.innerHTML = ''; 
    if (small) { const s = document.createElement('small'); s.textContent = small; el.appendChild(s); }
    el.appendChild(document.createTextNode(text));
    el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 1600);
  }
  function flashTitle() { body.classList.add('title-on'); clearTimeout(titleT); titleT = setTimeout(() => body.classList.remove('title-on'), 3000); }
  // Bedienelemente beim Abspielen gedimmt, bei Berührung kurz voll sichtbar
  function activity() {
    body.classList.add('active'); clearTimeout(actT);
    actT = setTimeout(() => { body.classList.remove('active'); if (listDirty) { buildList(); listDirty = false; } }, 2500);
  }
  document.querySelectorAll('.ui').forEach((el) => el.addEventListener('pointerdown', activity));

  // Hand-Scrollen erkennen
  const startUser = () => { userScroll = true; clearTimeout(userTimer); };
  const endUserSoon = () => { clearTimeout(userTimer); userTimer = setTimeout(() => { userScroll = false; syncFromScroll(); if (playing) rampStart = performance.now(); }, 700); };
  scroller.addEventListener('touchstart', startUser, { passive: true });
  scroller.addEventListener('touchend', endUserSoon, { passive: true });
  scroller.addEventListener('wheel', () => { startUser(); endUserSoon(); }, { passive: true });
  scroller.addEventListener('scroll', () => {
    if (Math.abs(scroller.scrollTop - lastSet) < 2) return;
    if (userScroll) endUserSoon();
    else if (!playing) syncFromScroll();       // Scrollbalken, Tastatur o. ä.
  }, { passive: true });

  // Tastatur (für Bluetooth-Tastatur / Fußpedal)
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || WATCH) return;
    const k = e.key;
    if (k === ' ' || k === 'k') { e.preventDefault(); setPlaying(!playing); }
    else if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); goNext(); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); goPrev(); }
    else if (k === '+' || k === 'ArrowUp') { e.preventDefault(); changeSpeed(+5); }
    else if (k === '-' || k === 'ArrowDown') { e.preventDefault(); changeSpeed(-5); }
    else if (k === 'l') openDrawer(!body.classList.contains('drawer'));
    else if (k === 'f') toggleFs();
  });

  // ---------- Verzeichnis ----------
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  function buildList() {
    const ol = $('#list'); ol.innerHTML = '';
    songs.forEach((s, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<button class="song-btn"><span class="n">${s.n}</span><span class="t"></span><span class="d">${fmt(songDur(i))}</span><span class="b"></span></button>`;
      li.querySelector('.t').textContent = s.title;
      li.querySelector('.b').textContent = s.by;
      li.querySelector('.song-btn').onclick = () => { openDrawer(false); jump(i, true); };
      if (s.upload && canUpload) {
        if (activePl === 'alle' && !songs[i - 1]?.upload) { const h = document.createElement('li'); h.className = 'sect'; h.textContent = 'Eigene Lieder'; ol.appendChild(h); }
        const e = document.createElement('button'); e.className = 'edit'; e.setAttribute('aria-label', s.raw.admin ? 'Bearbeiten (Admin-Lied)' : 'Bearbeiten'); e.textContent = s.raw.admin ? '🔒' : '✎';
        e.onclick = (ev) => { ev.stopPropagation(); openDrawer(false); window.WLEditor && WLEditor.open(s.raw); };
        li.appendChild(e); li.classList.add('own');
      }
      if (s.flow.length > 1) {
        const row = document.createElement('div'); row.className = 'verses';
        const chosen = versesOf(s);
        row.innerHTML = '<span class="vl">Strophen</span>';
        s.flow.forEach((f) => {
          const c = document.createElement('button');
          c.className = 'chip' + (chosen.includes(f.v) ? ' on' : '');
          c.textContent = f.v;
          c.onclick = (e) => {
            e.stopPropagation();
            const cur = new Set(versesOf(s));
            cur.has(f.v) ? cur.delete(f.v) : cur.add(f.v);
            if (!cur.size) return;
            const all = s.flow.map((x) => x.v);
            if (cur.size === all.length) delete verseSel[keyOf(s)]; else verseSel[keyOf(s)] = all.filter((x) => cur.has(x));
            store.set('verses', verseSel);
            rerender(); buildList();
          };
          row.appendChild(c);
        });
        li.appendChild(row);
      }
      if (i === cur) li.classList.add('cur');
      ol.appendChild(li);
    });
  }
  // Dauer eines Lieds mit den gewählten Strophen
  function songDur(i) {
    let d = 0;
    for (const sg of segs) if (sg.song === i) d += sg.dur;
    return d || songs[i].views.reduce((a, v) => a + v.sec, 0);
  }
  function openDrawer(o) {
    body.classList.toggle('drawer', o);
    if (o) {
      if (listDirty) { buildList(); listDirty = false; }
      const li = $('#list li.cur'); if (li) li.scrollIntoView({ block: 'center' });
    }
  }
  // Wischen nach links schließt das Verzeichnis
  let sw = null;
  $('#drawer').addEventListener('touchstart', (e) => { sw = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  $('#drawer').addEventListener('touchmove', (e) => {
    if (!sw) return;
    const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.5) { openDrawer(false); sw = null; }
  }, { passive: true });
  // Wischen vom linken Rand öffnet es
  let edge = null;
  addEventListener('touchstart', (e) => { const x = e.touches[0].clientX; edge = !WATCH && x < 28 && !body.classList.contains('drawer') ? { x, y: e.touches[0].clientY } : null; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!edge) return;
    const dx = e.touches[0].clientX - edge.x, dy = e.touches[0].clientY - edge.y;
    if (dx > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { openDrawer(true); edge = null; }
  }, { passive: true });

  // ---------- Einstellungen ----------
  function applyOpts() {
    applyZoom();
    document.documentElement.style.setProperty('--anchor', opt.anchor + '%');
    // Platz über dem ersten Lied, damit auch dessen erste Zeile auf die Lesemarke passt
    sheet.style.paddingTop = Math.round(anchorPx()) + 'px';
    body.classList.toggle('no-marker', !opt.marker);
    body.classList.toggle('night', opt.night);
    $('#zoom').value = zoomPct(); $('#zoomOut').textContent = zoomPct() + '%';
    $('#anchor').value = opt.anchor; $('#anchorOut').textContent = opt.anchor + '%';
    $('#optMarker').checked = opt.marker; $('#optStop').checked = opt.stop; $('#optNight').checked = opt.night; $('#optOrig').checked = opt.orig;
  }
  const bindRange = (id, key, relayout) => $(id).addEventListener('input', (e) => {
    opt[key] = +e.target.value; store.set(key, opt[key]); applyOpts();
    if (relayout) { relayoutKeep(); buildList(); }
    if (key === 'anchor') relayoutKeep();
  });
  bindRange('#anchor', 'anchor', false);
  $('#zoom').addEventListener('input', (e) => setZoom(+e.target.value));
  const bindChk = (id, key) => $(id).addEventListener('change', (e) => { opt[key] = e.target.checked; store.set(key, opt[key]); applyOpts(); });
  bindChk('#optMarker', 'marker'); bindChk('#optStop', 'stop'); bindChk('#optNight', 'night');
  $('#optOrig').addEventListener('change', (e) => { opt.orig = e.target.checked; store.set('orig', opt.orig); rerender(); buildList(); });

  let rz = 0;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { applyOpts(); relayoutKeep(); shownSeg = null; $('#textPanel').dataset.key = ''; }, 150); });

  // ---------- Zoom (Notenbreite in % der Bildschirmbreite) ----------
  // Automatisch: Querformat so, dass eine Seite nicht riesig wird; Hochformat volle Breite.
  const fitPct = () => Math.min(100, Math.round(innerHeight * 1.12 / innerWidth * 100 / 5) * 5);
  const zoomPct = () => opt.zoom || fitPct();
  function applyZoom() {
    sheet.style.width = Math.round(innerWidth * zoomPct() / 100) + 'px';
    const zv = $('#zoomVal'); if (zv) zv.textContent = zoomPct() + '%';
  }
  // cx = Bildschirm-x, das beim Zoomen an seiner Stelle bleiben soll
  function setZoom(pct, cx = innerWidth / 2, save = true) {
    pct = Math.max(30, Math.min(250, Math.round(pct)));
    const oldW = sheet.offsetWidth, oldLeft = sheet.offsetLeft;
    const docX = scroller.scrollLeft + cx - oldLeft;           // Punkt auf dem Blatt
    opt.zoom = pct;
    if (save) store.set('zoom', pct);
    applyZoom(); relayoutKeep();
    const k = sheet.offsetWidth / oldW;
    scroller.scrollLeft = Math.max(0, sheet.offsetLeft + docX * k - cx);
    $('#zoom').value = pct; $('#zoomOut').textContent = pct + '%';
  }
  const stepZoom = (d) => setZoom(Math.round((zoomPct() + d) / 5) * 5);
  $('#btnZoomIn').onclick = () => { stepZoom(+10); activity(); };
  $('#btnZoomOut').onclick = () => { stepZoom(-10); activity(); };
  $('#zoomVal').onclick = () => { setZoom(fitPct(), innerWidth / 2, false); opt.zoom = 0; store.set('zoom', 0); activity(); };

  // Pinch-to-Zoom mit zwei Fingern (ersetzt das Zoomen des Browsers)
  let pinch = null, pinchRaf = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  scroller.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zoomPct(), cx: (e.touches[0].clientX + e.touches[1].clientX) / 2 };
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const z = pinch.z * dist(e.touches) / pinch.d;
    cancelAnimationFrame(pinchRaf);
    pinchRaf = requestAnimationFrame(() => setZoom(z, pinch ? pinch.cx : innerWidth / 2, false));
  }, { passive: false });
  scroller.addEventListener('touchend', (e) => {
    if (pinch && e.touches.length < 2) { store.set('zoom', opt.zoom); setTimeout(() => { pinch = null; }, 50); tapStart = null; lastTap = null; }
  }, { passive: true });
  // Safari-Gesten und Strg+Mausrad / Trackpad-Pinch am PC
  ['gesturestart', 'gesturechange'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault()));
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoomPct() * Math.exp(-e.deltaY / 300), e.clientX);
  }, { passive: false });

  // ---------- Vollbild (iPad-Safari: webkit-Variante; iPhone kann es nicht) ----------
  const root = document.documentElement;
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const canFs = !!(root.requestFullscreen || root.webkitRequestFullscreen);
  function toggleFs() {
    try {
      if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else {
        const r = (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
        if (r && r.catch) r.catch(() => toast('Vollbild wird hier nicht unterstützt', 'Tipp: Teilen → Zum Home-Bildschirm'));
      }
    } catch { toast('Vollbild wird hier nicht unterstützt', 'Tipp: Teilen → Zum Home-Bildschirm'); }
  }
  const onFs = () => { body.classList.toggle('fs', !!fsEl()); setTimeout(() => { applyOpts(); relayoutKeep(); }, 300); };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  // als Home-Bildschirm-App läuft die Seite ohnehin im Vollbild
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (canFs && !standalone) $('#btnFs').hidden = false;
  $('#btnFs').onclick = () => { toggleFs(); activity(); };

  // ---------- Bildschirm wach halten ----------
  async function lockWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { /* nicht unterstützt */ }
  }
  function releaseWake() { try { wakeLock && wakeLock.release(); } catch { } wakeLock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && playing) lockWake(); });
})();
