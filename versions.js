(()=>{
  'use strict';
  const {builds,release}=window.studioArchive;
  const latest=builds[0];
  const trigger=document.getElementById('studioDownloads');
  const root=trigger?document.createElement('dialog'):document.getElementById('versionArchive');
  root.id='versionArchive';
  root.setAttribute('aria-labelledby','va-heading');
  root.innerHTML=`
    <div class="va-head">
      <div><div class="va-eyebrow">FORGE STUDIO</div><h1 id="va-heading">Free Studio downloads</h1></div>
      ${trigger?'<button type="button" id="va-close">Close</button>':'<a href="create.html">Create ↗</a>'}
    </div>
    <div class="va-content">
      <div class="va-latest">
        <div class="va-title">Eclipse 2.3</div>
        <p>Draw a textured path, build a house or sculpt a landscape. Start in a desktop browser with WebGL 2. No sign-in or payment required.</p>
        <div class="va-actions"><a href="eclipse/modeler.html" class="va-primary">Open Eclipse 2.3</a></div>
        <p>The compact edition includes previews of all 14 Ultra materials. Get the full pack for original 12K color maps and offline access to all three Eclipse versions.</p>
        <a class="ultra">Download Eclipse Ultra · 1.09 GB</a>
      </div>
      <p class="va-guide">On Mac or Windows, extract the whole ZIP and open <b>index.html</b>. Keep the folder together. Back up your project before opening it in an older version.</p>
      <div class="va-tools"><b aria-live="polite"></b>
        <select aria-label="Filter Studio builds"><option value="">All editions</option><option>Eclipse</option><option>Astra</option><option>Lite</option></select>
      </div>
      <div class="va-list"></div>
      ${trigger?'<a href="versions.html">All downloads ↗</a>':'<footer class="va-farewell">Studio v1.0 and earlier are retired. You can keep using any copies you already downloaded.</footer>'}
    </div>`;
  function download(b){
    const a=document.createElement('a');
    a.href=(b===latest?'studio-downloads/':release)+b.name;
    a.download=b.name;
    a.textContent='↓ ZIP · '+(b.bytes/1e6).toFixed(1)+' MB';
    a.setAttribute('aria-label','Download free '+b.version+' ZIP');
    return a;
  }
  root.querySelector('.ultra').href=release+'Forge-Eclipse-Ultra-12K.zip';
  root.querySelector('.va-actions').append(download(latest));
  const filter=root.querySelector('select'),list=root.querySelector('.va-list');
  function render(){
    list.replaceChildren();
    for(const b of builds){
      if(filter.value&&filter.value!==b.family)continue;
      const row=document.createElement('article');
      row.className='va-row';
      row.innerHTML='<div><b></b><span>Free</span><p></p></div>';
      row.querySelector('b').textContent=b.version;
      row.querySelector('p').textContent=b.summary;
      row.append(download(b));list.append(row);
    }
    root.querySelector('.va-tools b').textContent=list.childElementCount+' free builds';
  }
  filter.onchange=render;render();
  if(trigger){
    document.body.append(root);
    trigger.onclick=e=>{e.preventDefault();if(!root.open)root.showModal()};
    root.querySelector('#va-close').onclick=()=>root.close();
    root.addEventListener('keydown',e=>e.stopPropagation());
  }
})();
