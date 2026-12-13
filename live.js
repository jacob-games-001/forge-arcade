// Forge Arcade live stats: how many people are playing each game right now, and how many visits it has had.
//  - "Playing now": each open game page sends a tiny "I'm here" message every 10 seconds through a free
//    public server (the same one Beta multiplayer uses). Only a random number is sent: no names, no accounts.
//  - "Visits": a free public counter (abacus.jasoncameron.dev) counts each time someone opens a game,
//    once per game per visit to the site. Only the game's id is sent.
(() => {
  'use strict';
  const SERVERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
  const MQTT_JS = 'https://cdn.jsdelivr.net/npm/mqtt@5.10.3/dist/mqtt.min.js';
  if (/[?&]statstest\b/.test(location.search)) window.FORGE_STATS_TEST = 1;   // tests use separate counters
  const TOPIC = 'forge-arcade/v1/live' + (window.FORGE_STATS_TEST ? '-test' : '') + '/';
  const COUNTER = 'https://abacus.jasoncameron.dev';
  const NAMESPACE = 'forge-arcade-jg001' + (window.FORGE_STATS_TEST ? '-test' : '');   // (tests use separate counters)
  const HEARTBEAT = 10000, EXPIRE = 25000;
  const VALID_ID = /^[a-z0-9-]{1,40}$/;
  const me = Math.random().toString(36).slice(2, 10);

  const seen = new Map();   // gameId -> Map(visitorId -> last time seen)
  const listeners = [];
  let client = null, connecting = null, playingGame = null, beat = null;

  function loadMqtt() {
    if (window.mqtt) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = MQTT_JS; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  function connect() {
    if (connecting) return connecting;
    connecting = loadMqtt().then(() => new Promise((resolve) => {
      let i = 0;
      const open = () => {
        const c = window.mqtt.connect(SERVERS[i % SERVERS.length], { clientId: 'fl_' + Math.random().toString(36).slice(2, 12), clean: true, keepalive: 30, reconnectPeriod: 3000, connectTimeout: 8000 });
        let ok = false;
        c.on('connect', () => { ok = true; client = c; c.subscribe(TOPIC + '#', () => c.publish(TOPIC + '_ping', 'ping', { qos: 0 })); resolve(c); if (playingGame) send(); });
        c.on('message', (topic, payload) => {
          const game = topic.slice(TOPIC.length), who = String(payload).slice(0, 20);
          if (game === '_ping') { send(); return; }   // someone just opened the arcade: say we're here
          if (!VALID_ID.test(game) || !/^[a-z0-9]{4,12}(:bye)?$/.test(who)) return;
          if (!seen.has(game)) seen.set(game, new Map());
          if (who.endsWith(':bye')) seen.get(game).delete(who.slice(0, -4));
          else seen.get(game).set(who, Date.now());
          tell();
        });
        setTimeout(() => { if (!ok) { c.end(true); i++; open(); } }, 9000);
      };
      open();
    })).catch(() => null);
    return connecting;
  }
  function counts() {
    const out = {}, now = Date.now();
    for (const [game, people] of seen) {
      for (const [who, t] of people) if (now - t > EXPIRE) people.delete(who);
      out[game] = people.size;
    }
    return out;
  }
  function tell() { const c = counts(); listeners.forEach((fn) => fn(c)); }
  function send(bye) { if (client && client.connected && playingGame) client.publish(TOPIC + playingGame, bye ? me + ':bye' : me, { qos: 0 }); }

  // ---- Visits ----
  async function counter(path) {
    try {
      const r = await fetch(`${COUNTER}/${path}`, { cache: 'no-store' });
      if (r.status === 404) return 0;
      const d = await r.json();
      return typeof d.value === 'number' ? d.value : null;
    } catch (e) { return null; }
  }

  window.ForgeLive = {
    // Run fn with { gameId: number playing } now and whenever it changes
    watch(fn) {
      listeners.push(fn);
      connect();
      setInterval(tell, 5000);   // drop people who've left
      fn(counts());
    },
    // Call on a game's page: counts you as playing it, and adds one visit
    async playing(gameId) {
      if (!VALID_ID.test(gameId)) return null;
      if (playingGame && playingGame !== gameId) send(true);
      playingGame = gameId;
      clearInterval(beat);
      beat = setInterval(() => send(), HEARTBEAT);
      connect().then(() => send());
      if (!seen.has(gameId)) seen.set(gameId, new Map());
      seen.get(gameId).set(me, Date.now());
      tell();
      // one visit per game each time you come to Forge Arcade
      const key = 'forge-visited-' + gameId;
      let counted = false;
      try { counted = sessionStorage.getItem(key) === '1'; } catch (e) { /* ignore */ }
      const n = await counter((counted ? 'get/' : 'hit/') + NAMESPACE + '/' + gameId);
      if (n !== null && !counted) try { sessionStorage.setItem(key, '1'); } catch (e) { /* ignore */ }
      return n;
    },
    // Visits for a list of games: { gameId: number }
    async visits(ids) {
      const out = {};
      await Promise.all(ids.filter((id) => VALID_ID.test(id)).map(async (id) => { out[id] = await counter('get/' + NAMESPACE + '/' + id); }));
      return out;
    },
  };
  addEventListener('pagehide', () => send(true));
  // keep "me" counted on my own screen
  setInterval(() => { if (playingGame && seen.has(playingGame)) seen.get(playingGame).set(me, Date.now()); }, HEARTBEAT);
})();
