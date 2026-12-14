// Forge Arcade multiplayer rooms: the Solo / Multiplayer choice, room codes, the lobby, and
// passing messages between the players' games. Uses Supabase Realtime once accounts are switched on.
// Add ?nettest to the address to try it with two tabs on the same computer.
(() => {
  'use strict';
  const MAX_PLAYERS = 6;
  // Public "beta" server for players with device accounts (no setup needed).
  // Everything sent is encrypted with the room code, and the code itself is never sent.
  const PUBLIC_SERVERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
  const MQTT_JS = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.3/dist/mqtt.min.js';
  const COLORS = ['#ff5a4a', '#2ce8f5', '#ffd23a', '#63c74d', '#b55dff', '#ff8ad8'];
  const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const testMode = /[?&]nettest\b/.test(location.search);
  const debug = { last: null, sent: 0, received: 0 };   // for testing

  // Your shirt colour from the Avatar page, so friends recognise you in multiplayer
  function outfitColor(p) {
    if (!window.ForgeAvatar || !p.equipped) return null;
    return window.ForgeAvatar.colors(p.equipped).shirt;
  }
  // Avatar colours so other players see you dressed in your outfit
  function avatarLook(p) {
    if (!window.ForgeAvatar || !p.equipped) return undefined;
    const c = window.ForgeAvatar.colors(p.equipped);
    const shoes = window.ForgeAvatar.byId(p.equipped.shoes);
    const A = window.ForgeAvatar, it = (slot) => A.byId(p.equipped[slot]) || {};
    const hat = it('hat'), face = it('face'), back = it('back'), hair = it('hair');
    const buddy = String(p.equipped.avatar || '').replace(/^avatar-/, '');
    return { skin: c.skin, shirt: c.shirt, pants: c.pants, hair: c.hair, shoes: (shoes && shoes.color) || '#262b44',
      hairStyle: hair.style || 'short', hat: hat.kind || '', hatColor: hat.color || '', face: face.kind || '', back: back.kind || '', backColor: back.color || '', buddy };
  }
  // The signed-in player's outfit, for games that show your own avatar (like Third Person Tester)
  window.ForgeAvatarLook = () => { const A = window.ForgeAccount; return A && A.profile ? avatarLook(A.profile) : undefined; };
  function colorFor(id) {
    let h = 0;
    for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  // A different id per tab/device, so the same account can't clash with itself
  function tabId() {
    let t = sessionStorage.getItem('forge-tab');
    if (!t) { t = Math.random().toString(36).slice(2, 8); sessionStorage.setItem('forge-tab', t); }
    return t;
  }
  const publicBeta = () => !(window.ForgeAccount && window.ForgeAccount.online) && !testMode;
  const codeLength = () => (publicBeta() ? 6 : 4);
  function whoAmI() {
    const A = window.ForgeAccount;
    if (A && A.loggedIn && !testMode) return { id: A.profile.id + '-' + tabId(), name: A.profile.username, color: outfitColor(A.profile) || colorFor(A.profile.id), look: avatarLook(A.profile) };
    if (A && A.loggedIn && testMode) return { id: A.profile.id + '-' + (sessionStorage.getItem('nettest-id') || (sessionStorage.setItem('nettest-id', Math.random().toString(36).slice(2, 6)), sessionStorage.getItem('nettest-id'))), name: A.profile.username, color: colorFor(A.profile.id + sessionStorage.getItem('nettest-id')) };
    if (!testMode) return null;
    let id = sessionStorage.getItem('nettest-id');
    if (!id) { id = 't' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('nettest-id', id); }
    return { id, name: 'Tester-' + id.slice(1, 5).toUpperCase(), color: colorFor(id) };
  }
  const available = () => !!whoAmI();
  const newCode = () => Array.from({ length: codeLength() }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');

  // ---- Encryption for the public server: a key made from the game + room code ----
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function roomKey(gameId, code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(gameId + ':' + code), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('forge-arcade-rooms-v1'), iterations: 100000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function roomTopic(gameId, code) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('topic:' + gameId + ':' + code)));
    return 'forge-arcade/v1/' + [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function loadMqtt() {
    if (window.mqtt) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = MQTT_JS; s.onload = resolve; s.onerror = () => reject(new Error("Couldn't load multiplayer. Check your internet connection."));
      document.head.appendChild(s);
    });
  }

  // ---- Connections: Supabase Realtime, or a same-computer test channel ----
  // Public beta server: messages are encrypted; players appear by sending "hello" every second
  function connectPublic(gameId, code, me, onMessage, onPeers, onStatus) {
    const peers = new Map([[me.id, { ...me, joined: Date.now(), seen: Date.now() }]]);
    const report = () => onPeers([...peers.values()]);
    let client = null, topic = null, key = null, closed = false, timer = null;
    const sendRaw = async (e, d) => {
      if (!client || !client.connected) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ e, d, from: me.id })));
      client.publish(topic, b64(iv) + '.' + b64(data), { qos: 0 });
    };
    const open = (serverIndex) => {
      if (closed) return;
      const url = PUBLIC_SERVERS[serverIndex % PUBLIC_SERVERS.length];
      let connectedOnce = false;
      client = window.mqtt.connect(url, { clientId: 'fa_' + Math.random().toString(36).slice(2, 12), clean: true, keepalive: 30, reconnectPeriod: 2000, connectTimeout: 8000 });
      client.on('connect', () => { connectedOnce = true; client.subscribe(topic, { qos: 0 }); onStatus('online'); sendRaw('hello', peers.get(me.id)); });
      client.on('offline', () => onStatus('trouble'));
      client.on('error', () => onStatus('trouble'));
      // If the first server can't be reached at all, try the next one
      setTimeout(() => { if (!closed && !connectedOnce) { client.end(true); open(serverIndex + 1); } }, 9000);
      client.on('message', async (t, payload) => {
        try {
          const [iv, data] = String(payload).split('.');
          const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(data));
          const msg = JSON.parse(dec.decode(plain));
          if (msg.from === me.id) return;   // my own message coming back
          if (msg.e === 'hello' || msg.e === 'bye') {
            if (msg.e === 'bye') peers.delete(msg.d.id); else peers.set(msg.d.id, { ...msg.d, seen: Date.now() });
            report();
            return;
          }
          onMessage(msg.e, msg.d);
        } catch (err) { /* not for us, or damaged */ }
      });
    };
    (async () => {
      try {
        onStatus('connecting');
        [key, topic] = await Promise.all([roomKey(gameId, code), roomTopic(gameId, code), loadMqtt()]);
        open(0);
        timer = setInterval(() => {
          sendRaw('hello', peers.get(me.id));
          for (const [id, p] of peers) if (id !== me.id && Date.now() - p.seen > 5000) peers.delete(id);
          report();
        }, 1000);
        report();
      } catch (err) { onStatus('failed', err.message); }
    })();
    return {
      send: (e, d) => sendRaw(e, d),
      leave: () => {
        closed = true;
        clearInterval(timer);
        if (client) sendRaw('bye', { id: me.id }).finally(() => setTimeout(() => client.end(true), 150));
      },
    };
  }

  function connect(gameId, code, me, onMessage, onPeers, onStatus = () => {}) {
    const A = window.ForgeAccount;
    if (A && A.online && A.client && !testMode) {
      const ch = A.client.channel(`forge-${gameId}-${code}`, { config: { broadcast: { self: false }, presence: { key: me.id } } });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => onMessage(payload.e, payload.d));
      ch.on('presence', { event: 'sync' }, () => onPeers(Object.values(ch.presenceState()).map((list) => list[0])));
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ ...me, joined: Date.now() }); });
      return { send: (e, d) => ch.send({ type: 'broadcast', event: 'm', payload: { e, d } }), leave: () => A.client.removeChannel(ch) };
    }
    if (!testMode) return connectPublic(gameId, code, me, onMessage, onPeers, onStatus);
    // Test mode: tabs on this computer talk through a BroadcastChannel
    const bc = new BroadcastChannel(`forge-net-${gameId}-${code}`);
    const peers = new Map([[me.id, { ...me, joined: Date.now(), seen: Date.now() }]]);
    const report = () => onPeers([...peers.values()]);
    bc.onmessage = ({ data }) => {
      if (data.e === 'hello' || data.e === 'bye') {
        if (data.e === 'bye') peers.delete(data.d.id);
        else peers.set(data.d.id, { ...data.d, seen: Date.now() });
        report();
        return;
      }
      onMessage(data.e, data.d);
    };
    const hello = () => bc.postMessage({ e: 'hello', d: peers.get(me.id) });
    hello();
    const timer = setInterval(() => {
      hello();
      for (const [id, p] of peers) if (id !== me.id && Date.now() - p.seen > 4000) peers.delete(id);
      report();
    }, 1000);
    setTimeout(report, 50);
    return {
      send: (e, d) => bc.postMessage({ e, d }),
      leave: () => { clearInterval(timer); bc.postMessage({ e: 'bye', d: { id: me.id } }); bc.close(); },
    };
  }

  // ---- The lobby (shown over the game area on the play page) ----
  function lobby({ game, frame, panel, startGame, playSolo }) {
    let conn = null, code = null, me = null, peers = [], inGame = false, gamePlayers = [], status = '', statusWhy = '';
    const $ = (sel) => panel.querySelector(sel);
    const hostOf = () => [...peers].sort((a, b) => (a.joined - b.joined) || (a.id < b.id ? -1 : 1))[0];
    const amHost = () => { const h = hostOf(); return h && me && h.id === me.id; };
    const toGame = (msg) => { if (frame.contentWindow) frame.contentWindow.postMessage(msg, '*'); };

    function show(html) { panel.hidden = false; panel.innerHTML = html; }
    function choose() {
      show(`<div class="lb-card"><h2></h2><p>How do you want to play?</p>
        <div class="lb-choice"><button class="btn" id="lb-solo" type="button">Solo</button><button class="btn" id="lb-multi" type="button">Multiplayer</button></div>
        <p class="lb-note" id="lb-why"></p></div>`);
      $('h2').textContent = 'Play ' + game.title;
      $('#lb-solo').onclick = () => { panel.hidden = true; playSolo(); };
      if (!available()) {
        $('#lb-multi').disabled = true;
        $('#lb-why').textContent = 'Log in to play multiplayer.';
      } else $('#lb-multi').onclick = multiMenu;
      $('#lb-solo').focus();
    }
    function multiMenu() {
      show(`<div class="lb-card"><h2>Multiplayer${publicBeta() ? ' <span class="lb-beta">Beta</span>' : ''}</h2><p>Make a room and share its code, or type a friend's code to join. Up to ${MAX_PLAYERS} players.</p>
        <button class="btn" id="lb-create" type="button">Create a room</button>
        <form class="lb-join" id="lb-joinform"><input id="lb-code" maxlength="${codeLength()}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" aria-label="Room code"><button class="btn ghost" type="submit">Join</button></form>
        <p class="lb-error" id="lb-err" role="alert"></p>
        ${publicBeta() ? '<p class="lb-note">Beta: online multiplayer uses a free public server, so it may sometimes be slow or not work. Everything sent is scrambled with your room code.</p>' : ''}
        <button class="lb-back" id="lb-back" type="button">← Back</button></div>`);
      $('#lb-create').onclick = () => join(newCode(), true);
      $('#lb-joinform').onsubmit = (e) => {
        e.preventDefault();
        const c = $('#lb-code').value.trim().toUpperCase();
        if (!new RegExp(`^[A-Z]{${codeLength()}}$`).test(c)) { $('#lb-err').textContent = `Room codes are ${codeLength()} letters.`; return; }
        join(c, false);
      };
      $('#lb-back').onclick = choose;
    }
    function join(c, creating) {
      me = whoAmI();
      code = c;
      peers = [];
      status = 'connecting';
      conn = connect(game.id, code, me, onMessage, (list) => { peers = list; checkFull(creating); room(); }, (st, why) => { status = st; statusWhy = why || ''; room(); });
      room();
    }
    let fullChecked = false;
    function checkFull(creating) {
      if (fullChecked || creating) return;
      fullChecked = true;
      const order = [...peers].sort((a, b) => a.joined - b.joined).map((p) => p.id);
      if (order.indexOf(me.id) >= MAX_PLAYERS) { leave(); multiMenu(); $('#lb-err').textContent = 'That room is full.'; }
    }
    function room() {
      if (inGame) return;
      const host = hostOf();
      const statusText = { connecting: '⏳ Connecting…', online: '🟢 Connected', trouble: '🟠 Connection trouble, retrying…', failed: '🔴 ' + (statusWhy || "Couldn't connect") }[status] || '';
      show(`<div class="lb-card"><p class="lb-label">Room code</p><div class="lb-code"></div><p class="lb-share">Tell your friends this code so they can join.</p>
        ${statusText ? `<p class="lb-status">${statusText}</p>` : ''}
        <ul class="lb-players"></ul>
        <div class="lb-host" id="lb-host"></div>
        <button class="lb-back" id="lb-leave" type="button">Leave room</button></div>`);
      $('.lb-code').textContent = code;
      $('.lb-players').innerHTML = peers.map(() => '<li><i></i><span></span></li>').join('') || '<li>Connecting…</li>';
      [...$('.lb-players').querySelectorAll('li')].forEach((li, i) => {
        if (!peers[i]) return;
        li.querySelector('i').style.background = peers[i].color;
        li.querySelector('span').textContent = peers[i].name + (host && peers[i].id === host.id ? ' 👑 host' : '') + (peers[i].id === me.id ? ' (you)' : '');
      });
      if (amHost()) {
        $('#lb-host').innerHTML = (game.modes ? `<label>Difficulty <select id="lb-mode">${game.modes.map((m) => `<option value="${m}">${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select></label>` : '') +
          `<button class="btn" id="lb-start" type="button">Start game</button><p class="lb-note">${peers.length < 2 ? 'Waiting for friends to join… you can also start on your own.' : peers.length + ' players ready.'}</p>`;
        if (game.modes) $('#lb-mode').value = lobby.lastMode || game.modes[1] || game.modes[0];
        $('#lb-start').onclick = () => {
          const mode = game.modes ? $('#lb-mode').value : null;
          lobby.lastMode = mode;
          const start = { seed: Math.floor(Math.random() * 2 ** 31), mode, startAt: Date.now() + 4000, players: peers.map(({ id, name, color, look }) => ({ id, name, color, look })) };
          conn.send('start', start);
          begin(start);
        };
      } else {
        $('#lb-host').innerHTML = '<p class="lb-note"></p>';
        $('#lb-host p').textContent = host ? `Waiting for ${host.name} to start the game…` : 'Connecting…';
      }
      $('#lb-leave').onclick = () => { leave(); choose(); };
    }
    function begin(start) {
      debug.last = start;
      inGame = true;
      gamePlayers = start.players;
      panel.hidden = true;
      startGame(() => toGame({ type: 'forgenet:start', ...start, me }));
    }
    function onMessage(e, d) {
      if (e === 'state') debug.received++;
      if (e === 'start' && !inGame && d.players.some((p) => p.id === me.id)) begin(d);
      else if (e === 'state' && inGame) toGame({ type: 'forgenet:state', id: d.id, state: d.state });
      else if (e === 'finish' && inGame) toGame({ type: 'forgenet:finish', id: d.id, result: d.result });
    }
    // Messages from my game → everyone
    addEventListener('message', (ev) => {
      if (ev.source !== frame.contentWindow || !ev.data || !conn) return;
      const t = ev.data.type;
      if (t === 'forgenet:state') { conn.send('state', { id: me.id, state: ev.data.state }); debug.sent++; }
      else if (t === 'forgenet:finish') conn.send('finish', { id: me.id, result: ev.data.result });
      else if (t === 'forgenet:lobby') { inGame = false; frame.removeAttribute('src'); room(); }
    });
    // Tell my game when someone leaves mid-game
    let lastIds = [];
    setInterval(() => {
      if (!inGame) { lastIds = peers.map((p) => p.id); return; }
      const ids = peers.map((p) => p.id);
      lastIds.filter((id) => !ids.includes(id) && gamePlayers.some((p) => p.id === id)).forEach((id) => toGame({ type: 'forgenet:leave', id }));
      lastIds = ids;
    }, 1000);
    function leave() { if (conn) conn.leave(); conn = null; code = null; peers = []; inGame = false; fullChecked = false; }
    addEventListener('pagehide', leave);
    choose();
    return { leave };
  }

  window.ForgeNet = { lobby, available, testMode, MAX_PLAYERS, debug };
})();
