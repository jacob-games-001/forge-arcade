(() => {
  'use strict';
  const account = window.ForgeAccount;
  const el = id => document.getElementById('island-' + id);
  if (!account || !el('buy')) return;
  const button = el('buy'), consent = el('consent'), feedback = el('feedback');
  const platform = el('platform');
  if (new URLSearchParams(location.search).get('edition') === 'windows' || /Windows/i.test(navigator.userAgent)) platform.value = 'win';
  platform.addEventListener('change', refresh);
  const tier=el('tier');
  const offers = {"dlx_": "https://buy.stripe.com/cNi4gy96den61NB3DTe7m02", "upg_": "https://buy.stripe.com/28E14m1DL6UE0JxgqFe7m03"};
  let requested=new URLSearchParams(location.search).get('tier');
  try {
    const prior=sessionStorage.getItem('island-return');
    sessionStorage.removeItem('island-return');
    if(!requested && location.hash==='#island' && prior){
      const [system,selected]=prior.split(':');
      if(system==='win'||system==='mac')platform.value=system;
      if(['win_','dlx_','upg_'].includes(selected))tier.value=selected;
    }
  } catch {}
  el('signin').querySelector('a').addEventListener('click',()=>{
    try{sessionStorage.setItem('island-return',platform.value+':'+tier.value)}catch{}
  });
  if(requested==='deluxe'||requested==='upgrade'){
    platform.value='win';
    tier.value=requested==='deluxe'?'dlx_':'upg_';
  }
  const currentOffer=()=>platform.value==='win'?tier.value:'mac';
  function eligible(){
    const offer=currentOffer();
    if (offer==='mac'||offer==='win_')return true;
    if (!offers[offer])return false;
    if ((account.profile?.redeemed||[]).some(x=>x.startsWith('dlx_')))return false;
    return offer!=='upg_' || (account.profile?.redeemed||[]).some(x=>x.startsWith('win_'));
  }
  tier.addEventListener('change',refresh);
  let buyer = null;
  el('claim').addEventListener('click', async () => {
    el('claim').disabled = true;
    try {
      if (!matches(buyer)) throw Error();
      const previous=account.profile.forgebucks;
      const result = await account.claimIsland(el('token').value);
      feedback.textContent = result ? 'Added '+(account.profile.forgebucks-previous).toLocaleString('en-US')+' ForgeBucks to your Forge profile.' : 'This profile already claimed the bonus.';
    } catch {
      feedback.textContent = 'Check your Windows code and purchasing profile. Use an updated browser.';
    } finally { el('claim').disabled = false; }
  });
  function refresh() {
    buyer = account.mode === 'device' ? account.profile?.id : null;
    const ready = /^d-[a-f0-9]{24}$/.test(buyer || '');
    el('signin').hidden = ready;
    el('order').hidden = !ready;
    el('player').textContent = ready ? account.profile.username : '';
    const win = platform.value === 'win';
    el('mac').hidden = win;
    el('win').hidden = el('bonus').hidden = !win;
    el('token').value = '';
    const offer=currentOffer(),upgrade=offer==='upg_', deluxe=upgrade||offer==='dlx_';
    el('extra').hidden=!deluxe;
    const owned=account.profile?.redeemed||[];
    const hasDeluxe=owned.some(x=>x.startsWith('dlx_'));
    const hasStandard=owned.some(x=>x.startsWith('win_'));
    el('proof').hidden=!upgrade;
    if (upgrade) el('proof').textContent=(hasStandard?'Standard bonus claimed. ':'Claim your Windows Standard bonus below to enable the upgrade. ')+'Prior Windows Standard purchase required. Use the same email and Forge profile. Includes 1,000 additional ForgeBucks.';
    el('size').textContent=deluxe?'Windows Deluxe · 150 MB ZIP':'Windows Standard · 120 MB ZIP';
    el('price').textContent=upgrade?'$5.00 USD · 2,000 ForgeBucks total':deluxe?'$14.99 USD · Includes 2,000 ForgeBucks':'$9.99 USD · Includes 1,000 ForgeBucks';
    button.textContent=deluxe&&hasDeluxe?'Deluxe already claimed':deluxe&&!offers[offer]?'Preview · Checkout unavailable':upgrade?'Upgrade for $5.00 USD':deluxe?'Buy Deluxe · $14.99 USD':'Buy for ' + (win ? 'Windows' : 'Mac') + ' · $9.99 USD';
    consent.checked = false;
    button.disabled = true;
    feedback.textContent = '';
  }
  function matches(id) {
    const data = JSON.parse(localStorage.getItem('forge-accounts-v1') || '{}');
    return id && id === account.profile?.id && id === data.users?.[data.current]?.profile?.id;
  }
  consent.addEventListener('change', () => { button.disabled = !consent.checked || !eligible(); });
  el('details').addEventListener('close', refresh);
  window.addEventListener('pageshow', refresh);
  account.ready.then(refresh);
  account.onChange(refresh);
  button.addEventListener('click', async () => {
    if (button.disabled || !consent.checked || !eligible()) return;
    const id = buyer, edition = currentOffer();
    button.disabled = true;
    feedback.textContent = 'Opening Stripe…';
    try {
      if (!matches(id)) throw Error();
      const bytes = new TextEncoder().encode('island-v1:' + id);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const ref = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
      if (edition==='upg_' && !account.profile.redeemed.includes('win_'+ref)) throw Error();
      if (edition==='dlx_' && account.profile.redeemed?.includes('win_'+ref) && !account.profile.redeemed?.includes('dlx_'+ref)){
        tier.value='upg_';refresh();feedback.textContent='You already own Standard. Check the $5 upgrade details before continuing.';return;
      }
      if (account.profile.redeemed?.includes('dlx_'+ref) && edition!=='mac'){
        feedback.textContent='This profile already has Deluxe.';return;
      }
      const url = new URL(offers[edition] || 'https://buy.stripe.com/28EaEWcip2EoeAn4HXe7m01');
      url.searchParams.set('client_reference_id', (edition === 'mac' ? '' : edition) + ref);
      if (edition !== currentOffer() || !eligible() || id !== buyer || !matches(id) || !consent.checked) throw Error();
      location.assign(url.href);
    } catch {
      refresh();
      feedback.textContent = 'Couldn’t verify your Forge profile. Reload this page and sign in again.';
    }
  });
})();
