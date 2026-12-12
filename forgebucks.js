// ForgeBucks: Forge Arcade's free play currency.
// Earned by playing games, spent in the ForgeBucks Shop. Never bought with real money.
// Saved in this browser only (no accounts).
(() => {
  'use strict';
  const KEY = 'forgebucks-v1';
  const DAILY_CAP = 10;         // the most a player can earn per day, across all games

  // ---- Pixel art (8×8 grids) ----
  const PAL = { o: '#f77622', y: '#ffd23a', r: '#e43b44', w: '#f4f4f4', b: '#262b44', g: '#8b9bb4', p: '#ff9eb5', c: '#2ce8f5', n: '#63c74d', d: '#c98a10' };
  const pixelSvg = (rows) => '<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">' +
    rows.map((row, y) => [...row].map((ch, x) => (PAL[ch] ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${PAL[ch]}"/>` : '')).join('')).join('') + '</svg>';
  const COIN = pixelSvg(['..yyyy..', '.yddddy.', 'ydyyyydy', 'ydyddydy', 'ydyddydy', 'ydyyyydy', '.yddddy.', '..yyyy..']);
  const ART = {
    flame:  ['...o....', '..oo....', '..ooo.o.', '.oooooo.', '.ooyyoo.', 'ooyyyyoo', 'ooyyyyoo', '.oooooo.'],
    rocket: ['...w....', '..www...', '..wcw...', '..www...', '..www...', '.rwwwr..', '.r.o.r..', '...o....'],
    robot:  ['...r....', '.gggggg.', '.gcggcg.', '.gggggg.', '.gbbbbg.', '..gggg..', '.g.gg.g.', '..g..g..'],
    cat:    ['o.....o.', 'oo...oo.', 'ooooooo.', 'onoooon.', 'ooopooo.', 'ooooooo.', '.ooooo..', '........'],
    ghost:  ['..www...', '.wwwww..', 'wwbwbww.', 'wwwwwww.', 'wwwwwww.', 'wwwwwww.', 'w.w.w.w.', '........'],
    crown:  ['........', 'y..y..y.', 'yy.y.yy.', 'yyyyyyy.', 'yryycyy.', 'yyyyyyy.', 'yyyyyyy.', '........'],
  };
  const swatch = (color) => `<svg viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="1" width="6" height="6" fill="${color}"/><rect x="1" y="1" width="6" height="1" fill="#ffffff55"/></svg>`;
  const carIcon = (color) => '<svg viewBox="0 0 8 12" shape-rendering="crispEdges" aria-hidden="true">' +
    `<rect x="1" y="0" width="6" height="12" fill="#121218"/><rect x="2" y="1" width="4" height="10" fill="${color}"/>` +
    '<rect x="2" y="3" width="4" height="2" fill="#9ad1f5"/><rect x="2" y="8" width="4" height="1" fill="#5a8fb8"/>' +
    '<rect x="0" y="2" width="1" height="2" fill="#1a1a24"/><rect x="7" y="2" width="1" height="2" fill="#1a1a24"/><rect x="0" y="8" width="1" height="2" fill="#1a1a24"/><rect x="7" y="8" width="1" height="2" fill="#1a1a24"/></svg>';

  // ---- The shop ----
  // slot: what it replaces. game: which game uses it (sent to the game as Forge.Arcade.items[slot] = value).
  const SHOP = [
    { id: 'avatar-flame', slot: 'avatar', name: 'Flame', price: 0, icon: pixelSvg(ART.flame) },
    { id: 'avatar-rocket', slot: 'avatar', name: 'Rocket', price: 60, icon: pixelSvg(ART.rocket) },
    { id: 'avatar-cat', slot: 'avatar', name: 'Cat', price: 90, icon: pixelSvg(ART.cat) },
    { id: 'avatar-robot', slot: 'avatar', name: 'Robot', price: 120, icon: pixelSvg(ART.robot) },
    { id: 'avatar-ghost', slot: 'avatar', name: 'Ghost', price: 180, icon: pixelSvg(ART.ghost) },
    { id: 'avatar-crown', slot: 'avatar', name: 'Crown', price: 500, icon: pixelSvg(ART.crown) },
    { id: 'theme-ember', slot: 'theme', name: 'Ember', price: 0, icon: swatch('#ff7a2f'), colors: ['#ff7a2f', '#e0591a'] },
    { id: 'theme-ocean', slot: 'theme', name: 'Ocean', price: 150, icon: swatch('#2ce8f5'), colors: ['#2ce8f5', '#12b5c4'] },
    { id: 'theme-forest', slot: 'theme', name: 'Forest', price: 150, icon: swatch('#63c74d'), colors: ['#63c74d', '#3e8948'] },
    { id: 'theme-neon', slot: 'theme', name: 'Neon', price: 300, icon: swatch('#ff4fd8'), colors: ['#ff4fd8', '#c81fb0'] },
    { id: 'paint-red', slot: 'pixel-highway-paint', game: 'Pixel Highway', name: 'Racing Red', price: 0, icon: carIcon('#e43b44'), value: '#e43b44' },
    { id: 'paint-blue', slot: 'pixel-highway-paint', game: 'Pixel Highway', name: 'Ocean Blue', price: 80, icon: carIcon('#0099db'), value: '#0099db' },
    { id: 'paint-green', slot: 'pixel-highway-paint', game: 'Pixel Highway', name: 'Lime', price: 80, icon: carIcon('#63c74d'), value: '#63c74d' },
    { id: 'paint-midnight', slot: 'pixel-highway-paint', game: 'Pixel Highway', name: 'Midnight', price: 200, icon: carIcon('#262b44'), value: '#262b44' },
    { id: 'paint-gold', slot: 'pixel-highway-paint', game: 'Pixel Highway', name: 'Solid Gold', price: 400, icon: carIcon('#ffd23a'), value: '#ffd23a' },
  ];
  // The old pixel icons are now "buddies" that float next to your avatar (slot name kept so purchases still count)
  SHOP.filter((i) => i.slot === 'avatar').forEach((i) => { i.buddy = true; });
  // Avatar clothes, accessories and boosts (from avatar.js)
  if (window.ForgeAvatar) window.ForgeAvatar.ITEMS.forEach((it) => SHOP.push({ ...it, icon: it.slot === 'boost' ? null : window.ForgeAvatar.itemSvg(it) }));
  const byId = (id) => SHOP.find((i) => i.id === id);

  // ---- Wallet (saved in this browser) ----
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  function fresh() {
    return { balance: 0, total: 0, owned: SHOP.filter((i) => i.price === 0).map((i) => i.id),
      equipped: Object.fromEntries(SHOP.filter((i) => i.price === 0).map((i) => [i.slot, i.id])), daily: '', earned: {} };
  }
  let wallet = fresh();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && typeof saved.balance === 'number') wallet = Object.assign(fresh(), saved);
  } catch (e) { /* storage blocked: ForgeBucks last until the page closes */ }
  const listeners = [];
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(wallet)); } catch (e) { /* ignore */ }
    listeners.forEach((fn) => fn(wallet));
    render();
  }

  // With accounts switched on, ForgeBucks live on the server (in the player's account).
  // Without accounts, they're kept in this browser like before.
  const ACC = window.ForgeAccount;
  const online = !!(ACC && ACC.configured);
  const prof = () => (online ? ACC.profile : null);
  if (online) ACC.onChange(() => { listeners.forEach((fn) => fn(wallet)); render(); });

  const ForgeBucks = {
    SHOP, COIN, DAILY_CAP, online,
    get balance() { return online ? (prof() ? prof().forgebucks : 0) : wallet.balance; },
    get wallet() { return wallet; },
    owns: (id) => { const it = byId(id); if (it && it.price === 0 && it.slot !== 'boost') return true; return online ? !!prof() && prof().owned.includes(id) : wallet.owned.includes(id); },
    boosts: (id) => ((online && prof() && prof().boosts) || {})[id] || 0,
    async useBoost(id) { if (!online || !prof()) return false; try { return await ACC.useBoost(id); } catch (e) { return false; } },
    isEquipped: (id) => {
      const i = byId(id);
      if (!i) return false;
      return (online ? (prof() ? prof().equipped : {}) : wallet.equipped)[i.slot] === id;
    },
    onChange(fn) { listeners.push(fn); },
    // Called when a game sends ForgeBucks. Resolves to how many were actually added.
    async earn(gameId, amount) {
      if (online) { if (!prof()) return 0; try { return await ACC.earn(amount); } catch (e) { return 0; } }
      return this.earnLocal(gameId, amount);
    },
    earnLocal(gameId, amount) {
      const n = Math.max(0, Math.min(50, Math.floor(amount) || 0));
      const day = today();
      if (!wallet.earned[day]) wallet.earned = { [day]: {} };   // forget older days
      const sofar = Object.values(wallet.earned[day]).reduce((a, b) => a + b, 0);   // earned today, all games
      const add = Math.max(0, Math.min(n, DAILY_CAP - sofar));
      if (!add) return 0;
      wallet.earned[day][gameId] = (wallet.earned[day][gameId] || 0) + add;
      wallet.balance += add;
      wallet.total += add;
      save();
      return add;
    },
    earnedToday: () => {
      if (online) { const p = prof(); return p && p.earned_day === new Date().toISOString().slice(0, 10) ? p.earned_today : 0; }
      return Object.values(wallet.earned[today()] || {}).reduce((a, b) => a + b, 0);
    },
    async buy(id) {
      if (online) { try { return await ACC.buy(id); } catch (e) { return false; } }
      const item = byId(id);
      if (!item || ForgeBucks.owns(id) || wallet.balance < item.price) return false;
      wallet.balance -= item.price;
      wallet.owned.push(id);
      wallet.equipped[item.slot] = id;
      save();
      return true;
    },
    async equip(id) {
      if (online) { try { return await ACC.equip(id); } catch (e) { return false; } }
      const item = byId(id);
      if (!item || !ForgeBucks.owns(id)) return false;
      wallet.equipped[item.slot] = id;
      save();
      return true;
    },
    // What games receive: { 'pixel-highway-paint': '#ffd23a', ... }
    gameItems() {
      const out = {};
      const eq = online ? (prof() ? prof().equipped : {}) : wallet.equipped;
      for (const [slot, id] of Object.entries(eq)) { const item = byId(id); if (item && item.game) out[slot] = item.value; }
      out.boosts = online && prof() ? { ...(prof().boosts || {}) } : {};
      return out;
    },
  };
  window.ForgeBucks = ForgeBucks;

  // ---- Page: theme colour + balance in the header ----
  const equippedNow = () => (online ? (prof() ? prof().equipped : {}) : wallet.equipped);
  function applyTheme() {
    const t = byId(equippedNow().theme) || byId('theme-ember');
    document.documentElement.style.setProperty('--ember', t.colors[0]);
    document.documentElement.style.setProperty('--ember-dark', t.colors[1]);
  }
  function render() {
    applyTheme();
    const nav = document.querySelector('header nav');
    if (!nav) return;
    let pill = document.getElementById('fb-pill');
    if (!pill) {
      pill = document.createElement('a');
      pill.id = 'fb-pill';
      pill.className = 'fb-pill';
      pill.href = 'shop.html';
      nav.after(pill);
    }
    const avatar = byId(equippedNow().avatar) || byId('avatar-flame');
    if (online && !prof()) {
      // Accounts on, but not logged in
      pill.href = 'account.html';
      pill.title = 'Log in or sign up';
      pill.innerHTML = '<b>Log in</b>';
      return;
    }
    pill.href = online ? 'account.html' : 'shop.html';
    pill.title = online ? 'Your account' : 'Your ForgeBucks: open the shop';
    const face = window.ForgeAvatar && online ? window.ForgeAvatar.headSvg(equippedNow()) : avatar.icon;
    pill.innerHTML = `<span class="fb-avatar">${face}</span>${online ? '<span class="fb-name"></span>' : ''}<span class="fb-coin">${COIN}</span><b></b>`;
    if (online) pill.querySelector('.fb-name').textContent = prof().username;
    pill.querySelector('b').textContent = ForgeBucks.balance.toLocaleString();
  }
  applyTheme();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render); else render();

  // Small pop-up message (e.g. "+5 ForgeBucks")
  ForgeBucks.toast = (text) => {
    let box = document.getElementById('fb-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'fb-toasts'; box.setAttribute('aria-live', 'polite'); document.body.append(box); }
    const t = document.createElement('div');
    t.className = 'fb-toast';
    t.innerHTML = `<span class="fb-coin">${COIN}</span><span></span>`;
    t.lastChild.textContent = text;
    box.append(t);
    setTimeout(() => t.classList.add('out'), 2200);
    setTimeout(() => t.remove(), 2700);
  };
})();
