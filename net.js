// Forge Arcade multiplayer rooms: the Solo / Multiplayer choice, room codes, the lobby, and
// passing messages between the players' games. Uses Supabase Realtime once accounts are switched on.
// Add ?nettest to the address to try it with two tabs on the same computer.
(() => {
  'use strict';
  const MAX_PLAYERS = 6;
  const COLORS = ['#ff5a4a', '#2ce8f5', '#ffd23a', '#63c74d', '#b55dff', '#ff8ad8'];
  const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const testMode = /[?&]nettest\b/.test(location.search);
  const debug = { last: null, sent: 0, received: 0 };   // for testing

  function colorFor(id) {
    let h = 0;
    for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function whoAmI() {
    const A = window.ForgeAccount;
    if (A && A.online && A.loggedIn) return { id: A.profile.id, name: A.profile.username, color: colorFor(A.profile.id) };
    if (A && A.loggedIn && testMode) return { id: A.profile.id + '-' + (sessionStorage.getItem('nettest-id') || (sessionStorage.setItem('nettest-id', Math.random().toString(36).slice(2, 6)), sessionStorage.getItem('nettest-id'))), name: A.profile.username, color: colorFor(A.profile.id + sessionStorage.getItem('nettest-id')) };
    if (!testMode) return null;
    let id = sessionStorage.getItem('nettest-id');
    if (!id) { id = 't' + Math.random().toString(36).slice(2, 8); sessionStorage.setItem('nettest-id', id); }
    return { id, name: 'Tester-' + id.slice(1, 5).toUpperCase(), color: colorFor(id) };
  }
  const available = () => !!whoAmI();
  const newCode = () => Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');

  // ---- Connections: Supabase Realtime, or a same-computer test channel ----
  function connect(gameId, code, me, onMessage, onPeers) {
    const A = window.ForgeAccount;
    if (A && A.online && A.client && !testMode) {
      const ch = A.client.channel(`forge-${gameId}-${code}`, { config: { broadcast: { self: false }, presence: { key: me.id } } });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => onMessage(payload.e, payload.d));
      ch.on('presence', { event: 'sync' }, () => onPeers(Object.values(ch.presenceState()).map((list) => list[0])));
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ ...me, joined: Date.now() }); });
      return { send: (e, d) => ch.send({ type: 'broadcast', event: 'm', payload: { e, d } }), leave: () => A.client.removeChannel(ch) };
    }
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
    let conn = null, code = null, me = null, peers = [], inGame = false, gamePlayers = [];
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
        $('#lb-why').textContent = (window.ForgeAccount && window.ForgeAccount.online)
          ? 'Log in to play multiplayer.'
          : 'Online multiplayer is coming soon. It needs online accounts, which work on every device.';
      } else $('#lb-multi').onclick = multiMenu;
      $('#lb-solo').focus();
    }
    function multiMenu() {
      show(`<div class="lb-card"><h2>Multiplayer</h2><p>Make a room and share its code, or type a friend's code to join. Up to ${MAX_PLAYERS} players.</p>
        <button class="btn" id="lb-create" type="button">Create a room</button>
        <form class="lb-join" id="lb-joinform"><input id="lb-code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="CODE" aria-label="Room code"><button class="btn ghost" type="submit">Join</button></form>
        <p class="lb-error" id="lb-err" role="alert"></p>
        <button class="lb-back" id="lb-back" type="button">← Back</button></div>`);
      $('#lb-create').onclick = () => join(newCode(), true);
      $('#lb-joinform').onsubmit = (e) => {
        e.preventDefault();
        const c = $('#lb-code').value.trim().toUpperCase();
        if (!/^[A-Z]{4}$/.test(c)) { $('#lb-err').textContent = 'Room codes are 4 letters.'; return; }
        join(c, false);
      };
      $('#lb-back').onclick = choose;
    }
    function join(c, creating) {
      me = whoAmI();
      code = c;
      peers = [];
      conn = connect(game.id, code, me, onMessage, (list) => { peers = list; checkFull(creating); room(); });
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
      show(`<div class="lb-card"><p class="lb-label">Room code</p><div class="lb-code"></div><p class="lb-share">Tell your friends this code so they can join.</p>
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
          const start = { seed: Math.floor(Math.random() * 2 ** 31), mode, startAt: Date.now() + 4000, players: peers.map(({ id, name, color }) => ({ id, name, color })) };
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
