(async()=>{
 const A=window.ForgeAccount,F=window.ForgeBucks,$=id=>document.getElementById(id);
 const date=new Date().toISOString().slice(0,7);
 $('art').innerHTML=ForgeAvatar.svg({plusSuit:'solar',plusBag:date})+ForgeAvatar.svg({plusSuit:'lunar'});
 let publicGame=null;
 async function checkRelease(){
  try{
   const r=await fetch('https://forge-download.sbmgp57t9d.workers.dev/ember',{credentials:'omit',cache:'no-store'});
   const data=await r.json();
   if(!data.html)return;
   publicGame=data.html;
   $('early-label').textContent='OPEN TO EVERYONE';
   $('play').hidden=false;
   $('play').onclick=()=>{$('game').srcdoc=publicGame;$('game').hidden=false;$('play').hidden=true};
  }catch{}
 }
 if(Date.now()>=Date.parse('2026-12-31T21:15:00Z'))checkRelease();
 await A.ready;
 const owner=A.profile?.id,returning=location.hash.startsWith('#purchase=');
 const status=message=>$('status').textContent=message;
 if(!owner){status(returning?'Sign in to the profile you used to pay. Do not pay again.':'');$('signin').hidden=false;return}
 const current=()=>owner===A.profile?.id;
 let checked=false;
 function draw(){
  if(!current()){location.reload();return}
  const p=A.profile,active=F.plus&&checked;
  $('signup').hidden=!checked||active||returning;
  $('play').hidden=(!publicGame&&!active)||!$('game').hidden;
  if(!active&&!publicGame){$('game').hidden=true;$('game').removeAttribute('srcdoc')}
  if(active)status('✦ '+p.username+' · Paid through '+new Date(p.plus.until*1000).toLocaleDateString());
  else if(checked&&!returning)status('Joining as '+p.username+'. Save this profile for future access.');
  $('looks').replaceChildren();
  function option(slot,value,label){
   const b=document.createElement('button'),on=p.equipped[slot]===value;
   b.className='btn';b.setAttribute('aria-pressed',on);
   b.innerHTML=ForgeAvatar.svg({...p.equipped,[slot]:value});
   b.append((on?'Remove ':'Wear ')+label);
   b.onclick=()=>A.stylePlus(owner,slot,on?'':value);
   $('looks').append(b);
  }
  if(active){option('plusSuit','solar','Solar Knight');option('plusSuit','lunar','Lunar Scout')}
  for(const month of p.plus?.editions||[])option('plusBag',month,month+' bag');
 }
 A.onChange(draw);
 $('adult').onchange=()=>$('join').disabled=!$('adult').checked;
 $('join').onclick=async()=>{
  if(!current()||F.plus||!checked||!$('adult').checked)return;
  $('join').disabled=true;
  try{const url=await A.joinPlus(owner);if(current()&&$('adult').checked)location.assign(url)}
  catch{status('Could not start a new membership. Refresh to check your status before trying again.')}
 };
 $('play').onclick=async()=>{
  $('play').disabled=true;
  try{
   const html=await A.previewPlus(owner);
   if(!current()||!F.plus||!html)throw Error();
   $('game').srcdoc=html;$('game').hidden=false;$('play').hidden=true;
  }catch{$('play').textContent='Could not load game · Retry'}
  $('play').disabled=false;
 };
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
 for(let i=0;i<(returning?20:1);i++){
  try{
   await A.syncPacks();
   checked=true;
   if(F.plus||!returning){
    if(returning)history.replaceState(null,'',location.pathname);
    draw();return;
   }
  }catch{if(!returning){status('Unable to verify membership. Refresh when connected.');return}}
  status('Waiting for Stripe confirmation. Please don’t pay again.');
  await new Promise(r=>setTimeout(r,3000));
 }
 status('Payment still unconfirmed. Keep your receipt and refresh this profile. Please don’t pay again.');
})();
