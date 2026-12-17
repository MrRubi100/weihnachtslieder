/* Startseite (Vorschlag, Playlists, Hochladen) und Playlist-Editor. Daten kommen über window.WL aus app.js. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const home = $('#home'), pled = $('#pled');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- Startseite ----------
  function open() {
    WL.pause();
    const pls = WL.playlists(), sug = pls[0];
    $('#suggestName').textContent = sug.name;
    $('#suggestNote').textContent = (sug.note || '') + ` · ${sug.songs.length} Lieder`;
    $('#plShared').textContent = WL.hasApi() ? (WL.shared() ? 'gemeinsam mit allen, die das Passwort haben' : '') : 'nur auf diesem Gerät gespeichert';
    const ul = $('#plList'); ul.textContent = '';
    pls.slice(1).forEach((pl) => {
      const li = el('li', pl.id === WL.current().id ? 'cur' : '');
      const play = el('button', 'pl-play');
      play.append(el('span', 'pi', '▶'), el('span', 'pn', pl.name), el('span', 'pc', `${pl.songs.length} Lieder`));
      play.onclick = () => { close(); WL.setPlaylist(pl.id, true); };
      li.appendChild(play);
      const ed = el('button', 'pl-edit', '✎');
      if (pl.id === 'alle') {
        ed.setAttribute('aria-label', 'Alle Lieder ansehen und bearbeiten');
        ed.onclick = () => openLib();
      } else {
        ed.setAttribute('aria-label', 'Playlist bearbeiten');
        ed.onclick = () => openEditor(pl.builtin ? { name: pl.name + ' (Kopie)', songs: pl.songs.slice() } : pl);
      }
      li.appendChild(ed);
      ul.appendChild(li);
    });
    const copy = el('li', 'hint', 'Tipp: ✎ beim Vorschlag oben macht daraus eine eigene, veränderbare Playlist.');
    if (pls.length <= 2) ul.prepend(el('li', 'empty', 'Noch keine eigenen Playlists.'));
    ul.appendChild(copy);
    $('#homeUpload').hidden = !WL.canUpload();
    home.hidden = false; document.body.classList.add('modal-open');
  }
  function close() { home.hidden = true; if (pled.hidden) document.body.classList.remove('modal-open'); }

  $('#homeSuggest').onclick = () => { close(); WL.setPlaylist(WL.playlists()[0].id, true); };
  $('#homeClose').onclick = close;
  home.addEventListener('click', (e) => { if (e.target === home) close(); });
  $('#homeNewPl').onclick = () => openEditor({ name: '', songs: [] });
  $('#homeUpload').onclick = () => { close(); window.WLEditor && WLEditor.open(null); };
  $('#homeLib').onclick = () => openLib();

  // ---------- Alle Lieder: abspielen, eigene Lieder bearbeiten ----------
  // Eingebaute Lieder (aus dem Liederbuch-PDF) sind fest, nur hochgeladene lassen sich bearbeiten.
  const lib = $('#lib');
  function openLib() {
    home.hidden = true;
    $('#libSearch').value = '';
    renderLib();
    lib.hidden = false; document.body.classList.add('modal-open');
  }
  function closeLib(back = true) {
    lib.hidden = true;
    if (back) open(); else document.body.classList.remove('modal-open');
  }
  function renderLib() {
    const all = WL.library(), q = $('#libSearch').value.trim().toLowerCase(), canEdit = WL.canUpload();
    const norm = (t) => t.toLowerCase().replace(/[^a-zäöüß0-9]+/g, ' ').trim();
    const count = new Map();
    all.forEach((s) => count.set(norm(s.title), (count.get(norm(s.title)) || 0) + 1));
    const hit = (s) => !q || (s.title + ' ' + s.by).toLowerCase().includes(q);
    const own = all.filter((s) => s.upload && hit(s)).sort((a, b) => a.title.localeCompare(b.title, 'de'));
    const book = all.filter((s) => !s.upload && hit(s)).sort((a, b) => a.title.localeCompare(b.title, 'de'));
    const ul = $('#libList'); ul.textContent = '';
    const row = (s) => {
      const li = el('li', 'lib-song' + (count.get(norm(s.title)) > 1 ? ' dup' : ''));
      const b = el('button', 'lib-row');
      const t = el('span', 't');
      t.append(el('b', '', s.title), el('small', '', [s.upload ? 'eigene Noten' : '', s.by].filter(Boolean).join(' · ')));
      b.append(el('span', 'pi', '▶'), t);
      b.setAttribute('aria-label', s.title + ' abspielen');
      b.onclick = () => { closeLib(false); WL.playSong(s.id); };
      li.appendChild(b);
      if (s.upload && canEdit) {
        const ed = el('button', 'pl-edit', s.raw.admin ? '🔒' : '✎');
        ed.setAttribute('aria-label', s.raw.admin ? s.title + ' bearbeiten (Admin-Lied)' : s.title + ' bearbeiten');
        ed.onclick = () => { closeLib(false); window.WLEditor && WLEditor.open(s.raw); };
        li.appendChild(ed);
      }
      return li;
    };
    if (own.length || (!q && WL.hasApi())) {
      ul.appendChild(el('li', 'sect', `Eigene Noten (${own.length})`));
      if (!own.length) ul.appendChild(el('li', 'empty', 'Noch keine hochgeladenen Lieder.'));
      own.forEach((s) => ul.appendChild(row(s)));
    }
    if (book.length) {
      ul.appendChild(el('li', 'sect', `Aus dem Liederbuch (${book.length})`));
      book.forEach((s) => ul.appendChild(row(s)));
    }
    if (!own.length && !book.length) ul.appendChild(el('li', 'empty', 'Kein Lied gefunden.'));
    $('#libCount').textContent = `${all.length} Lieder`;
    $('#libHint').textContent = canEdit ? '✎ = bearbeiten · Lieder aus dem Liederbuch sind fest' : '';
    $('#libUpload').hidden = !canEdit;
  }
  $('#libSearch').addEventListener('input', renderLib);
  $('#libClose').onclick = () => closeLib(true);
  lib.addEventListener('click', (e) => { if (e.target === lib) closeLib(true); });
  $('#libUpload').onclick = () => { closeLib(false); window.WLEditor && WLEditor.open(null); };
  // Vorschlag ebenfalls als Vorlage bearbeitbar (lange drücken ist auf dem iPad unpraktisch → kleiner Knopf)
  const sugEdit = el('button', 'pl-edit sug-edit', '✎'); sugEdit.setAttribute('aria-label', 'Als eigene Playlist bearbeiten');
  sugEdit.onclick = (e) => { e.stopPropagation(); const s = WL.playlists()[0]; openEditor({ name: s.name + ' (Kopie)', songs: s.songs.slice() }); };
  $('#homeSuggest').after(sugEdit);

  // ---------- Playlist-Editor ----------
  let draft = null, delArmed = 0;
  function openEditor(pl) {
    draft = { id: pl.id || '', name: pl.name || '', songs: (pl.songs || []).slice() };
    $('#plTitle').textContent = draft.id ? 'Playlist bearbeiten' : 'Neue Playlist';
    $('#plNameIn').value = draft.name;
    $('#plSearch').value = '';
    $('#plDelete').hidden = !draft.id;
    $('#plMsg').textContent = '';
    tab('lib');
    render();
    home.hidden = true; pled.hidden = false; document.body.classList.add('modal-open');
    if (!draft.name) setTimeout(() => $('#plNameIn').focus(), 50);
  }
  function closeEditor(back = true) {
    pled.hidden = true; draft = null;
    if (back) open(); else document.body.classList.remove('modal-open');
  }
  const byId = () => new Map(WL.library().map((s) => [s.id, s]));
  function render() {
    const lib = WL.library(), map = byId(), q = $('#plSearch').value.trim().toLowerCase();
    const inPl = new Set(draft.songs);
    const ul = $('#plLib'); ul.textContent = '';
    lib.filter((s) => !q || (s.title + ' ' + s.by).toLowerCase().includes(q)).forEach((s) => {
      const li = el('li', inPl.has(s.id) ? 'in' : '');
      const b = el('button', 'lib-row');
      const t = el('span', 't'); t.append(el('b', '', s.title), el('small', '', [s.upload ? 'eigene Noten' : '', s.by].filter(Boolean).join(' · ')));
      b.append(t, el('span', 'add', inPl.has(s.id) ? '✓' : '＋'));
      b.onclick = () => {
        if (inPl.has(s.id)) draft.songs = draft.songs.filter((x) => x !== s.id); else draft.songs.push(s.id);
        render();
      };
      li.appendChild(b); ul.appendChild(li);
    });
    const ol = $('#plMine'); ol.textContent = '';
    if (!draft.songs.length) ol.appendChild(el('li', 'empty', 'Noch leer – in der Bibliothek Lieder mit ＋ hinzufügen.'));
    draft.songs.forEach((sid, k) => {
      const s = map.get(sid);
      const li = el('li', 'mine-row' + (s ? '' : ' gone'));
      li.append(el('span', 'n', k + 1), el('span', 't', s ? s.title : '(Lied nicht mehr vorhanden)'));
      const mk = (txt, lab, fn) => { const b = el('button', 'mv', txt); b.setAttribute('aria-label', lab); b.onclick = fn; return b; };
      li.append(
        mk('▲', 'nach oben', () => { if (k > 0) { [draft.songs[k - 1], draft.songs[k]] = [draft.songs[k], draft.songs[k - 1]]; render(); } }),
        mk('▼', 'nach unten', () => { if (k < draft.songs.length - 1) { [draft.songs[k + 1], draft.songs[k]] = [draft.songs[k], draft.songs[k + 1]]; render(); } }),
        mk('✕', 'entfernen', () => { draft.songs.splice(k, 1); render(); }),
      );
      ol.appendChild(li);
    });
    $('#plCount').textContent = draft.songs.length;
  }
  function tab(name) {
    pled.dataset.tab = name;
    pled.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  }
  pled.querySelectorAll('.tab').forEach((b) => b.onclick = () => tab(b.dataset.tab));
  $('#plSearch').addEventListener('input', render);
  $('#plNameIn').addEventListener('input', (e) => { draft.name = e.target.value; });
  $('#plClose').onclick = () => closeEditor(true);
  $('#plCancel').onclick = () => closeEditor(true);
  $('#plSave').onclick = async () => {
    const msg = $('#plMsg');
    draft.name = $('#plNameIn').value.trim();
    if (!draft.name) { msg.textContent = 'Bitte einen Namen eingeben.'; msg.classList.add('err'); $('#plNameIn').focus(); return; }
    const songs = draft.songs.filter((sid) => byId().has(sid));
    if (!songs.length) { msg.textContent = 'Bitte mindestens ein Lied hinzufügen.'; msg.classList.add('err'); return; }
    $('#plSave').disabled = true; msg.classList.remove('err'); msg.textContent = 'Wird gespeichert …';
    try {
      const id = await WL.savePlaylist({ id: draft.id, name: draft.name, songs });
      closeEditor(false);
      WL.setPlaylist(id, true);
    } catch (e) { msg.textContent = e.message || String(e); msg.classList.add('err'); }
    finally { $('#plSave').disabled = false; }
  };
  $('#plDelete').onclick = async () => {
    const msg = $('#plMsg');
    if (Date.now() - delArmed > 4000) { delArmed = Date.now(); msg.textContent = 'Zum Löschen noch einmal auf „Löschen“ tippen.'; msg.classList.add('err'); return; }
    try {
      const wasActive = WL.current().id === draft.id;
      await WL.deletePlaylist(draft.id);
      if (wasActive) WL.setPlaylist(WL.playlists()[0].id, false);
      closeEditor(true);
    } catch (e) { msg.textContent = e.message || String(e); msg.classList.add('err'); }
  };

  window.WLHome = {
    open,
    // beim Laden: Startseite zeigen (außer bei direktem Link auf ein Lied)
    start(show) { if (show) open(); },
  };
})();
