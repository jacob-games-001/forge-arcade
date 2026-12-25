// Offline pack. Classic scripts keep local Safari projects usable without a server.
(()=>{
 const entries=window.eclipseScans||[],catalog=Forge.Textures.catalog;
 if(!entries.length)return;
 const byId=new Map(),previews=new Map();
 for(const item of entries){
  const decoded=atob(item.thumb);
  item.bytes=Uint8ClampedArray.from(decoded,c=>c.charCodeAt(0));delete item.thumb;
  catalog.push(item);byId.set(item.id,item)
 }
 function read(name){
  return new Promise((resolve,reject)=>{
   const s=document.createElement('script');s.src='ultra/'+name+'.js';
   s.accept=data=>{s.remove();resolve(data)};
   s.onerror=()=>{s.remove();reject(Error('Missing Ultra pack file '+name))};
   document.head.append(s)
  })
 }
 async function original(m,still=()=>true){
  const chunks=[];
  for(let i=0;i<m.parts;i++){
   if(!still())throw Error('Cancelled');
   const str=atob(await read(m.asset+'-'+i)),buf=new Uint8Array(str.length);
   for(let j=0;j<str.length;j++)buf[j]=str.charCodeAt(j);
   chunks.push(buf)
  }
  return new Blob(chunks,{type:'image/jpeg'})
 }
 function decode(source){
  const img=new Image(),url=typeof source==='string'?null:URL.createObjectURL(source);
  img.src=url||'data:image/jpeg;base64,'+source;
  return img.decode().then(()=>img).finally(()=>{if(url)URL.revokeObjectURL(url)})
 }
 function preview(m){
  if(!previews.has(m.id)&&previews.size>=5)previews.delete(previews.keys().next().value);
  if(!previews.has(m.id))previews.set(m.id,read(m.asset).then(parts=>Promise.all(parts.map(decode))));
  return previews.get(m.id)
 }
 function pixels(id,size,depth){
  const source=byId.get(id).bytes,buf=new Uint8ClampedArray(size*size*4);
  for(let y=0,t=0;y<size;y++)for(let x=0;x<size;x++){
   const i=4*(Math.floor(y*256/size)*256+Math.floor(x*256/size));
   buf[t++]=source[i];buf[t++]=source[i+1];buf[t++]=source[i+2];buf[t++]=depth?source[i+3]:255
  }
  return buf
 }
 async function upload(r,id,item,size){
  const m=byId.get(id),gl=r.gl,native=m.width===16384?16384:12288;
  const current=()=>r.maps.get(id)===item&&item.target===size;
  let tex,upper;
  try{
   const [base,height]=await preview(m);
   if(!current())return;
   let photo=size===native&&native!==16384?await decode(await original(m,current)):base;
   if(!current())return;
   const width=size===native?m.width:size,rows=Math.floor(width*m.height/m.width);
   if(size!==16384&&(photo.naturalWidth<width||photo.naturalHeight<rows))throw Error('Wrong scan dimensions');
   const tiled=size===native,side=tiled?native/4:size,block=tiled?Math.min(side,rows):rows;
   const target=tiled?gl.TEXTURE_2D_ARRAY:gl.TEXTURE_2D;
   tex=gl.createTexture();
   const split=size===16384;let bank=0;const bind=()=>{gl.activeTexture(tiled?gl.TEXTURE10:gl.TEXTURE0);gl.bindTexture(target,bank?upper:tex);gl.activeTexture(gl.TEXTURE0)};
   bind();gl.activeTexture(tiled?gl.TEXTURE10:gl.TEXTURE0);
   if(split){upper=gl.createTexture();for(const a of [upper,tex]){gl.bindTexture(target,a);gl.texStorage3D(target,13,gl.SRGB8_ALPHA8,side,block,8)}}else if(tiled)gl.texStorage3D(target,Math.floor(Math.log2(side))+1,gl.SRGB8_ALPHA8,side,block,4*Math.ceil(rows/block));
   else gl.texStorage2D(target,1+Math.floor(Math.log2(size)),gl.SRGB8_ALPHA8,size,rows);
   gl.activeTexture(gl.TEXTURE0);if(gl.getError())throw Error('Texture allocation failed');
   const cv=document.createElement('canvas');cv.width=side;cv.height=Math.min(rows,256);
   const c=cv.getContext('2d',{willReadFrequently:true});
   for(let x=0;x<width;x+=side)for(let y=0;y<rows;y+=cv.height){
    if(!current())return;
    if(split){
     if(y%block===0){
      if(photo!==base)photo.src='';
      photo=await decode(await read(m.asset+'-tile'+(x/side+4*Math.floor(y/block))));
      if(!current())return;
      if(photo.naturalWidth!==side||photo.naturalHeight!==block)throw Error('Invalid 16K tile');
     }
     c.drawImage(photo,0,y%block,side,cv.height,0,0,side,cv.height)
    }else c.drawImage(photo,-x,-y,width,rows);
    const chunk=c.getImageData(0,0,side,cv.height);
    c.drawImage(height,-x,-y,width,rows);
    const relief=c.getImageData(0,0,side,cv.height).data;
    for(let j=3;j<chunk.data.length;j+=4)chunk.data[j]=relief[j-3];
    bank=split&&y>=8192?1:0;bind();gl.activeTexture(tiled?gl.TEXTURE10:gl.TEXTURE0);
    if(tiled)gl.texSubImage3D(target,0,0,y%block,x/side+4*Math.floor(y/block)-bank*8,side,cv.height,1,gl.RGBA,gl.UNSIGNED_BYTE,chunk.data);
    else gl.texSubImage2D(target,0,0,y,side,Math.min(cv.height,rows-y),gl.RGBA,gl.UNSIGNED_BYTE,chunk.data);
    gl.activeTexture(gl.TEXTURE0);
    if(tiled&&y%1024===0)await new Promise(resolve=>setTimeout(resolve,0))
   }
   if(!current())return;
   cv.width=0;for(bank=split?1:0;bank>=0;bank--){bind();gl.activeTexture(tiled?gl.TEXTURE10:gl.TEXTURE0);
   gl.generateMipmap(target);
   gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
   gl.texParameteri(target,gl.TEXTURE_WRAP_S,tiled?gl.CLAMP_TO_EDGE:gl.REPEAT);
   gl.texParameteri(target,gl.TEXTURE_WRAP_T,tiled?gl.CLAMP_TO_EDGE:gl.REPEAT);
   if(r.aniso)gl.texParameterf(target,r.aniso.TEXTURE_MAX_ANISOTROPY_EXT,r.anisoLimit);gl.activeTexture(gl.TEXTURE0);
   const code=gl.getError();if(code)throw Error('GPU upload failed '+code);
   }if(item.upper)gl.deleteTexture(item.upper);item.upper=upper;upper=null;if(item.full)gl.deleteTexture(item.full);
   item.full=tex;item.fullSize=size;item.tiled=tiled;tex=null;item.failed=0
  }catch(e){
   if(current()){item.failed=size;if(size===native)r.focus12=null;console.warn('Ultra '+native+' '+e.message+' '+e.stack)}
  }finally{
   gl.activeTexture(gl.TEXTURE0);if(tex)gl.deleteTexture(tex);if(upper)gl.deleteTexture(upper);
   r.scanBusy=false;r.onTextureReady?.()
  }
 }
 function prepare(r,id,item,index){
  const native=byId.get(id).width===16384?16384:12288;
  const full=r.focus12===id&&r.textureFocus===id&&r.gl.getParameter(r.gl.MAX_TEXTURE_SIZE)>=native/4;
  const size=full?native:Math.min(r.mapLimit,1024);
  item.target=size;
  if(item.full&&item.fullSize>size){if(item.upper){r.gl.deleteTexture(item.upper);item.upper=null}r.gl.deleteTexture(item.full);item.full=null}
  if(!r.scanBusy&&item.failed!==size&&r.textureSize(id)<size){
   r.scanBusy=true;upload(r,id,item,size)
  }
 }
 Forge.Ultra={byId,original,prepare,pixels}
})();
