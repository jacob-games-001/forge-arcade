(async()=>{
 const A=window.ForgeAccount,F=window.ForgeBucks,$=id=>document.getElementById(id);
 await A.ready;
 const owner=A.profile?.id,frame=$('arena');
 const titles=['Lightfall','Gem Trail','Fuse Vault'],types=['Logic','Pathfinding','Tile fusion'];
 let data,current=0,ready=false;
 function lock(message){
  $('club').hidden=true;frame.removeAttribute('srcdoc');$('join').hidden=false;$('note').textContent=message;
 }
 if(!owner){
  lock('Sign in to play three exclusive games, compete and earn weekly rewards.');
  $('join').href='account.html?next=lounge.html';$('join').textContent='Sign in →';return;
 }
 function gear(){
  const p=A.profile;
  $('gear').replaceChildren();
  function item(slot,value,label){
   const el=document.createElement('button'),on=p.equipped[slot]===value;
   el.innerHTML=ForgeAvatar.svg({...p.equipped,[slot]:value});
   el.append((on?'Remove ':'Wear ')+label);
   el.setAttribute('aria-pressed',on);
   el.onclick=()=>A.stylePlus(owner,slot,on?'':value);
   $('gear').append(el);
  }
  for(const week of p.plus?.crests||[])item('crest',week,'◆ '+week);
  for(const id of p.plus?.drops||[])item(id.split('-')[1],id,id.slice(4));
  $('locker').hidden=!$('gear').children.length;
 }
 function shop(){
  const p=A.profile;
  $('month').textContent='MONTHLY SHOP  /  '+data.month;
  $('funds').textContent=p.packBalance.toLocaleString()+' wallet ForgeBucks available from packs and membership. Prices include 20% off.';
  $('stock').replaceChildren();
  for(const drop of data.stock){
   const card=document.createElement('article'),buy=document.createElement('button');
   const has=p.plus.drops.includes(drop.id);
   card.innerHTML=ForgeAvatar.svg({...p.equipped,[drop.kind]:drop.id});
   const title=document.createElement('h3');
   title.textContent=drop.kind==='halo'?'Aurora Halo':'Prism Wings';
   buy.disabled=has||p.packBalance<drop.units;
   buy.textContent=has?'In collection':drop.units+' ForgeBucks';
   buy.onclick=async()=>{
    if(!confirm('Spend '+drop.units+' ForgeBucks on '+title.textContent+'?'))return;
    buy.disabled=true;
    try{
     const r=await A.lounge(owner,'drop',{item:drop.id,units:drop.units});
     $('receipt').textContent=r.plus.drops.includes(drop.id)?'Added to your collection. Equip it below.':'Check your wallet balance.';
    }catch{$('receipt').textContent='Purchase unconfirmed. Refresh to check your collection.'}
   };
   card.append(title,buy);$('stock').append(card);
  }
 }
 function scores(){
  const goal=data.goals[current],best=data.mine.find(x=>x.game===current)?.score||0;
  $('goal').textContent='Score '+goal+' points';
  $('meter').max=goal;$('meter').value=Math.min(best,goal);
  $('progress').textContent='Best '+best+' / '+goal+(A.profile.plus.crests.includes(data.week)?' · ◆ Crest earned':'');
  $('leaders').replaceChildren();$('alias').textContent='You play as '+data.name;
  for(const row of data.boards[current]){
   const li=document.createElement('li'),b=document.createElement('b');
   li.textContent=row.alias;b.textContent=row.score;li.append(b);$('leaders').append(li);
  }
  if(!data.boards[current].length)$('alias').append('. First score takes the lead!');
 }
 function select(i){
  current=i;
  $('rules').textContent=['Clear the board for 1,300 points minus 50 per tap.','Every gem is worth its number × 10. Finish the trail to submit.','Earn 10× the number on the tile you merge. Finish all turns or run out of pairs to submit.'][i];
  $('title').textContent=titles[i];$('type').textContent=types[i].toUpperCase();
  $('result').textContent='';
  [...$('titles').children].forEach((b,j)=>b.setAttribute('aria-pressed',i===j));
  if(ready)frame.contentWindow.postMessage(i,'*');
  scores();
 }
 function buttons(){
  titles.forEach((title,i)=>{
   const button=document.createElement('button');
   const colors=['#ffcf68','#69e9c1','#cbacff'];
   const marks=['010111010','110011001','110111011'][i];
   const tiles=[...marks].map((v,j)=>'<rect x="'+(j%3*18)+'" y="'+(Math.floor(j/3)*18)+'" width="15" height="15" rx="4" opacity="'+(v==='1'?1:.16)+'"/>').join('');
   button.innerHTML='<svg viewBox="0 0 51 51" fill="'+colors[i]+'">'+tiles+'</svg>';
   button.append(title);button.onclick=()=>{if(i!==current)select(i)};
   $('titles').append(button);
  });
 }
 async function refresh(run){
  const week=data.week;
  try{
   const r=await A.lounge(owner,run?'rank':'lounge',run?{game:run.game,moves:run.moves,week}:{});
   if(r.week!==week){location.reload();return}
   data=r;
   await A.syncPacks();scores();
   $('result').textContent=run?titles[run.game]+' score verified.':'Scores refreshed.';
  }catch{$('result').textContent='Could not verify this round. Check your connection and reload for the current week.'}
 }
 window.addEventListener('message',e=>{
  if(e.source!==frame.contentWindow||!data||!F.plus)return;
  if(e.data?.type==='ready'){ready=true;select(current)}
  if(e.data?.type==='finish'&&e.data.game===current)refresh(e.data);
 });
 $('refresh').onclick=()=>refresh();
 A.onChange(()=>{
  if(A.profile?.id!==owner){location.reload();return}
  gear();
  if(!F.plus)lock('Active Forge Plus membership required.');
  else if(data)shop();
 });
 try{
  await A.syncPacks();
  if(!F.plus){lock('Join Plus for three exclusive games, weekly challenges and limited items.');return}
  data=await A.lounge(owner,'lounge');
  if(!data.html)throw Error();
  $('note').textContent='Welcome, '+A.profile.username+'. Pick a game to start your weekly run.';
  $('club').hidden=false;$('join').hidden=true;
  buttons();select(0);shop();gear();frame.srcdoc=data.html;
  setInterval(()=>{if(!F.plus||Date.now()>=data.reset)location.reload()},60000);
 }catch{lock('Couldn’t check access. Reconnect and refresh.')}
})();
