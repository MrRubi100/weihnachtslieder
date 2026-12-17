/* Gemeinsam spielen: ein Hauptgerät (iPad am Klavier) führt, andere Geräte sehen per QR-Code zu.
 *
 *  - Verbindungsaufbau über den PHP-Server (api.php share_*), danach laufen die Daten direkt
 *    zwischen den Geräten im WLAN (WebRTC-Datenkanal, keine fremden Server, kein STUN).
 *  - Klappt die direkte Verbindung nicht, fragt der Zuschauer etwa alle 0,5 s kurz beim Server nach.
 *    Jede Anfrage ist sofort fertig: keine offenen PHP-Prozesse (wichtig beim Shared Hosting).
 *  - Gesendet wird "cfg" (Liederliste, Strophen, Tempo, Ansicht; nur bei Änderungen) und
 *    "pos" (Segment + Anteil + Geschwindigkeit, beim Abspielen ~10× pro Sekunde).
 */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const body = document.body;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('wl.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { if (v == null) localStorage.removeItem('wl.' + k); else localStorage.setItem('wl.' + k, JSON.stringify(v)); } catch { } },
  };
  const api = (a, f) => window.WLapi(a, f);
  const S = () => window.WL.sync;
  const RTC = typeof RTCPeerConnection === 'function';

  // Warten, bis alle Verbindungs-Kandidaten gesammelt sind (ohne STUN geht das schnell)
  function gathered(pc, ms = 2500) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((res) => {
      const done = () => { pc.removeEventListener('icegatheringstatechange', chk); res(); };
      const chk = () => { if (pc.iceGatheringState === 'complete') done(); };
      pc.addEventListener('icegatheringstatechange', chk);
      setTimeout(done, ms);
    });
  }

  // =====================================================================
  // Hauptgerät
  // =====================================================================
  let host = null;          // {room, token, key}
  const peers = new Map();  // pid → {pc, dc, t}
  let answers = {}, pollers = 0, cv = 0, cfgStr = '', cfg = null, lastPos = null, posStr = '';
  let lastPost = 0, posting = false, timer = 0, lastCfgCheck = 0, lastRtc = 0, failCount = 0;

  async function startHost() {
    if (!host) {
      const d = await api('share_open', {});
      host = { room: d.room, token: d.token, key: d.key };
      store.set('share', { ...host, at: Date.now() });
    }
    body.classList.add('sharing');
    if (!timer) timer = setInterval(hostTick, 100);
    lastPost = 0; hostTick();
    updateHostUI();
  }
  async function stopHost() {
    clearInterval(timer); timer = 0;
    peers.forEach((p) => { try { p.pc.close(); } catch { } });
    peers.clear();
    if (host) { try { await api('share_close', { room: host.room, key: host.key }); } catch { } }
    host = null; store.set('share', null); answers = {}; pollers = 0;
    body.classList.remove('sharing');
    updateHostUI();
  }
  function hostTick() {
    if (!host) return;
    const now = performance.now();
    // Liederliste & Co. nur alle 0,5 s vergleichen
    if (now - lastCfgCheck > 500) {
      lastCfgCheck = now;
      const c = S().cfg(), str = c ? JSON.stringify(c) : '';
      if (c && str !== cfgStr) { cfgStr = str; cfg = c; cv++; broadcast({ k: 'cfg', cv, c }); lastPost = 0; }
    }
    const p = S().pos();
    if (p) {
      const str = `${p.seg}|${p.f}|${p.rate}`;
      const moving = str !== posStr;
      if ((moving && now - lastRtc >= 90) || now - lastRtc >= 1000) {
        posStr = str; lastPos = p; lastRtc = now;
        broadcast({ k: 'pos', cv, p });
      }
    }
    // Server: Lebenszeichen alle 2 s; schneller nur, wenn ein Gerät ohne direkte Verbindung zusieht
    const every = pollers > 0 ? 400 : 2000;
    if (!posting && now - lastPost >= every) hostPost();
  }
  function broadcast(msg) {
    const s = JSON.stringify(msg);
    peers.forEach((p) => { if (p.dc && p.dc.readyState === 'open') { try { p.dc.send(s); } catch { } } });
  }
  async function hostPost() {
    posting = true; lastPost = performance.now();
    const ans = answers; answers = {};
    try {
      const d = await api('share_host', {
        room: host.room, key: host.key,
        state: JSON.stringify({ cv, cfg, pos: lastPos }), answers: JSON.stringify(ans),
      });
      failCount = 0;
      if (d.ended) { await stopHost(); S().toast('Gemeinsam spielen ist beendet', 'Der Raum war abgelaufen'); return; }
      pollers = d.pollers || 0;
      (d.offers || []).forEach((o) => acceptOffer(o.pid, o.sdp));
      store.set('share', { ...host, at: Date.now() });
    } catch (e) {
      Object.assign(answers, ans);                       // beim nächsten Mal noch einmal schicken
      if (/Zugriff/.test(e.message)) { await stopHost(); return; }
      failCount++;
    } finally {
      posting = false;
      updateHostUI();
    }
  }
  async function acceptOffer(pid, sdp) {
    if (peers.has(pid) || !RTC) return;
    const pc = new RTCPeerConnection({ iceServers: [] });
    const peer = { pc, dc: null, t: Date.now() };
    peers.set(pid, peer);
    const drop = () => { if (peers.get(pid) === peer) { peers.delete(pid); try { pc.close(); } catch { } updateHostUI(); } };
    pc.ondatachannel = (e) => {
      peer.dc = e.channel;
      e.channel.onopen = () => {
        e.channel.send(JSON.stringify({ k: 'cfg', cv, c: cfg }));
        if (lastPos) e.channel.send(JSON.stringify({ k: 'pos', cv, p: lastPos }));
        updateHostUI();
      };
      e.channel.onclose = drop;
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(); };
    setTimeout(() => { if (!peer.dc || peer.dc.readyState !== 'open') drop(); }, 25000);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      answers[pid] = pc.localDescription.sdp;
      lastPost = 0;                                       // Antwort sofort schicken
    } catch { drop(); }
  }
  const direct = () => [...peers.values()].filter((p) => p.dc && p.dc.readyState === 'open').length;

  // ---------- Oberfläche Hauptgerät ----------
  function joinUrl() { return host ? new URL('./?s=' + host.room + '.' + host.token, location.href).href : ''; }
  function updateHostUI() {
    const n = direct(), total = n + pollers;
    const pill = $('#sharePill');
    pill.querySelector('span').textContent = total ? `${total} ${total === 1 ? 'Gerät' : 'Geräte'}` : 'Gemeinsam';
    const st = $('#shareStatus');
    if (!host) { st.textContent = ''; return; }
    const parts = [];
    if (n) parts.push(`${n} direkt im WLAN`);
    if (pollers) parts.push(`${pollers} über den Server (etwas verzögert)`);
    st.textContent = failCount > 2 ? 'Keine Verbindung zum Server …'
      : total ? `Verbunden: ${parts.join(', ')}` : 'Noch kein Gerät verbunden.';
  }
  function openBox() {
    const box = $('#share');
    box.hidden = false; body.classList.add('modal-open');
    $('#shareStart').hidden = !!host; $('#shareOn').hidden = !host;
    $('#shareEnd').textContent = 'Beenden'; $('#shareEnd').classList.remove('armed');
    if (host) {
      const url = joinUrl();
      $('#shareQr').innerHTML = window.WLqr.svg(url);
      $('#shareUrl').textContent = url.replace(/^https?:\/\//, '');
    }
    updateHostUI();
  }
  function closeBox() { $('#share').hidden = true; if (!$('#home') || $('#home').hidden) body.classList.remove('modal-open'); }

  if ($('#btnShare')) {
    $('#btnShare').onclick = () => { body.classList.remove('drawer'); openBox(); };
    $('#sharePill').onclick = openBox;
    $('#shareClose').onclick = closeBox;
    $('#shareDone').onclick = closeBox;
    $('#shareGo').onclick = async () => {
      $('#shareGo').disabled = true; $('#shareMsg').textContent = '';
      try { await startHost(); openBox(); } catch (e) { $('#shareMsg').textContent = e.message; }
      $('#shareGo').disabled = false;
    };
    $('#shareEnd').onclick = async (e) => {
      const b = e.currentTarget;
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'Wirklich beenden?'; return; }
      await stopHost(); closeBox();
    };
    $('#share').addEventListener('click', (e) => { if (e.target.id === 'share') closeBox(); });
  }

  // =====================================================================
  // Zuschauer
  // =====================================================================
  let room = '', pid = '', mode = 'poll', pc = null, dc = null, tries = 0, hostAlive = true;
  let appliedCv = -1, pendingPos = null, applying = false, ended = false, wake = null;
  // Pause der Abfrage-Schleife, die sich vorzeitig wecken lässt (z. B. wenn die direkte Verbindung abbricht)
  const nap = (ms) => new Promise((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
  const newPid = () => 'v' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

  async function onCfg(v, c) {
    if (!c || v === appliedCv) return;
    applying = true;
    try { await S().applyCfg(c); appliedCv = v; } finally { applying = false; }
    if (pendingPos && pendingPos.cv === appliedCv) S().follow(pendingPos.p);
  }
  function onPos(v, p, ageMs) {
    if (!p) return;
    const fp = { ...p, at: performance.now() - ageMs };
    if (v !== appliedCv || applying) { pendingPos = { cv: v, p: fp }; return; }
    S().follow(fp);
  }

  async function watch(r) {
    room = r; pid = newPid();
    watchUI();
    connectRtc();
    for (;;) {
      if (ended) return;
      const t0 = performance.now();
      let offer = '';
      if (pc && pc._offer && !pc._sent) { offer = pc._offer; pc._sent = true; }
      try {
        const d = await api('share_peer', { room, pid, mode, ...(offer ? { offer } : {}) });
        const rtt = performance.now() - t0;
        if (d.ended) { ended = true; watchUI(); return; }
        hostAlive = !!d.host;
        if (d.answer && pc && !pc._answered) {
          pc._answered = true;
          pc.setRemoteDescription({ type: 'answer', sdp: d.answer }).catch(() => fallback());
        }
        if (mode !== 'rtc' && d.state) {
          await onCfg(d.state.cv, d.state.cfg);
          onPos(d.state.cv, d.state.pos, (d.age || 0) * 1000 + rtt);
        }
      } catch (e) {
        if (offer && pc) pc._sent = false;
      }
      watchUI();
      // direkt verbunden: nur noch Lebenszeichen; sonst schnell nachfragen (bzw. auf die Antwort warten)
      await nap(mode === 'rtc' ? 10000 : pc && !pc._answered ? 700 : 500);
    }
  }
  async function connectRtc() {
    if (!RTC || tries >= 3 || ended) return;
    tries++;
    if (tries > 1) pid = newPid();                     // neuer Versuch = neue Anfrage beim Hauptgerät
    const p = new RTCPeerConnection({ iceServers: [] });
    pc = p;
    const ch = p.createDataChannel('wl');
    ch.onopen = () => { if (pc !== p) return; dc = ch; mode = 'rtc'; watchUI(); };
    ch.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.k === 'cfg') onCfg(m.cv, m.c);
      else if (m.k === 'pos') onPos(m.cv, m.p, 15);
    };
    ch.onclose = () => { if (pc === p) fallback(true); };
    p.onconnectionstatechange = () => { if (pc === p && p.connectionState === 'failed') fallback(true); };
    try {
      await p.setLocalDescription(await p.createOffer());
      await gathered(p);
      p._offer = p.localDescription.sdp;
    } catch { fallback(); return; }
    setTimeout(() => { if (pc === p && (!dc || dc.readyState !== 'open')) fallback(true); }, 15000);
  }
  // direkte Verbindung klappt nicht (mehr): über den Server weiter, später noch einmal direkt versuchen
  function fallback(retry) {
    if (pc) { try { pc.close(); } catch { } }
    pc = null; dc = null; mode = 'poll';
    watchUI(); wake && wake();
    if (retry) setTimeout(connectRtc, 5000);
  }
  function watchUI() {
    const bar = $('#watchBar');
    if (!bar) return;
    bar.className = ended ? 'end' : !hostAlive ? 'wait' : mode === 'rtc' ? 'rtc' : 'poll';
    bar.querySelector('span').textContent = ended ? 'Beendet – für ein neues Mal den QR-Code neu scannen'
      : !hostAlive ? 'Warte auf das Klavier …'
      : mode === 'rtc' ? 'Live vom Klavier' : 'Live vom Klavier · über den Server';
  }

  // Nach dem Neuladen am Hauptgerät weiter teilen (Raum bleibt 12 h gültig)
  function resume() {
    const s = store.get('share', null);
    if (s && s.room && Date.now() - (s.at || 0) < 11 * 3600e3) { host = { room: s.room, token: s.token, key: s.key }; startHost().catch(() => { }); }
  }

  window.WLSync = { watch, resume };
})();
