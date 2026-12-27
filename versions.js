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
        <div class="va-eyebrow">LATEST RELEASE</div>
        <div class="va-title">Forge Studio Zenith 7.2</div>
        <p>Use Modeling+ to cut a mesh, wrap it around another surface, sculpt at several detail levels or animate shape keys.</p>
        <div class="va-actions"><a class="va-primary" href="zenith-7.2/">Open Zenith 7.2</a></div>
        <p>Explore Alder Run, a forest stream in 46 editable parts. Press Play to follow the camera upstream.</p>
        <video preload="none" controls playsinline aria-label="Alder Run trailer" poster="zenith-7.2/alder.jpg" src="zenith-7.2/Alder-Run.mp4" style="width:100%;max-width:680px;display:block;border-radius:10px;aspect-ratio:16/9;background:#101825"></video>
        <div class="va-actions"><a href="zenith-7.2/#alder">Open Alder Run</a><a href="https://github.com/jacob-games-001/forge-arcade/releases/tag/studio-zenith-7.2">Release notes ↗</a></div>
      </div>
      <div class="va-latest">
        <div class="va-eyebrow">PREVIOUS RELEASE</div>
        <div class="va-title">Forge Studio Zenith 7.1</div>
        <p>Build a scene with animated water, reflected scenery and volumetric light. Choose Zenith → Water &amp; light → Try Sunlit Pier, then press Play.</p>
        <div class="va-actions"><a class="va-primary" href="zenith/">Open Zenith 7.1</a></div>
        <p>Use a desktop browser with WebGL 2. The 540 materials include Honey Oak, Brushed Steel and Midnight Marble at up to 4K. The 32K masters are separate.</p>
        <div class="va-actions"><a href="https://github.com/jacob-games-001/forge-arcade/releases/tag/studio-zenith-7.1">Release notes ↗</a></div>
      </div>
      <div class="va-latest">
        <div class="va-eyebrow">PUBLIC BETA 1</div>
        <div class="va-title">Forge Studio Nova 3.9</div>
        <p>Build with geometry nodes, try new surface finishes and render a scene from four angles. Explore 529 materials, including 64 Ultra 12K and 15 Ultra 16K previews.</p>
        <div class="va-actions"><a class="va-primary" href="nova/modeler.html">Open Nova 3.9</a></div>
        <div class="va-actions"><a href="nova/lantern.html">Explore Lantern Hill</a><a href="nova/ultra16.html">Try 16K materials</a></div>
        <p>For full resolution, download the editor and the optional pack listed on your material. Browser previews use smaller maps. Ray tracing uses mesh colors.</p>
        <div class="va-actions"><a href="https://github.com/jacob-games-001/forge-arcade/releases/tag/nova-3.9.0-beta.1">Texture packs &amp; instructions ↗</a></div>
      </div>
      <details style="margin-top:14px"><summary style="cursor:pointer;color:#92e0cf">Eclipse 2.3 and its Ultra pack</summary>
       <div class="va-latest">
        <p>Draw a textured path, build a house or sculpt a landscape. Start in a desktop browser with WebGL 2. No sign-in or payment required.</p>
        <div class="va-actions"><a href="eclipse/modeler.html" class="va-primary">Open Eclipse 2.3</a></div>
        <p>The compact edition includes previews of all 14 Ultra materials. Get the full pack for original 12K color maps and offline access to all three Eclipse versions.</p>
        <a class="ultra">Download Eclipse Ultra · 1.09 GB</a>
      </div>
      </details><p class="va-guide">On Mac or Windows, extract the whole ZIP and open <b>index.html</b>. Keep the folder together. Back up your project before opening it in an older version.</p>
      <div class="va-tools"><b aria-live="polite"></b>
        <select aria-label="Filter Studio builds"><option value="">All editions</option><option>Zenith</option><option>Nova</option><option>Eclipse</option><option>Astra</option><option>Lite</option></select>
      </div>
      <div class="va-list"></div>
      ${trigger?'<a href="versions.html">All downloads ↗</a>':'<footer class="va-farewell">Studio v1.0 and earlier are retired. You can keep using any copies you already downloaded.</footer>'}
    </div>`;
  function download(b){
    const a=document.createElement('a');
    a.href=b.url||((b.version==='2.3.0 Eclipse'?'studio-downloads/':release)+b.name);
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
