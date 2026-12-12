// Forge Arcade accounts (like Roblox): username + password + birthday, no email.
// Works once config.js has the Supabase details. Until then, Forge Arcade runs without accounts.
(() => {
  'use strict';
  const cfg = window.FORGE_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
  const listeners = [];
  let client = null;
  let profile = null;

  // Players never give an email. Supabase needs one behind the scenes, so each username gets a private placeholder.
  const emailFor = (username) => `${username.toLowerCase()}@players.forge-arcade.app`;
  const USERNAME = /^[A-Za-z0-9_]{3,20}$/;
  const BANNED = ['admin', 'moderator', 'forgeengine', 'forge_engine', 'official', 'staff', 'support'];

  function ageFrom(birthdate) {
    const [y, m, d] = String(birthdate).split('-').map(Number);
    if (!y || !m || !d) return NaN;
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return age;
  }
  const emit = () => listeners.forEach((fn) => { try { fn(profile); } catch (e) { /* ignore */ } });

  function loadLibrary() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SUPABASE_JS;
      s.onload = resolve;
      s.onerror = () => reject(new Error("Couldn't reach the account server. Check your internet connection."));
      document.head.appendChild(s);
    });
  }
  async function loadProfile() {
    const { data: { session } } = await client.auth.getSession();
    if (!session) { profile = null; return null; }
    const { data, error } = await client.from('profiles').select('*').eq('id', session.user.id).single();
    profile = error ? null : data;
    return profile;
  }
  const friendly = (error) => {
    const m = (error && (error.message || error.error_description)) || String(error);
    if (/invalid login credentials/i.test(m)) return "That username and password don't match.";
    if (/already registered|already exists|duplicate/i.test(m)) return 'That username is taken. Try another one.';
    if (/password/i.test(m) && /6|8|short|weak/i.test(m)) return 'Choose a longer password (at least 8 characters).';
    if (/fetch|network/i.test(m)) return "Couldn't reach the account server. Check your internet connection.";
    return m;
  };

  const ready = (async () => {
    if (!configured) return null;
    try {
      await loadLibrary();
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
      await loadProfile();
      client.auth.onAuthStateChange(() => { loadProfile().then(emit); });
    } catch (e) { console.warn(e); }
    emit();
    return profile;
  })();

  window.ForgeAccount = {
    configured,
    ready,
    get profile() { return profile; },
    get loggedIn() { return !!profile; },
    get client() { return client; },
    age: () => (profile ? ageFrom(profile.birthdate) : NaN),
    ageFrom,
    onChange(fn) { listeners.push(fn); },
    // Checks a username before signing up. Returns an error message, or '' if it's fine.
    async checkUsername(name) {
      if (!USERNAME.test(name)) return 'Usernames are 3–20 letters, numbers or _ (no spaces).';
      if (BANNED.some((b) => name.toLowerCase().includes(b))) return "That username isn't allowed. Try another one.";
      if (!client) return '';
      const { data, error } = await client.rpc('username_available', { name });
      if (error) return friendly(error);
      return data ? '' : 'That username is taken. Try another one.';
    },
    async signUp({ username, password, birthdate, gender = '' }) {
      await ready;
      if (!client) throw new Error('Accounts are not switched on yet.');
      const problem = await this.checkUsername(username);
      if (problem) throw new Error(problem);
      if (!password || password.length < 8) throw new Error('Choose a password with at least 8 characters.');
      const age = ageFrom(birthdate);
      if (!(age >= 0 && age <= 120)) throw new Error('Please enter your real birthday.');
      const { data, error } = await client.auth.signUp({ email: emailFor(username), password, options: { data: { username, birthdate, gender: gender === 'girl' || gender === 'boy' ? gender : null } } });
      if (error) throw new Error(friendly(error));
      if (!data.session) throw new Error('Account made, but it needs "Confirm email" switched off in Supabase (see the setup guide).');
      await loadProfile();
      emit();
      return profile;
    },
    async logIn(username, password) {
      await ready;
      if (!client) throw new Error('Accounts are not switched on yet.');
      const { error } = await client.auth.signInWithPassword({ email: emailFor(username.trim()), password });
      if (error) throw new Error(friendly(error));
      await loadProfile();
      emit();
      return profile;
    },
    async logOut() {
      if (client) await client.auth.signOut();
      profile = null;
      emit();
    },
    async refresh() { if (client) { await loadProfile(); emit(); } return profile; },
    // Permanently deletes the player's account and everything in it
    async deleteAccount() {
      const { error } = await client.rpc('delete_my_account');
      if (error) throw new Error(friendly(error));
      await client.auth.signOut();
      profile = null;
      emit();
    },
    // ForgeBucks on the server (the server checks every rule)
    async earn(amount) {
      const { data, error } = await client.rpc('earn_forgebucks', { amount });
      if (error) throw new Error(friendly(error));
      await loadProfile(); emit();
      return data || 0;
    },
    async buy(item) {
      const { data, error } = await client.rpc('buy_item', { item });
      if (error) throw new Error(friendly(error));
      await loadProfile(); emit();
      return !!data;
    },
    async equip(item) {
      const { data, error } = await client.rpc('equip_item', { item });
      if (error) throw new Error(friendly(error));
      await loadProfile(); emit();
      return !!data;
    },
    // Send players to log in first (only when accounts are switched on)
    async requireLogin() {
      if (!configured) return true;
      await ready;
      if (profile) return true;
      location.href = 'account.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.hash);
      return false;
    },
  };
})();
