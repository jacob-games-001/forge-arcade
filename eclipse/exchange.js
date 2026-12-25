// Forge scene interchange. GLB 2.0 and binary FBX 7.4.
window.ForgeExchange=(()=>{
 'use strict';
 const encode=s=>new TextEncoder().encode(s),averages=new Map();
 function average(e){
  if(!e.texture)return e.color;
  if(!averages.has(e.texture)){
   const data=Forge.Textures.pixels(e.texture,64),sum=[0,0,0];
   for(let i=0;i<data.length;i+=4)for(let k=0;k<3;k++)sum[k]+=(data[i+k]/255)**2.2/4096;
   averages.set(e.texture,sum);
  }
  return averages.get(e.texture).map((n,i)=>n*e.color[i]);
 }
 function color(e){
  let rgb=average(e);
  for(const layer of [e.layer,...(e.extraLayers||[])])if(layer?.amount){
   const top=average({texture:layer.id,color:[1,1,1]});
   rgb=rgb.map((v,i)=>v+(top[i]-v)*layer.amount);
  }
  return rgb;
 }
 function quaternion([x,y,z]){
  const [a,b,c]=[x,y,z].map(t=>Math.cos(t/2)),[i,j,k]=[x,y,z].map(t=>Math.sin(t/2));
  return [i*b*c+a*j*k,a*j*c-i*b*k,a*b*k-i*j*c,a*b*c+i*j*k];
 }
 function glb(parts,animated){
  const doc={asset:{version:'2.0',generator:'Forge Studio'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[]};
  const anim={name:'Forge timeline',channels:[],samplers:[]},chunks=[];
  let bytes=0;
  function buffer(array,n,bounds=false){
   if(bytes+array.byteLength>144*1024*1024)throw Error('Animation exceeds 144 MB. Hide parts or export the current pose.');
   const view={buffer:0,byteOffset:bytes,byteLength:array.byteLength};
   chunks.push(array);bytes+=array.byteLength;
   if(bytes%4){const pad=4-bytes%4;chunks.push(new Uint8Array(pad));bytes+=pad}
   const accessor={bufferView:doc.bufferViews.push(view)-1,componentType:array instanceof Uint16Array?5123:5126,count:array.length/n,type:['','SCALAR','VEC2','VEC3','VEC4'][n]};
   if(bounds){
    const min=Array(n).fill(Infinity),max=Array(n).fill(-Infinity);
    for(let j=0;j<array.length;j++){
     const k=j%n;min[k]=Math.min(min[k],array[j]);max[k]=Math.max(max[k],array[j]);
    }
    accessor.min=min;accessor.max=max;
   }
   return doc.accessors.push(accessor)-1;
  }
  function channel(node,path,input,values,n){
   const sampler=anim.samplers.push({input,output:buffer(new Float32Array(values),n),interpolation:'LINEAR'})-1;
   anim.channels.push({sampler,target:{node,path}});
  }
  const records=parts.map(({name,e},index)=>{
   const v=e.mesh.vertices,pos=new Float32Array(v.length/2),norm=new Float32Array(pos.length);
   for(let i=0;i<pos.length;i++){const j=i+3*Math.floor(i/3);pos[i]=v[j];norm[i]=v[j+3]}
   const primitive={attributes:{POSITION:buffer(pos,3,true),NORMAL:buffer(norm,3)},indices:buffer(e.mesh.indices,1),material:index};
   doc.materials.push({name,alphaMode:e.opacity<1?'BLEND':'OPAQUE',pbrMetallicRoughness:{baseColorFactor:[...color(e),e.opacity],metallicFactor:e.metalness||0,roughnessFactor:Math.max(0,e.roughness)}});
   const node={name,mesh:index,translation:e.position.slice(),scale:e.scale.slice(),rotation:quaternion(e.rotation)};
   doc.nodes.push(node);doc.scenes[0].nodes.push(index);doc.meshes.push({name,primitives:[primitive]});
   return {e,index,primitive,pos,norm,node,translation:[],rotation:[],scale:[],keys:[],times:[]};
  });
  const ticks=[];
  const cameraT=[],cameraR=[];
  function sample(frame,morph,camera){
   if(camera){
    cameraT.push(...camera.position);
    let q=quaternion(camera.rotation);
    if(cameraR.length&&q.reduce((s,x,k)=>s+x*cameraR.at(k-4),0)<0)q=q.map(x=>-x);
    cameraR.push(...q);
   }
   ticks.push(frame/24);
   for(const r of records){
    const {e,pos,norm,primitive}=r;
    let q=quaternion(e.rotation);
    if(r.rotation.length&&q.reduce((s,v,i)=>s+v*r.rotation.at(i-4),0)<0)q=q.map(x=>-x);
    r.rotation.push(...q);r.translation.push(...e.position);r.scale.push(...(e.visible?e.scale:[0,0,0]));
    if(!morph)continue;
    r.times.push(frame/24);
    const v=e.mesh.vertices;
    if(v.length!==pos.length*2)throw Error('Mesh topology changed during export.');
    let changed=false;
    for(let i=0;i<pos.length;i++)if(v[i+3*Math.floor(i/3)]!==pos[i]){changed=true;break}
    if(!changed){r.keys.push(-1);continue}
    const dp=new Float32Array(pos.length),dn=new Float32Array(pos.length);
    for(let i=0;i<pos.length;i++){const j=i+3*Math.floor(i/3);dp[i]=v[j]-pos[i];dn[i]=v[j+3]-norm[i]}
    const targets=primitive.targets??=[];
    r.keys.push(targets.push({POSITION:buffer(dp,3,true),NORMAL:buffer(dn,3)})-1);
   }
  }
  function finish(){
   if(animated){
    const input=buffer(new Float32Array(ticks),1,true);
    for(const r of records){
     for(const [path,n] of [['translation',3],['scale',3],['rotation',4]]){
      const arr=r[path];
      if(arr.some((x,i)=>x!==arr[i%n]))channel(r.index,path,input,arr,n);
      r.node[path]=arr.slice(0,n);
     }
     const count=r.primitive.targets?.length;
     if(count){
      doc.meshes[r.index].weights=Array(count).fill(0);
      const values=new Float32Array(count*r.keys.length);
      r.keys.forEach((k,i)=>{if(k>=0)values[i*count+k]=1});
      channel(r.index,'weights',buffer(new Float32Array(r.times),1,true),values,1);
     }
    }
    if(cameraT.length){
     doc.cameras=[{name:'Camera',type:'perspective',perspective:{yfov:.79,znear:.001}}];
     const index=doc.nodes.push({name:'Camera',camera:0,translation:cameraT.slice(0,3),rotation:cameraR.slice(0,4)})-1;
     doc.scenes[0].nodes.push(index);
     channel(index,'translation',input,cameraT,3);channel(index,'rotation',input,cameraR,4);
    }
    if(anim.channels.length)doc.animations=[anim];
   }
   doc.buffers.push({byteLength:bytes});
   const json=encode(JSON.stringify(doc)),pad=new Uint8Array((4-json.length%4)%4).fill(32);
   const len=json.length+pad.length;
   return new Blob([new Uint32Array([0x46546c67,2,28+len+bytes,len,0x4e4f534a]),json,pad,new Uint32Array([bytes,0x004e4942]),...chunks],{type:'model/gltf-binary'});
  }
  return {sample,finish};
 }
 function fbx(parts){
  // Little-endian node headers have absolute end offsets.
  const chunks=[];let offset=0;
  function add(a){chunks.push(a);offset+=a.byteLength}
  const i=n=>new Int32Array([n]),l=n=>new BigInt64Array([BigInt(n)]),d=n=>new Float64Array([n]);
  function prop(p){
   let type,body;
   if(typeof p==='string'){type='S';body=encode(p)}
   else if(p instanceof BigInt64Array){type='L';body=p}
   else if(p instanceof Float64Array){type=p.length===1?'D':'d';body=p}
   else if(p instanceof Int32Array){type=p.length===1&&!p.array?'I':'i';body=p}
   else throw Error('Unknown FBX property');
   add(encode(type));
   if(type==='S')add(i(body.length));
   if(type==='d'||type==='i')add(new Uint32Array([body.length,0,body.byteLength]));
   add(body);
  }
  function node(name,args=[],children){
   const head=new Uint32Array(3),label=encode(name);
   add(head);add(new Uint8Array([label.length]));add(label);
   const start=offset;
   args.forEach(prop);head[1]=args.length;head[2]=offset-start;
   if(children){children();add(new Uint8Array(13))}
   head[0]=offset;
  }
  function properties(values){
   node('Properties70',[],()=>{for(const [n,t,...vs] of values)node('P',[n,t,t==='int'?'Integer':t==='double'?'Number':'','',...vs])});
  }
  const ident=(s,t)=>s.replaceAll('\0','')+'\0\x01'+t;
  add(encode('Kaydara FBX Binary  \0\x1a\0'));add(i(7400));
  node('FBXHeaderExtension',[],()=>{node('FBXHeaderVersion',[i(1003)]);node('FBXVersion',[i(7400)]);node('Creator',['Forge Studio'])});
  node('GlobalSettings',[],()=>{node('Version',[i(1000)]);properties([
   ['UpAxis','int',i(1)],['UpAxisSign','int',i(1)],['FrontAxis','int',i(2)],['FrontAxisSign','int',i(-1)],
   ['CoordAxis','int',i(0)],['CoordAxisSign','int',i(1)],['UnitScaleFactor','double',d(100)],['OriginalUnitScaleFactor','double',d(100)]])});
  node('Definitions',[],()=>{
   node('Version',[i(100)]);node('Count',[i(parts.length*3)]);
   for(const t of ['Model','Geometry','Material'])node('ObjectType',[t],()=>node('Count',[i(parts.length)]));
  });
  node('Objects',[],()=>parts.forEach(({name,e},index)=>{
   const id=100+index*3,v=e.mesh.vertices,m=e.worldMatrix(),points=new Float64Array(v.length/2);
   for(let a=0;a<v.length;a+=6)for(let k=0;k<3;k++)points[a/2+k]=m[k]*v[a]+m[k+4]*v[a+1]+m[k+8]*v[a+2]+m[k+12];
   const idx=Int32Array.from(e.mesh.indices,(v,k)=>k%3===2?~v:v);
   node('Geometry',[l(id),ident(name,'Geometry'),'Mesh'],()=>{
    node('GeometryVersion',[i(124)]);node('Vertices',[points]);node('PolygonVertexIndex',[idx]);
    node('LayerElementMaterial',[i(0)],()=>{
     node('Version',[i(101)]);node('Name',['']);node('MappingInformationType',['AllSame']);node('ReferenceInformationType',['IndexToDirect']);
     node('Materials',[Object.assign(i(0),{array:true})]);
    });
    node('Layer',[i(0)],()=>{node('Version',[i(100)]);node('LayerElement',[],()=>{node('Type',['LayerElementMaterial']);node('TypedIndex',[i(0)])})});
   });
   node('Model',[l(id+1),ident(name,'Model'),'Mesh'],()=>{node('Version',[i(232)]);properties([]);node('Culling',['CullingOff'])});
   node('Material',[l(id+2),ident(name,'Material'),''],()=>{
    node('Version',[i(102)]);node('ShadingModel',['phong']);
    properties([['DiffuseColor','Color',...color(e).map(d)],['TransparencyFactor','Number',d(1-e.opacity)]]);
   });
  }));
  node('Connections',[],()=>parts.forEach((_,index)=>{
   const id=100+index*3;
   for(const [x,y] of [[id+1,0],[id,id+1],[id+2,id+1]])node('C',['OO',l(x),l(y)]);
  }));
  add(new Uint8Array(13));
  add(new Uint8Array([250,188,171,9,208,200,212,102,177,118,251,131,28,247,38,126]));
  add(new Uint8Array(16-offset%16+4));add(i(7400));add(new Uint8Array(120));
  add(new Uint8Array([248,90,140,106,222,245,217,126,236,233,12,227,117,143,41,11]));
  return new Blob(chunks,{type:'application/octet-stream'});
 }
 return {glb,fbx};
})();
