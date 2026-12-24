/*
 * Forge Engine — a small, original 3D game engine built on raw WebGL2.
 * No external libraries. Load with a plain <script> tag; exposes `window.Forge`.
 * Copyright (c) 2026 Jacob Burbea. Forge Engine License, see LICENSE.
 * Games made with Forge Engine may be published only on Forge Arcade.
 *
 * Modules:
 *   Forge.Vec3 / Forge.Mat4   math
 *   Forge.Mesh                procedural geometry (box, sphere, plane, cylinder, torus)
 *   Forge.Model               editable triangles, OBJ import, transform keys
 *   Forge.Renderer            WebGL2 lit renderer with fog + checker texturing
 *   Forge.Entity / Component  scene objects with attachable behaviour
 *   Forge.Scene               entity container, camera, lighting
 *   Forge.Physics             AABB collision, move-and-slide
 *   Forge.Input               keyboard, mouse, pointer lock
 *   Forge.Audio               tiny synthesizer for sound effects
 *   Forge.Engine              fixed-timestep game loop that ties it together
 *   Forge.Spinner / Mover / FirstPersonController   ready-made components
 */
(function (global) {
  'use strict';

  // ===================================================================
  // Math
  // ===================================================================
  const Vec3 = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ],
    length: (a) => Math.hypot(a[0], a[1], a[2]),
    normalize: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    distance: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  };

  // Column-major 4x4 matrices stored in Float32Array(16), matching GLSL.
  const Mat4 = {
    identity() {
      const m = new Float32Array(16);
      m[0] = m[5] = m[10] = m[15] = 1;
      return m;
    },
    multiply(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          o[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return o;
    },
    perspective(fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2);
      const m = new Float32Array(16);
      m[0] = f / aspect;
      m[5] = f;
      m[10] = (far + near) / (near - far);
      m[11] = -1;
      m[14] = (2 * far * near) / (near - far);
      return m;
    },
    // Flat 2D-style projection: no perspective, things stay the same size at any distance.
    orthographic(left, right, bottom, top, near, far) {
      const m = new Float32Array(16);
      m[0] = 2 / (right - left);
      m[5] = 2 / (top - bottom);
      m[10] = -2 / (far - near);
      m[12] = -(right + left) / (right - left);
      m[13] = -(top + bottom) / (top - bottom);
      m[14] = -(far + near) / (far - near);
      m[15] = 1;
      return m;
    },
    lookAt(eye, target, up) {
      const z = Vec3.normalize(Vec3.sub(eye, target));
      const x = Vec3.normalize(Vec3.cross(up, z));
      const y = Vec3.cross(z, x);
      return new Float32Array([
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -Vec3.dot(x, eye), -Vec3.dot(y, eye), -Vec3.dot(z, eye), 1,
      ]);
    },
    rotationX(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
    },
    rotationY(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
    },
    rotationZ(a) {
      const c = Math.cos(a), s = Math.sin(a);
      return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    },
    // Translation * RotationY * RotationX * RotationZ * Scale
    fromTRS(p, r, s) {
      let m = Mat4.multiply(Mat4.rotationY(r[1]), Mat4.rotationX(r[0]));
      m = Mat4.multiply(m, Mat4.rotationZ(r[2]));
      for (let i = 0; i < 3; i++) {
        m[i] *= s[0];
        m[4 + i] *= s[1];
        m[8 + i] *= s[2];
      }
      m[12] = p[0];
      m[13] = p[1];
      m[14] = p[2];
      return m;
    },
    // Inverse-transpose of the upper 3x3, for transforming normals.
    normalMatrix(m) {
      const a = m[0], b = m[4], c = m[8];
      const d = m[1], e = m[5], f = m[9];
      const g = m[2], h = m[6], i = m[10];
      const C00 = e * i - f * h, C01 = -(d * i - f * g), C02 = d * h - e * g;
      const C10 = -(b * i - c * h), C11 = a * i - c * g, C12 = -(a * h - b * g);
      const C20 = b * f - c * e, C21 = -(a * f - c * d), C22 = a * e - b * d;
      const det = a * C00 + b * C01 + c * C02 || 1;
      const k = 1 / det;
      return new Float32Array([C00 * k, C10 * k, C20 * k, C01 * k, C11 * k, C21 * k, C02 * k, C12 * k, C22 * k]);
    },
  };

  // ===================================================================
  // Geometry — interleaved [x y z nx ny nz] vertices + Uint16 indices
  // ===================================================================
  class Mesh {
    constructor(vertices, indices) {
      this.vertices = new Float32Array(vertices);
      this.indices = new Uint16Array(indices);
      this.gpu = null; // filled lazily by the renderer
    }

    static box() {
      const faces = [
        { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
        { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
        { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
        { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
        { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
        { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
      ];
      const verts = [], idx = [];
      for (const { n, u, v } of faces) {
        const base = verts.length / 6;
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          for (let k = 0; k < 3; k++) verts.push(0.5 * (n[k] + su * u[k] + sv * v[k]));
          verts.push(n[0], n[1], n[2]);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      return new Mesh(verts, idx);
    }

    static sphere(lat = 16, lon = 24) {
      const verts = [], idx = [];
      for (let i = 0; i <= lat; i++) {
        const t = (i / lat) * Math.PI;
        for (let j = 0; j <= lon; j++) {
          const p = (j / lon) * Math.PI * 2;
          const x = Math.sin(t) * Math.cos(p), y = Math.cos(t), z = Math.sin(t) * Math.sin(p);
          verts.push(x * 0.5, y * 0.5, z * 0.5, x, y, z);
        }
      }
      const row = lon + 1;
      for (let i = 0; i < lat; i++) {
        for (let j = 0; j < lon; j++) {
          const a = i * row + j, b = a + row, c = b + 1, d = a + 1;
          idx.push(a, c, b, a, d, c);
        }
      }
      return new Mesh(verts, idx);
    }

    static plane() {
      return new Mesh(
        [-0.5, 0, 0.5, 0, 1, 0, 0.5, 0, 0.5, 0, 1, 0, 0.5, 0, -0.5, 0, 1, 0, -0.5, 0, -0.5, 0, 1, 0],
        [0, 1, 2, 0, 2, 3]
      );
    }
  }

  // Shared instances so every entity doesn't upload its own copy.
  Mesh.BOX = null;
  Mesh.SPHERE = null;
  Mesh.PLANE = null;
  Object.defineProperty(Mesh, 'shared', {
    value: {
      get box() { return Mesh.BOX || (Mesh.BOX = Mesh.box()); },
      get sphere() { return Mesh.SPHERE || (Mesh.SPHERE = Mesh.sphere()); },
      get plane() { return Mesh.PLANE || (Mesh.PLANE = Mesh.plane()); },
    },
  });

  // ===================================================================
  // Renderer
  // ===================================================================
  // Periodic color maps. Keep this function self-contained for the texture worker.
  function texturePixels(id,size=4096,heightMap=false){
    if(!Number.isInteger(id)||id<1||id>100||!Number.isInteger(size)||size<1||size>4096)throw RangeError('Invalid texture');
    const data=new Uint8ClampedArray(size*size*4),tau=Math.PI*2;
    const group=Math.floor((id-1)/5),j=(id-1)%5;
    const colors=[
      'cc1411 0572b6 5d22ab 008780 f2af18','343843 575963 252632 76532c 0b5069',
      'c4c8ce a87554 d0a455 767b83 485463','212326 292929 17191c 323137 1b1a1e',
      '484950 343842 756e66 4f524f 363435','b6b4ae 949698 817f7e b0a090 696867',
      'b15a3c 976151 b39c81 6d777b 803b31','804425 b88a52 563320 d2af7e 956342',
      'e9e7e3 34343a 659784 c6a27d 778395','483028 87251d 1f222a 975d34 314866',
      '454e63 8d8980 2d495d 854c41 635434','536b2e 9b8146 526433 276354 65793c',
      'a9875e d6b886 894831 695244 c99160','1b2636 133f51 342a54 371f25 303133',
      '284438 565968 865738 5c6e85 464248',
      '321e1c 452921 583128 693f32 80503a','945442 9f674d b17651 c08964 cc957a',
      'd7a37b e3ad95 ecbf9e f2cbb9 f9ddcb',
      '35668b b4513c 427063 e8d8af 7e94ac','623254 4d5965 962941 224659 78513e'
    ];
    const c=parseInt(colors[group].split(' ')[j],16),r=c>>16,g=c>>8&255,b=c&255;
    const frac=x=>x-Math.floor(x),abs=Math.abs,sin=Math.sin,cos=Math.cos;
    function hash(x,y){
      let z=Math.imul(x,374761393)^Math.imul(y,668265263)^Math.imul(id,1274126177);
      z=Math.imul(z^(z>>>13),1274126177);
      return ((z^(z>>>16))>>>0)/4294967296;
    }
    function noise(u,v,n){
      const x=u*n,y=v*n,i=Math.floor(x),k=Math.floor(y),m=n-1;
      let a=x-i,d=y-k;a*=a*(3-2*a);d*=d*(3-2*d);
      return (1-d)*((1-a)*hash(i&m,k&m)+a*hash((i+1)&m,k&m))
         +d*((1-a)*hash(i&m,(k+1)&m)+a*hash((i+1)&m,(k+1)&m))-.5;
    }
    const f=8+4*j;
    for(let y=0,t=0;y<size;y++)for(let x=0;x<size;x++){
      const u=(x+.5)/size,v=(y+.5)/size;
      const grain=hash(x,y)-.5,low=noise(u,v,4),mid=noise(u,v,32),fine=noise(u,v,256);
      const cloud=low+.53*noise(u,v,8)+.32*mid+.18*noise(u,v,64)+.08*fine;
      let k=1,add=0,R=0,G=0,B=0,relief;
      switch(group){
       case 0:{ // Flake lacquer, pearl and candy finishes
        const flake=noise(u,v,512);
        k+=.09*cloud+.18*fine+.16*grain;
        add=flake>.29?140*(flake-.29)*5:flake*22;
        if(j===2||j===3){B=38+42*sin(tau*(u+v+cloud*.2));R=28-28*sin(tau*(u+v))}
        if(j===4)add+=17*sin(tau*12*v+low);
        break;
       }
       case 1:{
        const a=(u+(j===2?v:0))*f*2,d=(v-(j===2?u:0))*f*2;
        const p=Math.floor(a),q=Math.floor(d),over=((p+(j===1?-q:q))&(j===0?1:3))<(j===0?1:2);
        const s=over?frac(a):frac(d),l=over?frac(d):frac(a);
        k=(.38+.75*sin(Math.PI*s))*(over?1.42:.82)*(.9+.16*cos(tau*l)+.19*sin(tau*s*12)+grain*.22);
        relief=.25+.42*sin(Math.PI*s)+.09*cos(tau*l);
        if(j===3&&!over){R=40;G=24}
        if(j===4&&p%6===0)B=80;
        break;
       }
       case 2:{
        const h=j===2?u+v:j===3?Math.hypot(frac(u*4)-.5,frac(v*4)-.5):j===4?u:v;
        k+=.16*cloud+.08*grain+.12*(hash(Math.floor(h*2048)&2047,0)-.5)+.042*sin(tau*1024*h+mid);
        if(j===1)add=cloud<-.26?45:0;
        if(j===4&&Math.min(abs(frac(v*12)-.5),abs(frac(u*12)-.5))<.02)k*=.48;
        break;
       }
       case 3:{
        const a=frac(u*6),d=frac(v*f+(j===0?abs(a-.5):j===1?a:j===2?0:j===3?sin(tau*a)*.3:-a));
        k+=.4*grain+.17*fine;
        if(a<.09||d<.13||(j===4&&frac(v*f+a)<.15))k*=.28;
        else if(a<.13||d<.17)add=20;
        else if(j!==2&&frac(d*4)<.07)k*=.55;
        break;
       }
       case 4:{
        const stone=noise(u,v,512);
        k+=.29*cloud+.44*fine+.41*stone+.55*grain;
        if(stone>.3)add+=34;
        if(j===1)add+=grain>.46?65:0;
        if(j===2&&abs(low+.12*mid+.05*fine)<.012)k*=.28;
        if(j===3&&abs(u-.5+fine*.006)<.05&&noise(u,v,128)>-.32){R=165;G=121;B=9}
        if(j===4&&abs(u-.5)<.055&&frac(v*2)<.63&&fine>-.34)add=144;
        break;
       }
       case 5:{
        k+=.19*cloud+.12*mid+.11*fine+.14*grain;
        if(fine>.34)k*=.63;
        const a=frac(u*(2+j)),d=frac(v*(2+j));
        if(j&&Math.min(a,d)<.012)k*=.49;
        if(j===2&&Math.hypot(a-.11,d-.11)<.034)k*=.38;
        if(j===3)k+=.07*sin(tau*v*64+mid);
        if(j===4&&abs(cloud)<.015)add=51;
        break;
       }
       case 6:{
        const y0=v*(8+j*2)+fine*.046,row=Math.floor(y0),x0=u*(4+j)+(row&1)*(j===3?0:.5)+fine*.04;
        const a=abs(frac(x0)-.5),d=abs(frac(y0)-.5);
        k+=.38*(hash(Math.floor(x0)%(4+j),row)-.5)+.24*cloud+.2*fine+.17*grain;
        const shoulder=Math.max(0,Math.min(1,(.48-a)/.066,(.46-d)/.13));
        relief=.1+.72*Math.sqrt(shoulder*(2-shoulder))+.06*mid+.045*fine;
        if(a>.48||d>.46){k=.2;add=115+grain*25}
        else if(a>.46||d>.43)k*=.69;
        break;
       }
       case 7:{
        const p=v*(4+j),w=p+.23*cloud+.018*mid;
        k+=.24*cloud+.17*sin(tau*w*7)+.09*sin(tau*w*39)+grain*.1;
        if(j===2)k+=.16*sin(50*Math.hypot(frac(u*3)-.5,frac(v*5)-.5)+cloud*3);
        if(j!==3&&frac(p)<.018)k*=.4;
        if(j===4&&frac(u*3+(Math.floor(p)&1)*.5)<.01)k*=.35;
        break;
       }
       case 8:{
        const vein=abs(sin(tau*(u*(1+j%2)+v+cloud*.65)));
        k+=.23*cloud+.07*fine+grain*.045;
        if(j===1||j===2||j===4)add+=115*Math.exp(-vein*20)+20*Math.exp(-vein*4);
        else k-=.43*Math.exp(-vein*13);
        if(j===3)k+=.1*cos(vein*47);
        break;
       }
       case 9:{
        k+=.18*cloud+.3*fine+grain*.18;
        const a=frac((u+v)*f),d=frac((v-u)*f);
        if(j===1||j===4){k*=.65+.44*sin(Math.PI*a)*sin(Math.PI*d);if(a<.022&&frac(u*128)<.55)add=95}
        if(j===2&&Math.hypot(frac(u*64)-.5,frac(v*64)-.5)<.2)k*=.15;
        if(j===3&&abs(mid+fine*.15)<.04)k*=.6;
        break;
       }
       case 10:{
        const a=u*64,d=v*(64+j*16),q=(Math.floor(a)+Math.floor(d))&1;
        k+=.16*cloud+.19*grain+.23*sin(tau*(q?a:d))+.12*cos(tau*(q?d:a));
        if(j===1&&frac(u*8)<.3)k*=.61;
        if(j===2&&frac((u-v)*16)<.5)k*=.72;
        if(j===3&&(frac(u*8)<.16||frac(v*8)<.16))add=65;
        if(j===4)k+=.26*sin(tau*(u+v)*32);
        break;
       }
       case 11:{
        k+=.67*cloud+.67*fine+.38*grain;
        const blade=frac(512*u+f*v+low*6+mid*2);
        k+=.29*sin(tau*blade)*cos(tau*(v*32+mid));
        if(j===2&&fine>.24)add=54;
        if(j===3&&cloud<0)k*=.69;
        if(j===4&&fine>.29){R=132;G=100;B=72}
        break;
       }
       case 12:{
        k+=cloud*.34+fine*.26+grain*.28;
        if(j===1)k+=.1*sin(tau*(v*16+low));
        if(j===2&&abs(low+.14*mid+.03*fine)<.015)k*=.32;
        if(j===3&&fine>.23)add=51;
        if(j===4)k+=.18*sin(tau*(u*4+v*16+cloud*.3));
        break;
       }
       case 13:{
        const a=frac((u+(j===2?v:0))*f),d=frac(v*f),dist=Math.hypot(a-.5,d-.5);
        const edge=j===0?Math.min(a,d):j===1?abs(dist-.32):j===2?a:j===3?abs(a-abs(d-.5)*1.5):abs(abs(a-.5)+abs(d-.5)-.42);
        const light=Math.exp(-edge*60)+.23*Math.exp(-edge*10);
        k+=.16*mid+.08*grain;R=light*[34,12,171,247,230][j];G=light*[147,235,35,46,155][j];B=light*[255,227,255,7,43][j];
        break;
       }
       case 14:{
        const mask=cloud+.19*noise(u,v,16)+.016*grain;
        k=mask<-.29?.38:mask<-.12?.78:mask<.08?1.18:mask<.28?1.7:2.35;
        if(j===1||j===3)k=1+Math.round(noise(Math.floor(u*64)/64,Math.floor(v*64)/64,8)*4)*.31;
        if(j===4)k=1+.47*Math.sign(sin(tau*(u*4+cloud*.85)));
        k+=.12*grain;break;
       }
       case 15:case 16:case 17:{
        // Subtle variation in undertone, pigment and pore depth.
        const pore=Math.max(0,(fine-.2)*3.3),warmth=noise(u,v,16);
        k+=.043*cloud+.025*mid+.022*fine+.019*grain-.05*pore;
        R=5*warmth+2*low;G=-2*warmth;B=-3*warmth+1.8*mid;
        relief=.52+.018*mid+.014*fine-.056*pore;
        break;
       }
       case 18:{
        const warp=sin(tau*u*144),weft=sin(tau*v*144);
        k+=.07*cloud+.1*grain+.055*(warp+weft);
        if(j===0){ // Oxford shirting
          const thread=sin(tau*u*48)*sin(tau*v*48);
          add=thread>0?64:6;relief=.5+.13*thread;
        }else if(j===1){ // Corduroy
          const ridge=Math.pow(.5+.5*cos(tau*u*24),.35);
          k*=.44+.68*ridge;relief=.19+.65*ridge+.024*grain;
        }else if(j===2){ // Chevrons of interlocking yarn
          const loop=cos(tau*(v*32+.65*abs(frac(u*24)-.5)));
          k+=.21*loop+.12*cos(tau*u*24);relief=.48+.17*loop+.08*cos(tau*u*24);
        }else if(j===3){ // Honeycomb thermal
          const cell=sin(Math.PI*frac(16*u))*sin(Math.PI*frac(16*v));
          k*=1.06-.28*cell;relief=.75-.5*cell;
        }else{
          const check=(frac(u*8)<.5?1:0)+(frac(v*8)<.5?1:0);
          k*=1.48-.48*check;add=(2-check)*16;relief=.5+.035*(warp+weft);
        }
        break;
       }
       case 19:{
        const thread=.5+.5*sin(tau*(u*112+v*96));
        k+=.055*cloud+.105*grain+.075*thread;
        if(j===0){
          const sheen=.5+.5*sin(tau*(u*3+v+low*.28));
          k+=.27*sheen;B=23*sheen;relief=.47+.045*sheen+.01*thread;
        }else if(j===1){
          const stripe=abs(frac(u*12)-.5);
          if(stripe<.03)add=112;else if(stripe<.055)add=28;
          relief=.49+.04*thread;
        }else if(j===2){
          const a=frac((u+v)*6),b=frac((v-u)*6);
          const puff=Math.pow(sin(Math.PI*a)*sin(Math.PI*b),.43);
          k*=.64+.51*puff;relief=.14+.73*puff;
          if((a<.032||b<.032)&&frac(96*u)<.62)add=94;
        }else if(j===3){
          const mesh=Math.hypot(frac(24*u+((Math.floor(36*v)&1)*.5))-.5,frac(36*v)-.5);
          k*=mesh<.27?.2:mesh<.33?1.35:1;
          relief=mesh<.27?.08:.62+.075*thread;
        }else{
          const chevron=sin(tau*(v*40+4*abs(frac(u*8)-.5)));
          add=chevron>0?63:0;relief=.5+.08*chevron+.03*thread;
        }
        break;
       }
      }
      // Pack material height into the unused channel of renderer-only maps.
      if(heightMap&&group>=18)relief+=.022*fine+.016*grain;
      if(heightMap&&relief===undefined){
        if(group===0||group===2||group===8)relief=.5+.07*(k-1)+.018*fine;
        else if(group===7)relief=.5+.26*(k-1)+.045*mid;
        else if(group===3||group===9)relief=.1+.57*k;
        else if(group===13)relief=.35+Math.max(R,G,B)/500;
        else relief=.5+.26*(k-1)+.09*mid+.03*fine;
      }
      data[t++]=r*k+add+R;data[t++]=g*k+add+G;data[t++]=b*k+add+B;data[t++]=heightMap?255*relief:255;
    }
    return data;
  }

  // Generate the smaller fallback off the UI thread with the high resolution map.
  function generateMap({data:{id,size}}){
    const pixels=texturePixels(id,size,true);
    if(size===4096){
      const small=new Uint8Array(1024*1024*4);
      for(let y=0,t=0;y<4096;y+=4)for(let x=0;x<4096;x+=4){
        const p=(y*4096+x)*4;
        for(let c=0;c<4;c++){
          let sum=0;
          for(let j=0;j<4;j++){
            const k=p+j*16384+c;
            sum+=pixels[k]+pixels[k+4]+pixels[k+8]+pixels[k+12];
          }
          small[t++]=sum/16;
        }

      }
      postMessage({id,size,pixels,small},[pixels.buffer,small.buffer]);
    }else postMessage({id,size,pixels},[pixels.buffer]);
  }

  const Textures = {
    catalog: [{"id": 1, "category": "Lacquer", "name": "Ruby Flake"},
      {"id": 2, "category": "Lacquer", "name": "Glacier Blue"},
      {"id": 3, "category": "Lacquer", "name": "Iris Shift"},
      {"id": 4, "category": "Lacquer", "name": "Lagoon Pearl"},
      {"id": 5, "category": "Lacquer", "name": "Solar Gold"},
      {"id": 6, "category": "Carbon", "name": "Plain Carbon"},
      {"id": 7, "category": "Carbon", "name": "Silver Twill"},
      {"id": 8, "category": "Carbon", "name": "Diagonal Graphite"},
      {"id": 9, "category": "Carbon", "name": "Bronze Hybrid"},
      {"id": 10, "category": "Carbon", "name": "Azure Tow"},
      {"id": 11, "category": "Metal", "name": "Brushed Steel"},
      {"id": 12, "category": "Metal", "name": "Aged Copper"},
      {"id": 13, "category": "Metal", "name": "Satin Brass"},
      {"id": 14, "category": "Metal", "name": "Machined Discs"},
      {"id": 15, "category": "Metal", "name": "Gunmetal Panels"},
      {"id": 16, "category": "Rubber", "name": "Rain Chevron"},
      {"id": 17, "category": "Rubber", "name": "Rally Cut"},
      {"id": 18, "category": "Rubber", "name": "Track Blocks"},
      {"id": 19, "category": "Rubber", "name": "Wave Sipes"},
      {"id": 20, "category": "Rubber", "name": "Cross Lug"},
      {"id": 21, "category": "Road", "name": "Granite Asphalt"},
      {"id": 22, "category": "Road", "name": "Wet Bitumen"},
      {"id": 23, "category": "Road", "name": "Cracked Tar"},
      {"id": 24, "category": "Road", "name": "Yellow Centerline"},
      {"id": 25, "category": "Road", "name": "Dashed White"},
      {"id": 26, "category": "Concrete", "name": "Cast Cement"},
      {"id": 27, "category": "Concrete", "name": "Slab Seams"},
      {"id": 28, "category": "Concrete", "name": "Tie Holes"},
      {"id": 29, "category": "Concrete", "name": "Board Form"},
      {"id": 30, "category": "Concrete", "name": "Dark Aggregate"},
      {"id": 31, "category": "Masonry", "name": "Kiln Brick"},
      {"id": 32, "category": "Masonry", "name": "Old Warehouse"},
      {"id": 33, "category": "Masonry", "name": "Sandstone Wall"},
      {"id": 34, "category": "Masonry", "name": "Slate Tiles"},
      {"id": 35, "category": "Masonry", "name": "Narrow Brick"},
      {"id": 36, "category": "Wood", "name": "Cedar"},
      {"id": 37, "category": "Wood", "name": "Honey Oak"},
      {"id": 38, "category": "Wood", "name": "Knotted Walnut"},
      {"id": 39, "category": "Wood", "name": "Maple"},
      {"id": 40, "category": "Wood", "name": "Teak Deck"},
      {"id": 41, "category": "Stone", "name": "Carrara"},
      {"id": 42, "category": "Stone", "name": "Black Onyx"},
      {"id": 43, "category": "Stone", "name": "Green Jade"},
      {"id": 44, "category": "Stone", "name": "Banded Agate"},
      {"id": 45, "category": "Stone", "name": "Blue Quartz"},
      {"id": 46, "category": "Leather", "name": "Espresso Hide"},
      {"id": 47, "category": "Leather", "name": "Ruby Quilted"},
      {"id": 48, "category": "Leather", "name": "Perforated Black"},
      {"id": 49, "category": "Leather", "name": "Saddle Grain"},
      {"id": 50, "category": "Leather", "name": "Navy Stitch"},
      {"id": 51, "category": "Fabric", "name": "Canvas"},
      {"id": 52, "category": "Fabric", "name": "Striped Linen"},
      {"id": 53, "category": "Fabric", "name": "Denim"},
      {"id": 54, "category": "Fabric", "name": "Tartan"},
      {"id": 55, "category": "Fabric", "name": "Twill"},
      {"id": 56, "category": "Grass", "name": "Meadow"},
      {"id": 57, "category": "Grass", "name": "Dry Prairie"},
      {"id": 58, "category": "Grass", "name": "Moss"},
      {"id": 59, "category": "Grass", "name": "Pine Turf"},
      {"id": 60, "category": "Grass", "name": "Alpine Bloom"},
      {"id": 61, "category": "Earth", "name": "Packed Dirt"},
      {"id": 62, "category": "Earth", "name": "Dune Sand"},
      {"id": 63, "category": "Earth", "name": "Cracked Clay"},
      {"id": 64, "category": "Earth", "name": "Gravel"},
      {"id": 65, "category": "Earth", "name": "Desert Ripples"},
      {"id": 66, "category": "Neon", "name": "Blue Grid"},
      {"id": 67, "category": "Neon", "name": "Aqua Rings"},
      {"id": 68, "category": "Neon", "name": "Violet Slash"},
      {"id": 69, "category": "Neon", "name": "Ember Arrows"},
      {"id": 70, "category": "Neon", "name": "Amber Lattice"},
      {"id": 71, "category": "Camo", "name": "Woodland"},
      {"id": 72, "category": "Camo", "name": "Digital Urban"},
      {"id": 73, "category": "Camo", "name": "Outback"},
      {"id": 74, "category": "Camo", "name": "Digital Arctic"},
      {"id": 75, "category": "Camo", "name": "Tiger Stripe"},
      {"id": 76, "category": "Skin", "name": "Deep Neutral"},
      {"id": 77, "category": "Skin", "name": "Deep Warm"},
      {"id": 78, "category": "Skin", "name": "Deep Rose"},
      {"id": 79, "category": "Skin", "name": "Rich Neutral"},
      {"id": 80, "category": "Skin", "name": "Rich Golden"},
      {"id": 81, "category": "Skin", "name": "Rich Rose"},
      {"id": 82, "category": "Skin", "name": "Medium Deep"},
      {"id": 83, "category": "Skin", "name": "Medium Golden"},
      {"id": 84, "category": "Skin", "name": "Medium Neutral"},
      {"id": 85, "category": "Skin", "name": "Medium Rose"},
      {"id": 86, "category": "Skin", "name": "Light Golden"},
      {"id": 87, "category": "Skin", "name": "Light Rose"},
      {"id": 88, "category": "Skin", "name": "Light Neutral"},
      {"id": 89, "category": "Skin", "name": "Fair Rose"},
      {"id": 90, "category": "Skin", "name": "Fair Neutral"},
      {"id": 91, "category": "Clothing", "name": "Sky Oxford"},
      {"id": 92, "category": "Clothing", "name": "Rust Corduroy"},
      {"id": 93, "category": "Clothing", "name": "Pine Knit"},
      {"id": 94, "category": "Clothing", "name": "Waffle Cotton"},
      {"id": 95, "category": "Clothing", "name": "Blue Gingham"},
      {"id": 96, "category": "Clothing", "name": "Plum Satin"},
      {"id": 97, "category": "Clothing", "name": "Slate Pinstripe"},
      {"id": 98, "category": "Clothing", "name": "Quilted Ruby"},
      {"id": 99, "category": "Clothing", "name": "Sport Mesh"},
      {"id": 100, "category": "Clothing", "name": "Herringbone"}],
    pixels: texturePixels,
    worker(){
      const src=texturePixels.toString()+';onmessage='+generateMap.toString();
      const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
      try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
    }
  };

  const VERT_SRC = `#version 300 es
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNormal;
  uniform mat4 uModel;
  uniform mat4 uViewProj;
  uniform mat3 uNormalMat;
  out vec3 vLocal;
  out vec3 vAxis;
  out vec3 vNormal;
  out vec3 vWorld;
  void main() {
    vec4 world = uModel * vec4(aPos, 1.0);
    vWorld = world.xyz;
    vLocal = aPos;
    vAxis = aNormal;
    vNormal = normalize(uNormalMat * aNormal);
    gl_Position = uViewProj * world;
  }`;

  const FRAG_SRC = `#version 300 es
  precision highp float;
  in vec3 vLocal;
  in vec3 vAxis;
  uniform highp sampler2D uMap;
  uniform float uTile;
  uniform float uRelief;
  uniform highp samplerCube uNeighbors;
  uniform float uReflect;
  uniform vec3 uTileAxes;
  uniform vec2 uTileAngle;
  uniform float uTileOffset;
  in vec3 vNormal;
  in vec3 vWorld;
  uniform vec3 uColor;
  uniform vec3 uLightDir;     // direction light travels (normalized)
  uniform vec3 uLightColor;
  uniform vec3 uAmbient;
  uniform vec3 uCameraPos;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uEmissive;    // 0 = lit, 1 = fully self-lit
  uniform float uChecker;     // checker tile size in world units, 0 = off
  uniform float uOpacity;
  uniform vec3 uSurface; // roughness (negative for classic shading), metalness, clearcoat
  uniform highp sampler2D uDepth;
  uniform mat4 uSunVP;
  uniform float uShadow, uSpread, uFloor, uReflection, uRim;
  uniform vec3 uFloorCenter;
  float visibility(vec3 n){
    if(uShadow<=0.)return 1.;
    vec3 q=(uSunVP*vec4(vWorld,1.)).xyz*.5+.5;
    vec3 dx=dFdx(q),dy=dFdy(q);
    if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
    float bias=.00024+.00075*(1.-clamp(dot(n,-uLightDir),0.,1.));
    float sum=0.;
    if(uFloor>0. && uSpread>0.){
      // Filter a wider disk on the floor. Correct the receiver depth at each tap.
      float det=dx.x*dy.y-dx.y*dy.x;
      vec2 slope=abs(det)>1.e-12?vec2(dx.z*dy.y-dx.y*dy.z,dx.x*dy.z-dx.z*dy.x)/det:vec2(0.);
      vec2 tap=vec2(1.,0.);
      for(int i=0;i<24;i++){
        vec2 delta=tap*sqrt((float(i)+.5)/24.)*uSpread*4.;
        sum+=step(q.z+dot(slope,delta)-bias,texture(uDepth,q.xy+delta).r);
        tap=mat2(-.73737,.67549,-.67549,-.73737)*tap;
      }
      return mix(1.,sum/24.,uShadow);
    }
    for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
      vec2 offset=vec2(float(x),float(y))*uSpread;
      sum+=step(q.z-bias,texture(uDepth,q.xy+offset).r);
    }
    return mix(1.,sum/9.,uShadow);
  }
  out vec4 outColor;
  void main() {
    vec3 n = normalize(vNormal);
    float light=visibility(n);
    if(uFloor>0.){
      float fade=exp(-.45*length(vWorld-uFloorCenter)/uFloor);
      vec3 floorColor=uFogColor*(1.+1.55*fade)+uLightColor*.014*fade;
      floorColor*=.18+.82*light;
      float alpha=1.-uReflection*fade*(.65+.35*light);
      outColor=vec4(pow(floorColor,vec3(1./2.2)),alpha);
      return;
    }
    vec3 base = uColor;
    if (uTile > 0.) {
      vec3 weights = pow(abs(vAxis),vec3(6.));
      weights /= max(dot(weights,vec3(1.)),.00001);
      vec3 p = vLocal*uTileAxes*uTile;
      mat2 spin=mat2(uTileAngle.x,uTileAngle.y,-uTileAngle.y,uTileAngle.x);
      vec4 surface = texture(uMap,spin*p.zy+uTileOffset)*weights.x
                   + texture(uMap,spin*p.xz+uTileOffset)*weights.y
                   + texture(uMap,spin*p.xy+uTileOffset)*weights.z;
      base *= surface.rgb;
      // Convert height gradients to a world-space surface normal, independent of zoom.
      if(uRelief>0.){
        vec3 dx=dFdx(vWorld),dy=dFdy(vWorld);
        vec3 tx=cross(dy,n),ty=cross(n,dx);
        float det=dot(dx,tx);
        float tileWorld=length(dx)/max(length(dFdx(p)),1.e-7);
        vec3 grad=dFdx(surface.a)*tx+dFdy(surface.a)*ty;
        if(abs(det)>1.e-15)n=normalize(n-grad*(uRelief*.021*tileWorld/det));
        base*=1.-uRelief*.28*max(0.,.64-surface.a);
      }
    }
    if (uChecker > 0.0) {
      vec3 c = floor(vWorld / uChecker + 0.001);
      float k = mod(c.x + c.y + c.z, 2.0);
      base *= mix(0.82, 1.0, k);
    }
    vec3 direct=uLightColor*light;
    vec3 L = -uLightDir;
    float diff = max(dot(n, L), 0.0);
    vec3 V = normalize(uCameraPos - vWorld);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 32.0) * 0.25 * step(0.0, diff);
    // Hemisphere-style ambient: brighter from above.
    vec3 amb = uAmbient * (0.75 + 0.25 * n.y);
    vec3 lit = base * (amb + direct * diff) + direct * spec;
    if (uSurface.x >= 0.0) {
      // GGX direct light plus a procedural studio reflection environment.
      float r = clamp(uSurface.x, .055, 1.), metal = clamp(uSurface.y, 0., 1.);
      float nv = clamp(dot(n,V),.001,1.), nh = max(dot(n,H),0.);
      float a2 = r*r*r*r;
      float den = nh*nh*(a2-1.)+1.;
      float D = a2 / max(3.14159*den*den,.000001);
      float k = (r+1.)*(r+1.)*.125;
      vec3 f0 = mix(vec3(.04),base,metal);
      vec3 f = f0+(1.-f0)*pow(1.-clamp(dot(H,V),0.,1.),5.);
      vec3 specular = f*D/(4.*mix(nv,1.,k)*mix(diff,1.,k));
      vec3 R = reflect(-V,n);
      float sky = smoothstep(-.18-r*.45,.17+r*.45,R.y);
      vec3 env = mix(vec3(.045,.046,.068),vec3(.46,.55,.78),sky);
      float strip = abs(R.y-.39+.17*R.x);
      env += vec3(3.7,3.95,4.)*(1.-smoothstep(.02,.09+.42*r,strip))*pow(1.-r,2.);
      env += vec3(2.6,1.38,.7)*pow(max(dot(R,normalize(vec3(-.8,.25,.5))),0.),12.)*(1.-r);
      if(uReflect>0.){
        vec4 neighbor=textureLod(uNeighbors,R,r*6.);
        vec3 captured=pow(neighbor.rgb/max(neighbor.a,.001),vec3(2.2));
        env=mix(env,captured,neighbor.a*uReflect);
      }
      vec3 rim = f0+(1.-f0)*pow(1.-nv,5.);
      lit = base*(1.-metal)*(amb+direct*diff*.8)+specular*diff*direct;
      lit += env*(rim*(1.-.62*r)+uSurface.z*(.045+.42*pow(1.-nv,4.)));
      if(uReflect>0.)lit+=env*uReflect*(1.-metal)*.4;
      lit = lit/(1.+lit*.64);
    }
    float edge=pow(1.-clamp(dot(n,V),0.,1.),3.);
    lit+=uRim*edge*max(0.,dot(n,normalize(vec3(-L.x,.6,-L.z))))*vec3(.53,.77,1.);
    vec3 color = mix(lit, base, uEmissive);
    float dist = length(uCameraPos - vWorld);
    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fog, 0.0, 1.0));
    outColor = vec4(pow(color, vec3(1.0 / 2.2)), uOpacity);
  }`;

  class Renderer {
    // opts.pixelHeight: draw at this many pixels tall and scale up with crisp pixels (pixel-art look)
    constructor(canvas, opts = {}) {
      this.pixelHeight = opts.pixelHeight || 0;
      if (this.pixelHeight) canvas.style.imageRendering = 'pixelated';
      this.canvas = canvas;
      const gl = canvas.getContext('webgl2', { antialias: !this.pixelHeight });
      if (!gl) throw new Error('WebGL2 is not available in this browser.');
      this.gl = gl;
      this.program = this._buildProgram(VERT_SRC, FRAG_SRC);
      this.u = {};
      const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const info = gl.getActiveUniform(this.program, i);
        this.u[info.name] = gl.getUniformLocation(this.program, info.name);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.drawCalls = 0;
      this.buffers = new WeakMap();
      this.maps = new Map();
      this.aniso=gl.getExtension('EXT_texture_filter_anisotropic');
      this.anisoLimit=this.aniso?Math.min(8,gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)):1;
      this.mapLimit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),4096);
      this.blank = this._map(new Uint8Array([255,255,255,255]),1);
      this.textureFocus = 0;
    }

    _map(pixels,size) {
      const gl=this.gl,tex=gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      if(this.aniso&&size>1)gl.texParameterf(gl.TEXTURE_2D,this.aniso.TEXTURE_MAX_ANISOTROPY_EXT,this.anisoLimit);
      gl.generateMipmap(gl.TEXTURE_2D);
      return tex;
    }

    // Prioritize the selected finish. Budget two 4K maps, then 1K and 512px.
    _prepareMaps(scene) {
      const ids=new Set();
      for(const e of scene.entities)if(e.visible&&e.mesh&&Number.isInteger(e.texture)&&e.texture>0&&e.texture<=Textures.catalog.length)ids.add(e.texture);
      for(const [id,item] of this.maps)if(!ids.has(id)){
        this.gl.deleteTexture(item.preview);
        if(item.full)this.gl.deleteTexture(item.full);
        this.maps.delete(id);
      }
      if(!ids.size&&!this.loadingMap)return;
      const order=[...ids];
      if(ids.has(this.textureFocus))order.unshift(...order.splice(order.indexOf(this.textureFocus),1));
      const jobs=[];
      order.forEach((id,i)=>{
        if(!this.maps.has(id))this.maps.set(id,{preview:this._map(texturePixels(id,256,true),256),size:256});
        const item=this.maps.get(id);
        item.target=Math.min(this.mapLimit,i<2?4096:i<10?1024:512);
        if(item.full&&item.target<4096){
          this.gl.deleteTexture(item.full);item.full=null;
        }
        if(item.size>item.target){
          this.gl.deleteTexture(item.preview);
          item.size=item.target;item.preview=this._map(texturePixels(id,item.size,true),item.size);
        }
        if(this.textureSize(id)<item.target)jobs.push({id,size:item.target});
      });
      if(this.loadingMap||this.mapError)return;
      const job=jobs[0];
      if(!job){this.mapWorker?.terminate();this.mapWorker=null;return}
      const fail=()=>{
        this.mapWorker?.terminate();this.mapWorker=null;this.mapError=true;this.loadingMap=0;
        this.onTextureReady?.();
      };
      try{
        this.loadingMap=job.id;
        this.mapWorker??=Textures.worker();
        this.mapWorker.onerror=fail;
        this.mapWorker.onmessage=({data:{id,size,pixels,small}})=>{
          this.loadingMap=0;
          const item=this.maps.get(id);
          if(item&&item.target>=size){
            if(size===4096){
              item.full=this._map(pixels,size);
              // Keep a filtered copy when another object takes this 4K slot.
              if(item.size<1024){
                this.gl.deleteTexture(item.preview);
                item.preview=this._map(small,1024);item.size=1024;
              }
            }else{
              this.gl.deleteTexture(item.preview);
              item.preview=this._map(pixels,size);item.size=size;
            }
          }
          this.onTextureReady?.();
          if(!this.loadingMap){this.mapWorker?.terminate();this.mapWorker=null}
        };
        this.mapWorker.postMessage(job);
      }catch{this.mapError=true;this.loadingMap=0}
    }

    textureSize(id){
      const item=this.maps.get(id);
      return item?.full?4096:item?.size??0;
    }

    disposeMesh(mesh) {
      const gpu=this.buffers.get(mesh);
      if (!gpu) return;
      this.gl.deleteBuffer(gpu.vbo);
      this.gl.deleteBuffer(gpu.ibo);
      this.gl.deleteVertexArray(gpu.vao);
      this.buffers.delete(mesh);
      if (mesh.gpu===gpu) mesh.gpu=null;
    }

    _buildProgram(vs, fs) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    }

    _upload(mesh) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      mesh.gpu = { vao, vbo, ibo, count: mesh.indices.length };
      this.buffers.set(mesh,mesh.gpu);
      return mesh.gpu;
    }

    resize() {
      let w, h;
      if (this.pixelHeight) {
        h = this.pixelHeight;
        w = Math.max(1, Math.round((h * this.canvas.clientWidth) / Math.max(1, this.canvas.clientHeight)));
      } else {
        const dpr = Math.min(global.devicePixelRatio || 1, 2);
        w = Math.floor(this.canvas.clientWidth * dpr);
        h = Math.floor(this.canvas.clientHeight * dpr);
      }
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.gl.viewport(0, 0, w, h);
    }

    // Fit a directional shadow camera and an optional mirror to visible geometry.
    _studioBounds(parts) {
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      for(const e of parts){
        const m=e.worldMatrix(),v=e.mesh.vertices;
        for(let i=0;i<v.length;i+=6){
          for(let k=0;k<3;k++){
            const n=m[k]*v[i]+m[4+k]*v[i+1]+m[8+k]*v[i+2]+m[12+k];
            if(n<lo[k])lo[k]=n;
            if(n>hi[k])hi[k]=n;
          }
        }
      }
      const size=Math.max(.01,Vec3.distance(lo,hi));
      return {center:Vec3.lerp(lo,hi,.5),size,y:lo[1]-.0004*size};
    }

    _shadowTarget(){
      const gl=this.gl,size=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
      const program=this._buildProgram(`#version 300 es
        layout(location=0) in vec3 aPos;
        uniform mat4 uMVP;
        void main(){gl_Position=uMVP*vec4(aPos,1.);}`,`#version 300 es
        precision highp float;
        void main(){}`);
      const texture=gl.createTexture(),fbo=gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      for(const side of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,side,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      if(!ok){gl.deleteFramebuffer(fbo);gl.deleteTexture(texture);gl.deleteProgram(program);return false}
      return {texture,fbo,program,size,mvp:gl.getUniformLocation(program,'uMVP')};
    }

    _shadowPass(parts,box,direction){
      const gl=this.gl,s=this.shadowTarget??=this._shadowTarget();
      if(!s)return null;
      const r=box.size*.53,eye=Vec3.sub(box.center,Vec3.scale(direction,2*r));
      const view=Mat4.lookAt(eye,box.center,Math.abs(direction[1])>.98?[0,0,1]:[0,1,0]);
      const vp=Mat4.multiply(Mat4.orthographic(-r,r,-r,r,.5*r,4*r),view);
      gl.bindFramebuffer(gl.FRAMEBUFFER,s.fbo);
      gl.viewport(0,0,s.size,s.size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(s.program);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1.5,2);
      for(const e of parts){
        const gpu=this.buffers.get(e.mesh)||this._upload(e.mesh);
        gl.uniformMatrix4fv(s.mvp,false,Mat4.multiply(vp,e.worldMatrix()));
        gl.bindVertexArray(gpu.vao);
        gl.drawElements(gl.TRIANGLES,gpu.count,gl.UNSIGNED_SHORT,0);
        this.drawCalls++;
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);gl.enable(gl.CULL_FACE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,this.canvas.width,this.canvas.height);
      gl.useProgram(this.program);
      return vp;
    }

    _cube(size){
      const gl=this.gl,tex=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP,tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP,1+Math.log2(size),gl.RGBA8,size,size);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      return tex;
    }

    // Render neighbors into six faces. Never sample a texture while writing it.
    _captureReflections(scene,parts,targets,vp){
      const gl=this.gl,u=this.u,size=256;
      this.captures??=new Map();
      const candidates=targets.filter(e=>e.reflections>0);
      const focus=candidates.indexOf(this.reflectionFocus);
      if(focus>0)candidates.unshift(...candidates.splice(focus,1));
      const selected=candidates.slice(0,4);
      for(const [e,tex] of this.captures)if(!selected.includes(e)){
        gl.deleteTexture(tex);this.captures.delete(e);
      }
      gl.uniform1i(u.uNeighbors,2);
      gl.activeTexture(gl.TEXTURE2);
      this.emptyCube??=this._cube(1);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP,this.emptyCube);
      gl.activeTexture(gl.TEXTURE0);
      if(!selected.length)return;
      if(!this.captureFbo){
        this.captureFbo=gl.createFramebuffer();
        this.captureDepth=gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER,this.captureDepth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,size,size);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.captureFbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.captureDepth);
      gl.viewport(0,0,size,size);gl.clearColor(0,0,0,0);
      const dirs=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
      this.capturing=true;
      for(const target of selected){
        const center=this._studioBounds([target]).center;
        const proj=Mat4.perspective(Math.PI/2,1,Math.max(.0001,scene.camera.near*.1),scene.camera.far);
        if(!this.captures.has(target))this.captures.set(target,this._cube(size));
        const tex=this.captures.get(target);
        gl.uniform3fv(u.uCameraPos,center);
        for(let i=0;i<6;i++){
          const up=i===2?[0,0,1]:i===3?[0,0,-1]:[0,-1,0];
          const view=Mat4.lookAt(center,Vec3.add(center,dirs[i]),up);
          gl.uniformMatrix4fv(u.uViewProj,false,Mat4.multiply(proj,view));
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+i,tex,0);
          gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
          for(const part of parts)if(part!==target)this._draw(part);
        }
        gl.bindTexture(gl.TEXTURE_CUBE_MAP,tex);
        gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
      }
      this.capturing=false;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,this.canvas.width,this.canvas.height);
      gl.uniform3fv(u.uCameraPos,scene.camera.position);
      gl.uniformMatrix4fv(u.uViewProj,false,vp);
    }

    _studio(scene,parts,vp,transparent){
      const gl=this.gl,u=this.u,fx=scene.studio,cam=scene.camera;
      gl.uniform1i(u.uDepth,1);
      gl.uniform1f(u.uShadow,0);gl.uniform1f(u.uFloor,0);
      gl.uniform1f(u.uRim,fx?.rim??0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,this.blank);
      gl.activeTexture(gl.TEXTURE0);
      if(!fx||!parts.length){
        this._captureReflections(scene,parts,parts.concat(transparent),vp);
        return;
      }
      const box=this._studioBounds(parts);
      if(fx.shadow>0){
        const matrix=this._shadowPass(parts,box,Vec3.normalize(scene.light.direction));
        if(matrix){
          gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,this.shadowTarget.texture);
          gl.activeTexture(gl.TEXTURE0);
          gl.uniformMatrix4fv(u.uSunVP,false,matrix);
          gl.uniform1f(u.uShadow,fx.shadow);
          gl.uniform1f(u.uSpread,(fx.softness??1)/this.shadowTarget.size);
        }
      }
      this._captureReflections(scene,parts,parts.concat(transparent),vp);
      if(!fx.floor||cam.position[1]<=box.y)return;
      const y=box.y,reflect=fx.reflection??0;
      // Reflect the camera across the floor. The winding reverses under reflection.
      if(reflect>0){
        const mirror=Mat4.identity();mirror[5]=-1;mirror[13]=2*y;
        gl.uniformMatrix4fv(u.uViewProj,false,Mat4.multiply(vp,mirror));
        gl.uniform3f(u.uCameraPos,cam.position[0],2*y-cam.position[1],cam.position[2]);
        gl.frontFace(gl.CW);
        for(const e of parts)this._draw(e);
        gl.frontFace(gl.CCW);
        gl.uniformMatrix4fv(u.uViewProj,false,vp);
        gl.uniform3fv(u.uCameraPos,cam.position);
      }
      const floor=this.studioPlane??=new Entity({mesh:Mesh.shared.plane});
      floor.position=[box.center[0],y,box.center[2]];
      floor.scale=[box.size*80,1,box.size*80];
      gl.uniform1f(u.uFloor,box.size);
      gl.uniform3fv(u.uFloorCenter,floor.position);
      gl.uniform1f(u.uReflection,reflect);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      this._draw(floor);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.BLEND);
      gl.uniform1f(u.uFloor,0);
    }

    render(scene) {
      const gl = this.gl;
      this.resize();
      gl.activeTexture(gl.TEXTURE0);
      this._prepareMaps(scene);
      const cam = scene.camera;
      const aspect = this.canvas.width / Math.max(1, this.canvas.height);
      const proj = cam.ortho
        ? Mat4.orthographic(-cam.ortho * aspect, cam.ortho * aspect, -cam.ortho, cam.ortho, cam.near, cam.far)
        : Mat4.perspective(cam.fov, aspect, cam.near, cam.far);
      const viewProj = Mat4.multiply(proj, cam.viewMatrix());

      const fog = scene.fogColor;
      gl.clearColor(Math.pow(fog[0], 1 / 2.2), Math.pow(fog[1], 1 / 2.2), Math.pow(fog[2], 1 / 2.2), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.program);
      const u = this.u;
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform3fv(u.uLightDir, Vec3.normalize(scene.light.direction));
      gl.uniform3fv(u.uLightColor, scene.light.color);
      gl.uniform3fv(u.uAmbient, scene.ambient);
      gl.uniform3fv(u.uCameraPos, cam.position);
      gl.uniform3fv(u.uFogColor, fog);
      gl.uniform1f(u.uFogDensity, scene.fogDensity);

      // Opaque first, then transparent sorted back-to-front.
      const opaque = [], transparent = [];
      for (const e of scene.entities) {
        if (!e.mesh || !e.visible) continue;
        (e.opacity < 1 ? transparent : opaque).push(e);
      }
      transparent.sort(
        (a, b) => Vec3.distance(b.position, cam.position) - Vec3.distance(a.position, cam.position)
      );

      this.drawCalls = 0;
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      this._studio(scene,opaque,viewProj,transparent);
      for (const e of opaque) this._draw(e);
      if (transparent.length) {
        gl.enable(gl.BLEND);
        gl.depthMask(false);
        for (const e of transparent) this._draw(e);
        gl.depthMask(true);
      }
    }

    _draw(e) {
      const gl = this.gl, u = this.u;
      const gpu=this.buffers.get(e.mesh)||this._upload(e.mesh);
      const model = e.worldMatrix();
      gl.uniformMatrix4fv(u.uModel, false, model);
      gl.uniformMatrix3fv(u.uNormalMat, false, Mat4.normalMatrix(model));
      gl.uniform3fv(u.uColor, e.color);
      const capture=!this.capturing&&this.captures.get(e);
      gl.uniform1f(u.uReflect,capture?e.reflections:0);
      if(capture){
        gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_CUBE_MAP,capture);gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform1f(u.uRelief,e.relief);
      const item=this.maps.get(e.texture);
      gl.bindTexture(gl.TEXTURE_2D,item?.full||item?.preview||this.blank);
      gl.uniform1f(u.uTile,item?e.textureScale:0);
      if(item){
        const a=(e.textureAngle||0)*Math.PI/180;
        gl.uniform2f(u.uTileAngle,Math.cos(a),Math.sin(a));
        const legacy=e.textureFit==='Stretch';
        const axes=legacy?[1,1,1]:e.scale.map(Math.abs);
        // Cancel uniform resizing. The middle dimension keeps a 3:1:1 beam
        // tiled along its length and a 10:10:1 wall at one tile per broad face.
        if(e.textureFit==='Tile'){
          const [x,y,z]=axes;
          const middle=Math.max(Math.min(x,y),Math.min(y,z),Math.min(z,x))||1;
          for(let i=0;i<3;i++)axes[i]/=middle;
        }
        // Road markings run down the center of one lane across its width.
        if(!legacy&&(e.texture===24||e.texture===25)){
          const width=axes[Math.abs(Math.sin(a))>.5?2:0]||1;
          for(let i=0;i<3;i++)axes[i]/=width;
        }
        gl.uniform3fv(u.uTileAxes,axes);
        gl.uniform1f(u.uTileOffset,legacy?0:.5);
      }
      gl.uniform1f(u.uEmissive, e.emissive);
      gl.uniform1f(u.uChecker, e.checker);
      gl.uniform1f(u.uOpacity, e.opacity);
      gl.uniform3f(u.uSurface, e.roughness ?? -1, e.metalness || 0, e.clearcoat || 0);
      gl.bindVertexArray(gpu.vao);
      gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_SHORT, 0);
      this.drawCalls++;
    }
  }

  // ===================================================================
  // Scene graph
  // ===================================================================
  class Component {
    // Override any of: start(), update(dt), onDestroy()
  }

  let nextId = 1;
  class Entity {
    constructor(opts = {}) {
      this.id = nextId++;
      this.name = opts.name || 'entity' + this.id;
      this.tags = new Set(opts.tags || []);
      this.position = opts.position ? [...opts.position] : [0, 0, 0];
      this.rotation = opts.rotation ? [...opts.rotation] : [0, 0, 0];
      this.scale = opts.scale ? [...opts.scale] : [1, 1, 1];
      this.mesh = opts.mesh || null;
      this.color = opts.color || [1, 1, 1];
      this.emissive = opts.emissive ?? 0;
      this.checker = opts.checker ?? 0;
      this.texture = opts.texture ?? 0;
      this.relief = opts.relief ?? .55;
      this.reflections = opts.reflections ?? 0;
      this.textureScale = opts.textureScale ?? 1;
      this.textureFit = opts.textureFit ?? 'Tile';
      this.textureAngle = opts.textureAngle ?? 0;
      this.opacity = opts.opacity ?? 1;
      this.roughness = opts.roughness ?? -1;
      this.metalness = opts.metalness ?? 0;
      this.clearcoat = opts.clearcoat ?? 0;
      this.visible = opts.visible ?? true;
      this.solid = opts.solid ?? false;       // blocks physics bodies
      this.collider = opts.collider || null;  // { half: [x,y,z] } — defaults to scale/2
      this.components = [];
      this.scene = null;
      this.destroyed = false;
    }
    add(component) {
      component.entity = this;
      this.components.push(component);
      if (this.scene && component.start) component.start();
      return component;
    }
    get(Type) {
      return this.components.find((c) => c instanceof Type) || null;
    }
    destroy() {
      this.destroyed = true;
    }
    worldMatrix() {
      return Mat4.fromTRS(this.position, this.rotation, this.scale);
    }
    halfExtents() {
      return this.collider ? this.collider.half : [this.scale[0] / 2, this.scale[1] / 2, this.scale[2] / 2];
    }
    bounds() {
      const h = this.halfExtents(), p = this.position;
      return { min: [p[0] - h[0], p[1] - h[1], p[2] - h[2]], max: [p[0] + h[0], p[1] + h[1], p[2] + h[2]] };
    }
  }

  class Camera {
    constructor() {
      this.position = [0, 2, 5];
      this.yaw = 0;   // radians, 0 looks toward -Z
      this.pitch = 0; // radians, positive looks up
      this.fov = (70 * Math.PI) / 180;
      this.near = 0.05;
      this.far = 500;
      this.ortho = 0;       // > 0 switches to a flat 2D view: how many world units fit from the centre to the top edge
      this.up = [0, 1, 0];  // which way is "up" on screen; for a camera looking straight down use [0, 0, -1]
    }
    forward() {
      const cp = Math.cos(this.pitch);
      return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    }
    viewMatrix() {
      return Mat4.lookAt(this.position, Vec3.add(this.position, this.forward()), this.up);
    }
  }

  class Scene {
    constructor() {
      this.entities = [];
      this.camera = new Camera();
      this.light = { direction: [-0.4, -1, -0.3], color: [1, 0.96, 0.88] };
      this.ambient = [0.35, 0.4, 0.5];
      this.fogColor = [0.55, 0.7, 0.9];
      this.fogDensity = 0.012;
      this.time = 0;
      this._pending = [];
    }
    add(entity) {
      entity.scene = this;
      this._pending.push(entity);
      return entity;
    }
    spawn(opts) {
      return this.add(new Entity(opts));
    }
    _flush() {
      while (this._pending.length) {
        const e = this._pending.shift();
        this.entities.push(e);
        for (const c of e.components) c.start && c.start();
      }
    }
    findByTag(tag) {
      return this.entities.filter((e) => e.tags.has(tag) && !e.destroyed);
    }
    find(name) {
      return this.entities.find((e) => e.name === name && !e.destroyed) || null;
    }
    update(dt) {
      this._flush();
      this.time += dt;
      for (const e of this.entities) {
        if (e.destroyed) continue;
        for (const c of e.components) c.update && c.update(dt);
      }
      if (this.entities.some((e) => e.destroyed)) {
        this.entities = this.entities.filter((e) => {
          if (e.destroyed) for (const c of e.components) c.onDestroy && c.onDestroy();
          return !e.destroyed;
        });
      }
    }
  }

  // ===================================================================
  // Physics — axis-aligned boxes, resolved one axis at a time
  // ===================================================================
  const Physics = {
    overlap(a, b) {
      return (
        a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
        a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
        a.min[2] < b.max[2] && a.max[2] > b.min[2]
      );
    },
    // Moves `entity` by `delta`, sliding along solids. Returns contact info.
    moveAndSlide(entity, delta, scene) {
      const result = { ground: null, hitX: false, hitY: false, hitZ: false, ceiling: false };
      const solids = scene.entities.filter((e) => e.solid && e !== entity && !e.destroyed);
      const half = entity.halfExtents();
      for (let axis = 0; axis < 3; axis++) {
        if (delta[axis] === 0) continue;
        entity.position[axis] += delta[axis];
        const box = entity.bounds();
        for (const s of solids) {
          const sb = s.bounds();
          if (!this.overlap(box, sb)) continue;
          if (delta[axis] > 0) entity.position[axis] = sb.min[axis] - half[axis] - 1e-4;
          else entity.position[axis] = sb.max[axis] + half[axis] + 1e-4;
          if (axis === 0) result.hitX = true;
          if (axis === 2) result.hitZ = true;
          if (axis === 1) {
            result.hitY = true;
            if (delta[1] < 0) result.ground = s;
            else result.ceiling = true;
          }
          box.min[axis] = entity.position[axis] - half[axis];
          box.max[axis] = entity.position[axis] + half[axis];
        }
      }
      return result;
    },
    // Entities with `tag` whose bounds overlap `entity`.
    overlapping(entity, scene, tag) {
      const b = entity.bounds();
      return scene.entities.filter(
        (e) => e !== entity && !e.destroyed && (!tag || e.tags.has(tag)) && this.overlap(b, e.bounds())
      );
    },
    // Ray vs solids; returns { entity, distance, point } or null.
    raycast(origin, dir, maxDist, scene, filter) {
      let best = null;
      for (const e of scene.entities) {
        if (e.destroyed || !(filter ? filter(e) : e.solid)) continue;
        const { min, max } = e.bounds();
        let tmin = 0, tmax = maxDist;
        let hit = true;
        for (let a = 0; a < 3; a++) {
          if (Math.abs(dir[a]) < 1e-9) {
            if (origin[a] < min[a] || origin[a] > max[a]) { hit = false; break; }
          } else {
            let t1 = (min[a] - origin[a]) / dir[a], t2 = (max[a] - origin[a]) / dir[a];
            if (t1 > t2) [t1, t2] = [t2, t1];
            tmin = Math.max(tmin, t1);
            tmax = Math.min(tmax, t2);
            if (tmin > tmax) { hit = false; break; }
          }
        }
        if (hit && (!best || tmin < best.distance)) {
          best = { entity: e, distance: tmin, point: Vec3.add(origin, Vec3.scale(dir, tmin)) };
        }
      }
      return best;
    },
  };

  // ===================================================================
  // Input
  // ===================================================================
  // Keyboard + mouse, game controllers, and on-screen touch controls all feed the same
  // key codes, so a game written for the keyboard works everywhere.
  const PAD_BUTTONS = {
    0: ['Space'],                    // A / Cross: jump, confirm
    1: ['KeyE'],                     // B / Circle
    2: ['ShiftLeft'],                // X / Square: sprint
    3: ['KeyM'],                     // Y / Triangle: map
    4: ['KeyQ'], 5: ['KeyE'],        // shoulder buttons
    6: ['KeyS', 'ArrowDown'],        // left trigger: brake / back
    7: ['KeyW', 'ArrowUp'],          // right trigger: gas / forward
    9: ['Escape'],                   // Start / Options: pause
    12: ['ArrowUp'], 13: ['ArrowDown'], 14: ['ArrowLeft'], 15: ['ArrowRight'],   // D-pad
  };
  const STICK_DEAD = 0.25;

  class Input {
    constructor(canvas) {
      this.canvas = canvas;
      this.down = new Set();         // keyboard keys held
      this.pressed = new Set();      // keys that went down this tick (any device)
      this.padKeys = new Set();      // keys held on a game controller
      this.touchKeys = new Set();    // keys held with on-screen touch controls
      this.mouseDX = 0;
      this.mouseDY = 0;
      this.mouseButtons = new Set();
      this.mousePressed = new Set();
      this.locked = false;
      this.gamepad = null;           // the connected controller, if any
      this.touch = null;             // on-screen touch controls, if shown
      this._padPrev = new Set();
      addEventListener('keydown', (e) => {
        // "/" opens the arcade's chat in multiplayer rooms (the arcade page ignores it otherwise)
        if (e.key === '/' && global.parent !== global && global.__forgeChat) {
          e.preventDefault(); this.down.clear();
          if (document.pointerLockElement) document.exitPointerLock();
          global.parent.postMessage({ type: 'forgechat:open' }, '*');
          return;
        }
        if (!this.down.has(e.code)) this.pressed.add(e.code);
        this.down.add(e.code);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      });
      addEventListener('keyup', (e) => this.down.delete(e.code));
      addEventListener('blur', () => this.down.clear());
      canvas.addEventListener('mousedown', (e) => {
        this.mouseButtons.add(e.button);
        this.mousePressed.add(e.button);
      });
      addEventListener('mouseup', (e) => this.mouseButtons.delete(e.button));
      addEventListener('mousemove', (e) => {
        // Captured mouse, or click-and-drag look when capture isn't allowed.
        if (!this.locked && !this.mouseButtons.has(0)) return;
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      });
      document.addEventListener('pointerlockchange', () => {
        this.locked = document.pointerLockElement === canvas;
      });
      // Show touch controls automatically on touch screens (or add ?touch to the address to test)
      const touchScreen = (global.matchMedia && global.matchMedia('(pointer: coarse)').matches) || /[?&]touch\b/.test(global.location ? global.location.search : '');
      if (touchScreen) this.setTouchControls({ stick: 'move', look: true, buttons: [{ label: 'Jump', key: 'Space' }, { label: 'Sprint', key: 'ShiftLeft' }] });
    }
    isDown(code) { return this.down.has(code) || this.padKeys.has(code) || this.touchKeys.has(code); }
    wasPressed(code) { return this.pressed.has(code); }
    wasClicked(button = 0) { return this.mousePressed.has(button); }
    // -1..1 along an axis from two keys sets, e.g. axis(['KeyA'], ['KeyD'])
    axis(neg, pos) {
      return (pos.some((k) => this.isDown(k)) ? 1 : 0) - (neg.some((k) => this.isDown(k)) ? 1 : 0);
    }
    consumeMouse() {
      const d = [this.mouseDX, this.mouseDY];
      this.mouseDX = this.mouseDY = 0;
      return d;
    }
    lockPointer() {
      if (this.locked || this.touch || !this.canvas.requestPointerLock) return;
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {}); // refused (e.g. sandboxed page): drag-to-look still works
      } catch (e) { /* ignore */ }
    }
    endFrame() {
      this.pressed.clear();
      this.mousePressed.clear();
    }

    // ---- Game controllers (called by the engine every frame) ----
    pollGamepad(dt) {
      const pads = global.navigator && global.navigator.getGamepads ? Array.from(global.navigator.getGamepads()).filter(Boolean) : [];
      const gp = pads[0] || null;
      this.gamepad = gp;
      const now = new Set();
      if (gp) {
        const ax = (i) => (gp.axes && Math.abs(gp.axes[i]) > STICK_DEAD ? gp.axes[i] : 0);
        const lx = ax(0), ly = ax(1), rx = ax(2), ry = ax(3);
        if (ly < 0) now.add('KeyW').add('ArrowUp');
        if (ly > 0) now.add('KeyS').add('ArrowDown');
        if (lx < 0) now.add('KeyA').add('ArrowLeft');
        if (lx > 0) now.add('KeyD').add('ArrowRight');
        this.mouseDX += rx * 900 * dt;   // right stick looks around
        this.mouseDY += ry * 700 * dt;
        (gp.buttons || []).forEach((b, i) => { if (b && (b.pressed || b.value > 0.5) && PAD_BUTTONS[i]) PAD_BUTTONS[i].forEach((k) => now.add(k)); });
      }
      for (const k of now) if (!this.padKeys.has(k) && !this.down.has(k)) this.pressed.add(k);
      // Menus: D-pad moves between buttons on the start screen, A presses them, Start resumes
      const edge = (k) => now.has(k) && !this._padPrev.has(k);
      const menu = this._menu();
      if (menu) {
        if (edge('ArrowLeft') || edge('ArrowUp')) this._moveFocus(menu, -1);
        if (edge('ArrowRight') || edge('ArrowDown')) this._moveFocus(menu, 1);
        if (edge('Space') || edge('Escape')) {
          const active = global.document.activeElement;
          if (active && menu.contains(active) && active.tagName === 'BUTTON') active.click();
          else if (this._menuButtons(menu).length) this._moveFocus(menu, 0);
          else menu.click();
        }
      } else if (edge('Escape')) this._tapKey('Escape');   // Start pauses the game like the Esc key
      
      this._padPrev = now;
      this.padKeys = now;
    }
    // Send a real key press, for games that listen for keys themselves (like Esc to pause)
    _tapKey(code) {
      const opts = { code, key: code, bubbles: true };
      global.dispatchEvent(new global.KeyboardEvent('keydown', opts));
      global.dispatchEvent(new global.KeyboardEvent('keyup', opts));
    }
    _menu() {
      const o = global.document && global.document.getElementById('overlay');
      if (!o || o.hidden) return null;
      const st = global.getComputedStyle ? global.getComputedStyle(o) : null;
      return st && st.display === 'none' ? null : o;
    }
    _menuButtons(menu) {
      return Array.from(menu.querySelectorAll('button')).filter((b) => b.offsetParent !== null && !b.disabled);
    }
    _moveFocus(menu, step) {
      const list = this._menuButtons(menu);
      if (!list.length) return;
      const i = list.indexOf(global.document.activeElement);
      const next = list[i < 0 ? 0 : (i + step + list.length) % list.length];
      next.focus();
    }

    // ---- On-screen touch controls ----
    // layout: { stick: 'move' | 'horizontal' | false, look: true/false,
    //           left: [{ label, key }], buttons: [{ label, key }] }
    // Buttons hold their key down while touched. Use key 'Click' for a tap that counts as a mouse click.
    setTouchControls(layout) {
      if (this.touch) { this.touch.root.remove(); this.touch = null; }
      if (global.document && global.document.body) global.document.body.classList.remove('forge-touch-on');
      this.touchKeys.clear();
      if (!layout || !global.document) return;
      const doc = global.document;
      if (!doc.getElementById('forge-touch-style')) {
        const css = doc.createElement('style');
        css.id = 'forge-touch-style';
        css.textContent = `
          .forge-touch { position: fixed; inset: 0; z-index: 5; pointer-events: none; user-select: none; -webkit-user-select: none; touch-action: none; }
          .forge-touch > * { pointer-events: auto; touch-action: none; }
          .forge-touch .look { position: absolute; top: 0; bottom: 0; right: 0; width: 55%; }
          .forge-touch .stick { position: absolute; left: 28px; bottom: 28px; width: 132px; height: 132px; border-radius: 50%; background: #ffffff1f; border: 2px solid #ffffff55; }
          .forge-touch .stick.h { height: 84px; border-radius: 42px; width: 170px; }
          .forge-touch .knob { position: absolute; left: 50%; top: 50%; width: 60px; height: 60px; margin: -30px; border-radius: 50%; background: #ffffffcc; box-shadow: 0 2px 8px #0006; }
          .forge-touch .pad { position: absolute; bottom: 24px; display: flex; gap: 14px; align-items: flex-end; }
          .forge-touch .pad.r { right: 24px; flex-direction: row-reverse; }
          .forge-touch .pad.l { left: 24px; }
          .forge-touch .tb { min-width: 76px; height: 76px; padding: 0 14px; border-radius: 38px; border: 2px solid #ffffff88; background: #00000055; color: #fff;
                             font: 800 17px system-ui, sans-serif; text-shadow: 0 1px 2px #000; }
          .forge-touch .tb.on { background: #ffffff55; transform: scale(.94); }
          .forge-touch .pause { position: absolute; top: 12px; right: 50%; transform: translateX(50%); width: 52px; height: 52px; border-radius: 50%;
                                border: 2px solid #ffffff88; background: #00000055; color: #fff; font: 800 18px system-ui, sans-serif; }
          @media (orientation: portrait) and (max-width: 600px) {
            .forge-touch .pause { top: auto; right: auto; transform: none; left: 28px; bottom: 182px; }
            .forge-touch .stick { left: 20px; bottom: 22px; }
          }`;
        doc.head.appendChild(css);
      }
      const root = doc.createElement('div');
      root.className = 'forge-touch';
      const hold = (el, key) => {
        const on = (e) => {
          e.preventDefault();
          el.classList.add('on');
          if (key === 'Click') { this.mousePressed.add(0); return; }
          if (!this.touchKeys.has(key)) this.pressed.add(key);
          this.touchKeys.add(key);
        };
        const off = () => { el.classList.remove('on'); this.touchKeys.delete(key); };
        el.addEventListener('pointerdown', on);
        el.addEventListener('pointerup', off);
        el.addEventListener('pointercancel', off);
        el.addEventListener('pointerleave', off);
      };
      if (layout.look) {
        const look = doc.createElement('div');
        look.className = 'look';
        let last = null;
        look.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; look.setPointerCapture && look.setPointerCapture(e.pointerId); });
        look.addEventListener('pointermove', (e) => {
          if (!last) return;
          this.mouseDX += (e.clientX - last[0]) * 1.6;
          this.mouseDY += (e.clientY - last[1]) * 1.6;
          last = [e.clientX, e.clientY];
        });
        const end = () => { last = null; };
        look.addEventListener('pointerup', end);
        look.addEventListener('pointercancel', end);
        root.appendChild(look);
      }
      if (layout.stick) {
        const horizontal = layout.stick === 'horizontal';
        const base = doc.createElement('div');
        base.className = 'stick' + (horizontal ? ' h' : '');
        const knob = doc.createElement('div');
        knob.className = 'knob';
        base.appendChild(knob);
        const R = horizontal ? 55 : 46;
        const keysFor = (x, y) => {
          const k = [];
          if (x < -0.35) k.push('KeyA', 'ArrowLeft');
          if (x > 0.35) k.push('KeyD', 'ArrowRight');
          if (!horizontal && y < -0.35) k.push('KeyW', 'ArrowUp');
          if (!horizontal && y > 0.35) k.push('KeyS', 'ArrowDown');
          return k;
        };
        let held = [];
        const move = (e) => {
          const r = base.getBoundingClientRect();
          let x = (e.clientX - (r.left + r.width / 2)) / R, y = horizontal ? 0 : (e.clientY - (r.top + r.height / 2)) / R;
          const len = Math.hypot(x, y);
          if (len > 1) { x /= len; y /= len; }
          knob.style.transform = `translate(${x * R}px, ${y * R}px)`;
          const want = keysFor(x, y);
          held.filter((k) => !want.includes(k)).forEach((k) => this.touchKeys.delete(k));
          want.filter((k) => !held.includes(k)).forEach((k) => { if (!this.touchKeys.has(k)) this.pressed.add(k); this.touchKeys.add(k); });
          held = want;
        };
        const release = () => { held.forEach((k) => this.touchKeys.delete(k)); held = []; knob.style.transform = ''; };
        base.addEventListener('pointerdown', (e) => { e.preventDefault(); base.setPointerCapture && base.setPointerCapture(e.pointerId); move(e); });
        base.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') move(e); });
        base.addEventListener('pointerup', release);
        base.addEventListener('pointercancel', release);
        root.appendChild(base);
      }
      for (const [side, list] of [['l', layout.left], ['r', layout.buttons]]) {
        if (!list || !list.length) continue;
        const pad = doc.createElement('div');
        pad.className = 'pad ' + side;
        for (const b of list) {
          const el = doc.createElement('button');
          el.type = 'button';
          el.className = 'tb';
          el.textContent = b.label;
          hold(el, b.key);
          pad.appendChild(el);
        }
        root.appendChild(pad);
      }
      if (layout.pause !== false) {
        const pause = doc.createElement('button');
        pause.type = 'button';
        pause.className = 'pause';
        pause.setAttribute('aria-label', 'Pause');
        pause.textContent = 'II';
        pause.addEventListener('pointerdown', (e) => { e.preventDefault(); this._tapKey('Escape'); });
        root.appendChild(pause);
      }
      (doc.body || doc.documentElement).appendChild(root);
      if (doc.body) doc.body.classList.add('forge-touch-on');   // lets games move their HUD out of the way
      this.touch = { root, layout };
    }
    // Hide touch controls while the start/pause screen (#overlay) is showing
    updateTouch() {
      if (this.touch) this.touch.root.style.display = this._menu() ? 'none' : '';
    }
  }

  // ===================================================================
  // Audio — synthesized blips, no sound files needed
  // ===================================================================
  const Audio = {
    ctx: null,
    volume: 0.3,
    unlock() {
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone({ freq = 440, to = null, duration = 0.15, type = 'square', volume = 1 } = {}) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + duration);
      gain.gain.setValueAtTime(this.volume * volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    },
  };

  // ===================================================================
  // Engine — fixed-timestep simulation, variable-rate rendering
  // ===================================================================
  class Engine {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.renderer = new Renderer(canvas, opts);
      this.input = new Input(canvas);
      this.scene = new Scene();
      this.step = 1 / (opts.tickRate || 60);
      this.timeScale = 1;
      this.paused = false;
      this.fps = 0;
      this.onUpdate = null; // optional global hook (dt)
      this._acc = 0;
      this._last = 0;
      this._frames = 0;
      this._fpsTimer = 0;
      this._running = false;
      const unlock = () => Audio.unlock();
      addEventListener('mousedown', unlock);
      addEventListener('keydown', unlock);
    }
    setScene(scene) {
      this.scene = scene;
      return scene;
    }
    start() {
      if (this._running) return;
      this._running = true;
      this._last = performance.now();
      const frame = (now) => {
        if (!this._running) return;
        const elapsed = Math.min((now - this._last) / 1000, 0.25);
        this._last = now;
        this._frames++;
        this._fpsTimer += elapsed;
        if (this._fpsTimer >= 0.5) {
          this.fps = Math.round(this._frames / this._fpsTimer);
          this._frames = 0;
          this._fpsTimer = 0;
        }
        this.input.pollGamepad(elapsed);
        this.input.updateTouch();
        if (!this.paused) {
          this._acc += elapsed * this.timeScale;
          let steps = 0;
          while (this._acc >= this.step && steps < 5) {
            this.scene.update(this.step);
            if (this.onUpdate) this.onUpdate(this.step);
            this.input.endFrame();
            this._acc -= this.step;
            steps++;
          }
          if (steps === 5) this._acc = 0;
        } else {
          this.input.endFrame();
        }
        this.scene._flush(); // newly spawned entities are visible even while paused
        this.renderer.render(this.scene);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    stop() {
      this._running = false;
    }
  }

  // ===================================================================
  // Ready-made components — drop these on entities to save time
  // ===================================================================

  // Spins an entity and bobs it up and down. Great for pickups.
  class Spinner extends Component {
    constructor(speed = 1.5, bob = 0.25) {
      super();
      this.speed = speed;
      this.bob = bob;
      this.phase = Math.random() * Math.PI * 2;
    }
    start() { this.baseY = this.entity.position[1]; }
    update(dt) {
      const e = this.entity;
      e.rotation[1] += this.speed * dt;
      e.rotation[0] += this.speed * 0.6 * dt;
      e.position[1] = this.baseY + Math.sin(e.scene.time * 2 + this.phase) * this.bob;
    }
  }

  // Slides an entity back and forth between two points. Players standing on it ride along.
  class Mover extends Component {
    constructor(from, to, period = 4) {
      super();
      this.from = from;
      this.to = to;
      this.period = period;
      this.delta = [0, 0, 0];
    }
    update() {
      const e = this.entity;
      const t = 0.5 - 0.5 * Math.cos((e.scene.time / this.period) * Math.PI * 2);
      const next = Vec3.lerp(this.from, this.to, t);
      this.delta = Vec3.sub(next, e.position);
      e.position = next;
    }
  }

  // A complete first-person player: mouse/arrow look, WASD, sprint, jump with
  // coyote time, gravity, riding Movers, and respawning after a fall.
  //   player.add(new Forge.FirstPersonController(engine.input, { onLand: (ground) => {} }))
  class FirstPersonController extends Component {
    constructor(input, opts = {}) {
      super();
      this.input = input;
      this.speed = opts.speed ?? 6.5;
      this.sprintSpeed = opts.sprintSpeed ?? 10;
      this.jumpSpeed = opts.jumpSpeed ?? 9;
      this.gravity = opts.gravity ?? 25;
      this.eyeHeight = opts.eyeHeight ?? 0.65;
      this.sensitivity = opts.sensitivity ?? 0.0025;
      this.fallLimit = opts.fallLimit ?? -25;
      this.onLand = opts.onLand || null;   // (groundEntity) => {}
      this.onJump = opts.onJump || null;   // () => {}
      this.onFall = opts.onFall || null;   // () => {}  called just before respawning
      this.velocity = [0, 0, 0];
      this.grounded = false;
      this.ground = null;
      this.coyote = 0;
      this.jumpBuffer = 0;
    }
    start() {
      const e = this.entity;
      if (!e.collider) e.collider = { half: [0.35, 0.9, 0.35] };
      this.respawnPoint = this.respawnPoint || [...e.position];
    }
    respawn() {
      this.entity.position = [...this.respawnPoint];
      this.velocity = [0, 0, 0];
    }
    update(dt) {
      const e = this.entity, input = this.input, cam = e.scene.camera;

      const [mx, my] = input.consumeMouse();
      cam.yaw += mx * this.sensitivity + input.axis(['ArrowLeft'], ['ArrowRight']) * 2.4 * dt;
      cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - my * this.sensitivity));

      const fwd = [Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)];
      const right = [Math.cos(cam.yaw), 0, Math.sin(cam.yaw)];
      let wish = Vec3.add(
        Vec3.scale(fwd, input.axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp'])),
        Vec3.scale(right, input.axis(['KeyA'], ['KeyD']))
      );
      const len = Vec3.length(wish);
      if (len > 0) wish = Vec3.scale(wish, 1 / len);
      const speed = input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? this.sprintSpeed : this.speed;
      const k = Math.min(1, (this.grounded ? 14 : 5) * dt);
      this.velocity[0] += (wish[0] * speed - this.velocity[0]) * k;
      this.velocity[2] += (wish[2] * speed - this.velocity[2]) * k;

      this.coyote = this.grounded ? 0.1 : this.coyote - dt;
      this.jumpBuffer = input.wasPressed('Space') ? 0.12 : this.jumpBuffer - dt;
      if (this.jumpBuffer > 0 && this.coyote > 0) {
        this.velocity[1] = this.jumpSpeed;
        this.jumpBuffer = this.coyote = 0;
        if (this.onJump) this.onJump();
      }
      this.velocity[1] = Math.max(this.velocity[1] - this.gravity * dt, -40);

      const mover = this.grounded && this.ground && this.ground.get(Mover);
      if (mover) Physics.moveAndSlide(e, mover.delta, e.scene);

      const wasGrounded = this.grounded;
      const hit = Physics.moveAndSlide(e, Vec3.scale(this.velocity, dt), e.scene);
      this.grounded = !!hit.ground;
      this.ground = hit.ground;
      if (hit.hitY) this.velocity[1] = hit.ceiling ? Math.min(0, this.velocity[1]) : 0;
      if (this.grounded && !wasGrounded && this.onLand) this.onLand(this.ground);

      if (e.position[1] < this.fallLimit) {
        if (this.onFall) this.onFall();
        this.respawn();
      }
      cam.position = [e.position[0], e.position[1] + this.eyeHeight, e.position[2]];
    }
  }

  // ===================================================================
  // Forge Arcade connection: ForgeBucks and shop items
  // ===================================================================
  // Games on Forge Arcade run in a safe sandbox. These send messages to the arcade page around them.
  // Outside the arcade (e.g. testing on your own computer) they quietly do nothing.
  const Arcade = {
    items: {},        // things the player owns and has equipped in the ForgeBucks Shop, e.g. { 'pixel-highway-paint': 'gold' }
    _listeners: [],
    // Reward the player with ForgeBucks. Up to 50 per call; the arcade also limits how many one game can give per day.
    earn(amount, reason = '') {
      const n = Math.max(0, Math.min(50, Math.floor(amount) || 0));
      if (!n || !global.parent || global.parent === global) return;
      global.parent.postMessage({ type: 'forgebucks:earn', amount: n, reason: String(reason).slice(0, 40) }, '*');
    },
    // Run fn now and whenever the player's equipped shop items arrive or change.
    onItems(fn) {
      this._listeners.push(fn);
      fn(this.items);
    },
  };
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('message', (e) => {
      if (e.source !== global.parent || !e.data || e.data.type !== 'forgebucks:items') return;
      Arcade.items = Object.assign({}, e.data.items);
      Arcade._listeners.forEach((fn) => fn(Arcade.items));
    });
  }

  // ===================================================================
  // Multiplayer (on Forge Arcade): rooms, other players, shared random seed, results
  // ===================================================================
  // The arcade page runs the room (lobby, connection). The game gets messages through it, so games
  // never talk to the internet directly. Outside the arcade, Multiplayer.active stays false.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const Multiplayer = {
    active: false,      // true when this game was started from a multiplayer room
    seed: 0,            // same number for everyone in the room: use random() to build identical levels
    mode: null,         // difficulty the host picked, e.g. 'hard'
    startAt: 0,         // when everyone starts (milliseconds, Date.now() clock)
    me: null,           // { id, name, color }
    players: new Map(), // id -> { id, name, color, state, results }
    random: Math.random,
    _handlers: {},
    _lastSend: 0,
    on(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); },
    _emit(type, ...args) { (this._handlers[type] || []).forEach((fn) => fn(...args)); },
    _post(msg) { if (global.parent && global.parent !== global) global.parent.postMessage(msg, '*'); },
    // Share where you are and how you're doing (sent at most 10 times a second)
    send(state, force) {
      if (!this.active) return;
      const now = Date.now();
      if (!force && now - this._lastSend < 100) return;
      this._lastSend = now;
      this.me.state = state;
      this._post({ type: 'forgenet:state', state });
    },
    // Tell everyone you've finished. better: 'higher' or 'lower' (lower is better, e.g. a time)
    finish(score, label = '', better = 'higher') {
      if (!this.active) return;
      this.me.result = { score, label, better };
      this._post({ type: 'forgenet:finish', result: this.me.result });
      showResults();
    },
    backToLobby() { this._post({ type: 'forgenet:lobby' }); },
    // Shows a big 3, 2, 1, GO! counting down to the shared start time, then runs onGo
    waitForStart(onGo) {
      const doc = global.document;
      const el = doc.createElement('div');
      el.id = 'forge-countdown';
      el.style.cssText = 'position:fixed;inset:0;z-index:40;display:grid;place-items:center;pointer-events:none;font:900 120px system-ui,sans-serif;color:#fff;text-shadow:0 6px 0 #000,0 0 30px #000';
      doc.body.appendChild(el);
      const tick = () => {
        const left = Math.ceil(this.secondsToStart());
        el.textContent = left > 0 ? String(left) : 'GO!';
        if (left > 0) { setTimeout(tick, 100); return; }
        onGo();
        setTimeout(() => el.remove(), 700);
      };
      tick();
    },
    secondsToStart() { return Math.max(0, (this.startAt - Date.now()) / 1000); },

    // Draw the other players in a 3D scene as coloured figures with name tags.
    // Call once after making the scene; positions come from each player's state.pos.
    ghosts(scene, opts = {}) {
      const height = opts.height || 1.8;
      const k = height / 1.8;   // everything below is for a 1.8-tall person
      const figures = new Map();
      const tags = global.document ? global.document.createElement('div') : null;
      if (tags) { tags.className = 'forge-tags'; global.document.body.appendChild(tags); }
      const mp = this;
      const HEX = /^#[0-9a-f]{6}$/i;
      const pick = (v, fallback) => hexToLinear(HEX.test(v) ? v : fallback);
      // Parts of a blocky person. Sizes are [width, height, depth]; positions are
      // [right, up, forward] from the feet. Arms and legs hang from a pivot and swing.
      function build(p) {
        const look = p.look || {};
        const c = {
          skin: pick(look.skin, '#f1c27d'), shirt: pick(look.shirt, HEX.test(p.color) ? p.color : '#0099db'),
          pants: pick(look.pants, '#3a5ea8'), hair: pick(look.hair, '#6b4226'), shoes: pick(look.shoes, '#262b44'), dark: hexToLinear('#1a1a24'),
        };
        const part = (size, color, at, limb) => ({ e: scene.spawn({ mesh: Mesh.shared.box, scale: size.map((v) => v * k), color }), at, limb });
        const parts = [
          part([0.62, 0.62, 0.34], c.shirt, [0, 1.03, 0]),                                   // body
          part([0.44, 0.44, 0.44], c.skin, [0, 1.56, 0]),                                    // head
          part([0.48, 0.12, 0.48], c.hair, [0, 1.8, 0]),                                     // hair on top
          part([0.48, 0.3, 0.1], c.hair, [0, 1.66, -0.2]),                                   // hair at the back
          part([0.08, 0.1, 0.03], c.dark, [-0.1, 1.6, 0.225]),                               // eyes
          part([0.08, 0.1, 0.03], c.dark, [0.1, 1.6, 0.225]),
          part([0.16, 0.04, 0.03], c.dark, [0, 1.47, 0.225]),                                // smile
          part([0.2, 0.44, 0.24], c.shirt, [-0.42, 1.32, 0], { side: -1, arm: true, from: 0, to: 0.44 }),   // arms (sleeve + hand)
          part([0.18, 0.16, 0.2], c.skin, [-0.42, 1.32, 0], { side: -1, arm: true, from: 0.44, to: 0.6 }),
          part([0.2, 0.44, 0.24], c.shirt, [0.42, 1.32, 0], { side: 1, arm: true, from: 0, to: 0.44 }),
          part([0.18, 0.16, 0.2], c.skin, [0.42, 1.32, 0], { side: 1, arm: true, from: 0.44, to: 0.6 }),
          part([0.27, 0.62, 0.3], c.pants, [-0.16, 0.72, 0], { side: -1, from: 0, to: 0.62 }),         // legs (leg + shoe)
          part([0.29, 0.1, 0.38], c.shoes, [-0.16, 0.72, 0], { side: -1, from: 0.62, to: 0.72, toe: 0.04 }),
          part([0.27, 0.62, 0.3], c.pants, [0.16, 0.72, 0], { side: 1, from: 0, to: 0.62 }),
          part([0.29, 0.1, 0.38], c.shoes, [0.16, 0.72, 0], { side: 1, from: 0.62, to: 0.72, toe: 0.04 }),
        ];
        // Things bought in the ForgeBucks shop: hair style, hat, face item, back item and a floating buddy
        const col = (v, fb) => pick(v, fb);
        const GOLD = hexToLinear('#ffd23a'), WHITE = hexToLinear('#f2f2f7'), GREY = hexToLinear('#8b9bb4'), BLACK = hexToLinear('#141418'), RED = hexToLinear('#e43b44');
        const add = (size, color, at, extra) => parts.push(part(size, color, at, extra));
        const style = look.hairStyle || 'short';
        if (style === 'bald') { parts[2].e.destroy(); parts[3].e.destroy(); parts.splice(2, 2); }
        else if (style === 'mohawk') { parts[2].e.scale = [0.14 * k, 0.22 * k, 0.5 * k]; parts[2].at = [0, 1.88, 0]; }
        else if (style === 'long') { parts[3].e.scale = [0.48 * k, 0.6 * k, 0.1 * k]; parts[3].at = [0, 1.52, -0.2]; }
        else if (style === 'spiky') for (const x of [-0.14, 0, 0.14]) add([0.1, 0.16, 0.1], c.hair, [x, 1.92, 0]);
        else if (style === 'bun') add([0.2, 0.2, 0.2], c.hair, [0, 1.92, -0.14]);
        const hat = look.hat;
        if (hat === 'cap') { add([0.5, 0.14, 0.5], col(look.hatColor, '#e43b44'), [0, 1.85, 0]); add([0.44, 0.04, 0.24], col(look.hatColor, '#e43b44'), [0, 1.79, 0.32]); }
        else if (hat === 'beanie') { add([0.5, 0.22, 0.5], col(look.hatColor, '#3e8948'), [0, 1.86, 0]); add([0.12, 0.12, 0.12], WHITE, [0, 2.02, 0]); }
        else if (hat === 'headphones') { add([0.52, 0.06, 0.1], BLACK, [0, 1.85, 0]); for (const x of [-0.25, 0.25]) add([0.08, 0.18, 0.18], RED, [x, 1.6, 0]); }
        else if (hat === 'halo') { add([0.42, 0.04, 0.06], GOLD, [0, 2.06, 0.18]); add([0.42, 0.04, 0.06], GOLD, [0, 2.06, -0.18]); add([0.06, 0.04, 0.42], GOLD, [0.18, 2.06, 0]); add([0.06, 0.04, 0.42], GOLD, [-0.18, 2.06, 0]); }
        else if (hat === 'tophat') { add([0.62, 0.04, 0.62], BLACK, [0, 1.84, 0]); add([0.38, 0.42, 0.38], BLACK, [0, 2.06, 0]); add([0.39, 0.06, 0.39], RED, [0, 1.9, 0]); }
        else if (hat === 'wizard') { const pur = hexToLinear('#6a3fb5'); add([0.54, 0.08, 0.54], pur, [0, 1.84, 0]); add([0.38, 0.2, 0.38], pur, [0, 1.98, 0]); add([0.24, 0.2, 0.24], pur, [0, 2.16, 0]); add([0.12, 0.18, 0.12], pur, [0, 2.32, 0]); add([0.08, 0.08, 0.03], GOLD, [0, 2.0, 0.2]); }
        else if (hat === 'crown') { add([0.5, 0.12, 0.5], GOLD, [0, 1.86, 0]); for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0.2]]) add([0.08, 0.12, 0.08], GOLD, [x, 1.98, z]); add([0.08, 0.08, 0.03], RED, [0, 1.86, 0.255]); }
        const face = look.face;
        if (face === 'glasses') { for (const x of [-0.1, 0.1]) add([0.14, 0.14, 0.02], GREY, [x, 1.6, 0.235]); for (const x of [-0.1, 0.1]) add([0.09, 0.09, 0.03], hexToLinear('#cfe8ff'), [x, 1.6, 0.24]); }
        else if (face === 'sunglasses') add([0.38, 0.1, 0.03], BLACK, [0, 1.61, 0.24]);
        else if (face === 'mask') add([0.4, 0.17, 0.03], WHITE, [0, 1.47, 0.24]);
        else if (face === 'eyepatch') { add([0.13, 0.13, 0.03], BLACK, [-0.1, 1.6, 0.24]); add([0.46, 0.03, 0.03], BLACK, [0, 1.68, 0.235]); }
        else if (face === 'blush') for (const x of [-0.16, 0.16]) add([0.08, 0.05, 0.02], hexToLinear('#ff8fa8'), [x, 1.52, 0.23]);
        const back = look.back;
        if (back === 'backpack') { add([0.44, 0.5, 0.18], col(look.backColor, '#c8452c'), [0, 1.04, -0.26]); add([0.3, 0.16, 0.06], BLACK, [0, 0.92, -0.37]); }
        else if (back === 'cape') add([0.6, 0.95, 0.04], col(look.backColor, '#c8452c'), [0, 0.9, -0.2]);
        else if (back === 'jetpack') { for (const x of [-0.13, 0.13]) { add([0.16, 0.44, 0.16], GREY, [x, 1.08, -0.28]); add([0.1, 0.12, 0.1], hexToLinear('#ff8a2a'), [x, 0.8, -0.28]); } }
        else if (back === 'wings') for (const x of [-0.38, 0.38]) add([0.5, 0.62, 0.04], WHITE, [x, 1.28, -0.22]);
        const BUDDY = { flame: '#ff7a2f', rocket: '#e43b44', cat: '#f0a040', robot: '#8b9bb4', ghost: '#f2f2f7', crown: '#ffd23a' };
        if (BUDDY[look.buddy]) {
          add([0.26, 0.26, 0.26], hexToLinear(BUDDY[look.buddy]), [0.62, 1.95, 0], { bob: true });
          for (const x of [0.56, 0.68]) add([0.05, 0.06, 0.02], BLACK, [x, 1.98, 0.135], { bob: true });
        }
        return { parts, pos: [...p.state.pos], last: [...p.state.pos], speed: 0, phase: 0, tag: null };
      }
      class Ghosts extends Component {
        update(dt) {
          for (const [id, p] of mp.players) {
            if (id === mp.me.id || !p.state || !p.state.pos) continue;
            let f = figures.get(id);
            if (!f) {
              f = build(p);
              if (tags) { f.tag = global.document.createElement('span'); f.tag.textContent = p.name; tags.appendChild(f.tag); }
              figures.set(id, f);
            }
            // glide towards the latest position, and work out how fast they're walking
            f.pos = Vec3.lerp(f.pos, p.state.pos, Math.min(1, dt * 12));
            const moved = Math.hypot(f.pos[0] - f.last[0], f.pos[2] - f.last[2]) / Math.max(dt, 1e-3);
            f.last = [...f.pos];
            f.speed += (moved - f.speed) * Math.min(1, dt * 8);
            f.phase += dt * (2 + f.speed * 1.6);
            const swing = Math.sin(f.phase) * Math.min(1, f.speed / 5) * 0.75;
            const feet = f.pos[1] - (opts.eyeAbove || 0.9);
            const yaw = p.state.yaw || 0;
            const fw = [Math.sin(yaw), 0, -Math.cos(yaw)], rt = [Math.cos(yaw), 0, Math.sin(yaw)];
            const place = (r, u, fwd) => [f.pos[0] + (rt[0] * r + fw[0] * fwd) * k, feet + u * k, f.pos[2] + (rt[2] * r + fw[2] * fwd) * k];
            for (const { e, at, limb } of f.parts) {
              if (!limb || limb.bob) { e.position = place(at[0], at[1] + (limb ? Math.sin(f.phase * 0.5 + 1) * 0.08 : 0), at[2]); e.rotation = [0, -yaw, 0]; continue; }
              // arms swing the opposite way to the leg on the same side
              const a = (limb.arm ? -swing : swing) * limb.side;
              const mid = (limb.from + limb.to) / 2;
              e.position = place(at[0], at[1] - Math.cos(a) * mid, at[2] + Math.sin(a) * mid + (limb.toe || 0));
              e.rotation = [a, -yaw, 0];
            }
            if (f.tag) {
              const sp = project(scene, [f.pos[0], feet + (1.85 * k) + 0.35, f.pos[2]]);
              f.tag.style.display = sp ? '' : 'none';
              if (sp) f.tag.style.transform = `translate(${sp[0]}px, ${sp[1]}px) translate(-50%, -100%)`;
            }
          }
          for (const [id, f] of figures) {
            if (mp.players.has(id)) continue;
            f.parts.forEach(({ e }) => e.destroy());
            if (f.tag) f.tag.remove();
            figures.delete(id);
          }
        }
      }
      return scene.spawn({ name: 'ghosts' }).add(new Ghosts());
    },
    // A live list of players and their scores, top right. format(state) turns a player's state into text.
    scoreboard(title, format) {
      if (!global.document) return;
      const box = global.document.createElement('div');
      box.className = 'forge-board';
      global.document.body.appendChild(box);
      const draw = () => {
        const rows = [...this.players.values()].map((p) => ({ p, text: p.result ? '✓ ' + (p.result.label || p.result.score) : (p.state ? format(p.state) : '…') }));
        box.innerHTML = `<b></b>` + rows.map(() => '<div><i></i><span></span><em></em></div>').join('');
        box.firstChild.textContent = title;
        [...box.querySelectorAll('div')].forEach((row, i) => {
          row.querySelector('i').style.background = rows[i].p.color;
          row.querySelector('span').textContent = rows[i].p.name + (rows[i].p.id === this.me.id ? ' (you)' : '');
          row.querySelector('em').textContent = rows[i].text;
          row.classList.toggle('me', rows[i].p.id === this.me.id);
        });
      };
      setInterval(draw, 250);
      draw();
    },
  };
  function hexToLinear(h) { return [1, 3, 5].map((i) => Math.pow(parseInt(String(h).slice(i, i + 2), 16) / 255, 2.2)); }
  // Where a point in the world appears on screen (CSS pixels), or null if it's behind the camera
  function project(scene, p) {
    const cv = global.document && global.document.querySelector('canvas');
    if (!cv) return null;
    const cam = scene.camera, aspect = cv.clientWidth / Math.max(1, cv.clientHeight);
    const proj = cam.ortho ? Mat4.orthographic(-cam.ortho * aspect, cam.ortho * aspect, -cam.ortho, cam.ortho, cam.near, cam.far) : Mat4.perspective(cam.fov, aspect, cam.near, cam.far);
    const m = Mat4.multiply(proj, cam.viewMatrix());
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (w <= 0.05) return null;
    return [(x / w * 0.5 + 0.5) * cv.clientWidth, (1 - (y / w * 0.5 + 0.5)) * cv.clientHeight];
  }
  // Results panel: everyone's finishing scores, best first
  function showResults() {
    if (!global.document) return;
    let box = global.document.getElementById('forge-results');
    if (!box) {
      box = global.document.createElement('div');
      box.id = 'forge-results';
      global.document.body.appendChild(box);
    }
    const list = [...Multiplayer.players.values()];
    const better = (Multiplayer.me.result && Multiplayer.me.result.better) || 'higher';
    list.sort((a, b) => {
      if (!a.result !== !b.result) return a.result ? -1 : 1;
      if (!a.result) return 0;
      return better === 'lower' ? a.result.score - b.result.score : b.result.score - a.result.score;
    });
    const medals = ['🥇', '🥈', '🥉'];
    box.innerHTML = '<h2>Results</h2><ol></ol><button type="button">Back to lobby</button>';
    box.querySelector('ol').innerHTML = list.map(() => '<li><span></span><b></b></li>').join('');
    [...box.querySelectorAll('li')].forEach((li, i) => {
      const p = list[i];
      li.querySelector('span').textContent = (p.result ? (medals[i] || `${i + 1}.`) : '⏳') + ' ' + p.name + (p.id === Multiplayer.me.id ? ' (you)' : '');
      li.querySelector('b').textContent = p.result ? (p.result.label || p.result.score) : 'still playing…';
      li.classList.toggle('me', p.id === Multiplayer.me.id);
    });
    box.querySelector('button').onclick = () => Multiplayer.backToLobby();
  }
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('message', (e) => {
      const d = e.data;
      if (e.source !== global.parent || !d || typeof d.type !== 'string' || !d.type.startsWith('forgenet:')) return;
      const mp = Multiplayer;
      if (d.type === 'forgenet:start') {
        global.__forgeChat = true;   // multiplayer: "/" opens the chat
        mp.active = true; mp.seed = d.seed >>> 0; mp.mode = d.mode || null; mp.startAt = d.startAt;
        mp.random = mulberry32(mp.seed);
        mp.players = new Map(d.players.map((p) => [p.id, { ...p }]));
        if (!mp.players.has(d.me.id)) mp.players.set(d.me.id, { ...d.me });
        mp.me = mp.players.get(d.me.id);   // the same object, so the scoreboard and results see my score too
        if (global.document && !global.document.getElementById('forge-mp-style')) {
          const css = global.document.createElement('style');
          css.id = 'forge-mp-style';
          css.textContent = `
            .forge-tags { position: fixed; inset: 0; pointer-events: none; z-index: 4; overflow: hidden; }
            .forge-tags span { position: absolute; left: 0; top: 0; background: #000a; color: #fff; font: 700 13px system-ui, sans-serif; padding: 2px 8px; border-radius: 6px; white-space: nowrap; }
            .forge-board { position: fixed; right: 12px; top: 60px; z-index: 6; background: #000a; color: #fff; font: 600 14px system-ui, sans-serif; padding: 8px 10px; border-radius: 10px; min-width: 180px; pointer-events: none; }
            .forge-board b { display: block; font-size: 12px; opacity: .8; margin-bottom: 4px; text-transform: uppercase; letter-spacing: .05em; }
            .forge-board div { display: flex; align-items: center; gap: 8px; padding: 2px 0; } .forge-board div.me span { color: #ffd23a; }
            .forge-board i { width: 10px; height: 10px; border-radius: 50%; flex: none; } .forge-board span { flex: 1; } .forge-board em { font-style: normal; opacity: .9; }
            #forge-results { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 30; background: #15122bee; color: #fff; border: 2px solid #ffd23a; border-radius: 16px; padding: 20px 24px; min-width: 300px; font: 16px system-ui, sans-serif; box-shadow: 0 20px 60px #000a; }
            #forge-results h2 { margin: 0 0 10px; font-size: 26px; text-align: center; } #forge-results ol { list-style: none; padding: 0; margin: 0 0 16px; }
            #forge-results li { display: flex; justify-content: space-between; gap: 18px; padding: 6px 0; border-bottom: 1px solid #ffffff22; } #forge-results li.me { color: #ffd23a; }
            #forge-results button { width: 100%; min-height: 44px; font: 700 16px system-ui, sans-serif; border: 0; border-radius: 10px; background: #ff7a2f; color: #1a0d05; cursor: pointer; }`;
          global.document.head.appendChild(css);
        }
        mp._emit('start', mp);
      } else if (!mp.active) {
        return;
      } else if (d.type === 'forgenet:join') {
        mp.players.set(d.player.id, { ...d.player }); mp._emit('join', d.player);
      } else if (d.type === 'forgenet:leave') {
        mp.players.delete(d.id); mp._emit('leave', d.id);
        if (global.document && global.document.getElementById('forge-results')) showResults();
      } else if (d.type === 'forgenet:state') {
        const p = mp.players.get(d.id); if (p) p.state = d.state; mp._emit('state', d.id, d.state);
      } else if (d.type === 'forgenet:finish') {
        const p = mp.players.get(d.id); if (p) p.result = d.result; mp._emit('finish', d.id, d.result);
        if (global.document && global.document.getElementById('forge-results')) showResults();
      }
    });
  }

  // Forge Model objects store local positions, triangle indices and transform keys.
  Mesh.cylinder = function(segments=32) {
    const v=[],f=[];
    if(!Number.isInteger(segments)||segments<3||segments>1024)throw Error('Invalid cylinder segments');
    for(let i=0;i<=segments;i++){
      const a=i*2*Math.PI/segments,x=Math.cos(a),z=Math.sin(a),n=i*4;
      v.push(x/2,-.5,z/2,x,0,z,x/2,.5,z/2,x,0,z,x/2,-.5,z/2,0,-1,0,x/2,.5,z/2,0,1,0);
      if(i)f.push(n-4,n-3,n+1,n-4,n+1,n);
      if(i>1&&i<segments)f.push(2,n-2,n+2,3,n+3,n-1);
    }
    return new Mesh(v,f);
  };
  Mesh.torus = function(radius=.38,tube=.12) {
    const v=[],f=[];
    for(let i=0;i<48;i++)for(let j=0;j<16;j++){
      const a=i*Math.PI/24,b=j*Math.PI/8,x=Math.cos(a),y=Math.sin(a),c=Math.cos(b),z=Math.sin(b),r=radius+tube*c;
      v.push(x*r,y*r,tube*z,x*c,y*c,z);
      const p=i*16+j,q=(i+1)%48*16+j,t=(j+1)%16-j;
      f.push(p,q,q+t,p,q+t,p+t);
    }
    return new Mesh(v,f);
  };
  const Model={
    geometry(mesh){
      const points=[];
      for(let i=0;i<mesh.vertices.length;i+=6)points.push(Array.from(mesh.vertices.slice(i,i+3)));
      return {points,faces:Array.from(mesh.indices)};
    },
    validate(g){
      if(!g||!Array.isArray(g.points)||!g.points.length||g.points.length>65535||
        !g.points.every(p=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000))||
        !Array.isArray(g.faces)||!g.faces.length||g.faces.length%3||g.faces.length>600000||
        !g.faces.every(i=>Number.isInteger(i)&&i>=0&&i<g.points.length))throw Error('Invalid geometry or mesh exceeds 65,535 vertices.');
      return g;
    },
    normal(g,i){
      const [a,b,c]=g.faces.slice(i,i+3).map(k=>g.points[k]);
      return Vec3.cross(Vec3.sub(b,a),Vec3.sub(c,a));
    },
    mesh(g){
      this.validate(g);
      const v=[],normals=g.points.map(()=>[0,0,0]);
      for(let i=0;i<g.faces.length;i+=3){
        const n=this.normal(g,i);
        for(let j=i;j<i+3;j++){const k=g.faces[j];normals[k]=Vec3.add(normals[k],n)}
      }
      g.points.forEach((p,i)=>v.push(...p,...Vec3.normalize(normals[i])));
      return new Mesh(v,g.faces);
    },
    // Offset each face toward the solid, then bridge adjacent faces with arcs.
    bevel(g,radius=.06,steps=4){
      this.validate(g);
      if(!(Number.isFinite(radius)&&radius>0&&Number.isInteger(steps)&&steps>=1&&steps<=8))throw Error('Use a positive radius and 1–8 segments.');
      const V=Vec3,vertices=[],weld=new Map(),edges=new Map(),triangles=[];
      const ids=g.points.map(p=>{
        const key=p.map(x=>Math.round(x*1e6)).join();
        if(!weld.has(key))weld.set(key,vertices.push({p,normals:new Map(),ring:new Map()})-1);
        return weld.get(key);
      });
      const keyOf=n=>n.map(x=>Math.round(x*1e5)).join();
      for(let i=0;i<g.faces.length;i+=3){
        const t=g.faces.slice(i,i+3).map(k=>ids[k]);
        if(new Set(t).size<3)continue;
        const n=V.normalize(this.normal(g,i));
        if(!V.length(n))continue;
        triangles.push({t,n});
        for(let j=0;j<3;j++){
          const a=t[j],b=t[(j+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
          vertices[a].normals.set(keyOf(n),n);
          const other=edges.get(key);
          if(!other)edges.set(key,{a,b,n});
          else if(other.m||other.b!==a)throw Error('Bevel needs a closed mesh with consistent face directions.');
          else other.m=n;
        }
      }
      const points=[],faces=[];
      for(const v of vertices){
        // Solve the offset plane constraints at each original corner.
        let shift=[0,0,0];
        for(let pass=0;pass<16;pass++)for(const n of v.normals.values()){
          shift=V.add(shift,V.scale(n,radius-V.dot(shift,n)));
        }
        v.center=V.sub(v.p,shift);v.path=new Map();
      }
      function corner(i,n){
        const v=vertices[i],key=keyOf(n);
        if(!v.ring.has(key)){
          if(points.length>=65535)throw Error('Too many vertices. Use fewer segments.');
          v.ring.set(key,points.push(V.add(v.center,V.scale(n,radius)))-1);
        }
        return v.ring.get(key);
      }
      for(const {t,n} of triangles){
        const [a,b,c]=t.map(i=>corner(i,n));
        if(V.dot(n,V.cross(V.sub(points[b],points[a]),V.sub(points[c],points[a])))<=0)throw Error('Radius too large for a face. Try a smaller bevel.');
        faces.push(a,b,c);
      }
      for(const {a,b,n,m} of edges.values()){
        if(!m)throw Error('Bevel needs a closed solid. Give your outline depth first.');
        if(keyOf(n)===keyOf(m))continue;
        if(V.dot(n,m)<-.99999)throw Error('Overlapping faces cannot be beveled.');
        if(V.dot(V.sub(vertices[b].center,vertices[a].center),V.sub(vertices[b].p,vertices[a].p))<=0)
          throw Error('Bevel would collapse an edge. Reduce the radius.');
        let left=corner(a,n),right=corner(b,n);
        for(let j=1;j<=steps;j++){
          const d=V.normalize(V.lerp(n,m,j/steps)),l=corner(a,d),r=corner(b,d);
          faces.push(right,left,l,right,l,r);
          vertices[a].path.set(l,left);vertices[b].path.set(right,r);
          left=l;right=r;
        }
      }
      for(const v of vertices){
        if(v.normals.size<3)continue;
        const axis=V.normalize([...v.normals.values()].reduce((s,n)=>V.add(s,n),[0,0,0]));
        const c=points.push(V.add(v.center,V.scale(axis,radius)))-1;
        for(const [a,b] of v.path)faces.push(a,b,c);
      }
      return this.validate({points,faces});
    },
    // Tessellate and physically displace a copy of the visible texture. Weld
    // coincident positions during displacement to keep hard-edge seams closed.
    bakeRelief(o){
      if(!o.texture||!o.relief)throw Error('Choose a texture and raise Relief first.');
      let g=this.validate(o.geometry);
      while(g.faces.length<=48000&&g.points.length+g.faces.length<65000)g=this.subdivide(g);
      const mesh=this.mesh(g),n=512,map=texturePixels(o.texture,n,true);
      const {abs,cos,sin,PI,floor}=Math,angle=(o.textureAngle||0)*PI/180;
      const scale=o.scale,legacy=o.textureFit==='Stretch',axes=legacy?[1,1,1]:scale.slice();
      if((o.textureFit||'Tile')==='Tile'){
        const middle=scale.slice().sort((a,b)=>a-b)[1];
        for(let k=0;k<3;k++)axes[k]/=middle;
      }
      if(!legacy&&(o.texture===24||o.texture===25)){
        const width=axes[abs(sin(angle))>.5?2:0];
        for(let k=0;k<3;k++)axes[k]/=width;
      }
      const sample=(x,y)=>{
        const u=floor(n*(cos(angle)*x-sin(angle)*y+(legacy?0:.5)))&(n-1);
        const v=floor(n*(sin(angle)*x+cos(angle)*y+(legacy?0:.5)))&(n-1);
        return map[(v*n+u)*4+3]/255;
      };
      const groups=new Map(),repeat=o.textureScale||1;
      const corners=g.points.map((p,i)=>{
        const key=p.map(x=>Math.round(x*1e6)).join();
        if(!groups.has(key))groups.set(key,{p,normal:[0,0,0]});
        const c=groups.get(key);
        for(let k=0;k<3;k++)c.normal[k]+=mesh.vertices[i*6+3+k];
        return c;
      });
      const depth=.036*o.relief*Math.min(...scale)/Math.max(1,repeat);
      for(const c of groups.values()){
        const normal=Vec3.normalize(c.normal),w=normal.map(x=>x**6);
        const [x,y,z]=c.p.map((p,k)=>p*axes[k]*repeat);
        const h=(sample(z,y)*w[0]+sample(x,z)*w[1]+sample(x,y)*w[2])/(w[0]+w[1]+w[2]||1);
        c.result=c.p.map((v,k)=>v+depth*(h-.5)*normal[k]/scale[k]);
      }
      return this.validate({points:corners.map(c=>c.result.slice()),faces:g.faces.slice()});
    },
    subdivide(g){
      this.validate(g);
      if(g.faces.length>150000)throw Error('Too many triangles to subdivide.');
      const points=g.points.slice(),faces=[],edges=new Map();
      const mid=(a,b)=>{
        const k=a<b?a+':'+b:b+':'+a;
        if(!edges.has(k))edges.set(k,points.push(Vec3.lerp(points[a],points[b],.5))-1);
        return edges.get(k);
      };
      for(let i=0;i<g.faces.length;i+=3){
        const [a,b,c]=g.faces.slice(i,i+3),d=mid(a,b),e=mid(b,c),f=mid(c,a);
        faces.push(a,d,f,d,b,e,f,e,c,d,e,f);
      }
      return this.validate({points,faces});
    },
    extrude(g,i,height){
      this.validate(g);
      if(!Number.isInteger(i)||i<0||i%3||i+2>=g.faces.length||!Number.isFinite(height)||!height)throw Error('Select a triangle and a nonzero depth.');
      const step=Vec3.scale(Vec3.normalize(this.normal(g,i)),height);
      if(!Vec3.length(step))throw Error('Degenerate triangle.');
      const points=g.points.slice(),faces=g.faces.slice(),old=faces.slice(i,i+3);
      const cap=old.map(j=>points.push(Vec3.add(points[j],step))-1);
      faces.splice(i,3,...cap);
      for(let a=0;a<3;a++){
        const b=(a+1)%3;
        faces.push(old[a],old[b],cap[b],old[a],cap[b],cap[a]);
      }
      return this.validate({points,faces});
    },
    parseOBJ(text){
      const points=[],faces=[];
      for(const line of text.split(/\r?\n/)){
        const [type,...args]=line.split('#')[0].trim().split(/\s+/);
        if(type==='v')points.push(args.slice(0,3).map(Number));
        if(type==='f'){
          const ids=args.map(s=>{const k=Number(s.split('/')[0]);return k<0?points.length+k:k-1});
          for(let i=1;i+1<ids.length;i++)faces.push(ids[0],ids[i],ids[i+1]);
        }
      }
      return this.validate({points,faces});
    },
    sample(o,frame){
      const keys=o.keys||[];
      if(!keys.length)return o;
      const b=keys.findIndex(k=>k.frame>=frame);
      if(b<0)return keys[keys.length-1];
      if(!b)return keys[0];
      const from=keys[b-1],to=keys[b],t=(frame-from.frame)/(to.frame-from.frame);
      const result={};
      for(const prop of ['position','rotation','scale'])result[prop]=Vec3.lerp(from[prop],to[prop],t);
      return result;
    },
    spawn(scene,o){
      return scene.spawn({name:o.name,mesh:this.mesh(o.geometry),position:o.position,rotation:o.rotation,scale:o.scale,
        color:o.color,opacity:o.opacity,reflections:o.reflections,relief:o.relief,texture:o.texture,textureScale:o.textureScale,textureAngle:o.textureAngle,textureFit:o.textureFit,roughness:o.roughness,metalness:o.metalness,clearcoat:o.clearcoat,emissive:o.emissive,visible:o.visible});
    }
  };

  const VERSION = '0.9.1';

  global.Forge = {
    VERSION, Vec3, Mat4, Mesh, Model, Textures, Renderer, Component, Entity, Camera, Scene, Physics, Input, Audio, Engine,
    Spinner, Mover, FirstPersonController, Arcade, Multiplayer,
  };
})(typeof window !== 'undefined' ? window : globalThis);
