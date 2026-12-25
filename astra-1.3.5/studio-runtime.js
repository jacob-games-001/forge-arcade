/*
 * Forge Studio runtime: turns a level made in Forge Studio into a playable Forge Engine game.
 * Used by Studio's Play button, by shared play links, and by games exported from Studio.
 * Needs forge.js (Forge Engine) loaded first.
 * Forge Arcade and Forge Engine © 2026 Jacob Burbea.
 */
(function () {
  'use strict';
  const { Mesh, Vec3, Component, Mover, FirstPersonController, Physics, Audio } = Forge;
  const HEX = /^#[0-9a-f]{6}$/i;
  const lin = (h) => { h = HEX.test(h || '') ? h : '#a3a2a5'; return [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)); };
  let CYL = null;
  function cylinderMesh() {
    if (CYL) return CYL;
    const v = [], idx = [], seg = 28;
    for (let s = 0; s <= seg; s++) {           // the side
      const a = s / seg * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      v.push(x * 0.5, -0.5, z * 0.5, x, 0, z, x * 0.5, 0.5, z * 0.5, x, 0, z);
    }
    for (let s = 0; s < seg; s++) { const a = s * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    for (const [y, ny] of [[0.5, 1], [-0.5, -1]]) {   // the caps
      const c = v.length / 6; v.push(0, y, 0, 0, ny, 0);
      for (let s = 0; s <= seg; s++) { const a = s / seg * Math.PI * 2; v.push(Math.cos(a) * 0.5, y, Math.sin(a) * 0.5, 0, ny, 0); }
      for (let s = 0; s < seg; s++) idx.push(c, c + 1 + s + (ny > 0 ? 1 : 0), c + 1 + s + (ny > 0 ? 0 : 1));
    }
    return (CYL = new Mesh(v, idx));
  }
  const meshFor = (shape) => (shape === 'sphere' ? Mesh.shared.sphere : shape === 'cylinder' ? cylinderMesh() : Mesh.shared.box);
  const SKIES = {
    day: { fog: [0.62, 0.76, 0.93], light: [1, 0.97, 0.9], dir: [-0.4, -1, -0.3], ambient: [0.42, 0.46, 0.55], density: 0.006 },
    sunset: { fog: [0.95, 0.6, 0.42], light: [1, 0.72, 0.5], dir: [-0.8, -0.45, -0.2], ambient: [0.4, 0.32, 0.38], density: 0.008 },
    night: { fog: [0.04, 0.05, 0.12], light: [0.5, 0.58, 0.85], dir: [-0.3, -1, -0.5], ambient: [0.14, 0.15, 0.24], density: 0.012 },
  };
  function applySky(scene, sky) {
    const s = SKIES[sky] || SKIES.day;
    scene.fogColor = s.fog; scene.light.color = s.light; scene.light.direction = s.dir; scene.ambient = s.ambient; scene.fogDensity = s.density;
  }
  // Settings shared by the editor and the game, so a part looks the same in both
  function styleEntity(e, p) {
    e.mesh = meshFor(p.shape);
    e.position = [...p.pos];
    e.scale = [...p.size];
    e.color = lin(p.color);
    e.emissive = p.material === 'neon' ? 0.85 : (p.type === 'kill' ? 0.55 : p.type === 'coin' ? 0.6 : 0);
    e.checker = p.material === 'checker' ? 1 : 0;
    e.opacity = p.material === 'glass' ? 0.45 : (p.type === 'checkpoint' ? 0.85 : 1);
    return e;
  }
  class Spin extends Component { constructor(speed) { super(); this.speed = speed; } update(dt) { this.entity.rotation[1] += this.speed * dt; } }
  class Bob extends Component { start() { this.y = this.entity.position[1]; this.t = Math.random() * 6; } update(dt) { this.t += dt; this.entity.position[1] = this.y + Math.sin(this.t * 2.5) * 0.25; this.entity.rotation[1] += dt * 2; } }

  // A tile is 4 world units. Lower six bits hold the height, then water or tree.
  function readWorld(raw) {
    if (!raw || !Array.isArray(raw.cells) || raw.cells.length !== 225) return null;
    return {weather:['rain','snow'].includes(raw.weather)?raw.weather:'clear',
      cells:raw.cells.map(v=>Number.isInteger(v)&&v>=0&&v<=144&&(v&63)<=16?v:0)};
  }
  function buildWorld(scene,raw,container) {
    const data=readWorld(raw),made=[],lakes=[];
    if(!data)return {update(){},stop(){}};
    function put(name,mesh,position,scale,tint,solid=false){
      const e=scene.spawn({name,mesh,position,scale,color:lin(tint),solid});
      made.push(e);return e;
    }
    data.cells.forEach((v,i)=>{
      if(!v)return;
      const x=(i%15-7)*4,z=(Math.floor(i/15)-7)*4,h=(v&63)*.5;
      if(h)put('Terrain',Mesh.shared.box,[x,h/2,z],[4,h,4],
        data.weather==='snow'?'#e4eff3':h>5?'#8e897d':h>2?'#718948':'#83a958',true);
      if(v&64){
        const lake=put('Water',Mesh.shared.box,[x,h+.06,z],[4,.12,4],'#249cbd');
        Object.assign(lake,{opacity:.75,roughness:.09,metalness:.32,clearcoat:.86});
        lakes.push([lake,h,i]);
      }
      if(v&128){
        const s=.82+(i*71%29)*.016;
        put('Trunk',cylinderMesh(),[x,h+s,z],[.45,2*s,.45],'#704831',true);
        put('Crown',Mesh.shared.sphere,[x,h+2.9*s,z],[2.9*s,3.7*s,2.9*s],data.weather==='snow'?'#c7dada':i%2?'#357755':'#2b6344');
      }
    });
    const snow=data.weather==='snow';
    let canvas,ctx,drops=[],time=0;
    if(data.weather!=='clear'){
      canvas=document.createElement('canvas');canvas.className='worldWeather';
      canvas.style.cssText='position:'+(container?'absolute':'fixed')+';inset:0;width:100%;height:100%;pointer-events:none;z-index:2';
      (container||document.body).append(canvas);ctx=canvas.getContext('2d');
      drops=Array.from({length:snow?130:210},()=>[Math.random(),Math.random(),.45+Math.random()*.55]);
    }
    return {
      update(dt){
        time+=dt;
        for(const [water,y,i] of lakes)water.position[1]=y+.065+.022*Math.sin(time*2+i*.75);
        if(!canvas)return;
        const w=canvas.clientWidth,h=canvas.clientHeight;
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
        ctx.clearRect(0,0,w,h);ctx.strokeStyle=snow?'#ffffffce':'#b0dafb99';ctx.lineWidth=snow?2:1;
        ctx.beginPath();
        for(const d of drops){
          const s=d[2];d[1]=(d[1]+dt*s*(snow ? .18 : 1.32))%1;
          d[0]=(d[0]+dt*s*(snow ? .024 : .13))%1;
          const x=w*d[0]+(snow?Math.sin(time+d[1]*6)*12:0),y=d[1]*h;
          ctx.moveTo(x,y);ctx.lineTo(x+(snow?0:3*s),y+(snow?3:19)*s);
        }
        ctx.stroke();
      },
      stop(){canvas?.remove();for(const e of made)e.destroy()}
    };
  }
  // Build the level into the engine's scene and run it. Returns { stop() }.
  function start(eng, level, opts) {
    opts = opts || {};
    const scene = eng.scene, input = eng.input;
    applySky(scene, level.sky);
    const parts = (level.parts || []).filter((p) => p && Array.isArray(p.pos) && Array.isArray(p.size));
    const made = [];
    let spawn = parts.find((p) => p.type === 'spawn');
    const coins = [], kills = [], jumps = [], checks = [], finishes = [];
    for (const p of parts) {
      const solid = p.collide !== false && p.type !== 'coin' && p.type !== 'checkpoint';
      const e = styleEntity(scene.spawn({ name: p.name || 'Part', solid }), p);
      if (p.type === 'coin') { e.add(new Bob()); coins.push(e); }
      if (p.type === 'kill') kills.push(e);
      if (p.type === 'jump') jumps.push(e);
      if (p.type === 'checkpoint') checks.push(e);
      if (p.type === 'finish') finishes.push(e);
      if (p.move && (p.move[0] || p.move[1] || p.move[2])) e.add(new Mover([...p.pos], Vec3.add(p.pos, p.move), Math.max(0.5, +p.moveTime || 4)));
      if (p.spin) e.add(new Spin(+p.spinSpeed || 1.5));
      made.push(e);
    }
    const top = (p) => [p.pos[0], p.pos[1] + p.size[1] / 2 + 1.0, p.pos[2]];
    const start0 = spawn ? top(spawn) : [0, 5, 0];
    const player = scene.spawn({ name: 'Player', position: [...start0] });
    const ctl = player.add(new FirstPersonController(input, { speed: 7, sprintSpeed: 11, jumpSpeed: 9.5, fallLimit: -40 }));
    ctl.respawnPoint = [...start0];
    scene.camera.yaw = 0; scene.camera.pitch = -0.1;
    made.push(player);
    // HUD
    const hud = document.createElement('div');
    hud.className = 'fs-hud';
    hud.innerHTML = `<style>.fs-hud{position:fixed;top:14px;left:16px;color:#fff;font:700 18px system-ui,sans-serif;text-shadow:0 1px 4px #000c;pointer-events:none;z-index:20}
      .fs-hud small{display:block;font-size:13px;opacity:.85;margin-top:3px}.fs-toast{position:fixed;top:22%;left:50%;transform:translateX(-50%);color:#fff;font:800 26px system-ui,sans-serif;text-shadow:0 2px 8px #000;pointer-events:none;z-index:21;transition:opacity .3s}
      .fs-win{position:fixed;inset:0;display:grid;place-items:center;background:#0009;z-index:22;color:#fff;font:700 22px system-ui,sans-serif;text-align:center}.fs-win b{display:block;font-size:44px;margin-bottom:8px}.fs-win button{margin-top:16px;font:800 18px system-ui;padding:10px 24px;border-radius:999px;border:0;background:#ffd23a;cursor:pointer}</style>
      <span class="fs-title"></span><small class="fs-stats"></small>`;
    hud.querySelector('.fs-title').textContent = level.name || 'My game';
    const root = opts.container || document.body, inside = !!opts.container;
    const world=buildWorld(scene,level.world,opts.container);
    root.appendChild(hud);
    const toastEl = document.createElement('div'); toastEl.className = 'fs-toast'; toastEl.style.opacity = 0; root.appendChild(toastEl);
    if (inside) { hud.style.position = 'absolute'; toastEl.style.position = 'absolute'; }
    let toastT = 0;
    const toast = (t) => { toastEl.textContent = t; toastEl.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.style.opacity = 0; }, 1500); };
    let got = 0, time = 0, won = false, winEl = null;
    const stats = () => { hud.querySelector('.fs-stats').textContent = `⏱ ${time.toFixed(1)}s` + (coins.length ? `  ·  🪙 ${got} / ${coins.length}` : ''); };
    const near = (a, b, pad) => { const A = a.bounds(), B = b.bounds(); for (let k = 0; k < 3; k++) { A.min[k] -= pad; A.max[k] += pad; } return Physics.overlap(A, B); };
    const prevUpdate = eng.onUpdate;
    eng.onUpdate = (dt) => {
      world.update(dt);
      if (won) return;
      time += dt;
      for (const k of kills) if (near(player, k, 0.06)) { Audio.tone({ freq: 220, to: 80, duration: 0.25, type: 'sawtooth', volume: 0.4 }); ctl.respawn(); toast('Ouch! 💥'); }
      if (ctl.grounded && jumps.includes(ctl.ground)) { ctl.velocity[1] = 21; ctl.grounded = false; Audio.tone({ freq: 300, to: 900, duration: 0.2, type: 'square', volume: 0.3 }); }
      for (const c of checks) if (!c.reached && near(player, c, 0.1)) {
        c.reached = true; ctl.respawnPoint = [c.position[0], c.position[1] + c.scale[1] / 2 + 1, c.position[2]];
        c.color = lin('#3ee06a'); toast('🚩 Checkpoint!'); Audio.tone({ freq: 660, to: 990, duration: 0.2, type: 'sine', volume: 0.3 });
      }
      for (const c of coins) if (!c.destroyed && near(player, c, 0.3)) { c.destroy(); got++; Audio.tone({ freq: 988, to: 1319, duration: 0.12, type: 'square', volume: 0.3 }); }
      for (const f of finishes) if (near(player, f, 0.1)) win();
      stats();
    };
    function win() {
      won = true;
      Audio.tone({ freq: 523, duration: 0.15, type: 'square', volume: 0.3 }); setTimeout(() => Audio.tone({ freq: 784, duration: 0.3, type: 'square', volume: 0.3 }), 150);
      if (Forge.Arcade && opts.reward !== false) Forge.Arcade.earn(10, 'finished');
      winEl = document.createElement('div'); winEl.className = 'fs-win';
      winEl.innerHTML = `<div><b>🏁 You made it!</b>Time: ${time.toFixed(1)}s${coins.length ? ' · Coins: ' + got + ' / ' + coins.length : ''}<br><button type="button">Play again</button></div>`;
      winEl.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); restart(); });
      if (inside) winEl.style.position = 'absolute';
      root.appendChild(winEl);
      if (document.pointerLockElement) document.exitPointerLock();
      if (opts.onWin) opts.onWin(time, got);
    }
    function restart() {
      if (winEl) { winEl.remove(); winEl = null; }
      won = false; time = 0; got = 0;
      for (const c of coins) if (c.destroyed) { c.destroyed = false; scene.add(c); }
      for (const c of checks) { c.reached = false; const p = parts.find((q) => q.name === c.name && q.type === 'checkpoint'); c.color = lin(p ? p.color : '#3a86ff'); }
      ctl.respawnPoint = [...start0]; ctl.respawn();
    }
    stats();
    return {
      player, controller: ctl, restart,
      stop() {
        world.stop();eng.onUpdate = prevUpdate;
        for (const e of made) e.destroy();
        for (const c of coins) c.destroy();
        hud.remove(); toastEl.remove(); if (winEl) winEl.remove();
        if (document.pointerLockElement) document.exitPointerLock();
      },
    };
  }
  window.ForgeStudioRuntime = { start, buildWorld, readWorld, styleEntity, applySky, meshFor, lin, SKIES };
})();
