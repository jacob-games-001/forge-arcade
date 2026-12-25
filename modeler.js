(()=>{
'use strict';
const $=id=>document.getElementById(id),{Mesh,Vec3:V,Mat4:M,Model}=Forge;
$('version').textContent='v'+Forge.VERSION;
const overlay=$('overlay'),ctx=overlay.getContext('2d'),scene=new Forge.Scene(),cam=scene.camera;
let renderer;
try{renderer=new Forge.Renderer($('gl'))}catch{$('info').textContent='This editor needs WebGL 2. Enable hardware acceleration.';return}
const key='forge-modeler-v1'+(window.solarSample?'-solar':''),pi=Math.PI,rad=pi/180,props=['position','rotation','scale'];
const clone=structuredClone,clamp=(n,a,b)=>Math.min(b,Math.max(a,n)),fmt=x=>+x.toFixed(4);
const note=s=>$('status').textContent=s;
const rgb=h=>[1,3,5].map(i=>(parseInt(h.slice(i,i+2),16)/255)**2.2);
const hex=c=>'#'+c.map(x=>Math.round(clamp(x,0,1)**(1/2.2)*255).toString(16).padStart(2,'0')).join('');
const material={roughness:.24,metalness:.44,clearcoat:.64,emissive:0,relief:.55,reflections:0,opacity:1};
function object(name,mesh,color='#e77c42',position=[0,0,0],scale=[1,1,1],rotation=[0,0,0]){
 return {name,geometry:Model.geometry(mesh),position,scale,rotation,color:rgb(color),...material,visible:true,keys:[]};
}
function sample(){
 const objects=[],cube=Mesh.shared.box,paint='#ec582c',glass='#273748',tire='#20212a';
 const add=(...args)=>{const o=object(...args);objects.push(o);return o};
 const block=(n,c,p,s,r)=>add(n,cube,c,p,s,r);
 function taper(n,c,p,s,front,back){
  const o=block(n,c,p,s);
  for(const v of o.geometry.points)if(v[1]>0){v[0]*=.82;v[2]=v[2]>0?back:front}
 }
 taper('Body shell',paint,[0,.62,0],[2,.71,4.5],-.48,.46);
 block('Splitter',tire,[0,.29,0],[2.02,.11,4.53]);
 taper('Glass canopy',glass,[0,1.235,.09],[1.83,.59,2.65],-.21,.26);
 block('Roof',paint,[0,1.56,.15],[1.57,.1,1.32]);
 block('Grille',tire,[0,.585,-2.228],[1.64,.28,.079]);
 block('Rear panel',glass,[0,.625,2.181],[1.78,.24,.094]);
 for(const x of [-1,1]){
  const side=x<0?'Left ':'Right ';
  block(side+'pillar',paint,[x*.825,1.26,.47],[.085,.61,.11],[0,0,x*.2]);
  block(side+'lamp','#fff3b4',[x*.66,.646,-2.277],[.39,.15,.04]).emissive=.88;
  block(side+'tail lamp','#ff2435',[x*.61,.664,2.234],[.5,.105,.04]).emissive=.8;
  block(side+'sill',tire,[x*.965,.43,0],[.1,.13,2.12]);
  block(side+'wing strut',tire,[x*.57,1.01,1.91],[.09,.32,.11]);
  for(const z of [-1.44,1.44]){
   const prefix=side+(z>0?'rear ':'front ');
   const wheel=(name,c,offset,w,d)=>add(prefix+name,Mesh.cylinder(),c,[x*offset,.46,z],[d,w,d],[0,0,pi/2]);
   Object.assign(wheel('tire',tire,.95,.32,.92),{roughness:.84,metalness:0,clearcoat:0});
   wheel('rim','#dfe2ef',1.1,.08,.665).metalness=.93;
   wheel('hub',glass,1.155,.045,.53);
   wheel('cap',paint,1.19,.05,.19);
   for(let j=0;j<5;j++)block(prefix+'spoke','#bac1ca',[x*1.181,.46,z],[.025,.57,.04],[j*pi/5,0,0]);
  }
 }
 block('Wing',tire,[0,1.18,1.93],[2.09,.084,.37],[.08,0,0]);
 return {format:'forge-model-1',name:'Rally 76',light:'Studio',objects};
}
// Revolve a bottom-to-top radius profile around Y, with shared pole vertices.
function revolve(profile,n=32){
 const points=[],faces=[];
 let last;
 for(const [r,y] of profile){
  const row=[];
  for(let i=0;i<n;i++){
   const a=2*pi*i/n;
   row.push(!r&&i?row[0]:points.push([r*Math.cos(a),y,r*Math.sin(a)])-1);
  }
  if(last)for(let i=0;i<n;i++){
   const j=(i+1)%n;
   if(row[i]!==row[j])faces.push(last[i],row[i],row[j]);
   if(last[i]!==last[j])faces.push(last[i],row[j],last[j]);
  }
  last=row;
 }
 return Model.mesh({points,faces});
}
function capsule(){
 const curve=[];
 for(const sign of [-1,1])for(let i=0;i<=8;i++){
  const t=(i+(sign<0?-8:0))*pi/16;
  curve.push([Math.abs(t)===pi/2?0:.5*Math.cos(t),sign*.5+.5*Math.sin(t)]);
 }
 return revolve(curve);
}
function wedge(){
 const points=[[-.5,-.5,-.5],[.5,-.5,-.5],[-.5,-.5,.5],[.5,-.5,.5],[-.5,.5,.5],[.5,.5,.5]];
 const ids=[0,1,3,0,3,2,2,3,5,2,5,4,0,2,4,1,5,3,0,4,5,0,5,1];
 return Model.mesh({points:ids.map(i=>points[i]),faces:ids.map((_,i)=>i)});
}
const primitive={
 Cube:Mesh.box,Sphere:Mesh.sphere,Cylinder:Mesh.cylinder,Torus:Mesh.torus,Plane:Mesh.plane,
 Cone:()=>revolve([[0,-.5],[.5,-.5],[0,.5]]),Capsule:capsule,
 Pyramid:()=>revolve([[0,-.5],[.65,-.5],[0,.5]],4),Wedge:wedge,
 Prism:()=>Mesh.cylinder(6),Tube:()=>revolve([[.36,-.5],[.5,-.5],[.5,.5],[.36,.5],[.36,-.5]]),
 Bowl:()=>revolve([[0,-.3],[.26,-.3],[.45,-.11],[.5,.3],[.45,.3],[.4,-.09],[.23,-.24],[0,-.24]])
};
$('shape').replaceChildren(...Object.keys(primitive).map(n=>new Option(n,n)));
const blank=()=>({format:'forge-model-1',name:'Untitled',light:'Studio',objects:[]});
function starter(type){
 if(type==='Vehicle')return sample();
 const p=blank();p.name=type;
 const ink='#253244',white='#f4e7ca',teal='#1eb3ab',orange='#ff742e',wood='#b96939',gold='#faba45';
 function part(name,shape,color,pos,size,rot){
  const o=object(name,primitive[shape](),color,pos,size,rot);
  Object.assign(o,{roughness:.48,metalness:.08,clearcoat:.18});
  p.objects.push(o);return o;
 }
 const box=(n,c,...args)=>part(n,'Cube',c,...args);
 const ball=(n,c,...args)=>part(n,'Sphere',c,...args);
 const drum=(n,c,...args)=>part(n,'Cylinder',c,...args);
 const sides=[-1,1];
 if(type==='Robot'){
  box('Helmet',white,[0,2.08,0],[1.54,.99,1]);
  box('Visor',ink,[0,2.08,-.49],[1.32,.69,.16]);
  box('Chest',teal,[0,1.12,0],[1.06,.8,.76]);
  box('Power cell',gold,[0,1.15,-.395],[.5,.16,.06]).emissive=.7;
  drum('Antenna',ink,[0,2.74,0],[.055,.37,.055]);
  ball('Beacon',orange,[0,2.98,0],[.23,.23,.23]);
  for(const x of sides){
   const s=x<0?'Left ':'Right ';
   ball(s+'eye','#49f8ff',[x*.3,2.12,-.57],[.19,.32,.1]).emissive=.9;
   drum(s+'ear',orange,[x*.8,2.06,0],[.49,.17,.49],[0,0,pi/2]);
   part(s+'arm','Capsule',white,[x*.77,1.12,0],[.36,.42,.36],[0,0,x*.3]);
   ball(s+'hand',ink,[x*.91,.65,0],[.41,.41,.41]);
   drum(s+'leg',ink,[x*.29,.5,0],[.36,.56,.36]);
   box(s+'boot',orange,[x*.29,.16,-.09],[.49,.32,.74]);
  }
 }else if(type==='Cabin'){
  box('Walls',white,[0,1,0],[3.6,2,2.6]);
  box('Stone footing',ink,[0,.12,0],[3.8,.24,2.8]);
  box('Door',wood,[.65,.86,-1.33],[.76,1.63,.12]);
  ball('Handle',gold,[.9,.88,-1.42],[.11,.11,.11]);
  box('Window frame',wood,[-.81,1.14,-1.33],[1.17,1.03,.13]);
  box('Window',teal,[-.81,1.14,-1.41],[1,.86,.07]);
  box('Mullion',white,[-.81,1.14,-1.46],[.07,.88,.08]);
  for(const x of sides){
   part('Gable','Wedge',wood,[x*.9,2.53,0],[2.6,1.06,1.8],[0,-x*pi/2,0]);
   box('Roof', '#ae3940',[x,2.56,0],[2.48,.18,3.18],[0,0,-x*.53]);
  }
  box('Chimney',ink,[1.09,2.84,.48],[.43,1.15,.46]);
 }else if(type==='Pine grove'){
  drum('Island', '#517945',[0,-.14,0],[4.3,.35,4.3]);
  for(const [x,z,h] of [[0,.45,1.15],[-1,-.54,.78],[1.04,-.54,.62]]){
   drum('Trunk',wood,[x,.56*h,z],[.28*h,1.12*h,.28*h]);
   for(let i=0;i<3;i++){
    const d=(1.94-.36*i)*h;
    part('Canopy','Cone',['#125c50','#19845c','#6fa84e'][i],[x,(1.26+i*.61)*h,z],[d,1.51*h,d]);
   }
  }
  for(const x of sides)ball('Stone','#8c9296',[x*.44,.07,-1.37],[.68,.55,.72]);
 }else if(type==='Chair'){
  box('Seat',teal,[0,1,0],[1.82,.28,1.76]);
  box('Backrest',teal,[0,1.92,.76],[1.82,.94,.29],[-.12,0,0]);
  for(const x of sides){
   for(const z of sides)drum('Leg',wood,[x*.68,.47,z*.68],[.16,1,.16],[z*.13,0,-x*.13]);
   box('Back support',wood,[x*.68,1.48,.77],[.14,1,.17]);
  }
 }else if(type==='Rocket'){
  drum('Hull',white,[0,1.72,0],[1.29,2.38,1.29]);
  part('Nose','Cone',orange,[0,3.53,0],[1.29,1.24,1.29]);
  drum('Engine',ink,[0,.38,0],[.85,.45,.85]);
  drum('Stripe',teal,[0,.94,0],[1.31,.22,1.31]);
  part('Porthole','Torus',gold,[0,2.13,-.62],[.97,.97,.65]);
  ball('Glass',ink,[0,2.13,-.6],[.68,.68,.24]);
  for(const x of sides)part('Fin','Wedge',orange,[x*.92,.79,0],[.33,1.58,.88],[0,-x*pi/2,0]);
 }else if(type==='Vase'){
  const o=object('Ceramic',revolve([[0,-1],[.46,-1],[.79,-.72],[.86,-.32],[.76,.05],[.39,.5],[.35,.87],[.43,1],[.34,1],[.26,.87],[.3,.51],[.66,.05],[.75,-.32],[.67,-.68],[.4,-.87],[0,-.87]],48),teal,[0,1,0]);
  p.objects.push(o);
  for(const y of [.14,1.98])drum('Gold band',gold,[0,y,0],y<1?[1.31,.05,1.31]:[.87,.06,.87]);
 }else if(type==='Hammer'){
  drum('Handle',wood,[0,1.19,0],[.28,2.38,.28]);
  drum('Grip',ink,[0,.59,0],[.36,.97,.36]);
  box('Head',ink,[0,2.56,0],[1.88,.88,.89]);
  for(const x of sides)box('End cap',gold,[x*.9,2.56,0],[.23,.99,1]);
  box('Inlay',teal,[0,2.56,-.46],[.43,.43,.05],[0,0,pi/4]);
 }
 return p;
}

const lightingDefaults={azimuth:119,elevation:48,power:1.1,fill:.88,rim:.38,ao:0,shadow:.8,softness:1.45,reflection:.42,floor:true};
const channels=[
 ['azimuth','Direction',0,360,1],['elevation','Height',5,89,1],
 ['power','Key light',0,3,.05],['fill','Ambient fill',0,2,.01],['rim','Rim light',0,2,.01],
 ['ao','Contact shading (AO)',0,1,.05],['shadow','Shadow strength',0,1,.01],['softness','Shadow softness',0,3,.05],
 ['reflection','Floor reflection',0,1,.01]
];
const skies={Studio:[[.036,.047,.071],[.42,.46,.56],[1.18,1.12,1.04]],Sunset:[[.13,.066,.08],[.53,.32,.37],[1.42,.75,.4]],Midnight:[[.007,.012,.035],[.15,.23,.4],[.33,.65,1.44]]};
// Character geometry is generated in bind space. Accessories share the same pose.
const Rig=Forge.Character;
function adultParts(r){
 const parts={};
 for(const [key,g] of Object.entries(ForgeAnatomy.layers)){
  const colors={Body:'#ffffff',Jersey:'#ffffff',Denim:'#25374c',Shoes:'#19202a',Lips:'#9c554a'};
  parts[key]={...g,color:rgb(colors[key]),texture:key==='Jersey'?r.fabric:0};
 }
 // Match the CC0 mesh's landmark coordinates and units.
 const xyz=(x,y,z)=>[x*.222,(y+8.22)*.222,-z*.222];
 function piece(name,color,p,size,modify){
  const l=parts[name]??={points:[],faces:[],weights:[],color:rgb(color)};
  const g=Model.geometry(Mesh.sphere(12,20)),off=l.points.length;
  for(const v of g.points){
   let q=v.map((n,k)=>p[k]+2*n*size[k]);
   if(modify)q=modify(q);
   l.points.push(xyz(...q));l.weights.push([2,2,1]);
  }
  for(let i=0;i<g.faces.length;i+=3)l.faces.push(off+g.faces[i],off+g.faces[i+2],off+g.faces[i+1]);
 }
 for(const s of [-1,1]){
  piece('Eyes','#f2ebe0',[s*.308,7.284,1.255],[.145,.139,.15]);
  piece('Features','#38261d',[s*.308,7.284,1.399],[.061,.062,.011]);
  piece('Pupils','#111622',[s*.308,7.284,1.408],[.029,.03,.007]);
  piece('Eyes','#fffdf5',[s*.308+.021,7.31,1.415],[.009,.01,.005]);
  piece('Brows',r.hair,[s*.329,7.48,1.455],[.22,.037,.033],([x,y,z])=>[x,y-.88*(Math.abs(x)-.32)**2,z-.51*x*x+.04]);
 }
 if(r.length){
  piece('Hair',r.hair,[0,8.09,.365],[.884,.51,1.044],([x,y,z])=>[x*(1-.05*(y-8)),y-.21*x*x+.028*Math.sin(13*x+2*z),z]);
  piece('Hair',r.hair,[0,7.63,-.09],[.907,.91,.637]);
  for(const s of [-1,1])piece('Hair',r.hair,[s*.763,7.72,.363],[.148,.48,.59]);
  for(let j=0;j<24;j++){
   const a=j*2.4;
   piece('Hair',r.hair,[.72*Math.cos(a),7.65-.48*r.length,-.04-.5*Math.abs(Math.sin(a))],[.136,.33+.64*r.length,.18],
    ([x,y,z])=>[x+.026*Math.sin(6*y+j),y,z-.2*(7.4-y)]);
  }
 }
 if(r.cape){
  const l=parts.Cape={points:[],weights:[],faces:[],color:rgb('#862945')};
  for(let y=0;y<=16;y++)for(let x=0;x<=12;x++){
   const i=l.points.length;
   l.points.push([(x-6)*(.061+.001*y),3.04-.091*y,.25+y*.01+.018*Math.cos(x*2)]);
   l.weights.push([1,1,1]);
   if(x&&y)l.faces.push(i-14,i-1,i,i-14,i,i-13);
  }
 }
 return parts;
}
function detailedExpression(points,pose){
 const [blink,smile,talk]=pose.slice(-3);
 if(!(blink||smile||talk))return points;
 return points.map(p=>{
  const [x,y,z]=p;
  if(y<3.15||z>-.21)return p;
  const eye=Math.exp(-(((Math.abs(x)-.068)/.043)**4+((y-3.442)/.038)**4));
  const lips=Math.exp(-((x/.079)**4+((y-3.292)/.068)**2));
  return [x+x*.15*smile*lips,y+(3.442-y)*blink*eye+lips*(smile*Math.abs(x)*.44-talk*.025*clamp((3.299-y)*90,0,1)),z];
 });
}
function detailedActor(){
 const o=actor(),g=ForgeAnatomy.layers.Body;
 o.name='Studio human';o.geometry=clone({points:g.points,faces:g.faces});
 Object.assign(o.rig,{detailed:true,weights:clone(g.weights),bones:clone(ForgeAnatomy.bones),length:.35,cape:false});
 o.textureScale=1.5;o.relief=.09;return o;
}
function skirt(parts,r){
 const g=parts.Skirt={points:[],faces:[],weights:[],color:rgb('#ffffff'),texture:r.fabric};
 for(let row=0;row<=12;row++)for(let j=0;j<32;j++){
  const theta=j*pi/16,width=row===0?(r.detailed?.305:.37):.394+.022*row,fold=.018*Math.cos(8*theta)*Math.min(1,row/3);
  const i=g.points.length,k=row*32+(j+1)%32;
  g.points.push([(width+fold)*Math.sin(theta),(r.detailed?2.18:2.05)-row*.083,(width*.71+fold)*Math.cos(theta)-(r.detailed?.059:0)]);
  g.weights.push([0,0,1]);
  if(row)g.faces.push(i-32,i,k,k,k-32,i-32);
 }
}
function bodyCollision(r,s,back){
 const radii=back?[[0,.33],[1,.33],[3,.22],[24,.22]]:[[0,.265],[3,.224],[24,.224],[4,.18],[25,.18]];
 const caps=radii.map(([i,w])=>{
  const b=s[i],v=V.sub(b.end,b.origin);return [b.origin,v,V.dot(v,v)||1,w];
 });
 return p=>{
  for(const [a,v,d,w] of caps){
   const c=V.add(a,V.scale(v,clamp(V.dot(V.sub(p,a),v)/d,0,1)));
   const len=V.distance(p,c);
   if(len<w&&len>1e-7)for(let k=0;k<3;k++)p[k]=c[k]+(p[k]-c[k])*w/len;
  }
  if(!back){
   const root=s[0],rel=V.sub(p,root.origin);
   const [x,y,z]=root.basis.map(axis=>V.dot(rel,axis));
   if(y>-.85){
    const depth=z+(r.detailed?.052:0);
    const d=(Math.abs(x/.49)**3+Math.abs(depth/.32)**3)**(1/3);
    if(d<1&&d>1e-6){
     const fix=V.scale(V.add(V.scale(root.basis[0],x),V.scale(root.basis[2],depth)),1/d-1);
     for(let j=0;j<3;j++)p[j]+=fix[j];
    }
   }
  }
  p[1]=Math.max(.01,p[1]);
 };
}
// A fixed 96 Hz step makes cached previews and random seeks agree.
let sim=null;
function dynamics(f){
 if(!doc.objects.some(o=>o.physics==='dynamic'))return null;
 if(!sim){
  const bodies=doc.objects.filter(o=>o.physics&&o.visible&&!o.rig).map(o=>{
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
   for(const p of o.geometry.points)for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],p[k]);hi[k]=Math.max(hi[k],p[k])}
   return {o,c:V.lerp(lo,hi,.5),ext:V.scale(V.sub(hi,lo),.5),v:[0,0,0]};
  });
  sim={bodies,frames:[]};
 }
 const {bodies,frames}=sim;
 while(frames.length<=Math.ceil(f)){
  const n=frames.length,out=new Map();
  for(const b of bodies){
   const o=b.o,t=samplePart(o,n),m=M.fromTRS([0,0,0],t.rotation,t.scale);
   b.delta=point(m,b.c);
   b.half=[0,1,2].map(k=>Math.max(.005,Math.abs(m[k])*b.ext[0]+Math.abs(m[k+4])*b.ext[1]+Math.abs(m[k+8])*b.ext[2]));
   b.free=o.physics==='dynamic'&&n>0&&!held(o,n)&&!o.holds?.some(h=>h.end===n)&&!o.keys.some(k=>k.frame===n);
   b.hidden=o.holds?.[0]?.spawned&&n<o.holds[0].start;
   if(!b.free){
    const p=V.add(t.position,b.delta);
    b.v=held(o,n-1)&&b.p?V.scale(V.sub(p,b.p),24):[0,0,0];b.p=p;
   }
   b.t=t;
  }
  for(let step=0;step<4;step++){
   for(const b of bodies)if(b.free&&!b.hidden){
    b.v[1]-=9.81/96;b.p=V.add(b.p,V.scale(b.v,1/96));
    if(b.p[1]<b.half[1]){
     b.p[1]=b.half[1];b.v[1]=Math.abs(b.v[1])<.25?0:Math.abs(b.v[1])*(b.o.bounce??.28);
     b.v[0]*=.9;b.v[2]*=.9;
    }
   }
   for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
    const a=bodies[i],b=bodies[j];if(a.hidden||b.hidden||!a.free&&!b.free)continue;
    const d=V.sub(a.p,b.p),gap=d.map((x,k)=>a.half[k]+b.half[k]-Math.abs(x));
    const depth=Math.min(...gap);if(depth<=0)continue;
    const k=gap.indexOf(depth),sign=d[k]<0?-1:1,count=Number(a.free)+Number(b.free);
    const speed=Math.min(0,(a.v[k]-b.v[k])*sign);
    const impulse=-speed*(speed<-.3?1+Math.min(a.o.bounce??.28,b.o.bounce??.28):1);
    if(a.free){a.p[k]+=sign*depth/count;a.v[k]+=sign*impulse/count}
    if(b.free){b.p[k]-=sign*depth/count;b.v[k]-=sign*impulse/count}
   }
  }
  for(const b of bodies)out.set(b.o,{...b.t,position:V.sub(b.p,b.delta)});
  frames.push(out);
 }
 return frames[Math.round(f)];
}
function animateParts(f){
 const phys=dynamics(f);
 objects.forEach((e,i)=>{
  const o=doc.objects[i],tr=phys?.get(o)||samplePart(o,f);
  for(const k of props)e[k]=tr[k];
  e.color=o.color;e.visible=o.visible&&!(o.holds?.[0]?.spawned&&f<o.holds[0].start);
  for(const k in material)e[k]=o[k];
  renderRig(o,e);
 });
 if(rigs.size)scene.update(0);
}
function figure(r,build=false){
 if(r.detailed)return adultParts(r);
 const layers={},bones=r.bones;
 function layer(key,color,texture=0){
  return layers[key]??={points:[],faces:[],weights:[],color:rgb(color),texture};
 }
 const body=layer('Body','#ffffff'),top=layer('Jersey','#ffffff',r.fabric),pants=layer('Denim','#243452'),boots=layer('Shoes','#24232e');
 const dark=layer('Features','#211620'),eyes=layer('Eyes','#fff7e8'),lip=layer('Lips','#732f39');
 const hair=layer('Hair',r.hair),sheen=layer('Highlights',hex(rgb(r.hair).map(x=>x*1.42+.023)));
 function bone(name,parent,a,b){
  if(build)return bones.push({name,parent,a,b})-1;
  return bones.findIndex(x=>x.name===name);
 }
 const sph=Model.geometry(Mesh.sphere(8,12)),fine=Model.geometry(Mesh.sphere(18,24));
 function oval(l,i,c,s,g=sph){
  if(!build&&l===body)return;
  const off=l.points.length;
  for(const p of g.points){l.points.push(c.map((v,k)=>v+2*s[k]*p[k]));l.weights.push([i,i,1])}
  for(const f of g.faces)l.faces.push(off+f);
 }
 function strand(l,i,path,width){
  for(let j=0;j<path.length;j++){
   const n=V.normalize(V.sub(path[Math.min(j+1,path.length-1)],path[Math.max(0,j-1)]));
   const u=V.normalize(V.cross(n,Math.abs(n[0])>.9?[0,1,0]:[1,0,0])),v=V.cross(n,u),off=l.points.length;
   for(let k=0;k<4;k++){
    const t=k*pi/2,b=off+k,a=off+(k+1)%4;
    l.points.push(V.add(path[j],V.scale(V.add(V.scale(u,Math.cos(t)),V.scale(v,Math.sin(t))),width*(1-.93*j/(path.length-1)))));
    l.weights.push([i,i,1]);
    if(j)l.faces.push(b-4,a-4,b,b,a-4,a);
   }
  }
 }
 const hips=bone('Hips',-1,[0,1.56,0],[0,1.87,0]),spine=bone('Spine',hips,[0,1.87,0],[0,2.84,0]);
 const head=bone('Head',spine,[0,2.84,0],[0,3.61,0]);
 oval(top,spine,[0,2.29,0],[.49,.68,.287],fine);
 oval(pants,hips,[0,1.76,0],[.43,.32,.265]);
 oval(body,spine,[0,2.84,0],[.165,.26,.16]);
 oval(body,head,[0,3.26,0],[.405,.489,.393],fine);
 oval(body,head,[0,3.186,-.385],[.059,.083,.06]);
 for(const s of [-1,1]){
  const side=s<0?'Left ':'Right ';
  oval(body,head,[s*.397,3.215,0],[.065,.107,.061]);
  oval(eyes,head,[s*.147,3.276,-.36],[.088,.061,.031]);
  oval(dark,head,[s*.147,3.274,-.387],[.038,.049,.019]);
  oval(eyes,head,[s*.159,3.291,-.406],[.011,.011,.006]);
  for(let j=0;j<20;j++){
   const x=.065+.008*j,y=3.377+.023*Math.sin(j*.15),z=-.4+x*x*1.2;
   strand(hair,head,[[s*x,y,z],[s*(x+.016),y+.021,z+.004],[s*(x+.037),y+.016,z+.012]],.007);
  }
  for(let j=0;j<12;j++){
   const x=.083+.012*j,y=3.291+.036*Math.sin(j*.28);
   strand(dark,head,[[s*x,y,-.384],[s*(x+.012),y+.009,-.405],[s*(x+.017),y+.025,-.418]],.004);
  }
  const thigh=bone(side+'thigh',hips,[s*.22,1.68,0],[s*.22,.92,-.046]);
  const shin=bone(side+'shin',thigh,bones[thigh].b,[s*.22,.175,0]);
  const foot=bone(side+'foot',shin,bones[shin].b,[s*.22,.1,-.32]);
  oval(pants,thigh,[s*.22,1.31,-.025],[.195,.513,.208]);
  oval(pants,shin,[s*.22,.564,-.02],[.157,.47,.17]);
  oval(boots,foot,[s*.22,.138,-.094],[.169,.14,.293]);
  const arm=bone(side+'upper arm',spine,[s*.457,2.665,0],[s*.68,2.09,0]);
  const fore=bone(side+'forearm',arm,bones[arm].b,[s*.735,1.58,-.06]);
  const hand=bone(side+'palm',fore,bones[fore].b,[s*.735,1.38,-.06]);
  oval(top,arm,[s*.495,2.57,0],[.179,.235,.184]);
  for(const [i,w] of [[arm,.129],[fore,.106]]){
   const b=bones[i],start=body.points.length;
   oval(body,i,V.lerp(b.a,b.b,.5),[w,(b.a[1]-b.b[1])*.5+w*.8,w]);
   for(let j=start;j<body.points.length;j++){
    const p=body.points[j],t=(b.a[1]-p[1])/(b.a[1]-b.b[1]);
    p[0]+=(t-.5)*(b.b[0]-b.a[0]);p[2]+=(t-.5)*(b.b[2]-b.a[2]);
    if(t<.13)body.weights[j]=[i,b.parent,clamp(.65+t*2,.2,1)];
   }
  }
  oval(body,hand,[s*.735,1.465,-.06],[.112,.152,.067]);
  for(let f=0;f<5;f++){
   let parent=hand,a=[s*(f?.66+.05*(f-1):.632),f?1.378:1.49,f?-.06:-.084];
   for(let k=0;k<3;k++){
    const len=[.054,.072,.078,.072,.058][f]*(1-.17*k);
    const b=V.add(a,[f?0:-s*.017,-len,f?0:-.026]);
    parent=bone(side+['thumb','index','middle','ring','little'][f]+' '+(k+1),parent,a,b);
    oval(body,parent,V.lerp(a,b,.5),[.024,len*.5+.015,.025]);a=b;
   }
  }
 }
 oval(lip,head,[0,3.066,-.366],[.115,.016,.019],fine);
 if(r.length>0){
  oval(hair,head,[0,3.57,.05],[.431,.22,.398],fine);
  oval(hair,head,[0,3.34,.178],[.434,.448,.32],fine);
  for(const side of [-1,1])oval(hair,head,[side*.389,3.357-r.length*.095,.067],[.071,.26+.12*r.length,.243],fine);
  for(let j=0;j<260;j++){
   const a=j*2.39996,front=Math.max(0,-Math.sin(a)),path=[];
   for(let k=0;k<=9;k++){
    const t=k/9,b=t*(1.86-front*.67),theta=a+.36*(1-t),q=.42+.026*Math.sin(j*21);
    const tail=Math.max(0,t-.59)*r.length*(1-front**3);
    path.push([Math.cos(theta)*(q*Math.sin(b)+tail*.13),3.31+.504*Math.cos(b)-tail,.026+Math.sin(theta)*q*Math.sin(b)+tail*.15]);
   }
   strand(j%6?hair:sheen,head,path,j%6?.018:.011);
  }
 }
 if(r.cape){
  const l=layer('Cape','#92294a');
  for(let j=0;j<=14;j++)for(let i=0;i<=12;i++){
   const a=l.points.length;
   l.points.push([(i-6)*(.079+j*.001),2.73-j*.089,.305+.019*Math.sin(i*2)+j*.015]);
   l.weights.push([spine,spine,1]);
   if(i&&j)l.faces.push(a-14,a-1,a,a-14,a,a-13);
  }
 }
 if(r.ball){
  const i=bones.findIndex(b=>b.name==='Right palm');
  oval(layer('Ball','#ff9b36'),i,[.735,1.38,-.178],[.089,.089,.089]);
 }
 return layers;
}
function actor(){
 const r={bones:[],hair:'#382431',length:.85,fabric:91,cape:true,wind:.55,human:true};
 const {Body:b}=figure(r,true);
 r.weights=b.weights;r.pose=Array(r.bones.length*3+3).fill(0);
 return {...object('Character',Mesh.box(),'#ffffff'),geometry:{points:b.points,faces:b.faces},texture:84,relief:.14,metalness:0,roughness:.62,clearcoat:0,rig:r};
}
const rigs=new Map();
let rigOpen=false,joint=0,tab='Pose',joints=[],rigVersion=0;
function clearRigs(){
 for(const state of rigs.values())for(const l of state.layers){
  renderer.disposeMesh(l.entity.mesh);l.entity.destroy();
 }
 rigs.clear();
}
// A prop owns its pickup intervals. The last release is a virtual key until
// the next authored transform, so scrubbing never depends on playback order.
const holding=(h,f)=>h.start<=f&&f<(h.end??121);
const held=(o,f)=>o.holds?.find(h=>holding(h,f));
function samplePart(o,f){
 const h=o.holds?.findLast(h=>h.start<=f);
 if(!h)return Model.sample(o,f);
 const end=h.end??121;
 if(f<end)return Rig.grasp(doc.objects[h.owner],h,f);
 const next=o.keys.find(t=>t.frame>=end);
 if(next&&f>=next.frame)return Model.sample(o,f);
 const tr=Rig.grasp(doc.objects[h.owner],h,end);
 if(next){
  const u=(f-end)/(next.frame-end);
  for(const k of props)tr[k]=V.lerp(tr[k],next[k],u);
 }
 return tr;
}
function checkHolds(p,vector){
 const slots=new Set();
 for(const o of p.objects){
  if(o.holds===undefined)continue;
  if(o.rig||!Array.isArray(o.holds)||o.holds.length>121)throw Error('Invalid grab track.');
  let until=0;
  for(const h of o.holds){
   const to=h.end??121;
   if(!Number.isInteger(h.owner)||!p.objects[h.owner]?.rig?.human||!['Left','Right'].includes(h.side)||
      !Number.isInteger(h.start)||h.start<until||!Number.isInteger(to)||to<=h.start||to>121||
      !vector(h.center)||!vector(h.scale)||h.scale.some(n=>n<.001)||!vector(h.rotation)||
      !Number.isFinite(h.depth)||h.depth<0||h.depth>10000)throw Error('Invalid or overlapping grab. Release the object first.');
   for(let f=h.start;f<to;f++){
    const id=h.owner+h.side+f;
    if(slots.has(id))throw Error('This hand already has a prop during those frames.');
    slots.add(id);
   }
   until=to;
  }
 }
}
let hand='Right',chosen=-1,fitHeld=true;
function grabPart(part,side){
 const tr=samplePart(part,frame),actorScale=Model.sample(active(),frame).scale;
 const size=Math.min(...actorScale);
 const rot=M.fromTRS([0,0,0],tr.rotation,tr.scale);
 const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
 const a=lo.slice(),b=hi.slice();
 for(const p of part.geometry.points){
  const q=point(rot,p);
  for(let i=0;i<3;i++){
   lo[i]=Math.min(lo[i],p[i]);hi[i]=Math.max(hi[i],p[i]);
   a[i]=Math.min(a[i],q[i]);b[i]=Math.max(b[i],q[i]);
  }
 }
 const factor=fitHeld?Math.min(1,.17*size/(Math.max(...V.sub(b,a))||1)):1;
 const scale=V.scale(tr.scale,factor);
 if(scale.some(x=>x<.001))throw Error('Mesh too large to fit. Turn off Fit to palm.');
 const track=part.holds??=[];
 const future=track.find(h=>h.start>frame);
 const h={owner:index,side,start:frame,center:V.lerp(lo,hi,.5),depth:(b[2]-a[2])*factor/(2*size),scale,rotation:tr.rotation.slice()};
 if(future)h.end=future.start;
 track.push(h);track.sort((x,y)=>x.start-y.start);
}
function handControls(panel,o){
 const box=el('div');box.id='grabBox';panel.append(box);
 const control=(text,id,fn)=>{
  const btn=el('button',text);btn.id=id;btn.onclick=fn;box.append(btn);return btn;
 };
 const side=el('select');side.id='gripHand';side.setAttribute('aria-label','Grabbing hand');
 for(const s of ['Right','Left'])side.add(new Option(s+' hand',s));
 side.value=hand;side.onchange=()=>{hand=side.value;update()};box.append(side);
 const entries=[];
 doc.objects.forEach((p,i)=>{for(const h of p.holds||[])if(h.owner===index&&h.side===hand)entries.push({p,i,h})});
 entries.sort((a,b)=>a.h.start-b.h.start);
 const current=entries.find(t=>holding(t.h,frame));
 if(current){
  const {h,p}=current;
  box.append(el('strong','Holding '+p.name));
  const release=control('Release at frame '+frame,'dropProp',()=>change(()=>h.end=frame));
  release.disabled=h.start===frame;
  box.append(el('p',release.disabled?'Move the timeline forward to release.':'The prop stays at the release pose until you animate it.'));
 }else if(hand==='Right'&&o.rig.ball){
  control('Remove demo ball','removeBall',()=>change(()=>o.rig.ball=false));
 }else{
  const pick=el('select');pick.id='gripObject';pick.setAttribute('aria-label','Object to grab');
  doc.objects.forEach((p,i)=>{
   if(!p.rig&&p.visible&&!held(p,frame))pick.add(new Option(p.name+' · '+(i+1),i));
  });
  pick.add(new Option('＋ New cube','cube'));pick.add(new Option('＋ New sphere','sphere'));
  if([...pick.options].some(t=>t.value===String(chosen)))pick.value=chosen;
  pick.onchange=()=>chosen=pick.value;box.append(pick);
  const label=el('label'),fit=el('input');fit.type='checkbox';fit.checked=fitHeld;
  fit.onchange=()=>fitHeld=fit.checked;label.append(fit,' Fit large props to palm');box.append(label);
  control('Grab at frame '+frame,'grabProp',()=>change(()=>{
   const type=pick.value;
   let part=doc.objects[Number(type)];
   const spawned=!part;
   if(!part){
    const cube=type==='cube';
    part=object(cube?'Grip cube':'Grip sphere',cube?Mesh.box():Mesh.sphere(),cube?'#ff9c3f':'#4ed2cb',target.slice(),[.16,.16,.16]);
    part.visible=true;doc.objects.push(part);
   }
   grabPart(part,hand);if(spawned)part.holds[0].spawned=true;chosen=doc.objects.indexOf(part);
  }));
  box.append(el('p','Snaps to the palm. Move the arm in Pose, then return here to release.'));
 }
 for(const {p,h} of entries){
  const row=el('div'),jump=el('button',p.name+' · '+h.start+'–'+(h.end??'end')),remove=el('button','×');
  row.className='row';jump.title='Go to pickup';remove.title='Remove grab';
  jump.onclick=()=>{pause();frame=h.start;update();draw()};
  remove.onclick=()=>change(()=>{p.holds=p.holds.filter(x=>x!==h);if(!p.holds.length)delete p.holds});
  row.append(jump,remove);box.append(row);
 }
}
function renderRig(o,e){
 const r=o.rig;
 e.scatter=o.scatter;
 if(!r)return;
 let state=rigs.get(o);
 if(!state){
  state={layers:[]};rigs.set(o,state);
  if(r.human){
   const parts=figure(r);
   delete parts.Body;if(r.skirt)skirt(parts,r);
   for(const [name,g] of Object.entries(parts)){
    const entity=scene.spawn({mesh:Model.mesh(g),color:g.color,texture:g.texture,roughness:.74,relief:.25});
    state.layers.push({name,g,entity});
   }
  }
 }
 const pose=Rig.sample(o,frame);
 if(r.human)for(const part of doc.objects){
  const h=held(part,frame);
  if(h&&doc.objects[h.owner]===o)Rig.curl(r,pose,h,frame);
 }
 const key=pose.join()+':'+rigVersion;
 const changed=key!==state.key;
 if(changed){
  state.key=key;state.s=Rig.solve(r,pose);
  e.posed={points:Rig.skin(r.detailed?detailedExpression(o.geometry.points,pose):o.geometry.points,r.weights,state.s),faces:o.geometry.faces};
  renderer.deform(e,e.posed);
 }
 for(const l of state.layers){
  const {entity:a,g,name}=l;
  for(const k of props)a[k]=e[k];
  a.visible=o.visible;
  if(!changed&&(!['Cape','Skirt'].includes(name)||l.frame===frame)&&(name!=='Ball'||!r.catchDemo||l.frame===frame))continue;
  if(name==='Ball')l.frame=frame;
  let points=g.points;
  const [blink,smile,talk]=pose.slice(-3);
  if(['Hair','Highlights','Eyes','Lips','Features'].includes(name)){
   const key=JSON.stringify(state.s[2].basis)+state.s[2].origin.join()+(['Hair','Highlights'].includes(name)?'':[blink,smile,talk].join());
   if(l.headKey===key)continue;
   l.headKey=key;
  }
  if(r.detailed&&['Eyes','Features','Lips','Pupils'].includes(name))points=detailedExpression(points,pose);
  else if(name==='Eyes'||name==='Features'||name==='Lips'){
   points=points.map(([x,y,z])=>{
    if(name==='Lips'){
     const edge=Math.min(1,Math.abs(x)/.115);
     y=3.066+(y-3.066)*(1+3*talk)+smile*edge*edge*.064-.02*talk;
     z+=x*x*.85;
     x*=1+.25*smile;
    }else y=3.275+(y-3.275)*(1-.94*blink);
    return [x,y,z];
   });
  }
  points=Rig.skin(points,g.weights,state.s);
  if(name==='Ball'&&r.catchDemo&&(frame<22||frame>108)){
   const t=frame<22?(22-frame)/22:(frame-108)/12;
   points=points.map(p=>V.add(p,[0,t*t*1.2,-1.4*t]));
  }
  const cloth=name==='Cape'||name==='Skirt',pins=name==='Cape'?13:96;
  if(cloth){
   const time=Math.floor(frame);
   if(l.sim&&l.frame===time&&!changed)continue;
   if(!l.sim||time<l.frame||changed&&time===l.frame){
    const start=Rig.skin(g.points,g.weights,Rig.solve(r,Rig.sample(o,0)));
    l.sim=Rig.cloth(start,g.faces,points.map((_,i)=>i<pins));l.frame=-1;
   }
   for(let n=l.frame+1;n<=time;n++){
    const bones=n===time?state.s:Rig.solve(r,Rig.sample(o,n));
    const anchors=n===time?points:Rig.skin(g.points.slice(0,pins),g.weights,bones);
    const next=l.sim(anchors,r.wind,n,bodyCollision(r,bones,name==='Cape'));
    if(n===time)points=next;
   }
   l.frame=time;
  }
  if(cloth){
   // Duplicate the back with reversed winding and independent normals.
   const n=points.length;
   l.posed={points:points.concat(points),faces:g.faces.concat(g.faces.map(i=>i+n).reverse())};
  }else l.posed={points,faces:g.faces};
  renderer.deform(a,l.posed);
 }
}
function showRig(e){
 const o=active(),r=o.rig;
 joints=[];if(!r||!['Pose','Weights','Bones'].includes(tab))return;
 const s=rigs.get(o).s,m=e.worldMatrix(),screen=p=>project(point(m,p));
 for(const [i,b] of s.entries()){
  const a=screen(b.origin),end=screen(b.end),color=i===joint?'#ffb04c':'#7ce7ec';
  if(!a||!end)continue;
  line(a,end,'#10253cca',5);line(a,end,color,i===joint?4:2);
  dot(end,i===joint?6:3,color);joints.push({i,end});
 }
 if(tab==='Weights'){
  e.posed.points.forEach((v,k)=>{
   const [a,b,t]=r.weights[k],w=a===joint?t:b===joint?1-t:0;
   dot(screen(v),2.6,'hsla('+Math.round(224*(1-w))+' 95% 60% / .8)');
  });
 }
}
function stamp(x,y){
 const o=active(),e=objects[index],m=e.worldMatrix(),r=o.rig;
 const size=+$('weightSize').value,strength=+$('weightValue').value;
 const pts=e.posed.points.map(p=>project(point(m,p)));
 let z=Infinity;
 for(const p of pts)if(p&&Math.hypot(x-p[0],y-p[1])<size)z=Math.min(z,p[2]);
 pts.forEach((p,k)=>{
  if(!p||Math.hypot(x-p[0],y-p[1])>=size)return;
  if(!$('through').checked&&p[2]>z+(ortho?size*radius/(h*cam.far):size*.003/h))return;
  const [a,b,t]=r.weights[k];
  let other=a===joint?b:b===joint?a:t>=.5?a:b;
  if(other===joint)other=r.bones[joint].parent<0?1:r.bones[joint].parent;
  r.weights[k]=[joint,other,strength];
 });
 rigVersion++;draw();
}
function rigStart(e,x,y){
 const r=active()?.rig;
 if(!r)return false;
 if(tab==='Weights'){
  drag={paint:true,id:e.pointerId,old:snapshot()};stamp(x,y);return true;
 }
 const hit=joints.filter(({end:p})=>Math.hypot(x-p[0],y-p[1])<10).sort((a,b)=>Math.hypot(x-a.end[0],y-a.end[1])-Math.hypot(x-b.end[0],y-b.end[1]))[0];
 if(!hit)return false;
 joint=hit.i;update();draw();
 if(tab==='Bones')return true;
 const end=rigs.get(active()).s[joint].end,b=brushFrame(),world=point(objects[index].worldMatrix(),end);
 drag={ik:true,id:e.pointerId,x,y,end,b,old:snapshot(),factor:(ortho?2*cam.ortho:2*V.dot(V.sub(world,cam.position),cam.forward())*Math.tan(cam.fov/2))/h};
 return true;
}
function rigMove(d,x,y){
 if(d.paint)return stamp(x,y);
 const v=V.add(V.scale(d.b.right,x-d.x),V.scale(d.b.up,d.y-y));
 const target=V.add(d.end,v.map((n,i)=>n*d.factor/d.b.scale[i]));
 Rig.reach(active().rig,poseEdit(),joint,target,+$('chain').value);draw();
}
function poseEdit(){
 const t=edit();
 return t===active()?t.rig.pose:t.pose;
}
function fitRig(){
 delete active().physics;
 if(active().holds)throw Error("Remove the object’s grabs before rigging it.");
 const o=active(),ps=o.geometry.points,min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
 for(const p of ps)p.forEach((n,i)=>{min[i]=Math.min(min[i],n);max[i]=Math.max(max[i],n)});
 const span=V.sub(max,min),axis=span.indexOf(Math.max(...span));
 const pt=t=>V.lerp(min,max,.5).map((n,k)=>k===axis?min[k]+span[k]*t:n);
 const bones=[0,1,2].map(i=>({name:'Bone '+(i+1),parent:i-1,a:pt(i/3),b:pt((i+1)/3)}));
 o.rig={bones,weights:Rig.bind(ps,bones),pose:Array(12).fill(0)};
 for(const k of o.keys)k.pose=o.rig.pose.slice();
 joint=1;tab='Bones';
}
function openRig(on){
 pane="";
 pause();rigOpen=on;
 if(on){$('mode').value='Object';showLights(false);face=vertex=-1}
 update();draw();$('right').scrollTop=0;
}
$('characters').onclick=()=>openRig(!rigOpen);
$('rigDone').onclick=()=>openRig(false);
$('actor').onclick=$('adult').onclick=event=>{
 change(()=>{
  const o=event.currentTarget.id==='adult'?detailedActor():actor();
  if(objects.length)o.position[0]=bounds(objects.map((_,i)=>i))[1][0]+1;
  insert(o);joint=7;tab='Pose';frame=0;
 });yaw=pi;pitch=.04;focus();
};
$('catchDemo').onclick=()=>{
    change(()=>{
     const a=actor(),rig=a.rig;rig.ball=true;rig.catchDemo=true;a.name='Catch & lift';
     if(objects.length)a.position[0]=bounds(objects.map((_,i)=>i))[1][0]+1;
     for(const [frame,lift,curl] of [[0,0,0],[22,14,0],[32,14,1],[62,99,1],[85,99,1],[108,14,1],[120,0,0]]){
      const pose=rig.pose.slice();
      rig.bones.forEach(({name},i)=>{
       if(name==='Right forearm')pose[i*3]=lift;
       if(/^Right .* [123]$/.test(name))pose[i*3]=curl*(name.includes('thumb')?22:51);
      });
      pose[pose.length-2]=lift/110;
      a.keys.push({frame,pose,...Object.fromEntries(props.map(k=>[k,a[k].slice()]))});
     }
     insert(a);frame=0;tab='Hands';joint=rig.bones.findIndex(b=>b.name==='Right forearm');
    });yaw=pi-.47;pitch=.11;focus();$('play').click();
  };
// Fit a Y-up, X-spread rest skeleton in the mesh's local coordinates.
$('fitHuman').onclick=()=>change(()=>{
 const o=active();
 if(!o||o.rig||o.holds)throw Error('Choose an unrigged mesh without grips.');
 const ps=o.geometry.points,min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity);
 for(const p of ps)p.forEach((v,i)=>{min[i]=Math.min(v,min[i]);max[i]=Math.max(v,max[i])});
 const span=V.sub(max,min);
 if(Math.min(span[0],span[1])<.001)throw Error('Use a Y-up mesh with arms extended across X.');
 const pt=(x,y,z=0)=>[x+.5,y,z+.5].map((v,i)=>min[i]+v*span[i]);
 const bones=[];
 const bone=(name,parent,a,b)=>bones.push({name,parent,a,b})-1;
 const hips=bone('Hips',-1,pt(0,.5),pt(0,.58));
 const spine=bone('Spine',hips,pt(0,.58),pt(0,.81));
 bone('Head',spine,pt(0,.81),pt(0,.98));
 for(const s of [-1,1]){
  const side=s===1?'Right ':'Left ';
  const arm=bone(side+'upper arm',spine,pt(s*.105,.81),pt(s*.275,.81));
  const fore=bone(side+'forearm',arm,pt(s*.275,.81),pt(s*.43,.81));
  bone(side+'palm',fore,pt(s*.43,.81),pt(s*.5,.81));
  const thigh=bone(side+'thigh',hips,pt(s*.058,.5),pt(s*.062,.27,-.045));
  const shin=bone(side+'shin',thigh,pt(s*.062,.27,-.045),pt(s*.065,.045));
  bone(side+'foot',shin,pt(s*.065,.045),pt(s*.065,.025,-.42));
 }
 delete o.physics;
 o.rig={bones,weights:Rig.bind(ps,bones),pose:Array(bones.length*3+3).fill(0)};
 for(const k of o.keys)k.pose=o.rig.pose.slice();
 joint=4;tab='Pose';
});
$('bind').onclick=()=>change(fitRig);
$('boneList').onchange=e=>{joint=+e.target.value;update();draw()};
$('weightValue').oninput=e=>$('influence').value=Math.round(e.target.value*100)+'%';
function rigPanel(o){
 const show=rigOpen&&$('lighting').hidden&&$('mode').value==='Object';
 $('characters').setAttribute('aria-pressed',show);$('rigPanel').hidden=!show;
 if(!show)return;
 $('inspector').hidden=true;
 const r=o?.rig,panel=$('rigControls'),list=$('boneList');
 $('rigSetup').hidden=!!r;$('fitHuman').disabled=$('bind').disabled=!o;$('rigBody').hidden=!r;
 $('scatterBox').replaceChildren();
 function slider(name,value,min,max,step,set,parent=panel){
  const label=el('label',name),out=el('output'),input=el('input');
  Object.assign(input,{type:'range',min,max,step,value});input.setAttribute('aria-label',name);
  out.value=fmt(value);let old;
  input.oninput=()=>{pause();old??=snapshot();out.value=fmt(+input.value);set(+input.value);draw()};
  input.onchange=()=>{if(old){record(old);old=null;update();draw()}};
  label.append(out,input);parent.append(label);
 }
 if(o)slider('Skin scattering',o.scatter??(o.texture>=76&&o.texture<=90?.42:0),0,1,.01,v=>o.scatter=v,$('scatterBox'));
 if(!r)return;
 joint=clamp(joint,0,r.bones.length-1);
 const tabs=['Pose','Bones','Weights',...(r.human?['Hands','Face','Style']:[])];
 if(!tabs.includes(tab))tab='Pose';
 const pose=Rig.sample(o,frame),b=r.bones[joint];
 $('rigTabs').replaceChildren(...tabs.map(name=>{
  const btn=el('button',name);btn.setAttribute('aria-pressed',tab===name);
  btn.onclick=()=>{tab=name;update();draw()};return btn;
 }));
 list.hidden=!['Pose','Weights','Bones'].includes(tab);
 list.replaceChildren(...r.bones.map((x,i)=>new Option(x.name,i)));list.value=joint;
 $('poseHelp').hidden=tab!=='Pose';$('weightsHelp').hidden=tab!=='Weights';
 panel.replaceChildren();
 function button(name,fn){
  const btn=el('button',name);btn.onclick=()=>change(fn);panel.append(btn);
 }
 function selectField(label,options,value,fn){
  const tag=el('label',label),sel=el('select');tag.append(sel);
  options.forEach(([k,n])=>sel.add(new Option(n,k)));
  sel.value=value;sel.onchange=()=>change(()=>fn(sel.value));panel.append(tag);
 }
 if(tab==='Pose'){
  for(let k=0;k<3;k++)slider('Rotate '+'XYZ'[k],pose[joint*3+k],-180,180,1,v=>poseEdit()[joint*3+k]=v);
  button('Reset joint',()=>poseEdit().fill(0,joint*3,joint*3+3));
  button('Rest pose',()=>poseEdit().fill(0));

 }
 if(tab==='Bones'){
  const name=el('input');name.value=b.name;name.setAttribute('aria-label','Bone name');
  name.onchange=()=>change(()=>b.name=name.value.trim()||b.name);
  if(!r.human)panel.append(name);
  if(!r.human){
   for(const k of joint?['b']:['a','b']){
    const tag=el('label',k==='a'?'Root position':'Joint position'),row=el('div');row.className='triple';
    b[k].forEach((x,i)=>{
     const n=el('input');Object.assign(n,{type:'number',step:.05,value:fmt(x)});
     n.onchange=()=>change(()=>{
      b[k][i]=n.valueAsNumber;
      if(k==='b')for(const child of r.bones)if(child.parent===joint)child.a=b.b.slice();
     });row.append(n);
    });tag.append(row);panel.append(tag);
   }
   button('Add child bone',()=>{
    r.bones.push({parent:joint,a:b.b.slice(),b:V.add(b.b,V.sub(b.b,b.a)),name:'Bone '+(r.bones.length+1)});
    for(const t of [r,...o.keys])t.pose.splice(-3,0,0,0,0);joint=r.bones.length-1;
   });
   button('Auto weights',()=>r.weights=Rig.bind(o.geometry.points,r.bones));
   panel.append(el('p','Adjust positions in local X, Y, Z. Auto weights replaces painted values.'));
   button('Remove rig',()=>{delete o.rig;for(const k of o.keys)delete k.pose});
  }else panel.append(el('p','This character has a fixed skeleton. Use Pose to rotate its joints or Weights to edit their influence.'));
 }
 if(tab==='Hands'){
  handControls(panel,o);
  for(const side of ['Left','Right']){
   panel.append(el('h3',side+' hand'));
   for(const finger of ['thumb','index','middle','ring','little']){
    const i=r.bones.findIndex(b=>b.name===side+' '+finger+' 1');
    const sign=(side==='Right'?1:-1)*(finger==='thumb'?-1:1);
    slider(side+' '+finger,r.detailed?pose[i*3+1]*sign/.72:pose[i*3],-15,90,1,v=>{
     const p=poseEdit();
     for(let j=0;j<3;j++){
      const k=(i+j)*3,t=j===2?.8*v:v;
      if(r.detailed){p[k+1]=t*sign*.72;p[k+2]=-t*sign*.65}
      else p[k]=t;
     }
    });
   }
  }
  panel.append(el('p','Finger sliders adjust the base pose. Gripping adds an automatic curl.'));
 }
 if(tab==='Face')for(const [i,n] of ['Blink','Smile','Talk'].entries())slider(n,pose.at(i-3),0,1,.01,v=>poseEdit()[pose.length+i-3]=v);
 if(tab==='Style'){
  const opts=(a,b)=>catalog.slice(a-1,b).map(t=>[t.id,t.name]);
  selectField('Skin',opts(76,90),o.texture,v=>{o.texture=+v;o.color=[1,1,1]});
  selectField('Shirt',opts(91,100),r.fabric,v=>r.fabric=+v);
  const tag=el('label','Hair color '),color=el('input');color.type='color';color.value=r.hair;tag.append(color);panel.append(tag);
  color.onchange=()=>change(()=>r.hair=color.value);
  selectField('Hair length',[[0,'Shaved'],[.35,'Short'],[.85,'Medium'],[1.7,'Long']],r.length,v=>r.length=+v);
  button(r.cape?'Remove cape':'Add cloth cape',()=>r.cape=!r.cape);
  button(r.skirt?'Remove skirt':'Add cloth skirt',()=>r.skirt=!r.skirt);
  if(r.cape||r.skirt)slider('Wind',r.wind,0,3,.05,v=>r.wind=v);
  panel.append(el('p','Play to simulate cloth against the torso and legs.'));
 }
}
function validate(p){
 if(!p||p.format!=='forge-model-1'||!Array.isArray(p.objects)||p.objects.length>500||!Object.hasOwn(skies,p.light)||typeof p.name!=='string')throw Error('Choose a Forge model project or OBJ.');
 if(p.lighting!==undefined){
  const l=p.lighting;if(l&&typeof l==='object')l.ao??=0;
  if(!l||typeof l.floor!=='boolean'||channels.some(([k,,min,max])=>!Number.isFinite(l[k])||l[k]<min||l[k]>max))throw Error('Invalid lighting settings.');
 }
 const vector=v=>Array.isArray(v)&&v.length===3&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6);
 const validCurve=k=>k.curve==null||Array.isArray(k.curve)&&k.curve.length===4&&k.curve.every(x=>Number.isFinite(x)&&x>=0&&x<=1);
 if(p.camera!=null&&(!Array.isArray(p.camera)||p.camera.length>121||p.camera.some((k,i)=>!validCurve(k)||!vector(k.target)||!Number.isInteger(k.frame)||k.frame<0||k.frame>120||i&&k.frame<=p.camera[i-1].frame||![k.yaw,k.pitch,k.radius].every(Number.isFinite)||k.radius<.001||k.radius>1e6)))throw Error('Invalid camera track.');
 if(p.lens!=null&&(!p.lens||typeof p.lens!=='object'||Array.isArray(p.lens)||!Object.values(p.lens).every(Number.isFinite)))throw Error('Invalid lens.');
 let total=0;
 for(const o of p.objects){
  o.relief??=.55;o.reflections??=0;o.opacity??=1;
  if(o.texture!=null&&(!Number.isInteger(o.texture)||o.texture<0||o.texture>Forge.Textures.catalog.length)||
     o.textureScale!=null&&(!Number.isFinite(o.textureScale)||o.textureScale<.05||o.textureScale>64)||
     o.textureFit!=null&&!['Stretch','Tile','World'].includes(o.textureFit)||
     o.textureAngle!=null&&![0,90,180,270].includes(o.textureAngle)||
     o.previousSurface!=null&&Object.keys(material).some(k=>!Number.isFinite(o.previousSurface[k])||o.previousSurface[k]<0||o.previousSurface[k]>1)||
     o.originalColor!=null&&(!vector(o.originalColor)||o.originalColor.some(x=>x<0||x>1)))throw Error('Invalid texture settings.');
  if(o.physics&&(!['dynamic','static'].includes(o.physics)||o.rig)||o.bounce!=null&&!(Number.isFinite(o.bounce)&&o.bounce>=0&&o.bounce<=1))throw Error('Invalid physics settings.');
  Model.validate(o.geometry);
  const mask=o.geometry.mask;
  if(mask!=null&&(!Array.isArray(mask)||mask.length!==o.geometry.points.length||mask.some(v=>v!==0&&v!==1)))throw Error('Clear the sculpt mask before editing topology.');
  total+=o.geometry.points.length;
  if(total>250000||typeof o.name!=='string'||!vector(o.color)||o.color.some(x=>x<0||x>1)||typeof o.visible!=='boolean'||!Array.isArray(o.keys)||o.keys.length>121||Object.keys(material).some(k=>!(Number.isFinite(o[k])&&o[k]>=0&&o[k]<=1)))throw Error('Invalid material, animation or scene size.');
  for(const t of [o,...o.keys])if(!props.every(k=>vector(t[k]))||t.scale.some(n=>n<.001))throw Error('Invalid transform.');
  if(o.scatter!=null&&(!Number.isFinite(o.scatter)||o.scatter<0||o.scatter>1))throw Error('Invalid scattering.');
  if(o.rig){
   Rig.validate(o);
   const r=o.rig;
   if(r.human&&(!/^#[0-9a-f]{6}$/i.test(r.hair)||![0,.35,.85,1.7].includes(r.length)||!(Number.isInteger(r.fabric)&&r.fabric>=91&&r.fabric<=100)||!Number.isFinite(r.wind)||r.wind<0||r.wind>3||JSON.stringify(r.bones.map(b=>b.name))!==humanNames))throw Error('Invalid character.');
  }
  o.keys.forEach((k,i)=>{if(!validCurve(k)||!Number.isInteger(k.frame)||k.frame<0||k.frame>120||i&&k.frame<=o.keys[i-1].frame)throw Error('Invalid keyframes.')});
 }
 if(p.objects.filter(o=>o.physics).length>100)throw Error('Use up to 100 colliders.');
 checkHolds(p,vector);return p;
}
const humanNames=JSON.stringify(actor().rig.bones.map(b=>b.name));
let doc;
try{doc=validate(JSON.parse(localStorage.getItem(key)))}catch{doc=validate(window.solarSample||blank())}
let index=0,vertex=-1,face=-1,objects=[],yaw=2.38,pitch=.36,radius=6.8,target=[0,.77,0],wire=false,grid=true,ortho=false;
let frame=0,playing=false,then=0,drag=null,projected=[],handles=[],w,h,project;
const active=()=>doc.objects[index],past=[],future=[];
function snapshot(){return JSON.stringify([doc,index])}
// localStorage has a small quota. Keep the last oversized project separately.
let recoveryDB,revision=0;
function openRecovery(){
 return recoveryDB??=new Promise((resolve,reject)=>{
  const q=indexedDB.open('forge-project-recovery',1);
  q.onupgradeneeded=()=>q.result.createObjectStore('projects');
  q.onerror=()=>reject(q.error);q.onsuccess=()=>resolve(q.result);
 });
}
async function recovery(text){
 const db=await openRecovery();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('projects',text?'readwrite':'readonly'),store=tx.objectStore('projects');
  const q=text?store.put(text,key):store.get(key);
  tx.oncomplete=()=>resolve(q.result);tx.onabort=()=>reject(tx.error);
 });
}
const restoreLarge=$('restoreLarge');
restoreLarge.onclick=async()=>{
 try{
  const data=await recovery();if(!data)return;
  reset(validate(JSON.parse(data)));
 }catch{note('Could not restore that project. Open a saved .forge file.')}
};
if(window.indexedDB)recovery().then(data=>restoreLarge.hidden=!data).catch(()=>{});
function save(){
 const text=JSON.stringify(doc),id=++revision;
 try{
  localStorage.setItem(key,text);note('Saved in this browser.');
 }catch{
  note('Saving large project…');
  recovery(text).then(()=>{
   restoreLarge.hidden=false;
   if(id===revision)note('Large project saved. Use Restore large project to reopen.');
  }).catch(()=>{if(id===revision)note('Autosave unavailable. Use Save project to keep your work.')});
 }
}
function record(old){
 sim=null;
 if(old!==snapshot()){
  past.push(old);future.length=0;
  while(past.length>1&&(past.length>35||past.reduce((n,s)=>n+s.length,0)>12000000))past.shift();
  save();
 }
}
function change(fn){
 pause();const old=snapshot();
 try{fn();validate(doc);record(old)}catch(e){[doc,index]=JSON.parse(old);note(e.message)}
 rebuild();
}
function history(from,to){
 if(!from.length)return;
 pause();to.push(snapshot());[doc,index]=JSON.parse(from.pop());face=vertex=-1;save();rebuild();
}
let playback;
function pause(){cancelAnimationFrame(playback);playing=false;$('play').textContent='▶ Play'}
function rebuild(){
 sim=null;
 clearRigs();
 for(const e of objects){renderer.disposeMesh(e.mesh);e.destroy()}
 scene.update(0);
 objects=doc.objects.map(o=>Model.spawn(scene,o));scene.update(0);
 if(!active())index=doc.objects.length?0:-1;
 update();draw();
}
function transform(m,p){
 const [x,y,z]=p;
 return [0,1,2,3].map(i=>x*m[i]+y*m[i+4]+z*m[i+8]+m[i+12]);
}
function point(m,p){return transform(m,p).slice(0,3)}
function bounds(indices){
 const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
 for(const i of indices){
  const m=objects[i].worldMatrix();
  for(const g of [objects[i].posed||doc.objects[i].geometry,...(rigs.get(doc.objects[i])?.layers.map(l=>l.posed)||[])])for(const p of g.points){
   const q=point(m,p);
   for(let j=0;j<3;j++){lo[j]=Math.min(q[j],lo[j]);hi[j]=Math.max(q[j],hi[j])}
  }
 }
 return [lo,hi];
}
function focus(all=false){
 const ids=all?objects.map((o,i)=>i).filter(i=>doc.objects[i].visible):active()?[index]:[];
 if(!ids.length)return;
 const [lo,hi]=bounds(ids);target=V.lerp(lo,hi,.5);radius=Math.max(.35,V.distance(lo,hi)*1.23/Math.min(1,w/h));draw();
}
function line(a,b,col,width=1){
 if(!a||!b)return;
 ctx.lineWidth=width;ctx.strokeStyle=col;ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.stroke();
}
function dot(p,r,col){if(!p)return;ctx.beginPath();ctx.arc(p[0],p[1],r,0,2*pi);ctx.fillStyle=col;ctx.fill()}
function draw(){
 w=overlay.clientWidth;h=overlay.clientHeight;if(!w||!h)return;
 const ratio=Math.min(2,devicePixelRatio||1);
 if(overlay.width!==Math.round(w*ratio)||overlay.height!==Math.round(h*ratio)){overlay.width=Math.round(w*ratio);overlay.height=Math.round(h*ratio)}
 ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
 const [fog,amb,sun]=skies[doc.light];
 const fx=doc.lighting||lightingDefaults,az=fx.azimuth*rad,alt=fx.elevation*rad;
 scene.studio=doc.objects.some(o=>o.physics==='dynamic')?{...fx,ground:0}:fx;
 scene.fogColor=fog;scene.fogDensity=0;scene.ambient=V.scale(amb,fx.fill);
 scene.light.direction=[-Math.sin(az)*Math.cos(alt),-Math.sin(alt),-Math.cos(az)*Math.cos(alt)];
 scene.light.color=V.scale(sun,fx.power);
 cam.yaw=-yaw;cam.pitch=-pitch;cam.fov=.79;cam.near=Math.max(.001,radius/1500);cam.far=Math.max(500,radius*120);
 cam.position=V.sub(target,V.scale(cam.forward(),radius));
 if(cam.lens){
  const right=V.normalize(V.cross(cam.forward(),cam.up)),up=V.cross(right,cam.forward());
  cam.position=V.add(cam.position,V.add(V.scale(right,cam.lens[0]),V.scale(up,cam.lens[1])));
 }
 cam.ortho=ortho?radius*.41:0;
 const vp=M.multiply(ortho?M.orthographic(-cam.ortho*w/h,cam.ortho*w/h,-cam.ortho,cam.ortho,cam.near,cam.far):M.perspective(cam.fov,w/h,cam.near,cam.far),cam.viewMatrix());
 project=p=>{const [x,y,z,t]=transform(vp,p);return t<=0||z< -t||z>t?null:[(1+x/t)*w/2,(1-y/t)*h/2,z/t]};
 animateParts(frame);
 renderer.textureFocus=active()?.texture||0;
 renderer.reflectionFocus=objects[index];
 renderer.render(scene);textureStatus();
 if(grid&&!busy&&$('lighting').hidden){
  const step=10**Math.floor(Math.log10(radius/3)),cx=Math.round(target[0]/step),cz=Math.round(target[2]/step);
  for(let i=-16;i<=16;i++)for(let j=-16;j<16;j++){
   const x=(cx+i)*step,z=(cz+j)*step,u=(cx+j)*step,v=(cz+i)*step;
   line(project([x,0,z]),project([x,0,z+step]),x===0?'#559fff72':'#bcc5e016');
   line(project([u,0,v]),project([u+step,0,v]),v===0?'#ff716c82':'#bcc5e016');
  }
 }
 $('timeline').value=frame;$('frame').textContent=frame+' / 120 · 24 fps';
 handles=[];projected=[];
 const o=active();$('info').textContent=(ortho?'Orthographic':'Perspective')+(o?'  /  '+o.name:'');
 if(!$('lighting').hidden){
  $('hint').textContent='Lighting preview · Drag to orbit · Wheel to zoom';return;
 }
 if(!o||!o.visible||playing||busy)return;
 const m=objects[index].worldMatrix(),g=o.geometry,mode=$('mode').value;
 const grip=held(o,frame);
 if(grip){$('hint').textContent='Held by '+doc.objects[grip.owner].name+' · Edit in Character → Hands';return}
 if(!$('rigPanel').hidden){showRig(objects[index]);$('hint').textContent=tab==='Weights'?'Drag to paint · Option-drag to orbit':'Character · Drag joints in Pose · Wheel to zoom';return}
 if(mode==='Sculpt'){showMask(o,m);if(!wire)return}
 projected=g.points.map(p=>project(point(m,p)));
 if(wire||mode!=='Object'){
  ctx.beginPath();
  for(let i=0;i<g.faces.length;i+=3){
   const a=projected[g.faces[i]],b=projected[g.faces[i+1]],c=projected[g.faces[i+2]];
   if(a&&b&&c){ctx.moveTo(...a);ctx.lineTo(...b);ctx.lineTo(...c);ctx.closePath()}
  }
  ctx.strokeStyle=wire?'#ffbe68aa':'#ffb25c69';ctx.lineWidth=.8;ctx.stroke();
 }
 if(mode==='Sculpt')return;
 if(mode==='Face'&&face>=0){
  const a=g.faces.slice(face,face+3).map(i=>projected[i]);
  if(a.every(Boolean)){ctx.beginPath();ctx.moveTo(...a[0]);ctx.lineTo(...a[1]);ctx.lineTo(...a[2]);ctx.closePath();ctx.fillStyle='#ff91288c';ctx.fill()}
 }
 if(mode==='Vertex'){for(const p of projected)dot(p,2.3,'#ffca80');dot(projected[vertex],5,'white')}
 if(mode==='Face'||(mode==='Vertex'&&vertex<0))return;
 const origin=mode==='Vertex'?point(m,g.points[vertex]):objects[index].position;
 const a=project(origin);if(!a)return;
 const kind=mode==='Vertex'?'vertex':tool;
 const cols=['#ff6670','#62e59f','#6fa7ff'];
 const badge=(end,k,square=false)=>{
  const col=cols[k]||'#ffca77';
  if(square){ctx.fillStyle=col;ctx.fillRect(end[0]-9,end[1]-9,18,18)}
  else dot(end,9,col);
  ctx.fillStyle='#141620';ctx.font='bold 11px system-ui';ctx.textAlign='center';
  ctx.fillText('XYZ'[k]||'✥',end[0],end[1]+4);
 };
 if(kind==='rotation'){
  for(let k=0;k<3;k++){
   const r=50+k*22,angle=-pi/2+2*pi*k/3;
   const end=[a[0]+r*Math.cos(angle),a[1]+r*Math.sin(angle)];
   ctx.beginPath();ctx.arc(a[0],a[1],r,0,2*pi);ctx.strokeStyle='#141825b0';ctx.lineWidth=5;ctx.stroke();
   ctx.strokeStyle=cols[k];ctx.lineWidth=drag?.axis?.k===k?4:2;ctx.stroke();
   handles.push({kind,k,center:a,r,end});badge(end,k);
  }
  return;
 }
 const screenScale=(ortho?2*cam.ortho:2*V.dot(V.sub(origin,cam.position),cam.forward())*Math.tan(cam.fov/2))/h;
 const right=V.normalize(V.cross(cam.forward(),cam.up)),up=V.cross(right,cam.forward());
 for(let k=0;k<3;k++){
  const axis=[0,0,0];axis[k]=1;
  const dir=kind==='vertex'||kind==='scale'?V.sub(point(m,axis),point(m,[0,0,0])):axis;
  const dx=V.dot(dir,right),dy=-V.dot(dir,up),len=Math.hypot(dx,dy);
  if(len<V.length(dir)*.05)continue;
  const end=[a[0]+dx*88/len,a[1]+dy*88/len];
  line(a,end,'#101520aa',5);line(a,end,cols[k],2.5);badge(end,k,kind==='scale');
  handles.push({kind,end,k,x:dx/len,y:dy/len,units:screenScale/len});
 }
 if(kind!=='vertex'){
  badge(a,-1,kind==='scale');
  handles.push({kind,end:a,k:-1,right,up,units:screenScale});
 }
}
let tool='position';
const transformHints={
 position:'Drag X, Y or Z to move · Drag the gold center to move freely',
 rotation:'Drag a colored ring to rotate around X, Y or Z',
 scale:'Drag a square to stretch · Drag the gold center up or down to resize evenly'
};
function chooseTool(kind){
 rigOpen=false;
 if(drag)return;
 if(!$('lighting').hidden)showLights(false);
 pause();tool=kind;$('mode').value='Object';select(index);
}
for(const kind of props){
 $(kind+'Tool').onclick=()=>chooseTool(kind);
 $(kind+'Reset').onclick=()=>change(()=>edit()[kind]=kind==='scale'?[1,1,1]:[0,0,0]);
}
$('ground').onclick=()=>change(()=>{
 const bottom=bounds([index])[0][1];
 edit().position[1]-=bottom;
});
function hitHandle(x,y){
 let best=null,min=13;
 for(const a of handles){
  const d=a.r?Math.abs(Math.hypot(x-a.center[0],y-a.center[1])-a.r):Math.hypot(x-a.end[0],y-a.end[1]);
  if(d<min){min=d;best=a}
 }
 return best;
}
function dragTransform(d,dx,dy){
 sim=null;
 const a=d.axis,k=a.k;
 const snap=(v,step)=>$('transformSnap').checked?Math.round(v/step)*step:v;
 const delta=dx*a.x+dy*a.y;
 if(a.kind==='vertex'){
  movePoint(k,clamp(d.start[k]+snap(delta*a.units,.1),-100000,100000));
  const obj=objects[index];renderer.disposeMesh(obj.mesh);obj.mesh=Model.mesh(active().geometry);
  return;
 }
 const tr=edit(),values=tr[a.kind];
 if(a.kind==='rotation'){
  const angle=Math.atan2(d.y+dy-a.center[1],d.x+dx-a.center[0]);
  const diff=angle-d.angle;
  d.turn+=Math.atan2(Math.sin(diff),Math.cos(diff));d.angle=angle;
  values[k]=clamp(d.start[k]+snap(d.turn,15*rad),-999999,999999);
 }else if(a.kind==='scale'){
  const factor=clamp(snap(2**((k<0?dx-dy:delta)/100),.1),.001,1000);
  for(let i=0;i<3;i++)if(k<0||k===i)values[i]=clamp(d.start[i]*factor,.001,999999);
 }else if(k<0){
  for(let i=0;i<3;i++)values[i]=clamp(d.start[i]+snap((dx*a.right[i]-dy*a.up[i])*a.units,.1),-999999,999999);
 }else values[k]=clamp(d.start[k]+snap(delta*a.units,.1),-999999,999999);
 const inputs=$('trs').querySelectorAll('input');
 values.forEach((n,i)=>inputs[props.indexOf(a.kind)*3+i].value=fmt(n/(a.kind==='rotation'?rad:1)));
}
function cancelTransform(){
 if(!drag)return;
 const d=drag;drag=null;
 if(d.old){[doc,index]=JSON.parse(d.old);rebuild()}
 if(overlay.hasPointerCapture(d.id))overlay.releasePointerCapture(d.id);
}
const el=(tag,text='')=>{const n=document.createElement(tag);n.textContent=text;return n};
function select(i){
 if($('mode').value!=='Object')rigOpen=false;
 index=i;face=vertex=-1;update();draw();
 $('tree').querySelector('.active')?.scrollIntoView({block:'nearest'});
}
function edit(force=false){
 const o=active();
 if(held(o,frame))throw Error('Release the prop before editing its transform.');
 if(!force&&!o.keys.length&&!o.holds)return o;
 if(o.holds&&!o.keys.length&&frame>0)o.keys.push({frame:0,...Object.fromEntries(props.map(k=>[k,o[k].slice()]))});
 let t=o.keys.find(k=>k.frame===frame);
 if(!t){
  const src=samplePart(o,frame);t={frame};
  for(const k of props)t[k]=src[k].slice();
  if(o.rig)t.pose=Rig.sample(o,frame);
  o.keys.push(t);o.keys.sort((a,b)=>a.frame-b.frame);
 }
 return t;
}
function movePoint(k,v){
 const points=active().geometry.points,origin=points[vertex];
 if($('weld').getAttribute('aria-pressed')==='true'){
  for(const p of points)if(p!==origin&&V.distance(p,origin)<1e-6)p[k]=v;
 }
 origin[k]=v;
}
$('weld').onclick=()=>$('weld').setAttribute('aria-pressed',$('weld').getAttribute('aria-pressed')!=='true');
$('mirror').onclick=()=>change(()=>{
 const g=active().geometry;
 for(const p of g.points)p[0]*=-1;
 for(let i=0;i<g.faces.length;i+=3)[g.faces[i],g.faces[i+1]]=[g.faces[i+1],g.faces[i]];
});
function triple(parent,k,values){
 const row=el('div'),unit=k==='rotation'?rad:1;
 row.className='triple';parent.append(el('label',k==='rotation'?'Rotation (°)':k[0].toUpperCase()+k.slice(1)),row);
 values.forEach((v,j)=>{
  const input=el('input');input.type='number';input.step=unit===1?.05:1;input.value=fmt(v/unit);
  input.setAttribute('aria-label',k+' '+'XYZ'[j]);
  input.onchange=()=>change(()=>{
   if(k==='vertex')movePoint(j,input.valueAsNumber);
   else edit()[k][j]=input.valueAsNumber*unit;
  });row.append(input);
 });
}
for(const k in material){
 const label=el('label',k[0].toUpperCase()+k.slice(1)),out=el('output'),input=el('input');
 input.id=k;input.type='range';input.min=0;input.max=1;input.step=.01;
 label.append(out,input);$(k==='relief'?'reliefControl':'sliders').append(label);
}
for(const k of ['color',...Object.keys(material)]){
 let old;
 const input=$(k);
 input.oninput=()=>{
  pause();old??=snapshot();const v=k==='color'?rgb(input.value):input.valueAsNumber;
  active()[k]=v;if(k!=='color')input.previousSibling.value=v;
  $('preset').value='Custom';draw();
 };
 input.onchange=()=>{if(old){record(old);old=null;update()}};
}
const library=$('library'),catalog=Forge.Textures.catalog;
function textureStatus(){
 const id=active()?.texture;
 const size=renderer.textureSize(id);
 $('resolution').textContent=!id?'':!size?'Hidden':size===4096||renderer.mapError||size===renderer.mapLimit?size+' × '+size:size+' px · loading';
}
renderer.onTextureReady=draw;
function paintSwatch(canvas,id){
 const n=canvas.width;
 canvas.getContext('2d').putImageData(new ImageData(Forge.Textures.pixels(id,n),n,n),0,0);
}
const clothFinish=[
 [.81,.17],[.89,.53],[.92,.42],[.93,.36],[.8,.12],
 [.32,.08],[.74,.14],[.56,.51],[.84,.36],[.85,.23]
];
function applyTexture(id){
 library.close();
 change(()=>{
  const o=active();
  if(id>=76){
   o.previousSurface??=Object.fromEntries(Object.keys(material).map(k=>[k,o[k]]));
   const [roughness,relief]=id<=90?[.62,.14]:clothFinish[id-91];
   Object.assign(o,{roughness,relief,metalness:0,clearcoat:id===96?.13:0,emissive:0,reflections:0,opacity:1});
  }else if(o.previousSurface){
   for(const k in material)o[k]=o.previousSurface[k];
   delete o.previousSurface;
  }
  if(id){
   if(!o.texture)o.originalColor=o.color.slice();
   o.color=[1,1,1];o.texture=id;o.textureScale??=1;
  }else{
   if(o.originalColor)o.color=o.originalColor;
   delete o.texture;delete o.originalColor;delete o.textureScale;delete o.textureAngle;delete o.textureFit;
  }
 });
}
function filterTextures(){
 const query=$('searchTexture').value.trim().toLowerCase();
 const group=$('category').value;
 let count=0;
 for(const tile of $('samples').children){
  const terms=tile.title.toLowerCase()+(tile.dataset.category==='Clothing'?' fabric clothes cloth textile':'');
  tile.hidden=(group!=='All'&&group!==tile.dataset.category)||!terms.includes(query);
  if(!tile.hidden)count++;
  tile.setAttribute('aria-pressed',Number(tile.dataset.id)===active()?.texture);
 }
 $('found').textContent=count+' / '+catalog.length;
 $('samples').scrollTop=0;
}
for(const name of new Set(['Skin','Clothing',...catalog.map(t=>t.category)]))$('category').add(new Option(name,name));
$('category').onchange=$('searchTexture').oninput=filterTextures;
$('browse').onclick=()=>{
 pause();
 if(!$('samples').childElementCount){
  for(const {id,name,category} of catalog){
   const tile=el('button'),canvas=el('canvas');canvas.width=canvas.height=288;
   tile.dataset.category=category;tile.dataset.id=id;tile.title=category+' · '+name;
   tile.append(canvas,el('span',name));tile.onclick=()=>applyTexture(id);
   $('samples').append(tile);
  }
 }
 filterTextures();library.showModal();
 const tiles=[...$('samples').children].sort((a,b)=>Number(a.hidden)-Number(b.hidden));
 function batch(){
  if(!library.open)return;
  for(let i=0;i<2&&tiles.length;i++){
   const tile=tiles.shift();
   if(!tile.dataset.drawn){paintSwatch(tile.firstChild,+tile.dataset.id);tile.dataset.drawn='1'}
  }
  if(tiles.length)requestAnimationFrame(batch);
 }
 requestAnimationFrame(batch);
};
for(const category of ['Skin','Clothing']){
 $('show'+category).onclick=()=>{
  $('searchTexture').value='';$('category').value=category;$('browse').click();
 };
}
$('done').onclick=()=>library.close();
$('clearTexture').onclick=()=>applyTexture(0);
$('tiling').onchange=()=>change(()=>active().textureScale=$('tiling').valueAsNumber);
$('mapping').onchange=()=>change(()=>active().textureFit=$('mapping').value);
$('spinMap').onclick=()=>change(()=>active().textureAngle=((active().textureAngle||0)+90)%360);
let repeatBefore;
$('tileSlider').oninput=()=>{
 pause();repeatBefore??=snapshot();
 const value=Math.max(.05,Math.round(2**$('tileSlider').valueAsNumber*100)/100);
 active().textureScale=value;$('tiling').value=value;
 objects[index].textureScale=value;draw();
};
$('tileSlider').onchange=()=>{if(repeatBefore){record(repeatBefore);repeatBefore=null;update()}};
function updateTexture(o){
 $('mapping').value=o.textureFit||'Tile';
 $('spinMap').textContent='↻ '+(o.textureAngle||0)+'°';
 $('tileSlider').value=Math.log2(o.textureScale??1);
 const tile=catalog[o.texture-1];
 $('browse').textContent=tile?tile.name:'Browse '+catalog.length+' textures';
 $('clearTexture').hidden=$('repeatRow').hidden=!tile;
 $('tiling').value=o.textureScale??1;
}

function update(){
 const o=active();
 if(o?.rig&&$('mode').value!=='Object'){
  $('mode').value='Object';face=vertex=-1;note('Finish mesh edits before rigging. Use Character to pose a rig.');
 }
 $('dynamicsBox').hidden=!o||!!o.rig;
 $('physics').value=o?.physics||'off';$('bounce').value=o?.bounce??.28;
 $('bounceRow').hidden=o?.physics!=='dynamic';
 const mode=$('mode').value,enabled=sculpting();
 $('sculpt').setAttribute('aria-pressed',enabled);$('sculpt').disabled=!o||!!o.rig;
 $('sculptPanel').hidden=!enabled||!o;$('inspector').hidden=enabled&&!!o||!$('lighting').hidden;
 $('brushRing').hidden=true;
 if(o)$('detailCount').textContent=o.geometry.points.length.toLocaleString()+' vertices';
 if(!enabled)overlay.style.cursor='default';
 for(const kind of props)$(kind+'Tool').setAttribute('aria-pressed',mode==='Object'&&!rigOpen&&kind===tool);
 $('hint').textContent=!$('lighting').hidden?'Lighting preview · Drag to orbit · Wheel to zoom':!o?'Drag to orbit · Shift-drag to pan · Wheel to zoom':mode==='Object'?transformHints[tool]:
  enabled?'Drag to sculpt · Option-drag to orbit · Shift-drag to pan · Esc cancels':
  mode==='Vertex'?'Select a point and drag its axis handle':'Select a triangle to extrude it';
 $('undo').disabled=!past.length;$('redo').disabled=!future.length;
 syncLights();
 $('name').value=doc.name;$('light').value=doc.light;$('num').textContent=doc.objects.length;
 const scroll=$('tree').scrollTop;
 $('tree').replaceChildren(...doc.objects.map((item,i)=>{
  const row=el('div'),eye=el('button',item.visible?'◉':'○'),name=el('button',item.name);
  eye.title=item.visible?'Hide':'Show';eye.onclick=()=>change(()=>item.visible=!item.visible);
  name.onclick=()=>select(i);name.ondblclick=()=>focus();row.append(eye,name);
  if(i===index)row.className='active';return row;
 }));
 $('tree').scrollTop=scroll;
 $('emptyScene').hidden=!!doc.objects.length;
 if(!o&&enabled)$('mode').value='Object';
 rigPanel(o);syncPane();
 $('props').hidden=!o;$('marks').replaceChildren();
 for(const id of ['key','copy','delete','focus','unkey'])$(id).disabled=!o;
 if(!o)return;
 updateTexture(o);
 $('label').value=o.name;$('color').value=hex(o.color);$('preset').value='Custom';
 for(const k in material){$(k).value=o[k];$(k).previousSibling.value=fmt(o[k])}
 $('trs').replaceChildren();const t=samplePart(o,frame);
 for(const k of props)triple($('trs'),k,t[k]);
 if(held(o,frame)){
  $('key').disabled=true;
  for(const input of $('trs').querySelectorAll('input'))input.disabled=true;
 }
 for(const part of doc.objects)for(const h of part.holds||[]){
  if(part!==o&&h.owner!==index)continue;
  const mark=el('i');mark.className='grabMark';
  mark.style.left=h.start/1.2+'%';mark.style.width=((h.end??120)-h.start)/1.2+'%';
  $('marks').append(mark);
 }
 const g=o.geometry;
 $('meshStats').textContent=g.points.length+' vertices · '+g.faces.length/3+' triangles';
 $('vertex').hidden=vertex<0;$('vertex').replaceChildren();
 if(vertex>=0)triple($('vertex'),'vertex',g.points[vertex]);
 $('face').hidden=face<0;
 $('unkey').disabled=!o.keys.some(k=>k.frame===frame);
 for(const k of o.keys){const m=el('i','◆');m.style.left=k.frame/1.2+'%';$('marks').append(m)}
}
$('preset').onchange=()=>{
 const name=$('preset').value;
 const vals={'Car paint':[.14,.63,1,0,.65,1],Chrome:[.08,1,.45,0,1,1],Glass:[.07,.08,1,0,1,.43],Rubber:[.86,0,0,0,0,1],Neon:[.3,0,.1,1,0,1],Clay:[.72,0,0,0,0,1]}[name];
 if(vals)change(()=>{
  const o=active();
  [o.roughness,o.metalness,o.clearcoat,o.emissive,o.reflections,o.opacity]=vals;
  if(name==='Chrome')o.color=rgb('#edf2fc');
  if(name==='Glass')o.color=rgb('#94bcd3');
 });
};
$('label').onchange=()=>change(()=>active().name=$('label').value.trim()||'Part');
$('name').onchange=()=>change(()=>doc.name=$('name').value.trim()||'Untitled');
function showLights(on){
 if(on)pane="";
 $('lighting').hidden=!on;$('inspector').hidden=on;
 $('lights').setAttribute('aria-pressed',on);$('right').scrollTop=0;
 $('grid').disabled=on;$('wire').disabled=on;update();draw();
}
$('lights').onclick=()=>showLights($('lighting').hidden);
$('returnProps').onclick=()=>showLights(false);
$('light').onchange=()=>change(()=>doc.light=$('light').value);
$('floorOn').onchange=()=>change(()=>{(doc.lighting??={...lightingDefaults}).floor=$('floorOn').checked});
$('resetLights').onclick=()=>change(()=>{delete doc.lighting;doc.light='Studio'});
function syncLights(){
 const fx=doc.lighting||lightingDefaults;
 $('floorOn').checked=fx.floor;$('floorOptions').hidden=!fx.floor;
 for(const [k,,,max] of channels){
  const input=$('fx-'+k);input.value=fx[k];
  input.previousSibling.value=k==='softness'?fx[k].toFixed(2)+'×':max>3?fx[k]+'°':Math.round(fx[k]*100)+'%';
 }
}
for(const [k,title,min,max,step] of channels){
 const label=el('label',title),input=el('input'),out=el('output');
 input.type='range';input.id='fx-'+k;input.min=min;input.max=max;input.step=step;
 label.append(out,input);$(k==='reflection'?'floorOptions':'illumination').append(label);
 let old;
 input.oninput=()=>{
  old??=snapshot();(doc.lighting??={...lightingDefaults})[k]=input.valueAsNumber;
  syncLights();draw();
 };
 input.onchange=()=>{if(old){record(old);old=null;update()}};
}
$('undo').onclick=()=>history(past,future);$('redo').onclick=()=>history(future,past);
function insert(o){index=doc.objects.push(o)-1;face=vertex=-1;$('mode').value='Object'}
$('add').onclick=()=>change(()=>{
 const n=$('shape').value,mesh=primitive[n]();
 insert(object(n,mesh,'#ef9944',target.slice()));
});
$('copy').onclick=()=>change(()=>{
 const o=clone(active());delete o.holds;o.name+=' copy';for(const t of [o,...o.keys])t.position[0]+=.5;insert(o);
});
$('delete').onclick=()=>change(()=>{doc.objects.splice(index,1);
 for(const o of doc.objects)if(o.holds){
  o.holds=o.holds.filter(h=>h.owner!==index);
  for(const h of o.holds)if(h.owner>index)h.owner--;
  if(!o.holds.length)delete o.holds;
 }
 face=vertex=-1});
$('bevel').onclick=()=>change(()=>{
 const o=active(),s=Model.sample(o,frame).scale;
 const g={points:o.geometry.points.map(p=>p.map((x,i)=>x*s[i])),faces:o.geometry.faces};
 const beveled=Model.bevel(g,$('bevelRadius').valueAsNumber,$('bevelSteps').valueAsNumber);
 o.geometry={points:beveled.points.map(p=>p.map((x,i)=>x/s[i])),faces:beveled.faces};
 face=vertex=-1;
});
$('bake').onclick=()=>change(()=>{
 const o=active();o.geometry=Model.bakeRelief({...o,scale:Model.sample(o,frame).scale});
 o.relief=0;face=vertex=-1;
});
$('divide').onclick=()=>change(()=>{active().geometry=Model.subdivide(active().geometry);face=vertex=-1});
$('extrude').onclick=()=>change(()=>active().geometry=Model.extrude(active().geometry,face,$('depth').valueAsNumber));
$('smooth').onclick=()=>change(()=>{
 const g=active().geometry,points=[],seen=new Map();
 const map=g.points.map(p=>{
  const id=p.map(v=>Math.round(v*1e5)).join();
  if(!seen.has(id))seen.set(id,points.push(p)-1);
  return seen.get(id);
 });
 active().geometry={points,faces:g.faces.map(i=>map[i])};face=vertex=-1;
});
$('mode').onchange=()=>{if(!$('lighting').hidden)showLights(false);select(index)};
$('focus').onclick=()=>focus();$('all').onclick=()=>focus(true);
for(const [id,a,b] of [['front',pi,0],['side',pi/2,0],['top',0,pi/2-.001]]){
 $(id).onclick=()=>{yaw=a;pitch=b;draw()};
}
for(const id of ['wire','grid','persp'])$(id).onclick=()=>{
 const on=id==='wire'?wire=!wire:id==='grid'?grid=!grid:ortho=!ortho;
 $(id).setAttribute('aria-pressed',on);draw();
};
// Brush calculations use the part's rotated coordinate frame in scene units.
// Mirror about the local pivot so turning or moving a part keeps its symmetry.
function makeBall(){
 let g={points:[[1,0,0],[0,0,1],[-1,0,0],[0,0,-1],[0,1,0],[0,-1,0]],faces:[]};
 for(let i=0;i<4;i++)g.faces.push(4,(i+1)%4,i,5,i,(i+1)%4);
 for(let i=0;i<6;i++){
  g=Model.subdivide(g);
  g.points=g.points.map(p=>V.scale(V.normalize(p),.5));
 }
 return g;
}
const sculpting=()=>$('mode').value==='Sculpt'&&$('lighting').hidden;
function brushSigns(){
 let signs=[[1,1,1]];
 for(const [i,k] of [...'XYZ'].entries())if($('sym'+k).checked)
  signs=signs.concat(signs.map(s=>s.map((a,j)=>i===j?-a:a)));
 return signs;
}
function setSculpt(on){
 pane="";
 if(drag)return;
 pause();$('mode').value=on?'Sculpt':'Object';
 if(!$('lighting').hidden)showLights(false);
 select(index);$('right').scrollTop=0;
}
$('startBall').onclick=()=>{
  if(doc.objects.length)return;
  change(()=>{
   const part=object('Sculpt sphere',Mesh.shared.box,'#d29775');
   part.geometry=makeBall();part.roughness=.72;part.metalness=0;part.clearcoat=0;
   insert(part);
  });
  yaw=pi;pitch=0;grid=false;$('grid').setAttribute('aria-pressed','false');
  setSculpt(true);focus();
 };
$('sculpt').onclick=()=>setSculpt(!sculpting());
$('finishSculpt').onclick=()=>setSculpt(false);
$('refine').onclick=()=>$('divide').click();
for(const name of ['Draw','Clay','Push','Grab','Smooth','Flatten','Inflate','Mask','Unmask']){
 const b=el('button',name);b.dataset.tool=name;
 b.onclick=()=>{
  for(const other of $('brushes').children)other.setAttribute('aria-pressed',other===b);
  $('brushes').dataset.tool=name;
 };
 $('brushes').append(b);
}
$('brushes').firstChild.click();
for(const id of ['brushSize','strength']){
 const input=$(id);
 input.oninput=()=>{input.previousSibling.value=input.value+(id==='strength'?'%':' px')};
 input.oninput();
}
function cursorAt(x,y){
 const r=$('brushSize').valueAsNumber;
 Object.assign($('brushRing').style,{left:x+'px',top:y+'px',width:2*r+'px',height:2*r+'px'});
 $('brushRing').hidden=false;
}
overlay.onpointerleave=()=>$('brushRing').hidden=true;
function brushFrame(){
 const e=objects[index],m=e.worldMatrix();
 const axes=[0,4,8].map(i=>V.normalize([m[i],m[i+1],m[i+2]]));
 const local=v=>axes.map(a=>V.dot(v,a)),f=cam.forward(),right=V.normalize(V.cross(f,cam.up));
 return {eye:local(V.sub(cam.position,e.position)),f:local(f),right:local(right),up:local(V.cross(right,f)),scale:e.scale.slice()};
}
// Find the nearest triangle on the selected surface, including in orthographic view.
function brushHit(d,x,y){
 const factor=2*(cam.ortho||Math.tan(cam.fov/2))/h;
 const offset=V.add(V.scale(d.right,(x-w/2)*factor),V.scale(d.up,(h/2-y)*factor));
 const origin=ortho?V.add(d.eye,offset):d.eye,ray=ortho?d.f:V.add(d.f,offset);
 const {points,faces}=active().geometry,s=d.scale;
 let best=Infinity,normal;
 for(let i=0;i<faces.length;i+=3){
  const a=points[faces[i]],b=points[faces[i+1]],c=points[faces[i+2]];
  const ax=a[0]*s[0],ay=a[1]*s[1],az=a[2]*s[2];
  const bx=b[0]*s[0]-ax,by=b[1]*s[1]-ay,bz=b[2]*s[2]-az;
  const cx=c[0]*s[0]-ax,cy=c[1]*s[1]-ay,cz=c[2]*s[2]-az;
  const nx=by*cz-bz*cy,ny=bz*cx-bx*cz,nz=bx*cy-by*cx;
  const den=nx*ray[0]+ny*ray[1]+nz*ray[2];
  if(den>=-1e-16)continue;
  const dx=origin[0]-ax,dy=origin[1]-ay,dz=origin[2]-az;
  const t=-(dx*nx+dy*ny+dz*nz)/den;
  if(t<=cam.near||t>=best)continue;
  const qx=dy*ray[2]-dz*ray[1],qy=dz*ray[0]-dx*ray[2],qz=dx*ray[1]-dy*ray[0];
  const u=-(qx*cx+qy*cy+qz*cz)/den,v=(qx*bx+qy*by+qz*bz)/den;
  if(u< -1e-7||v< -1e-7||u+v>1.0000001)continue;
  best=t;normal=V.normalize([nx,ny,nz]);
 }
 if(!normal)return null;
 const units=factor*(ortho?1:best);
 return {center:V.add(origin,V.scale(ray,best)),normal,units,r:d.size*units};
}
// Bisect shared edges intersecting the dab. Split every incident triangle,
// including boundary neighbors, to avoid cracks between detail levels.
function refineDab(g,d,budget){
 const {points,faces}=g,mid=new Map(),next=points.slice(),out=[];
 const centers=d.signs.map(sign=>d.first.center.map((v,k)=>v*sign[k]));
 const limit=Math.min(65535,budget,points.length+4096);
 const split=(i,j)=>{
  const id=Math.min(i,j)*65536+Math.max(i,j);
  if(mid.has(id))return mid.get(id);
  let m=-1;
  if(next.length<limit){
   const a=points[i],b=points[j],p=V.lerp(a,b,.5);
   const len2=a.reduce((n,v,k)=>n+((v-b[k])*d.scale[k])**2,0);
   if(len2>(d.first.r*.12)**2&&centers.some(c=>p.reduce((n,v,k)=>n+(v*d.scale[k]-c[k])**2,0)<d.first.r**2*1.8))
    m=next.push(p)-1;
  }
  mid.set(id,m);return m;
 };
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i],b=faces[i+1],c=faces[i+2],ab=split(a,b),bc=split(b,c),ca=split(c,a);
  const count=(ab>=0)+(bc>=0)+(ca>=0);
  if(count===3)out.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
  else if(count===0)out.push(a,b,c);
  else{
   const v=[a,b,c],m=[ab,bc,ca],k=m.findIndex((n,t)=>n>=0&&m[(t+2)%3]<0);
   const x=v[k],y=v[(k+1)%3],z=v[(k+2)%3],u=m[k],w=m[(k+1)%3];
   out.push(x,u,z);
   if(w<0)out.push(u,y,z);else out.push(u,y,w,u,w,z);
  }
 }
 if(out.length>600000||next.length===points.length)return g;
 return {points:next,faces:out};
}
$('unmask').onclick=()=>change(()=>{delete active().geometry.mask});
function showMask(o,m){
 const g=o.geometry;if(!g.mask)return;
 ctx.fillStyle='#57d6ffb0';let shown=0;
 for(let i=0;i<g.mask.length;i++)if(g.mask[i]){
  const p=project(point(m,g.points[i]));
  if(p){ctx.fillRect(p[0]-2,p[1]-2,4,4);shown++}
 }
 $('hint').textContent=shown+' masked vertices · Paint Unmask or clear mask';
}

function prepareSculpt(d){
 const o=active();let g=o.geometry;
 const spare=250000-doc.objects.reduce((sum,p)=>sum+p.geometry.points.length,0)+g.points.length;
 if(!g.mask&&$('autoDetail').checked){
  while(g.points.length<1800&&g.faces.length<12000){
   const next=Model.subdivide(g);if(next.points.length>spare)break;g=next;
  }
 }
 if(!g.mask&&$('localDetail').checked&&d.brush!=='Unmask')g=refineDab(g,d,spare);
 if(g!==o.geometry){o.geometry=g;const e=objects[index];renderer.disposeMesh(e.mesh);e.mesh=Model.mesh(g)}
 // Keep split normals on hard edges but move coincident positions as one.
 const groups=new Map();
 const vertices=g.points.map((p,i)=>{
  const key=p.map(a=>Math.round(a*1e6)).join();
  if(!groups.has(key))groups.set(key,{indices:[],neighbors:new Set(),orig:p.map((x,k)=>x*d.scale[k])});
  const v=groups.get(key);v.indices.push(i);return v;
 });
 if(d.brush==='Smooth')for(let i=0;i<g.faces.length;i+=3)for(let j=0;j<3;j++){
  const a=vertices[g.faces[i+j]],b=vertices[g.faces[i+(j+1)%3]];
  if(a!==b){a.neighbors.add(b);b.neighbors.add(a)}
 }
 d.groups=[...groups.values()];
 // Match the neighborhood result on symmetric vertices even when diagonals
 // of the underlying triangles point in different directions.
 if(d.signs.length>1&&(d.brush==='Smooth'||d.brush==='Inflate')){
  const pairs=new Map();
  for(const v of d.groups){
   const key=v.orig.map((n,i)=>Math.round((d.signs.some(sign=>sign[i]<0)?Math.abs(n):n)*1e6)).join();
   if(!pairs.has(key))pairs.set(key,[]);
   v.pairs=pairs.get(key);v.pairs.push(v);
  }
  d.symAxes=[0,1,2].map(i=>d.signs.some(sign=>sign[i]<0));
 }
}
function sculptDab(d,hit,x,y){
 const g=active().geometry,mesh=objects[index].mesh;
 const grab=d.brush==='Grab',delta=grab?V.scale(V.add(V.scale(d.right,x-d.x),V.scale(d.up,d.y-y)),hit.units):null;
 const reflect=(p,sign)=>p.map((v,i)=>v*sign[i]);
 const mirrors=d.signs.map(sign=>({center:reflect(hit.center,sign),n:reflect(hit.normal,sign),move:grab&&reflect(delta,sign)}));
 const changes=[],r2=hit.r*hit.r;
 for(const v of d.groups){
  const i=v.indices[0],p=grab?v.orig:g.points[i];
  const a=grab?p[0]:p[0]*d.scale[0],b=grab?p[1]:p[1]*d.scale[1],c=grab?p[2]:p[2]*d.scale[2];
  let sum=0,max=0,dx=0,dy=0,dz=0;
  for(const mirror of mirrors){
   const fx=a-mirror.center[0],fy=b-mirror.center[1],fz=c-mirror.center[2];
   const t=(fx*fx+fy*fy+fz*fz)/r2;
   if(t>=1)continue;
   const weight=(1-t)**2;
   const direction=grab?mirror.move:mirror.n;
   const multiplier=d.brush==='Flatten'?-(fx*direction[0]+fy*direction[1]+fz*direction[2]):1;
   dx+=direction[0]*weight*multiplier;dy+=direction[1]*weight*multiplier;dz+=direction[2]*weight*multiplier;
   max=Math.max(max,weight);sum+=weight;
  }
  if(!sum)continue;
  if(d.brush==='Mask'||d.brush==='Unmask'){
   if(max>.025){
    g.mask??=Array(g.points.length).fill(0);
    for(const j of v.indices)g.mask[j]=Number(d.brush==='Mask');
    d.changed=true;
   }
   continue;
  }
  if(g.mask?.[i])continue;
  let move=[dx/sum,dy/sum,dz/sum],gain=d.strength*max;
  if(d.brush==='Smooth'){
   if(!v.neighbors.size)continue;
   const mean=[0,0,0];
   for(const other of v.neighbors){
    const q=g.points[other.indices[0]];
    for(let k=0;k<3;k++)mean[k]+=q[k]*d.scale[k]/v.neighbors.size;
   }
   move=V.sub(mean,[a,b,c]);gain*=.9;
  }else if(d.brush==='Clay'){
   // Build toward an offset plane, keeping the tops of overlapping dabs flat.
   const plane=mirrors.reduce((a,m)=>V.dot(m.n,move)>V.dot(a.n,move)?m:a);
   const height=V.dot(plane.n,V.sub([a,b,c],plane.center));
   move=plane.n;gain*=Math.max(0,.22*hit.r-height);
  }else if(grab)gain*=1.6;
  else if(d.brush!=='Flatten'){
   if(d.brush==='Inflate'){
    const n=[0,0,0];
    for(const j of v.indices)for(let k=0;k<3;k++)n[k]+=mesh.vertices[6*j+3+k]/d.scale[k];
    move=V.normalize(n);
   }
   gain*=hit.r*.18*(d.brush==='Push'?-1:1);
  }
  const q=V.add([a,b,c],V.scale(move,gain)).map((n,k)=>clamp(n/d.scale[k],-100000,100000));
  changes.push([v,q]);
 }
 if(g.mask&&!g.mask.some(Boolean))delete g.mask;
 if(d.symAxes){
  const changed=new Map(changes);
  for(const [v,q] of changes){
   if(v.pairs[0]!==v)continue;
   for(const sibling of v.pairs){
    const other=changed.get(sibling);if(!other)continue;
    for(let k=0;k<3;k++){
     if(d.symAxes[k]&&Math.abs(v.orig[k])<1e-7)other[k]=0;
     else other[k]=q[k]*(d.symAxes[k]&&v.orig[k]*sibling.orig[k]<0?-1:1);
    }
   }
  }
 }
 for(const [v,q] of changes)for(const i of v.indices)g.points[i]=q.slice();
 if(changes.length)d.changed=true;
}
function sculptStroke(d,x,y){
 if(d.brush==='Grab')sculptDab(d,d.first,x,y);
 else{
  const dist=Math.hypot(x-d.lastX,y-d.lastY),spacing=Math.max(2,d.size*.18);
  if(dist<spacing)return;
  const count=Math.min(18,Math.floor(dist/spacing));
  const sx=d.lastX,sy=d.lastY;
  for(let i=1;i<=count;i++){
   const f=i*(dist>18*spacing?1/count:spacing/dist);
   d.lastX=sx+(x-sx)*f;d.lastY=sy+(y-sy)*f;
   const hit=brushHit(d,d.lastX,d.lastY);
   if(hit&&d.brush==='Flatten'){
    hit.normal=d.first.normal;
    const rise=V.dot(V.sub(hit.center,d.first.center),hit.normal);
    hit.center=V.sub(hit.center,V.scale(hit.normal,rise));
   }
   if(hit)sculptDab(d,hit,d.lastX,d.lastY);
  }
 }
 if(d.changed)refreshSculpt();
}
function refreshSculpt(){
 const e=objects[index],g=active().geometry;
 if(!['Mask','Unmask'].includes($('brushes').dataset.tool)){
  renderer.disposeMesh(e.mesh);e.mesh=Model.mesh(g);
 }
 draw();
}
function startSculpt(x,y,id){
 if(active()?.rig){note('Remove the rig before changing topology.');return false}
 const d={...brushFrame(),sculpt:true,id,x,y,lastX:x,lastY:y,size:$('brushSize').valueAsNumber,
  strength:$('strength').valueAsNumber/100,brush:$('brushes').dataset.tool,signs:brushSigns()};
 d.first=brushHit(d,x,y);
 if(!d.first)return false;
 drag=d;d.old=snapshot();prepareSculpt(d);
 if(d.brush!=='Grab'){
  sculptDab(d,d.first,x,y);if(d.changed)refreshSculpt();
 }
 return true;
}

function pick(x,y){
 const mode=$('mode').value;
 if(mode==='Vertex'){
  let best=144;vertex=-1;
  projected.forEach((p,i)=>{
   if(!p)return;
   const d=(x-p[0])**2+(y-p[1])**2+(p[2]+1)*.001;
   if(d<best){best=d;vertex=i}
  });
  update();draw();return;
 }
 let depth=Infinity,hit=-1,triangle=-1;
 objects.forEach((e,i)=>{
  if(!e.visible||mode==='Face'&&i!==index)return;
  const m=e.worldMatrix();
  for(const g of [e.posed||doc.objects[i].geometry,...(rigs.get(doc.objects[i])?.layers.map(l=>l.posed)||[])]){
  const f=g.faces;
  const pts=g.points.map(p=>project(point(m,p)));
  for(let j=0;j<f.length;j+=3){
   const a=pts[f[j]],b=pts[f[j+1]],c=pts[f[j+2]];
   if(!a||!b||!c)continue;
   const ax=a[0]-c[0],ay=a[1]-c[1],bx=b[0]-c[0],by=b[1]-c[1],d=ax*by-ay*bx;
   if(Math.abs(d)<1e-7)continue;
   const u=((x-c[0])*by-(y-c[1])*bx)/d,v=((y-c[1])*ax-(x-c[0])*ay)/d;
   if(u<0||v<0||u+v>1)continue;
   const z=u*a[2]+v*b[2]+(1-u-v)*c[2];
   if(z<depth){depth=z;hit=i;triangle=j}
  }
  }
 });
 if(mode==='Face'){face=triangle;update();draw()}
 else if(hit>=0)select(hit);
}
overlay.onpointerdown=e=>{
 if(drag)return;
 if(playing){pause();update()}draw();overlay.setPointerCapture(e.pointerId);
 const x=e.offsetX,y=e.offsetY,pan=e.shiftKey||e.button!==0;
 if(!$('rigPanel').hidden&&active()?.visible&&!pan&&!e.altKey&&rigStart(e,x,y))return;
 if(sculpting()&&active()?.visible&&!pan&&!e.altKey&&startSculpt(x,y,e.pointerId))return;
 const axis=!pan&&hitHandle(x,y);
 drag={x,y,axis,pan,yaw,pitch,target,id:e.pointerId};
 if(axis){
  drag.old=snapshot();
  drag.start=(axis.kind==='vertex'?active().geometry.points[vertex]:samplePart(active(),frame)[axis.kind]).slice();
  if(axis.r){drag.angle=Math.atan2(y-axis.center[1],x-axis.center[0]);drag.turn=0}
 }
};
overlay.oncontextmenu=e=>e.preventDefault();
overlay.onpointermove=e=>{
 const d=drag;
 if(sculpting()&&active()?.visible)cursorAt(e.offsetX,e.offsetY);
 if(!$('rigPanel').hidden&&tab==='Weights'&&active()?.rig){
  const size=2*+$('weightSize').value;
  Object.assign($('brushRing').style,{left:e.offsetX+'px',top:e.offsetY+'px',width:size+'px',height:size+'px'});
  $('brushRing').hidden=false;
 }
 if(!d){overlay.style.cursor=sculpting()?'crosshair':hitHandle(e.offsetX,e.offsetY)?'grab':'default';return}
 if(e.pointerId!==d.id)return;
 if(d.paint||d.ik){rigMove(d,e.offsetX,e.offsetY);return}
 if(d.sculpt){sculptStroke(d,e.offsetX,e.offsetY);return}
 const dx=e.offsetX-d.x,dy=e.offsetY-d.y,a=d.axis;
 if(!d.moved&&Math.hypot(dx,dy)<3)return;
 d.moved=true;
 if(a){
  dragTransform(d,dx,dy);
 }else if(d.pan){
  const right=V.normalize(V.cross(cam.forward(),cam.up)),up=V.cross(right,cam.forward());
  target=V.add(d.target,V.scale(V.add(V.scale(right,-dx),V.scale(up,dy)),radius*.83/h));
 }else{yaw=d.yaw-dx*.009;pitch=clamp(d.pitch+dy*.009,-1.569,1.569)}
 draw();
};
overlay.onlostpointercapture=overlay.onpointerup=overlay.onpointercancel=e=>{
 const d=drag;if(!d||d.id!==e.pointerId)return;
 if(e.type==='pointercancel'){cancelTransform();return}
 drag=null;
 if(d.paint||d.ik){record(d.old);update();draw();return}
 if(d.sculpt){
  if(e.type==='pointerup'&&d.brush!=='Grab')sculptStroke(d,e.offsetX,e.offsetY);
  if(!d.changed){[doc,index]=JSON.parse(d.old);rebuild();return}
  record(d.old);update();draw();return;
 }
 if(d.axis){record(d.old);update();draw()}
 else if(!d.moved&&!d.pan&&e.type==='pointerup')pick(d.x,d.y);
};
overlay.onwheel=e=>{e.preventDefault();if(drag)return;radius=clamp(radius*Math.exp(e.deltaY*.001),.02,1e6);draw()};
$('key').onclick=()=>change(()=>edit(true));
$('unkey').onclick=()=>change(()=>{
 const o=active(),last=samplePart(o,frame);if(o.rig)o.rig.pose=Rig.sample(o,frame);
 o.keys=o.keys.filter(k=>k.frame!==frame);
 if(!o.keys.length)for(const k of props)o[k]=last[k];
});
$('timeline').oninput=e=>{pause();frame=+e.target.value;interval=-1;viewAt(frame);update();draw()};
function tick(now){
 if(!playing)return;
 const n=Math.max(0,Math.floor((now-then)*.024))%121;
 if(n!==frame){frame=n;viewAt(frame);if(pane==='curves')paintCurve();draw()}
 playback=requestAnimationFrame(tick);
}
$('play').onclick=()=>{
 if(playing){pause();update();draw();return}
 playing=true;$('play').textContent='Ⅱ Pause';then=performance.now()-frame/.024;playback=requestAnimationFrame(tick);
};
function reset(p){
 pane="";
 rigOpen=false;
 change(()=>{doc=validate(p);index=0;vertex=face=-1;frame=0;$('mode').value='Object'});focus(true);
}
$('new').onclick=()=>{
 reset({format:'forge-model-1',name:'Untitled',light:'Studio',objects:[]});
 target=[0,0,0];radius=4;draw();
};
// A single closed outline, triangulated with ears so concave silhouettes stay intact.
function extrudedOutline(path,depth){
 if(!Number.isFinite(depth)||depth<.01||depth>100)throw Error('Choose a depth from 0.01 to 100.');
 const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const pts=path.slice();
 if(pts.length>1&&distance2(pts[0],pts.at(-1))<1)pts.pop();
 for(let i=0;i<pts.length&&pts.length>=3;){
  const a=pts.at(i-1),b=pts[i],c=pts[(i+1)%pts.length];
  if(turn(a,b,c)!==0){i++;continue}
  if((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0)throw Error('Two edges overlap. Move a corner.');
  pts.splice(i,1);i=0;
 }
 const n=pts.length;
 if(n<3)throw Error('Draw at least three corners to make a shape.');
 const ranges=(a,b,c,d)=>Math.max(Math.min(a,b),Math.min(c,d))<=Math.min(Math.max(a,b),Math.max(c,d));
 for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
  if(!i&&j===n-1)continue;
  const a=pts[i],b=pts[i+1],c=pts[j],d=pts[(j+1)%n];
  if(ranges(a[0],b[0],c[0],d[0])&&ranges(a[1],b[1],c[1],d[1])&&
     turn(a,b,c)*turn(a,b,d)<=0&&turn(c,d,a)*turn(c,d,b)<=0)
   throw Error('The outline crosses itself. Drag a corner to untangle it.');
 }
 if(pts.reduce((s,p,i)=>s+turn([0,0],p,pts[(i+1)%n]),0)<0)pts.reverse();
 const rim=pts.map((_,i)=>i),faces=[];
 while(rim.length>3){
  const i=rim.findIndex((b,i)=>{
   const a=rim.at(i-1),c=rim[(i+1)%rim.length];
   if(turn(pts[a],pts[b],pts[c])<=0)return false;
   return !rim.some(k=>k!==a&&k!==b&&k!==c&&turn(pts[a],pts[b],pts[k])>=0&&
    turn(pts[b],pts[c],pts[k])>=0&&turn(pts[c],pts[a],pts[k])>=0);
  });
  if(i<0)throw Error('Move overlapping corners apart.');
  faces.push(rim.at(i-1),rim[i],rim[(i+1)%rim.length]);rim.splice(i,1);
 }
 faces.push(...rim);
 const center=[0,1].map(i=>{
  const a=pts.map(p=>p[i]);return (Math.min(...a)+Math.max(...a))/2;
 });
 const points=pts.map(([x,y])=>[(center[0]-x)/100,(center[1]-y)/100,depth/2]);
 points.push(...points.map(([x,y,z])=>[x,y,-z]));
 for(let i=0,len=faces.length;i<len;i+=3)faces.push(faces[i+2]+n,faces[i+1]+n,faces[i]+n);
 // Keep flat side normals. Linked points moves duplicate corners together.
 for(let i=0;i<n;i++){
  const j=(i+1)%n,k=points.length;
  for(const q of [i,i+n,j+n,j])points.push(points[q].slice());
  faces.push(k,k+1,k+2,k,k+2,k+3);
 }
 return Model.validate({points,faces});
}
const sketch=$('sketch'),paper=$('paper'),pen=paper.getContext('2d');
const distance2=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
let outline=[],strokes=[],stroke=null;
function redrawSketch(){
 const g=pen;g.clearRect(0,0,720,420);
 g.lineWidth=1;
 for(let i=0;i<=720;i+=20){
  g.strokeStyle=i%100?'#293447':'#3c4861';g.beginPath();
  g.moveTo(i+.5,0);g.lineTo(i+.5,420);g.moveTo(0,i+.5);g.lineTo(720,i+.5);g.stroke();
 }
 g.beginPath();for(const p of outline)g.lineTo(...p);
 g.strokeStyle='#ffad6a';g.lineWidth=2.5;g.stroke();
 if(outline.length>=3){
  g.closePath();g.fillStyle='#ff95372b';g.fill();g.setLineDash([6,5]);
  g.beginPath();g.moveTo(...outline.at(-1));g.lineTo(...outline[0]);g.stroke();g.setLineDash([]);
 }
 outline.forEach(([x,y],i)=>{
  g.beginPath();g.arc(x,y,i?4:6,0,2*pi);g.fillStyle=i?'#ffb36b':'#63efd0';g.fill();
 });
 $('strokeUndo').disabled=!strokes.length;$('erase').disabled=!outline.length;
 $('build').disabled=outline.length<3;
 $('sketchNote').textContent=outline.length+' points · 5 squares = 1 unit';
}
function beginSketch(){
 pause();outline=[];strokes=[];stroke=null;redrawSketch();sketch.showModal();
}
$('custom').onclick=$('startDrawing').onclick=beginSketch;
$('cancelShape').onclick=()=>sketch.close();
$('strokeUndo').onclick=()=>{if(strokes.length){outline=strokes.pop();redrawSketch()}};
$('erase').onclick=()=>{strokes.push(outline.slice());outline=[];redrawSketch()};
function sketchPoint(e){
 const r=paper.getBoundingClientRect(),step=$('snap').checked?20:1;
 return [[e.clientX-r.left,720,r.width],[e.clientY-r.top,420,r.height]].map(([p,max,size])=>clamp(Math.round(p*max/(size*step))*step,0,max));
}
paper.onpointerdown=e=>{
 if(stroke||e.button!==0)return;
 const p=sketchPoint(e),i=outline.findIndex(q=>distance2(q,p)<9);
 if(i<0&&outline.length>=256)return;
 paper.setPointerCapture(e.pointerId);
 strokes.push(outline.slice());if(strokes.length>100)strokes.shift();
 stroke={id:e.pointerId,i};
 if(i<0)outline.push(p);
 redrawSketch();
};
paper.onpointermove=e=>{
 if(stroke?.id!==e.pointerId)return;
 const p=sketchPoint(e);
 if(stroke.i>=0)outline[stroke.i]=p;
 else if(outline.length<256&&distance2(outline.at(-1),p)>=14)outline.push(p);
 redrawSketch();
};
paper.onpointerup=paper.onlostpointercapture=paper.onpointercancel=e=>{
 if(stroke?.id!==e.pointerId)return;
 if(stroke.i<0&&outline.length>3&&distance2(outline[0],outline.at(-1))<12)outline.pop();
 stroke=null;redrawSketch();
};
sketch.onkeydown=e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$('strokeUndo').click()}
};
$('build').onclick=()=>{
 try{
  const geometry=extrudedOutline(outline,$('thickness').valueAsNumber);
  const rotation={Front:[0,0,0],Top:[pi/2,pi,0],Side:[0,-pi/2,0]}[$('plane').value];
  const o={...object('Custom shape '+(doc.objects.length+1),Mesh.shared.box,'#f28546',target.slice(),[1,1,1],rotation),geometry};
  validate({...doc,objects:[...doc.objects,o]});
  const first=!doc.objects.length;
  sketch.close();change(()=>insert(o));
  if(first){yaw=2.76;pitch=.23;ortho=false;$('persp').setAttribute('aria-pressed','false')}
  focus();
 }catch(err){$('sketchNote').textContent=err.message}
};

const chooser=$('starters');
function openGallery(){
 pause();chooser.showModal();
 if($('cards').childElementCount)return;
 const canvas=el('canvas');
 canvas.style.cssText='position:fixed;left:-500px;width:300px;height:190px';
 document.body.append(canvas);
 let preview;
 try{
  preview=new Forge.Renderer(canvas);
  for(const type of ['Robot','Cabin','Pine grove','Chair','Rocket','Vase','Hammer','Vehicle']){
   const project=starter(type),view=new Forge.Scene(),camera=view.camera;
   const parts=project.objects.map(o=>Model.spawn(view,o));view.update(0);
   const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
   parts.forEach((e,i)=>{
    const m=e.worldMatrix();
    for(const v of project.objects[i].geometry.points){
     const q=point(m,v);
     for(let k=0;k<3;k++){lo[k]=Math.min(lo[k],q[k]);hi[k]=Math.max(hi[k],q[k])}
    }
   });
   camera.yaw=-2.57;camera.pitch=-.29;
   camera.ortho=Math.max((hi[1]-lo[1])*.57+(hi[2]-lo[2])*.15,(hi[0]-lo[0]+hi[2]-lo[2])*.29);
   camera.position=V.sub(V.lerp(lo,hi,.5),V.scale(camera.forward(),10));
   view.fogDensity=0;view.fogColor=[.027,.036,.057];view.ambient=[.55,.56,.62];view.light.direction=[-.6,-1,.8];
   preview.render(view);
   const img=el('img');img.src=canvas.toDataURL();img.alt='';
   const card=el('button');card.append(img,el('span',type));card.title=project.objects.length+' editable parts';
   card.onclick=()=>{
    chooser.close();
    if($('append').checked&&doc.objects.length)merge(project);
    else{yaw=2.57;pitch=.29;reset(project)}
   };
   $('cards').append(card);
   for(const e of parts)preview.disposeMesh(e.mesh);
  }
 }finally{preview?.gl.getExtension('WEBGL_lose_context')?.loseContext();canvas.remove()}
}
function merge(project){
 if(!project.objects.length)return note('That project has no parts.');
 const start=doc.objects.length;
 const dx=start?bounds(objects.map((_,i)=>i))[1][0]+.5:0;
 const added=clone(project.objects);
 for(const o of added)for(const h of o.holds||[])h.owner+=start;
 if(start){
  let min=Infinity;
  for(const o of added){
   const e=new Forge.Entity({ ...o,...Model.sample(o,frame) }),m=e.worldMatrix();
   for(const v of o.geometry.points)min=Math.min(min,point(m,v)[0]);
  }
  for(const o of added)for(const t of [o,...o.keys])t.position[0]+=dx-min;
 }
 change(()=>{
  doc.objects.push(...added);index=start;face=vertex=-1;$('mode').value='Object';
 });focus(true);
}
$('templates').onclick=openGallery;
$('back').onclick=()=>chooser.close();
$('blank').onclick=()=>{chooser.close();$('new').click()};
$('chooseFile').onclick=()=>{chooser.close();$('open').click()};
let appendFile=false;
$('import').onclick=()=>{appendFile=true;$('file').click()};
$('open').onclick=()=>{appendFile=false;$('file').click()};
$('file').onchange=async e=>{
 const append=appendFile,file=e.target.files[0];if(!file)return;e.target.value='';
 try{
  if(file.size>20000000)throw Error('File exceeds 20 MB.');
  const text=await file.text();
  if(/\.obj$/i.test(file.name)){
   const geometry=Model.parseOBJ(text);
   change(()=>insert({...object(file.name,Mesh.shared.box),geometry}));focus();
  }else (append?merge:reset)(validate(JSON.parse(text)));
 }catch(err){note(err.message)}
};
function download(blob,ext){
 const a=el('a');a.href=URL.createObjectURL(blob);a.download=(doc.name||'Untitled')+'.'+ext;
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
$('save').onclick=()=>download(new Blob([JSON.stringify(doc)],{type:'application/json'}),'forge');
$('shot').onclick=()=>{renderer.render(scene);$('gl').toBlob(b=>b&&download(b,'png'))};
$('obj').onclick=()=>{
 const lines=['# Forge Modeler frame '+frame];let offset=1;
 objects.forEach((e,i)=>{
  if(!e.visible)return;
  const o=doc.objects[i],m=e.worldMatrix();
  for(const {name,posed:{points,faces}} of [{name:o.name,posed:e.posed||o.geometry},...(rigs.get(o)?.layers||[])]){
  lines.push('o '+name.replace(/[^a-z0-9_-]/gi,'_'));
  for(const p of points)lines.push('v '+point(m,p).join(' '));
  for(let j=0;j<faces.length;j+=3)lines.push('f '+faces.slice(j,j+3).map(k=>offset+k).join(' '));
  offset+=points.length;
  }
 });
 if(offset===1)return note('Show at least one mesh to export.');
 download(new Blob([lines.join('\n')]),'obj');
};
document.addEventListener('keydown',e=>{
 if(busy){if(e.key==='Escape')stopWork=true;return}
 if(drag&&e.key==='Escape'){cancelTransform();e.preventDefault();return}
 if($('welcome').open||sketch.open||chooser.open||library.open||drag||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
 const k=e.key.toLowerCase(),mod=e.ctrlKey||e.metaKey;
 if(!mod&&k==='tab'&&!e.shiftKey&&['BODY','CANVAS'].includes(e.target.tagName)){e.preventDefault();document.body.classList.toggle('clean');return}
 if(!mod&&k===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();$('play').click();return}
 const id=mod?({z:e.shiftKey?'redo':'undo',y:'redo',s:'save',d:'copy'})[k]:({delete:'delete',backspace:'delete'})[k]||Object.keys(defaults.bindings).find(id=>layout.bindings[id]===k);
 if(id){e.preventDefault();$(id).click()}
});
$('physics').onchange=()=>change(()=>{if($('physics').value==='off')delete active().physics;else active().physics=$('physics').value});
$('bounce').onchange=()=>change(()=>active().bounce=+$('bounce').value);
const panels={curves:'Animation curves',film:'Forge Render',workspace:'Layout',exchange:'Export 3D'};
let pane='',busy=false,stopWork=false,interval=-1;
function openPane(id){
 pause();pane=id;
 if(id){document.body.classList.remove('clean');rigOpen=false;$('mode').value='Object';showLights(false)}
 $('right').scrollTop=0;update();draw();
}
for(const id in panels)$(id+'Tool').onclick=()=>openPane(pane===id?'':id);
$('studioDone').onclick=()=>openPane('');
function syncPane(){
 $('studioPanel').hidden=!pane;
 for(const id in panels){$(id+'Pane').hidden=pane!==id;$(id+'Tool').setAttribute('aria-pressed',pane===id)}
 if(!pane)return;
 $('inspector').hidden=true;$('studioTitle').textContent=panels[pane];
 if(pane==='curves')syncCurve();
 if(pane==='workspace')$('sceneStats').textContent=doc.objects.length+' parts · '+doc.objects.reduce((n,o)=>n+o.geometry.points.length,0).toLocaleString()+' vertices before accessories';
 if(pane==='film'){
  $('cameraRemove').disabled=!doc.camera?.some(k=>k.frame===frame);
  $('cameraList').replaceChildren(...(doc.camera||[]).map(k=>{
   const b=el('button','◆ '+k.frame);b.setAttribute('aria-pressed',k.frame===frame);
   b.onclick=()=>{pause();frame=k.frame;viewAt(frame,true);update();draw()};return b;
  }));
  for(const [k,v] of Object.entries({focusDistance:radius,aperture:.025,shutter:.5})){
   $(k).value=doc.lens?.[k]??v;$(k==='focusDistance'?'distanceText':k+'Text').value=fmt(+$(k).value);
  }
 }
}
const graph=$('graph'),ctxG=graph.getContext('2d');
const curveKeys=()=>$('curveTrack').value==='Camera'?doc.camera||[]:active()?.keys||[];
const shapes=[[.33,.33,.67,.67],[.42,0,1,1],[0,0,.58,1],[.42,0,.58,1]];
function syncCurve(){
 const keys=curveKeys(),list=$('interval');list.replaceChildren();
 for(let i=0;i<keys.length-1;i++)list.add(new Option(keys[i].frame+' → '+keys[i+1].frame,i));
 if(interval<0||interval>=keys.length-1)interval=Math.max(0,keys.findLastIndex((k,i)=>k.frame<=frame&&i<keys.length-1));
 list.value=interval;list.disabled=$('curveBody').hidden=keys.length<2;
 $('curveHelp').textContent=keys.length<2?'Set keys on two different frames first.':'';
 paintCurve();
}
function paintCurve(){
 const keys=curveKeys(),k=keys[interval];if(!k||!keys[interval+1])return;
 const c=ctxG,p=k.curve||shapes[0],x=n=>28+n*464,y=n=>376-n*348;
 c.clearRect(0,0,520,408);
 function segment(a,b,d,e,color,width=2){c.beginPath();c.moveTo(x(a),y(b));c.lineTo(x(d),y(e));c.strokeStyle=color;c.lineWidth=width;c.stroke()}
 for(let i=0;i<=8;i++){segment(i/8,0,i/8,1,'#293344');segment(0,i/8,1,i/8,'#293344')}
 segment(0,0,p[0],p[1],'#d19560',3);segment(1,1,p[2],p[3],'#d19560',3);
 c.beginPath();c.moveTo(x(0),y(0));c.bezierCurveTo(x(p[0]),y(p[1]),x(p[2]),y(p[3]),x(1),y(1));c.strokeStyle='#81e0cf';c.lineWidth=6;c.stroke();
 const t=clamp((frame-k.frame)/(keys[interval+1].frame-k.frame),0,1);
 for(const [u,v,col] of [[t,Model.ease(k,t),'#fff'],[p[0],p[1],'#ffb464'],[p[2],p[3],'#ffb464']]){
  c.beginPath();c.arc(x(u),y(v),11,0,2*pi);c.fillStyle=col;c.fill();
 }
}
$('curveTrack').onchange=()=>{interval=-1;syncCurve()};
$('interval').onchange=e=>{interval=+e.target.value;paintCurve()};
[...$('curves').children].forEach((b,i)=>b.onclick=()=>change(()=>curveKeys()[interval].curve=shapes[i].slice()));
let handle;
function coords(e){const b=graph.getBoundingClientRect();return [clamp(((e.clientX-b.left)*520/b.width-28)/464,0,1),clamp((376-(e.clientY-b.top)*408/b.height)/348,0,1)]}
graph.onpointerdown=e=>{
 pause();const k=curveKeys()[interval],p=k.curve||shapes[0],[x,y]=coords(e);
 handle={k,old:snapshot(),i:Math.hypot(x-p[0],y-p[1])<Math.hypot(x-p[2],y-p[3])?0:2};
 graph.setPointerCapture(e.pointerId);graph.onpointermove(e);
};
graph.onpointermove=e=>{
 if(!handle)return;const {k,i}=handle;
 k.curve??=shapes[0].slice();k.curve.splice(i,2,...coords(e).map(fmt));
 sim=null;paintCurve();viewAt(frame);draw();
};
graph.onlostpointercapture=()=>{if(handle){record(handle.old);handle=null;rebuild()}};
function captureView(){return {frame,yaw,pitch,radius,target:target.slice()}}
function viewAt(f,force=false){
 const keys=doc.camera;
 if(!keys?.length||!force&&!$('followCam').checked)return;
 const i=keys.findIndex(k=>k.frame>=f),a=keys[i<0?keys.length-1:Math.max(0,i-1)],b=keys[i]||a,t=Model.ease(a,(f-a.frame)/(b.frame-a.frame||1));
 yaw=a.yaw+t*Math.atan2(Math.sin(b.yaw-a.yaw),Math.cos(b.yaw-a.yaw));
 pitch=a.pitch+(b.pitch-a.pitch)*t;radius=a.radius+(b.radius-a.radius)*t;target=V.lerp(a.target,b.target,t);
}
$('cameraAdd').onclick=()=>change(()=>{
 const keys=doc.camera??=[];let k=keys.find(k=>k.frame===frame);
 if(k)Object.assign(k,captureView());else keys.push(captureView());keys.sort((a,b)=>a.frame-b.frame);
});
$('cameraRemove').onclick=()=>change(()=>doc.camera=doc.camera.filter(k=>k.frame!==frame));
for(const k of ['focusDistance','aperture','shutter']){
 $(k).oninput=()=>$(k==='focusDistance'?'distanceText':k+'Text').value=fmt(+$(k).value);
 $(k).onchange=()=>change(()=>{(doc.lens??={})[k]=+$(k).value});
}
$('focusTarget').onclick=()=>{$('focusDistance').value=radius;$('focusDistance').onchange()};
const defaults={sceneWidth:205,inspectorWidth:268,treeVisible:true,quality:'auto',bindings:{positionTool:'g',rotationTool:'r',scaleTool:'s',focus:'f',key:'i',curvesTool:'c',filmTool:'k',characters:'h'}};
let layout=clone(defaults);
try{const saved=JSON.parse(localStorage.getItem('forge-layout'));if(saved?.bindings)layout={...layout,...saved}}catch{}
function applyLayout(){
 for(const k of ['sceneWidth','inspectorWidth']){
  $(k).value=layout[k];document.documentElement.style.setProperty('--'+k,$(k).value+'px');
 }
 $('quality').value=layout.quality;renderer.pixelHeight=+$('quality').value||0;
 $('treeVisible').checked=!!layout.treeVisible;document.body.classList.toggle('noTree',!layout.treeVisible);
 try{localStorage.setItem('forge-layout',JSON.stringify(layout))}catch{}
}
function shortcutInputs(){
 $('bindings').replaceChildren();
 for(const [id,label] of Object.entries({positionTool:'Move',rotationTool:'Rotate',scaleTool:'Scale',focus:'Focus',key:'Set key',curvesTool:'Curves',filmTool:'Camera',characters:'Character'})){
  const row=el('label',label),input=el('input');input.maxLength=1;input.value=layout.bindings[id];
  input.onfocus=()=>input.select();
  input.onchange=()=>{
   const v=input.value.toLowerCase(),other=Object.keys(layout.bindings).find(k=>layout.bindings[k]===v);
   if(/^[a-z]$/.test(v)){if(other)layout.bindings[other]=layout.bindings[id];layout.bindings[id]=v}
   applyLayout();shortcutInputs();
  };row.append(input);$('bindings').append(row);
 }
 $('bindings').append(el('p','Tab hides side panels. Space plays or pauses.'));
}
for(const k of ['sceneWidth','inspectorWidth','treeVisible','quality'])$(k).oninput=()=>{layout[k]=k==='treeVisible'?$(k).checked:$(k).value;applyLayout();draw()};
$('resetLayout').onclick=()=>{layout=clone(defaults);applyLayout();shortcutInputs();draw()};
applyLayout();shortcutInputs();
async function work(fn){
 if(busy)return;pause();busy=true;
 const start=captureView(),orth=ortho,notice=$('workNotice');
 stopWork=false;$('studioMessage').textContent='';notice.hidden=false;document.querySelector('main').inert=true;document.querySelector('header').inert=true;
 try{
  await fn(async text=>{
   $('workText').textContent=text;await new Promise(resolve=>requestAnimationFrame(resolve));
   if(stopWork)throw Error('Cancelled.');
  });
 }catch(e){note(e.message);$('studioMessage').textContent=e.message}
 finally{
  busy=false;notice.hidden=true;document.querySelector('main').inert=false;document.querySelector('header').inert=false;
  ({frame,target,radius,yaw,pitch}=start);cam.lens=null;ortho=orth;update();draw();
 }
}
$('stopWork').onclick=()=>stopWork=true;
$('renderStill').onclick=()=>work(async report=>{
 const n=+$('passes').value,f=frame,src=$('gl'),out=el('canvas'),g=out.getContext('2d');
 const aperture=+$('aperture').value,shutter=+$('shutter').value,focus=+$('focusDistance').value;
 ortho=false;
 for(let i=0;i<n;i++){
  await report('Rendering sample '+(i+1)+' of '+n);
  frame=clamp(f+((i+.5)/n-.5)*shutter,0,120);viewAt(frame);
  const a=i*2.39996323,r=aperture*Math.sqrt((i+.5)/n);
  cam.lens=[Math.cos(a)*r,Math.sin(a)*r,focus];draw();
  if(!i){out.width=src.width;out.height=src.height}
  g.globalAlpha=1/(1+i);g.drawImage(src,0,0);
 }
 const blob=await new Promise(resolve=>out.toBlob(resolve));if(!blob)throw Error('Unable to encode frame.');
 download(blob,'png');
});

function exportScene(format){
 work(async report=>{
  const motion=format==='glb'&&$('includeMotion').checked;
  await report('Collecting visible meshes…');
  if(motion)frame=0;
  animateParts(frame);
  const parts=[];
  objects.forEach((e,i)=>{
   const o=doc.objects[i];
   if(!o.visible||!motion&&!e.visible)return;
   parts.push({name:o.name,e});
   for(const l of rigs.get(o)?.layers||[])parts.push({name:o.name+' · '+l.name,e:l.entity});
  });
  if(!parts.length)throw Error('Show a mesh first.');
  if(format==='fbx')return download(ForgeExchange.fbx(parts),'fbx');
  const writer=ForgeExchange.glb(parts,motion);
  if(motion){
   const keys=new Set(doc.objects.flatMap(o=>o.keys.map(k=>k.frame)));
   for(frame=0;frame<=120;frame++){
    if(frame%4===0)await report('Baking frame '+frame+' / 120');
    animateParts(frame);
    let camera=null;
    if(doc.camera?.length){
     viewAt(frame,true);
     const cp=Math.cos(pitch);
     camera={position:V.sub(target,V.scale([-Math.sin(yaw)*cp,-Math.sin(pitch),-Math.cos(yaw)*cp],radius)),rotation:[-pitch,yaw,0]};
    }
    writer.sample(frame,frame%2===0||keys.has(frame),camera);
   }
   frame=120;
  }
  download(writer.finish(),'glb');
 });
}
$('glbFile').onclick=()=>exportScene('glb');
$('fbxFile').onclick=()=>exportScene('fbx');

if(!doc.objects.length){target=[0,0,0];radius=4}
rebuild();focus(true);new ResizeObserver(draw).observe(overlay);

// Frame-by-frame VP8 encoding keeps the timeline independent of GPU speed.
function webMovie(width,height,frames){
 const bytes=(n,count)=>Uint8Array.from({length:count},(_,i)=>Math.floor(n/256**(count-i-1))&255);
 const txt=s=>new TextEncoder().encode(s);
 const element=(tag,...data)=>{
  const body=new Blob(data);
  if(body.size>=0xfffffff)throw Error('Shorten this clip or lower viewport quality.');
  return new Blob([bytes(tag,Math.ceil(tag.toString(16).length/2)),bytes(0x10000000+body.size,4),body]);
 };
 const num=(tag,v)=>element(tag,bytes(v,4));
 const header=element(0x1a45dfa3,num(0x4286,1),num(0x42f7,1),num(0x42f2,4),num(0x42f3,8),
  element(0x4282,txt('webm')),num(0x4287,2),num(0x4285,2));
 const duration=new DataView(new ArrayBuffer(8));duration.setFloat64(0,1000*frames.length/24);
 const info=element(0x1549a966,num(0x2ad7b1,1000000),element(0x4489,duration),
  element(0x4d80,txt('Forge')),element(0x5741,txt('Forge Studio')));
 const video=element(0xe0,num(0xb0,width),num(0xba,height));
 const track=element(0x1654ae6b,element(0xae,num(0xd7,1),num(0x73c5,1),num(0x83,1),
  num(0x23e383,41666667),element(0x86,txt('V_VP8')),video));
 const blocks=frames.map((data,i)=>element(0xa3,bytes(129,1),bytes(Math.round(i*1000/24),2),bytes(128,1),data));
 return new Blob([header,element(0x18538067,info,track,element(0x1f43b675,num(0xe7,0),...blocks))],{type:'video/webm'});
}
$('videoOut').onclick=()=>work(async report=>{
 const lo=$('firstFrame').valueAsNumber,hi=$('lastFrame').valueAsNumber;
 if(![lo,hi].every(Number.isInteger)||lo<0||hi>120||lo>hi)throw Error('Select a frame range between 0 and 120.');
 const frames=[],out=el('canvas'),g=out.getContext('2d',{alpha:false}),src=$('gl');
 sim=null;
 for(frame=lo;frame<=hi;frame++){
  await report('Forge Render · Frame '+(frame-lo+1)+' of '+(hi-lo+1));
  viewAt(frame);draw();
  if(frame===lo){out.width=src.width;out.height=src.height}
  g.drawImage(src,0,0,out.width,out.height);
  const blob=await new Promise(done=>out.toBlob(done,'image/webp',.94));
  if(blob?.type!=='image/webp')throw Error('WebP encoding unavailable. Try Chrome for video export.');
  const data=new DataView(await blob.arrayBuffer());let chunk;
  for(let p=12;p+8<=data.byteLength;){
   const size=data.getUint32(p+4,true);
   if(data.getUint32(p)===0x56503820){chunk=blob.slice(p+8,p+8+size);break}
   p+=8+size+(size%2);
  }
  if(!chunk)throw Error('Browser did not provide VP8 frames.');
  frames.push(chunk);
 }
 if(!stopWork)download(webMovie(out.width,out.height,frames),'webm');
});
$('retime').onclick=()=>change(()=>{
 const to=$('moveTo').valueAsNumber,k=doc.camera?.find(k=>k.frame===frame);
 if(!k)throw Error('Select an existing camera key first.');
 if(!Number.isInteger(to)||to<0||to>120||doc.camera.some(t=>t.frame===to))throw Error('Choose an empty frame from 0 to 120.');
 k.frame=frame=to;doc.camera.sort((a,b)=>a.frame-b.frame);viewAt(frame,true);
});
for(const id of ['beauty','drama'])$(id).onclick=()=>change(()=>{
 doc.light=id==='drama'?'Sunset':'Studio';
 doc.lighting={...lightingDefaults,ao:.85,softness:2.5,reflection:.55,
  ...(id==='drama'?{azimuth:248,elevation:21,rim:.84,fill:.58,power:1.65}:{})};
});
$('walk').onclick=()=>{
 change(()=>{
  const o=actor();o.name='Walk cycle';o.rig.cape=false;
  if(objects.length)o.position[0]=bounds(objects.map((_,i)=>i))[1][0]+1;
  for(let f=0;f<=120;f+=3){
   const t=f*pi/12,pose=o.rig.pose.slice(),position=o.position.slice();
   position[1]+=.046*(1-Math.cos(2*t));
   o.rig.bones.forEach(({name},i)=>{
    const side=name.startsWith('Left')?1:-1,phase=side*Math.cos(t),bend=Math.max(0,side*Math.sin(t));
    if(name.endsWith('thigh'))pose[3*i]=24*phase+12*bend;
    if(name.endsWith('shin'))pose[3*i]=-6-45*bend;
    if(name.endsWith('foot'))pose[3*i]=-24*phase+6+24*bend;
    if(name.endsWith('upper arm'))pose[3*i]=-19*phase;
    if(name.endsWith('forearm'))pose[3*i]=14-7*phase;
    if(name==='Spine')pose[3*i+1]=6*Math.cos(t);
   });
   o.keys.push({frame:f,position,rotation:o.rotation.slice(),scale:o.scale.slice(),pose});
  }
  insert(o);frame=0;joint=1;tab='Pose';
 });
 yaw=pi-.8;pitch=.08;focus();openRig(false);$('play').click();
};
const home=$('welcome');
$('homeStudio').onclick=()=>{pause();home.showModal()};
$('resume').onclick=()=>home.close();
$('fromShape').onclick=()=>{
 home.close();
 if(doc.objects.length){
  const o=object('Sculpt sphere',Mesh.shared.box,'#d29775',target.slice());
  o.geometry=makeBall();change(()=>insert(o));setSculpt(true);focus();
 }else $('startBall').click();
};
for(const [id,action] of [['fromMotion','walk'],['fromFile','open']])$(id).onclick=()=>{home.close();$(action).click()};
$('skipHome').onchange=()=>{try{localStorage.setItem('forge-skip-home',String($('skipHome').checked))}catch{}};
try{$('skipHome').checked=localStorage.getItem('forge-skip-home')==='true'}catch{}
if(!doc.objects.length&&!$('skipHome').checked&&!window.solarSample)home.showModal();
})();
