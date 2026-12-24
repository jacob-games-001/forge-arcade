// Encrypted profile sync for the web arcade. Device-only accounts never upload.
(() => {
  'use strict';
  const A=window.ForgeAccount;
  if(!A || A.mode!=='device')return;
  const endpoint='https://forge-download.sbmgp57t9d.workers.dev/profiles/v1';
  const storeKey='forge-accounts-v1', stateKey=id=>'forge-sync:'+id;
  const store=()=>JSON.parse(localStorage.getItem(storeKey)||'{"users":{}}');
  const state=id=>JSON.parse(localStorage.getItem(stateKey(id))||'null');
  const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
  const random=n=>crypto.getRandomValues(new Uint8Array(n));
  const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
  const handle=name=>digest('forge-profile-v1:'+name.trim().toLowerCase());
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  function encode(b){
    let s='';
    for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));
    return btoa(s);
  }
  const messages={401:'Check your cloud username and password. If this account is only on another device, enable cloud sync there first.',409:'This cloud profile changed. Sync again before continuing.',413:'This profile is too large to sync. Your local copy is still here.',429:'Too many requests. Please wait a minute and try again.'};
  async function api(action,data){
    let r;
    try{
      r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(16000)});
    }catch{throw Error('Cloud sync is offline. Check your connection and try again.')}
    if(!r.ok)throw Object.assign(Error(messages[r.status]||'Cloud sync is unavailable. Try again later.'),{status:r.status});
    return r.json();
  }
  // Independent browser encryption and authentication material. No raw password leaves this device.
  async function unlock(name,password,salt){
    const h=await handle(name);
    const base=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
    const material=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode('forge-v1:'+h+':'+salt),iterations:600000},base,512));
    const key=await crypto.subtle.importKey('raw',material.slice(0,32),'AES-GCM',false,['encrypt','decrypt']);
    const proof=hex(material.slice(32));material.fill(0);
    return {auth:{handle:h,proof},key};
  }
  async function seal(session,text){
    const iv=random(12);
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(session.auth.handle)},session.key,enc.encode(text));
    const all=new Uint8Array(12+body.byteLength);all.set(iv);all.set(new Uint8Array(body),12);
    if(all.length>562500)throw Error(messages[413]);
    return encode(all);
  }
  async function openCopy(session,payload){
    const all=bytes(payload);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:all.slice(0,12),additionalData:enc.encode(session.auth.handle)},session.key,all.slice(12));
    const copy=JSON.parse(new TextDecoder().decode(plain)),p=copy.profile;
    if(!p||!/^d-[a-f0-9]{24}$/.test(p.id)||!Array.isArray(p.owned)||!p.equipped||!Number.isSafeInteger(p.forgebucks)||!copy.saves||await handle(p.username)!==session.auth.handle)throw Error('Invalid profile. Local data was kept.');
    return copy;
  }
  // Remember the non-exportable encryption key until the player logs out.
  function sessionFor(id,value){
    return new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('Allow browser storage to use cloud accounts.'));
      const q=indexedDB.open('forge-cloud-v1',1);
      q.onupgradeneeded=()=>q.result.createObjectStore('sessions');
      q.onerror=fail;
      q.onsuccess=()=>{
        const db=q.result,tx=db.transaction('sessions',value===undefined?'readonly':'readwrite'),s=tx.objectStore('sessions');
        const op=value===undefined?s.get(id):value===null?s.delete(id):s.put(value,id);
        tx.oncomplete=()=>{db.close();resolve(op.result)};
        tx.onabort=fail;
      };
    });
  }
  function snapshot(p){
    const prefix='forge-save:'+p.id+':',saves={};
    for(const k of Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort())saves[k.slice(prefix.length)]=localStorage.getItem(k);
    const profile={...p};
    profile.packReceipts ||= [];
    delete profile.moved;delete profile.plus;delete profile.packBalance; // paid balance comes from the live ledger
    return JSON.stringify({profile,saves});
  }
  function restoreSaves(copy){
    for(const [k,v] of Object.entries(copy.saves)){
      if(typeof v==='string'&&v.length<=100000&&/^[a-zA-Z0-9_-]+$/.test(k))localStorage.setItem('forge-save:'+copy.profile.id+':'+k,v);
    }
  }
  function current(id){
    const data=store(),p=data.users[data.current]?.profile;
    if(!p||p.id!==id||A.profile?.id!==id)throw Error('The active player changed. Reload this page.');
    return p;
  }
  let status='',conflict=false,timer,chain=Promise.resolve();
  function show(text,collision=false){
    status=text;conflict=collision;
    window.dispatchEvent(new Event('forge-cloud-status'));
  }
  function mark(id,revision,stamp){
    localStorage.setItem(stateKey(id),JSON.stringify({revision,stamp,at:Date.now()}));
    show('Synced just now');
  }
  function run(fn){
    const job=()=>navigator.locks?.request?navigator.locks.request('forge-profile-sync',fn):fn();
    const task=chain.then(job,job);
    chain=task.catch(e=>show(e.message,e.status===409));
    return task;
  }
  async function sync(choice=''){
    const id=A.profile?.id,meta=id&&state(id);
    if(!meta)return;
    const session=await sessionFor(id);
    if(!session)throw Error('Log out, then sign back in to reconnect cloud sync.');
    const text=snapshot(current(id)),stamp=await digest(text);
    const remote=await api('load',{...session.auth,revision:meta.revision});
    if(remote.payload){
      const copy=await openCopy(session,remote.payload);
      if(copy.profile.id!==id)throw Error('A different profile uses this cloud name. Your local copy is safe.');
      const remoteStamp=await digest(JSON.stringify(copy));
      if(remoteStamp===stamp){mark(id,remote.revision,stamp);return}
      if(stamp!==meta.stamp&&!choice){
        show('Both devices changed this profile. Choose which version to keep.',true);return;
      }
      if(choice!=='local'){
        const p=current(id);
        if(snapshot(p)!==text){schedule();return}
        if(p.packKey&&p.packKey!==copy.profile.packKey)throw Error('Wallet mismatch. Your local data is safe.');
        restoreSaves(copy);
        A.applyCloudProfile(copy.profile);
        mark(id,remote.revision,remoteStamp);
        return;
      }
    }
    if(stamp!==meta.stamp||choice==='local'){
      const payload=await seal(session,text);
      current(id);
      const saved=await api('save',{...session.auth,revision:remote.revision,payload});
      mark(id,saved.revision,stamp);
      if(snapshot(current(id))!==text)schedule();
    }else show('Synced just now');
  }
  function schedule(){
    clearTimeout(timer);
    if(A.profile&&state(A.profile.id)&&!conflict)timer=setTimeout(()=>run(()=>sync()),900);
  }
  async function enable(password){
    const id=A.profile.id,p=current(id);
    if(['@forge-offical','@forge-offical-test'].includes(p.username.toLowerCase()))throw Error('Moderator profiles must stay on their original device.');
    if(state(id))throw Error('Cloud sync is already enabled.');
    if(!await A.confirmLocalPassword(password))throw Error('Enter the password for this device account.');
    const salt=hex(random(16)),session=await unlock(p.username,password,salt);
    const fresh=current(id);
    if(!fresh.packKey)A.applyCloudProfile({...fresh,packKey:hex(random(32))});
    const text=snapshot(current(id)),payload=await seal(session,text);
    await sessionFor(id,session);
    try{
      const row=await api('create',{...session.auth,salt,payload});
      mark(id,row.revision,await digest(text));
    }catch(e){
      if(e.status===409){
        try{
          const salt=(await api('salt',{handle:session.auth.handle})).salt;
          const existing=await unlock(p.username,password,salt);
          const row=await api('load',existing.auth);
          const copy=await openCopy(existing,row.payload);
          if(copy.profile.id!==id)throw Error();
          const here=current(id);
          if(p.packKey && p.packKey!==copy.profile.packKey)throw Error();
          if(!p.packKey)A.applyCloudProfile({...here,packKey:copy.profile.packKey});
          await sessionFor(id,existing);
          mark(id,0,'');
          await sync();
          return;
        }catch{throw Error('That cloud username is already in use. Your local profile is safe.')}
      }
      throw e;
    }
  }
  async function login(name,password){
    const k=name.trim().toLowerCase(),user=store().users[k];
    if(user&&!state(user.profile.id))return A.logIn(name,password);
    if(!/^(?=.*[a-z0-9])[a-z0-9_.\/!?@#$&*+=~^-]{3,20}$/.test(k)||['@forge-offical','@forge-offical-test'].includes(k))throw Error('Use a valid player username.');
    let session,row;
    try{
      const {salt}=await api('salt',{handle:await handle(k)});
      session=await unlock(k,password,salt);
      row=await api('load',session.auth);
    }catch(e){
      if(user&&e.status===401&&confirm('Cloud sign-in failed. Open this browser’s saved profile with your local password and disconnect it from sync?')){
        await A.logIn(name,password);
        localStorage.removeItem(stateKey(user.profile.id));
        await sessionFor(user.profile.id,null);
        show('Opened the local copy. Cloud sync is off on this device.');
        return A.profile;
      }
      throw e;
    }
    const copy=await openCopy(session,row.payload),id=copy.profile.id;
    if(user&&user.profile.id!==id)throw Error('A different profile uses that name on this device.');
    await sessionFor(id,session);
    if(user){
      await A.logIn(name,password);
      await sync();
    }else{
      await A.installCloudProfile(copy.profile,password);
      restoreSaves(copy);
      mark(id,row.revision,await digest(snapshot(current(id))));
    }
    if(A.profile?.packKey)await A.syncPacks().catch(()=>{});
    return A.profile;
  }
  async function logout(){
    clearTimeout(timer);
    const id=A.profile?.id;
    if(id&&state(id)){
      try{await sync()}catch(e){if(!confirm('Sync unavailable. Log out and keep pending changes on this device?'))throw e}
      if(conflict)throw Error('Resolve the sync conflict before logging out.');
      await sessionFor(id,null);
    }
    await A.logOut();show('');
  }
  async function remove(password,keepDevice=false){
    const id=A.profile.id,meta=state(id);
    if(meta){
      if(!password||!await A.confirmLocalPassword(password))throw Error('Enter your account password to delete your cloud profile.');
      const k=A.profile.username;
      const {salt}=await api('salt',{handle:await handle(k)});
      const session=await unlock(k,password,salt);
      current(id);
      await api('delete',{...session.auth,revision:meta.revision});
      await sessionFor(id,null);
      localStorage.removeItem(stateKey(id));
    }
    if(keepDevice){show('Cloud copy removed. Your local profile is still here.');return}
    current(id);
    for(const k of Object.keys(localStorage))if(k.startsWith('forge-save:'+id+':'))localStorage.removeItem(k);
    await A.deleteAccount();show('');
  }
  window.ForgeCloud={
    get enabled(){return !!(A.profile&&state(A.profile.id))},get status(){return status},get conflict(){return conflict},
    enable:p=>run(()=>enable(p)),login:(n,p)=>run(()=>login(n,p)),logout:()=>run(logout),
    sync:choice=>run(()=>sync(choice)),remove:p=>run(()=>remove(p)),detach:p=>run(()=>remove(p,true)),schedule
  };
  A.onChange(schedule);
  setInterval(()=>{if(!document.hidden&&window.ForgeCloud.enabled&&!conflict)schedule()},60000);
  addEventListener('online',schedule);
  addEventListener('focus',schedule);
  addEventListener('pageshow',schedule);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&window.ForgeCloud.enabled&&!conflict)run(()=>sync());else schedule()});
  schedule();
})();
