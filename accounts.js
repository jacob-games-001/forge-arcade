// Forge Arcade device profiles with optional encrypted sync in cloud-accounts.js.
(() => {
  'use strict';
  const cfg = window.FORGE_CONFIG || {};
  const ONLINE = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
  // Letters, numbers and these symbols: - _ . / ! ? @ # $ & * + = ~ ^  (no spaces), with at least one letter or number
  const USERNAME = /^(?=.*[A-Za-z0-9])[A-Za-z0-9_.\/!?@#$&*+=~^-]{3,20}$/;
  const BANNED = ['admin', 'moderator', 'forgeengine', 'forge_engine', 'official', 'staff', 'support'];
  const FREE_ITEMS = ['avatar-flame', 'theme-ember', 'paint-red'];
  // Gift codes: scrambled code -> ForgeBucks. Each account can use each code once.
  const GIFT_CODES = {
    '93ec5d6ca74dbabcafb0a20fa39f19beb926fce94dd4a570b221a77c6cf6f617': 3000,
  };
  // ---- Player-to-player gifts ----
  // A gift code holds: amount (2 bytes), a random id (4), who it's for (3) and a check (3),
  // written with 32 easy-to-read letters and numbers: GIFT-XXXXX-XXXXX-XXXXX-XXXXX
  const GIFT_MAX = 1000;
  const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const sha = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  const forWho = async (name) => (await sha('forge-gift-to:' + String(name).trim().toLowerCase())).slice(0, 3);
  const check = async (bytes) => (await sha('forge-arcade-gift-v1:' + [...bytes].join(','))).slice(0, 3);
  function toB32(bytes) {
    let bits = '', out = '';
    bytes.forEach((b) => { bits += b.toString(2).padStart(8, '0'); });
    bits = bits.padEnd(100, '0');
    for (let i = 0; i < 100; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
    return 'GIFT-' + out.match(/.{5}/g).join('-');
  }
  function fromB32(code) {
    const letters = code.replace(/^GIFT/, '').replace(/[^A-Z0-9]/g, '');
    if (letters.length !== 20 || [...letters].some((c) => !B32.includes(c))) return null;
    let bits = '';
    for (const c of letters) bits += B32.indexOf(c).toString(2).padStart(5, '0');
    return Uint8Array.from({ length: 12 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  }
  async function makeGiftCode(to, amount) {
    const b = new Uint8Array(12);
    b[0] = amount >> 8; b[1] = amount & 255;
    crypto.getRandomValues(b.subarray(2, 6));
    b.set(await forWho(to), 6);
    b.set(await check(b.slice(0, 9)), 9);
    return toB32(b);
  }
  async function readGiftCode(code, myName) {
    const b = fromB32(code);
    if (!b) return null;
    const ok = (await check(b.slice(0, 9))).every((v, i) => v === b[9 + i]);
    if (!ok) return null;
    const mine = (await forWho(myName)).every((v, i) => v === b[6 + i]);
    return { amount: (b[0] << 8) | b[1], id: 'gift:' + [...b.slice(2, 6)].join('.'), mine };
  }
  const FREE_EQUIPPED = { avatar: 'avatar-flame', theme: 'theme-ember', 'pixel-highway-paint': 'paint-red', ...((window.ForgeAvatar && window.ForgeAvatar.DEFAULT_LOOK) || {}) };

  const listeners = [];
  let profile = null;

  function ageFrom(birthdate) {
    const [y, m, d] = String(birthdate).split('-').map(Number);
    if (!y || !m || !d) return NaN;
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    return age;
  }

  const emit = () => listeners.forEach((fn) => { try { fn(profile); } catch (e) { /* ignore */ } });
  const cleanGender = (g) => (g === 'girl' || g === 'boy' ? g : null);
  function checkForm({ username, password, birthdate }) {
    if (!USERNAME.test(username || '')) return 'Usernames are 3–20 letters, numbers and symbols like - _ . / ! (no spaces), with at least one letter or number.';
    if (BANNED.some((b) => username.toLowerCase().includes(b))) return "That username isn't allowed. Try another one.";
    if (!password || password.length < 8) return 'Choose a password with at least 8 characters.';
    const age = ageFrom(birthdate);
    if (!(age >= 0 && age <= 120)) return 'Please enter your real birthday.';
    return '';
  }

  // =================================================================
  // Device accounts
  // =================================================================
  function deviceBackend() {
    const KEY = 'forge-accounts-v1';
    let store = { users: {}, current: null };
    try { store = Object.assign(store, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* storage blocked */ }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } };
    const key = (name) => String(name || '').trim().toLowerCase();
    const enc = new TextEncoder();
    const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    async function hash(password, salt) {
      const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 120000 }, base, 256);
      return hex(bits);
    }
    const load = () => {
      profile = store.current && store.users[store.current] ? store.users[store.current].profile : null;
      if (profile) { for (const [slot, id] of Object.entries(FREE_EQUIPPED)) if (!profile.equipped[slot]) profile.equipped[slot] = id; profile.boosts = profile.boosts || {}; }
    };
    load();
    const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
    function currentWallet(owner) {
      const latest = JSON.parse(localStorage.getItem(KEY));
      const user = latest?.users?.[latest.current];
      if (!owner || user?.profile.id !== owner || profile?.id !== owner) throw Error('Profile changed');
      store = latest; load();
      return user.profile;
    }
    function persistWallet() {
      localStorage.setItem(KEY, JSON.stringify(store));
      emit();
    }
    async function updateWallet(owner, action, details) {
      const p = currentWallet(owner);
      if (!p.packKey && action==='studio-list')return {owned:[]};
      if (!p.packKey && !['checkout','join','studio-buy'].includes(action)) return {credited: 0};
      if (!p.packKey) {
        p.packKey = randomHex(32);
        persistWallet();
      }
      const secret = p.packKey;
      const r = await fetch('https://forge-download.sbmgp57t9d.workers.dev/forge-bucks', {
        method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: {'Content-Type':'application/json'}, body: JSON.stringify({...details, action, secret}),
        signal: AbortSignal.timeout(15000)
      });
      if (r.status===409&&action==='studio-buy')throw Error('Studio price changed');
      if (!r.ok) throw Error('Wallet unavailable');
      const result = action==='studio-download' ? await r.blob() : await r.json();
      const fresh = currentWallet(owner);
      if (fresh.packKey !== secret) throw Error('Wallet changed');
      if(action==='studio-download'){
        if(result.type!=='application/zip')throw Error('Invalid file');
        return result;
      }
      if(action==='studio-list'||(action==='studio-buy'&&result.owned))return result;
      if(['lounge','rank'].includes(action))return result;
      if(action==='preview')return result.preview;
      if (['checkout','join','island','studio-buy'].includes(action)) {
        const url = new URL(result.url);
        if (url.origin !== 'https://buy.stripe.com') throw Error('Checkout unavailable');
        return url.href;
      }
      if (!Number.isSafeInteger(result.balance) || result.balance < 0 || !Array.isArray(result.grants)) throw Error('Bad wallet response');
      fresh.packBalance = result.balance;
      fresh.plus=result.plus||null;
      if(!(fresh.plus?.until>Date.now()/1000))delete fresh.equipped.plusSuit;
      if(!fresh.plus?.editions?.includes(fresh.equipped.plusBag))delete fresh.equipped.plusBag;
      for(const slot of ['halo','wings'])if(!fresh.plus?.drops?.includes(fresh.equipped[slot]))delete fresh.equipped[slot];
      if(!fresh.plus?.crests?.includes(fresh.equipped.crest))delete fresh.equipped.crest;
      fresh.packReceipts ||= [];
      const seen = new Set(fresh.packReceipts);
      for (const grant of result.grants) {
        if (seen.has(grant.receipt)) continue;
        const it = window.ForgeBucks?.SHOP.find(i=>i.id===grant.item);
        if (!it) continue;
        fresh.forgebucks = Math.max(0, fresh.forgebucks - grant.free);
        if (it.slot === 'boost') fresh.boosts[it.id]=(fresh.boosts[it.id]||0)+(it.uses||1);
        else {
          if (!fresh.owned.includes(it.id)) fresh.owned.push(it.id);
          fresh.equipped[it.slot]=it.id;
        }
        fresh.packReceipts.push(grant.receipt);
        seen.add(grant.receipt);
      }
      if (fresh.pendingPackSpend && seen.has(fresh.pendingPackSpend.receipt)) delete fresh.pendingPackSpend;
      persistWallet();
      return result;
    }
    const withWallet = fn => navigator.locks?.request ? navigator.locks.request('forge-wallet',fn) : fn();
    window.addEventListener('storage', e=>{
      if (e.key === KEY && e.newValue) {
        const latest=JSON.parse(e.newValue);
        if (latest.current===store.current && latest.users?.[latest.current]?.profile?.packKey) {
          store=latest;load();emit();
        }
      }
    });
    const mine = () => store.users[store.current];
    const touch = () => { mine().profile.updated_at = new Date().toISOString(); save(); load(); emit(); };
    // Code format: "FA1-" + base64(JSON) + "-" + checksum
    const checksum = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(36); };
    return {
      mode: 'device',
      ready: Promise.resolve(),
      client: null,
      async confirmLocalPassword(password) {
        const u=mine();
        return !!u && await hash(password,u.salt)===u.hash;
      },
      applyCloudProfile(p) {
        currentWallet(p.id);
        mine().profile={...p,plus:profile.plus,packBalance:profile.packBalance||0};
        load();persistWallet();
      },
      async installCloudProfile(p,password) {
        const name=key(p.username),salt=randomHex(12);
        const verifier=await hash(password,salt);
        const latest=JSON.parse(localStorage.getItem(KEY)||'{"users":{}}');
        if(latest.users[name])throw Error('This device already has a profile with that name.');
        latest.users[name]={salt,hash:verifier,profile:p};latest.current=name;
        localStorage.setItem(KEY,JSON.stringify(latest));
        store=latest;load();emit();
      },
      async checkUsername(name) {
        if (!USERNAME.test(name)) return 'Usernames are 3–20 letters, numbers and symbols like - _ . / ! (no spaces), with at least one letter or number.';
        if (BANNED.some((b) => name.toLowerCase().includes(b))) return "That username isn't allowed. Try another one.";
        return store.users[key(name)] ? 'That username is already used on this device. Try another one.' : '';
      },
      async signUp({ username, password, birthdate, gender }) {
        const problem = checkForm({ username, password, birthdate }) || (store.users[key(username)] ? 'That username is already used on this device. Try another one.' : '');
        if (problem) throw new Error(problem);
        const salt = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
        const now = new Date().toISOString();
        const p = { id: 'd-' + salt, username, birthdate, gender: cleanGender(gender), forgebucks: 0, owned: FREE_ITEMS.slice(), equipped: { ...FREE_EQUIPPED },
          created_at: now, updated_at: now };
        // Bring along ForgeBucks and items earned on this device before accounts existed (only once)
        try {
          const old = JSON.parse(localStorage.getItem('forgebucks-v1') || 'null');
          if (old && !localStorage.getItem('forgebucks-v1-moved')) {
            p.forgebucks += Math.max(0, old.balance | 0);
            for (const id of old.owned || []) if (!p.owned.includes(id)) p.owned.push(id);
            Object.assign(p.equipped, old.equipped || {});
            localStorage.setItem('forgebucks-v1-moved', username);
            p.moved = Math.max(0, old.balance | 0);
          }
        } catch (e) { /* ignore */ }
        store.users[key(username)] = { salt, hash: await hash(password, salt), profile: p };
        store.current = key(username);
        save(); load(); emit();
        return profile;
      },
      async logIn(username, password) {
        const u = store.users[key(username)];
        if (!u || (await hash(password, u.salt)) !== u.hash) {
          throw new Error(u ? "That username and password don't match." : "There's no account called that on this device. If you made it on another device, use \"I have an account code\".");
        }
        store.current = key(username);
        save(); load(); emit();
        return profile;
      },
      async logOut() { store.current = null; save(); load(); emit(); },
      async refresh() { load(); emit(); return profile; },
      async deleteAccount() { delete store.users[store.current]; store.current = null; save(); load(); emit(); },
      async earn() { return 0; },
      lounge(owner,action,details={}){
        if(!['lounge','rank','drop'].includes(action))throw Error('Unknown lounge action');
        return withWallet(()=>updateWallet(owner,action,details));
      },
      studio(owner,action,file,cents){
        if(!['studio-list','studio-buy','studio-download'].includes(action))throw Error('Unknown action');
        return withWallet(()=>updateWallet(owner,action,{file,cents,adult:action==='studio-buy'}));
      },
      joinPlus(owner){return withWallet(()=>updateWallet(owner,'join',{adult:true}));},
      previewPlus(owner){return withWallet(()=>updateWallet(owner,'preview',{}));},
      plusIsland(owner,ref){return withWallet(()=>updateWallet(owner,'island',{adult:true,ref}));},
      stylePlus(owner,slot,value){
        const p=currentWallet(owner);
        if(['halo','wings'].includes(slot)&&(!value||p.plus?.drops?.includes(value)&&value.startsWith('vip-'+slot+'-')))p.equipped[slot]=value;
        if(slot==='crest'&&(!value||p.plus?.crests?.includes(value)))p.equipped.crest=value;
        if(slot==='plusSuit'&&(!value||p.plus?.until>Date.now()/1000&&['solar','lunar'].includes(value)))p.equipped.plusSuit=value;
        if(slot==='plusBag'&&(!value||p.plus?.editions.includes(value)))p.equipped.plusBag=value;
        touch();
      },
      checkoutPack(units,owner,discount=false) {
        return withWallet(()=>updateWallet(owner,'checkout',{units,adult:true,discount}));
      },
      syncPacks(session) {
        const owner=profile?.id;
        return withWallet(()=>updateWallet(owner,'balance',{session}));
      },
      async buy(item) {
        const owner=profile?.id;
        return withWallet(async()=>{
          const buyer=currentWallet(owner);
          const product=window.ForgeBucks.SHOP.find(i=>i.id===item);
          if(!product||product.price<=0||(product.slot!=='boost'&&buyer.owned.includes(item)))return false;
          const price=window.ForgeBucks.price(product);
          if(buyer.packKey && (buyer.packBalance>0||buyer.pendingPackSpend)){
            if(buyer.pendingPackSpend && buyer.pendingPackSpend.item!==item){
              await updateWallet(owner,'balance',{});
              if(profile.pendingPackSpend)throw Error('Retry previous purchase');
              return false;
            }
            if(!buyer.pendingPackSpend){
              if(buyer.packBalance+buyer.forgebucks<price)return false;
              buyer.pendingPackSpend={item,receipt:randomHex(16),price,units:Math.min(price,buyer.packBalance)};
              persistWallet();
            }
            const pending=buyer.pendingPackSpend;
            const result=await updateWallet(owner,'spend',pending).catch(async err=>{
              if(pending.price===window.ForgeBucks.price(product))throw err;
              return updateWallet(owner,'balance',{});
            });
            if(result.grants.some(g=>g.receipt===pending.receipt))return true;
            delete profile.pendingPackSpend; persistWallet();
            return false;
          }
          return this.buyLocal(item);
        });
      },
      async buyLocal(item) {
        const p = mine().profile, it = (window.ForgeBucks ? window.ForgeBucks.SHOP : []).find((i) => i.id === item);
        const price=it&&window.ForgeBucks.price(it);
        if (!it || p.forgebucks < price) return false;
        if (it.slot === 'boost') {   // boosts: buy more uses any time
          p.forgebucks -= price; p.boosts = p.boosts || {}; p.boosts[item] = (p.boosts[item] || 0) + (it.uses || 1);
          touch();
          return true;
        }
        if (p.owned.includes(item) || it.price === 0) return false;
        p.forgebucks -= price; p.owned.push(item); p.equipped[it.slot] = item;
        touch();
        return true;
      },
      async equip(item) {
        const p = mine().profile, it = (window.ForgeBucks ? window.ForgeBucks.SHOP : []).find((i) => i.id === item);
        if (!it || it.slot === 'boost' || (!p.owned.includes(item) && it.price !== 0)) return false;
        p.equipped[it.slot] = item;
        touch();
        return true;
      },
      async verifyMacStandard(token) {
        const id=mine().profile.id;
        const ref=hex(await crypto.subtle.digest('SHA-256',enc.encode('island-v1:'+id)));
        const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
        const pub=await crypto.subtle.importKey('raw',decode('WDrG3OBH2s1mlSZ7uxo66xdcTB4+m+iWK5EkLFI0A04='),'Ed25519',false,['verify']);
        const ok=await crypto.subtle.verify('Ed25519',pub,decode(token.replace(/\s/g,'')),enc.encode('island-v1:'+ref));
        return ok && mine().profile.id===id;
      },
      async claimIsland(token) {
        const p = mine().profile;
        const [ref, signature, ...extra] = token.replace(/\s/g,'').split('.');
        const expected = 'win_' + hex(await crypto.subtle.digest('SHA-256', enc.encode('island-v1:' + p.id)));
        const deluxe = ref.startsWith('dlx_') || ref.startsWith('upg_') || ref.startsWith('mup_');
        if (extra.length || (ref !== expected && !(deluxe && ref.slice(4) === expected.slice(4))) || !signature) throw Error();
        const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
        const pub = await crypto.subtle.importKey('raw', bytes('WDrG3OBH2s1mlSZ7uxo66xdcTB4+m+iWK5EkLFI0A04='), 'Ed25519', false, ['verify']);
        if (!await crypto.subtle.verify('Ed25519', pub, bytes(signature), enc.encode('island-v1:' + ref))) throw Error();
        const latest = JSON.parse(localStorage.getItem(KEY));
        const current = latest.users[latest.current].profile;
        if (current.id !== p.id || mine().profile !== p || !Number.isSafeInteger(current.forgebucks)) throw Error();
        current.redeemed ||= [];
        const full = 'dlx_' + expected.slice(4);
        // The native Mac game already handles the Standard 1,000.
        const credits = ref.startsWith('mup_') ? [full] : [expected, ...(deluxe ? [full] : [])];
        const due = credits.filter(item => !current.redeemed.includes(item));
        if (!due.length) return false;
        current.redeemed.push(...due);
        current.forgebucks += 1000 * due.length;
        current.updated_at = new Date().toISOString();
        localStorage.setItem(KEY, JSON.stringify(latest));
        store = latest;
        load(); emit();
        return true;
      },
      // Gift codes from Forge Arcade's owner. Only a scrambled (hashed) copy of each code is stored here.
      async redeem(code) {
        const p = mine().profile;
        const clean = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
        if (clean.startsWith('GIFT')) {   // a gift from another player
          const g = await readGiftCode(clean, p.username);
          if (!g || !g.amount || g.amount > GIFT_MAX) throw new Error("That gift code isn't right. Check every letter and try again.");
          if (!g.mine) throw new Error(`That gift is for someone else, not ${p.username}.`);
          p.redeemed = p.redeemed || [];
          if (p.redeemed.includes(g.id)) throw new Error('You already opened this gift.');
          p.redeemed.push(g.id);
          p.forgebucks += g.amount;
          touch();
          return g.amount;
        }
        const data = new TextEncoder().encode('forge-gift-v1:' + clean);
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('');
        const amount = GIFT_CODES[hash];
        if (!amount) throw new Error("That code doesn't work. Check it and try again.");
        p.redeemed = p.redeemed || [];
        if (p.redeemed.includes(hash)) throw new Error('This account has already used that code.');
        p.redeemed.push(hash);
        p.forgebucks += amount;
        touch();
        return amount;
      },
      // Send ForgeBucks to a friend: takes them from you and gives you a code for your friend
      async sendGift(to, amount) {
        const p = mine().profile;
        to = String(to || '').trim();
        amount = Math.floor(+amount);
        if (!USERNAME.test(to)) throw new Error("Type your friend's username exactly.");
        if (to.toLowerCase() === p.username.toLowerCase()) throw new Error("You can't send a gift to yourself.");
        if (!(amount >= 1 && amount <= GIFT_MAX)) throw new Error(`Gifts can be 1 to ${GIFT_MAX.toLocaleString()} ForgeBucks.`);
        if (amount > p.forgebucks) throw new Error('You can gift up to '+p.forgebucks+' ForgeBucks. Purchased credits stay on your profile.');
        const code = await makeGiftCode(to, amount);
        p.forgebucks -= amount;
        p.sentGifts = [{ to, amount, code, at: new Date().toISOString() }, ...(p.sentGifts || [])].slice(0, 20);
        touch();
        return code;
      },
      async useBoost(item) {
        const p = mine().profile;
        if (!p.boosts || !(p.boosts[item] > 0)) return false;
        p.boosts[item]--;
        touch();
        return true;
      },
      // ---- Moving an account to another device ----
      makeCode() {
        const u = mine();
        const body = btoa(unescape(encodeURIComponent(JSON.stringify({ v: 1, salt: u.salt, hash: u.hash, profile: u.profile }))));
        return 'FA1-' + body + '-' + checksum(body);
      },
      async useCode(code, password) {
        const m = /^FA1-([A-Za-z0-9+/=]+)-([a-z0-9]+)$/.exec(String(code).replace(/\s+/g, ''));
        if (!m || checksum(m[1]) !== m[2]) throw new Error("That account code isn't right. Copy the whole code again.");
        let data;
        try { data = JSON.parse(decodeURIComponent(escape(atob(m[1])))); } catch (e) { throw new Error("That account code isn't right. Copy the whole code again."); }
        if (!data.profile || !USERNAME.test(data.profile.username || '')) throw new Error("That account code isn't right.");
        if ((await hash(password, data.salt)) !== data.hash) throw new Error("That password doesn't match this account.");
        const k = key(data.profile.username);
        const here = store.users[k];
        if (here && here.profile.id !== data.profile.id) throw new Error(`A different account called ${data.profile.username} is already on this device.`);
        if(here && localStorage.getItem('forge-sync:'+here.profile.id))throw Error('This account uses cloud sync. Log in with your username and password instead.');
        if(here?.profile.packKey && !data.profile.packKey)throw new Error('This code predates your paid wallet. Use a new account code.');
        store.users[k] = { salt: data.salt, hash: data.hash, profile: data.profile };
        store.current = k;
        save(); load(); emit();
        return profile;
      },
    };
  }

  // =================================================================
  // Online accounts (Supabase)
  // =================================================================
  function onlineBackend() {
    let client = null;
    const emailFor = (username) => 'u' + [...new TextEncoder().encode(username.toLowerCase())].map((b) => b.toString(16).padStart(2, '0')).join('') + '@players.forge-arcade.app';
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
      try {
        await loadLibrary();
        client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
        await loadProfile();
        client.auth.onAuthStateChange(() => { loadProfile().then(emit); });
      } catch (e) { console.warn(e); }
      emit();
    })();
    const rpc = async (name, args) => {
      const { data, error } = await client.rpc(name, args);
      if (error) throw new Error(friendly(error));
      await loadProfile(); emit();
      return data;
    };
    return {
      mode: 'online',
      ready,
      get client() { return client; },
      async checkUsername(name) {
        if (!USERNAME.test(name)) return 'Usernames are 3–20 letters, numbers and symbols like - _ . / ! (no spaces), with at least one letter or number.';
        if (BANNED.some((b) => name.toLowerCase().includes(b))) return "That username isn't allowed. Try another one.";
        if (!client) return '';
        const { data, error } = await client.rpc('username_available', { name });
        if (error) return friendly(error);
        return data ? '' : 'That username is taken. Try another one.';
      },
      async signUp({ username, password, birthdate, gender }) {
        await ready;
        if (!client) throw new Error("Couldn't reach the account server. Check your internet connection.");
        const problem = checkForm({ username, password, birthdate }) || (await this.checkUsername(username));
        if (problem) throw new Error(problem);
        const { data, error } = await client.auth.signUp({ email: emailFor(username), password, options: { data: { username, birthdate, gender: cleanGender(gender) } } });
        if (error) throw new Error(friendly(error));
        if (!data.session) throw new Error('Account made, but it needs "Confirm email" switched off in Supabase (see the setup guide).');
        await loadProfile(); emit();
        return profile;
      },
      async logIn(username, password) {
        await ready;
        if (!client) throw new Error("Couldn't reach the account server. Check your internet connection.");
        const { error } = await client.auth.signInWithPassword({ email: emailFor(username.trim()), password });
        if (error) throw new Error(friendly(error));
        await loadProfile(); emit();
        return profile;
      },
      async logOut() { if (client) await client.auth.signOut(); profile = null; emit(); },
      async refresh() { if (client) { await loadProfile(); emit(); } return profile; },
      async deleteAccount() { await rpc('delete_my_account'); await client.auth.signOut(); profile = null; emit(); },
      async earn() { return 0; },
      async buy(item) { return !!(await rpc('buy_item', { item })); },
      async equip(item) { return !!(await rpc('equip_item', { item })); },
      async useBoost(item) { return !!(await rpc('use_boost', { item })); },
      async redeem() { throw new Error('Gift codes work with device accounts only for now.'); },
      async sendGift() { throw new Error('Gifts work with device accounts only for now.'); },
      makeCode: null,
      useCode: null,
    };
  }

  const backend = ONLINE ? onlineBackend() : deviceBackend();
  // (getters are added with defineProperties so they stay live)
  Object.defineProperties(backend, {
    profile: { get: () => profile },
    loggedIn: { get: () => !!profile },
  });
  // Forge Arcade moderators: they see the game inbox (mod.html)
  const MODS = ['@forge-offical', '@forge-offical-test'];
  window.ForgeMods = { list: MODS, isMod: () => !!(backend.profile && MODS.includes(String(backend.profile.username).toLowerCase())) };
  window.ForgeAccount = Object.assign(backend, {
    configured: true,        // accounts are always on (device accounts until Supabase is set up)
    online: ONLINE,
    age: () => (profile ? ageFrom(profile.birthdate) : NaN),
    ageFrom,
    onChange(fn) { listeners.push(fn); },
    // Send players to log in first
    async requireLogin() {
      await backend.ready;
      if (profile) return true;
      location.href = 'account.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.hash);
      return false;
    },
  });
})();
