(()=>{
  'use strict';
  const {builds,allBytes,editions={}}=window.studioArchive;
  const usd=cents=>'$'+(cents/100).toFixed(2);
  const visible=b=>!b.retired&&(!b.tier||editions[b.tier]&&!editions[b.tier].retired);
  const current=builds.filter(visible);
  const trigger=document.getElementById('studioDownloads');
  const root=trigger?document.createElement('dialog'):document.getElementById('versionArchive');
  const free=builds.filter(b=>!b.tier),latest=free[0],versions=new Set(current.map(b=>b.version));
  const size=n=>n<1e6?Math.ceil(n/1000)+' KB':(n/1e6).toFixed(1)+' MB';
  const link=(file,label,primary=false)=>{
    const a=document.createElement('a');
    a.href='studio-downloads/'+file;a.download=file;a.textContent=label;
    if(primary)a.className='va-primary';
    return a;
  };
  root.id='versionArchive';
  root.setAttribute('aria-labelledby','va-heading');
  root.innerHTML=`
    <div class="va-head">
      <div><div class="va-eyebrow">FORGE STUDIO</div><h1 id="va-heading">Download versions</h1></div>
      ${trigger?'<button type="button" id="va-close">Close</button>':'<a href="modeler.html">Open free v0.12 ↗</a>'}
    </div>
    <div class="va-content">
      <div class="va-latest">
        <div class="va-title">Free · Astra v1.3.5</div>
        <p>${latest.summary}</p>
        <div class="va-actions"></div>
      </div>
      <div class="va-offers">
        <strong>One-time purchases · USD</strong>
        <p>One Lite purchase includes v1.1 and v1.2. Existing owners can sign in to download the update for free. New Astra versions start at $29.99 and lower earlier full editions by $5, down to $4.99. Updates to the same version don’t change prices.</p>
        <p class="va-costs"></p>
        <p>Keep access to every build you buy.</p>
        <p class="va-status" role="status"></p>
        <div class="va-account"></div>
      </div>
      <p class="va-guide">Extract the ZIP and open <b>index.html</b> in your browser on Mac or Windows. Keep the folder together. Save a copy of your project before using an older build.</p>
      <div class="va-tools"><b>${versions.size} versions · ${current.length} builds</b>
        <select aria-label="Filter Studio builds"><option value="all">All builds</option><option value="free">Free</option><option value="paid">Paid</option></select>
      </div>
      <div class="va-list"></div>
      <footer class="va-farewell">
        <strong>Farewell to Chapter 6</strong>
        <p>In v0.6, we built our first levels and pressed Play. Thank you to everyone who started building with us.</p>
        <p>We’ve retired v0.6 through v0.9, Studio v1.0 RC1 and Lite v1.0. You can still use your downloaded copies.</p>
      </footer>
    </div>`;
  root.querySelector('.va-actions').append(
    Object.assign(document.createElement('a'),{href:'astra-1.3.5/modeler.html',textContent:'Open Astra v1.3.5 in browser',className:'va-primary'}),
    link(latest.name,'↓ Free ZIP · '+size(latest.bytes),true),
    link('Forge-Studio-free.zip?v=135','↓ All '+free.length+' free builds · '+size(allBytes))
  );
  const filter=root.querySelector('select'),list=root.querySelector('.va-list');
  const status=root.querySelector('.va-status'),account=root.querySelector('.va-account');
  const A=window.ForgeAccount;
  const owned=new Set();
  const labels=Object.fromEntries(Object.entries(editions).map(([key,e])=>[key,e.label]));
  root.querySelector('.va-costs').textContent=Object.entries(editions)
    .filter(([,e])=>!e.retired).reverse()
    .map(([key,e])=>e.label+(key==='astra'?' (all builds)':'')+' · '+usd(e.cents)).join('   /   ');
  let owner,ready=false,busy=false;
  const returned=location.hash.slice(1).match(/^paid=([a-z][a-z0-9]{1,39})$/)?.[1];
  function message(text){status.textContent=text}
  function go(url,label){
    const a=document.createElement('a');a.href=url;a.textContent=label;return a;
  }
  function control(b){
    const tier=b.tier;
    if(!tier)return link(b.name,'↓ Free · '+size(b.bytes));
    const price=usd(editions[tier].cents),paid=owned.has(tier);
    if(trigger||location.protocol==='file:')return go(location.protocol==='file:'?'https://jacob-games-001.github.io/forge-arcade/versions.html':'versions.html',price+' · View');
    if(!owner)return go('account.html?next=versions.html',price+' · Sign in');
    const btn=document.createElement('button');
    btn.disabled=!ready||busy;
    btn.textContent=paid?'↓ Owned · '+size(b.bytes):'Buy · '+price;
    btn.onclick=async()=>{
      if(busy||!ready||owner!==A.profile?.id)return;
      if(!paid&&!confirm('An adult must complete this purchase. Continue to Stripe for '+labels[tier]+' at '+price+' USD once?'+(tier==='astra'?' Includes all v1.2 Astra builds.':'')))return;
      busy=true;render();
      message(paid?'Preparing ZIP…':'Checking availability…');
      try{
        const result=await A.studio(owner,paid?'studio-download':'studio-buy',b.name,editions[tier].cents);
        if(paid){
          if(result.size!==b.bytes)throw Error();
          const url=URL.createObjectURL(result),a=go(url,'Download');
          a.download=b.name;document.body.append(a);a.click();a.remove();
          setTimeout(()=>URL.revokeObjectURL(url),60000);
          message('Download requested. Extract the ZIP and open index.html.');
        }else if(typeof result==='string'){location.assign(result)}
        else{owned.add(tier);message('Already owned. Choose a download below.')}
      }catch(err){if(err.message==='Studio price changed'){ready=false;message('This offer has changed. Reload for current prices.');return}message('Studio could not connect. If you paid, refresh this page. Do not pay twice.')}
      finally{busy=false;render()}
    };
    return btn;
  }
  async function refresh(){
    if(trigger||location.protocol==='file:'){message('Open the online versions page to check purchases.');return}
    try{
      await A.ready;
      owner=A.profile?.id;
      if(!owner){message('Sign in with your Forge profile to buy or restore downloads.');render();return}
      account.textContent='Signed in as '+A.profile.username;
      message('Checking purchases…');render();
      for(let i=0;i<(returned?15:1);i++){
        const result=await A.studio(owner,'studio-list');
        result.owned.forEach(t=>owned.add(t));
        if(!returned||owned.has(returned))break;
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
      if(returned&&!owned.has(returned)){message('Waiting for confirmation. Refresh later with the same profile. Do not pay again.');return}
      if(returned)history.replaceState(null,'',location.pathname);
      ready=true;render();
      message(owned.size?'Owned · '+[...owned].map(t=>labels[t]).join(' and '):'Keep this profile to download again. Save an account backup after purchase.');
    }catch{message('Could not verify purchases. Refresh before buying.')}
  }
  function render(){
    list.replaceChildren();
    for(const b of builds){
      if(!visible(b)&&!owned.has(b.tier))continue;
      if(({free:!!b.tier,paid:!b.tier})[filter.value])continue;
      const row=document.createElement('article');
      row.className='va-row';
      row.setAttribute('aria-label',`Version ${b.version}, build ${b.build}`);
      row.innerHTML=`<div><b>${b.tier==='astra'?'v1.2 Astra.'+b.version.split('.').pop():b.tier==='lite'?'v'+b.version:b.tier?labels[b.tier]:'v'+b.version}</b><span>Build ${b.build}${visible(b)?'':' · Retired'}</span><p></p></div>`;
      const a=control(b);
      a.setAttribute('aria-label',`${a.textContent} Forge Studio ${b.version} build ${b.build} ZIP`);
      row.querySelector('p').textContent=b.summary;
      row.append(a);list.append(row);
    }
  }
  filter.onchange=render;render();refresh();
  if(trigger){
    document.body.append(root);
    trigger.onclick=e=>{e.preventDefault();if(!root.open)root.showModal()};
    root.querySelector('#va-close').onclick=()=>root.close();
    root.addEventListener('keydown',e=>e.stopPropagation());
  }
})();
