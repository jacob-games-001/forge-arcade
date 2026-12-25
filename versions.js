(()=>{
  'use strict';
  const {builds,allBytes}=window.studioArchive;
  const trigger=document.getElementById('studioDownloads');
  const root=trigger?document.createElement('dialog'):document.getElementById('versionArchive');
  const latest=builds[0],versions=new Set(builds.map(b=>b.version));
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
      ${trigger?'<button type="button" id="va-close">Close</button>':'<a href="modeler.html">Open Studio ↗</a>'}
    </div>
    <div class="va-content">
      <div class="va-latest">
        <div class="va-title">Latest · v${latest.version}</div>
        <p>${latest.summary}</p>
        <div class="va-actions"></div>
        <p>Current builds are free. Planned price for v1.0.0 · <strong>$29.99 USD</strong> one time.</p>
      </div>
      <p class="va-guide">Extract the ZIP and open <b>index.html</b> in your browser on Mac or Windows. Keep the folder together. Save a copy of your project before using an older build.</p>
      <div class="va-tools"><b>${versions.size} versions · ${builds.length} builds</b>
        <select aria-label="Filter Studio builds"><option value="all">All builds</option><option value="model">3D Modeler</option><option value="early">Level editor only</option></select>
      </div>
      <div class="va-list"></div>
    </div>`;
  root.querySelector('.va-actions').append(
    link(latest.name,'↓ Latest ZIP · '+size(latest.bytes),true),
    link('Forge-Studio-all.zip','↓ All '+builds.length+' builds · '+size(allBytes))
  );
  const filter=root.querySelector('select'),list=root.querySelector('.va-list');
  function render(){
    list.replaceChildren();
    for(const b of builds){
      const early=b.version.startsWith('0.6.');
      if(filter.value!=='all'&&early!==(filter.value==='early'))continue;
      const row=document.createElement('div');
      row.className='va-row';
      row.innerHTML=`<div><b>v${b.version}</b><span>Build ${b.build}${early?' · Level editor only':''}</span><p>${b.summary}</p></div>`;
      const a=link(b.name,'↓ '+size(b.bytes));
      a.setAttribute('aria-label',`Download Forge Studio ${b.version} build ${b.build} ZIP`);
      row.append(a);list.append(row);
    }
  }
  filter.onchange=render;render();
  if(trigger){
    document.body.append(root);
    trigger.onclick=e=>{e.preventDefault();if(!root.open)root.showModal()};
    root.querySelector('#va-close').onclick=()=>root.close();
    root.addEventListener('keydown',e=>e.stopPropagation());
  }
})();
