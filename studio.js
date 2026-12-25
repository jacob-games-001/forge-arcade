/*
 * Forge Studio: a level editor for Forge Engine, inspired by game studios like Roblox Studio.
 * Forge Arcade and Forge Engine © 2026 Jacob Burbea.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const RT = window.ForgeStudioRuntime, { Mesh, Vec3 } = Forge;
  const canvas = $('viewport');
  const engine = new Forge.Engine(canvas);
  const scene = engine.scene, input = engine.input;
  input.setTouchControls(null);   // Studio uses its own controls
  const cam = scene.camera;
  cam.far = 900;

  // ---------------------------------------------------------------
  // The level
  // ---------------------------------------------------------------
  const SWATCHES = ['#a3a2a5', '#f2f3f3', '#1b2a35', '#c4281c', '#da8541', '#f5cd30', '#4b974b', '#00a2ff', '#0d69ac', '#6b327c', '#ff66cc', '#694028', '#8a9a5b', '#cda68a', '#ff7a2f', '#3ee06a', '#ff4757', '#111111'];
  let nextId = 1;
  const uid = () => 'p' + (nextId++) + Math.random().toString(36).slice(2, 5);
  function part(o) {
    return Object.assign({ id: uid(), name: 'Part', shape: 'block', pos: [0, 0.5, 0], size: [4, 1, 2], color: '#a3a2a5', material: 'plastic', type: 'part', collide: true, move: [0, 0, 0], moveTime: 4, spin: false, spinSpeed: 1.5 }, o);
  }
  function newLevel() {
    return { v: 1, name: 'My game', sky: 'day', parts: [
      part({ name: 'Baseplate', pos: [0, -1, 0], size: [128, 2, 128], color: '#6b6e72', material: 'checker' }),
      part({ name: 'SpawnLocation', type: 'spawn', pos: [0, 0.25, 0], size: [6, 0.5, 6], color: '#3ee06a' }),
    ] };
  }
  function cleanLevel(l) {
    if (!l || !Array.isArray(l.parts)) return newLevel();
    l.parts = l.parts.filter((p) => p && Array.isArray(p.pos) && Array.isArray(p.size)).map((p) => part(Object.assign({}, p, { id: p.id || uid() })));
    l.world=RT.readWorld(l.world);
    l.name = String(l.name || 'My game').slice(0, 40);
    l.sky = ['day', 'sunset', 'night'].includes(l.sky) ? l.sky : 'day';
    return l;
  }
  let level;
  try { level = cleanLevel(JSON.parse(localStorage.getItem('forge-studio-autosave'))); } catch (e) { level = newLevel(); }
  let selId = null, tool = 'select', snap = 1, mode = 'edit', runtime = null;
  const byId = (id) => level.parts.find((p) => p.id === id);

  // ---------------------------------------------------------------
  // Output window
  // ---------------------------------------------------------------
  function log(msg, kind) {
    const d = document.createElement('div'), t = new Date();
    d.innerHTML = `<span class="t">${t.toTimeString().slice(0, 8)}</span>`;
    const s = document.createElement('span'); s.textContent = msg; if (kind) s.className = kind; d.appendChild(s);
    $('output').appendChild(d); $('output').scrollTop = 1e9;
  }

  // ---------------------------------------------------------------
  // Undo / redo and autosave
  // ---------------------------------------------------------------
  const undo = [], redo = [];
  function pushUndo() { undo.push(JSON.stringify(level)); if (undo.length > 80) undo.shift(); redo.length = 0; }
  function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(level)); level = cleanLevel(JSON.parse(undo.pop())); afterLoad(); log('Undo'); }
  function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(level)); level = cleanLevel(JSON.parse(redo.pop())); afterLoad(); log('Redo'); }
  let saveT = 0;
  function flushSave() {
    if (!saveT) return;
    clearTimeout(saveT);
    saveT = 0;
    try { localStorage.setItem('forge-studio-autosave', JSON.stringify(level)); }
    catch { log('Autosave failed. Keep this tab open and export a copy of your game.', 'warn'); }
  }
  function changed() { clearTimeout(saveT); saveT = setTimeout(flushSave, 400); }
  addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });


  // ---------------------------------------------------------------
  // 3D scene: parts, selection box and handles
  // ---------------------------------------------------------------
  const ents = new Map();
  function syncPart(p) {
    let e = ents.get(p.id);
    if (!e) { e = scene.spawn({ name: p.name }); e.partId = p.id; ents.set(p.id, e); }
    RT.styleEntity(e, p);
    e.name = p.name;
  }
  let previewWorld;
  function rebuild() {
    previewWorld?.stop();
    previewWorld=RT.buildWorld(scene,level.world,document.querySelector('.vpwrap'));
    for (const e of ents.values()) e.destroy();
    ents.clear();
    for (const p of level.parts) syncPart(p);
    RT.applySky(scene, level.sky);
    drawGizmo();
  }
  const selBox = scene.spawn({ name: '__sel', mesh: Mesh.shared.box, color: [0.25, 0.55, 1], emissive: 1, opacity: 0.22, visible: false });
  const handles = [];
  const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], AXC = [[1, 0.2, 0.2], [0.2, 0.9, 0.3], [0.25, 0.5, 1]];
  for (let a = 0; a < 3; a++) for (const sign of [1, -1]) {
    const shaft = scene.spawn({ name: '__h', mesh: Mesh.shared.box, color: AXC[a], emissive: 1, visible: false });
    const head = scene.spawn({ name: '__h', mesh: Mesh.shared.sphere, color: AXC[a], emissive: 1, visible: false });
    handles.push({ a, sign, shaft, head });
  }
  function drawGizmo() {
    const p = byId(selId);
    selBox.visible = !!p && mode === 'edit';
    for (const h of handles) h.shaft.visible = h.head.visible = false;
    if (!p || mode !== 'edit') return;
    selBox.mesh = RT.meshFor(p.shape);
    selBox.position = [...p.pos]; selBox.scale = p.size.map((v) => v + 0.12);
    if (tool !== 'move' && tool !== 'scale') return;
    const dist = Vec3.distance(cam.position, p.pos), k = Math.max(0.5, dist * 0.045);
    for (const h of handles) {
      if (tool === 'move' && h.sign < 0) continue;
      const half = p.size[h.a] / 2, len = 1.6 * k, base = half + 0.3 * k;
      const dir = AX[h.a].map((v) => v * h.sign);
      h.shaft.visible = tool === 'move'; h.head.visible = true;
      h.shaft.position = p.pos.map((v, i) => v + dir[i] * (base + len / 2));
      h.shaft.scale = AX[h.a].map((v) => (v ? len : 0.1 * k));
      h.head.mesh = tool === 'move' ? Mesh.shared.sphere : Mesh.shared.box;
      h.head.position = p.pos.map((v, i) => v + dir[i] * (base + (tool === 'move' ? len : 0.35 * k)));
      h.head.scale = [0.42 * k, 0.42 * k, 0.42 * k];
    }
  }

  // ---------------------------------------------------------------
  // Explorer and Properties
  // ---------------------------------------------------------------
  const ICON = { spawn: '🟢', checkpoint: '🚩', kill: '🔥', jump: '🟣', coin: '🪙', finish: '🏁' };
  const SHAPE_ICON = { block: '🧱', sphere: '⚪', cylinder: '🛢️' };
  function drawExplorer() {
    const ex = $('explorer');
    ex.innerHTML = '';
    const root = document.createElement('div'); root.className = 'row root' + (selId ? '' : ' on'); root.innerHTML = '<span class="ic">🌍</span>Workspace';
    root.addEventListener('click', () => select(null)); ex.appendChild(root);
    for (const p of level.parts) {
      const r = document.createElement('div'); r.className = 'row' + (p.id === selId ? ' on' : '');
      const ic = document.createElement('span'); ic.className = 'ic'; ic.textContent = (p.move && (p.move[0] || p.move[1] || p.move[2])) ? '↔️' : p.spin ? '🌀' : ICON[p.type] || SHAPE_ICON[p.shape] || '🧱';
      r.appendChild(ic); r.appendChild(document.createTextNode(p.name));
      r.addEventListener('click', () => select(p.id));
      r.addEventListener('dblclick', () => { const n = prompt('Rename part', p.name); if (n) { pushUndo(); p.name = n.slice(0, 40); syncPart(p); drawAll(); changed(); } });
      ex.appendChild(r);
    }
    const lt = document.createElement('div'); lt.className = 'row root'; lt.innerHTML = '<span class="ic">💡</span>Lighting'; lt.addEventListener('click', () => select(null)); ex.appendChild(lt);
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function drawProps() {
    const el = $('props'), p = byId(selId);
    if (!p) {
      el.innerHTML = `<div class="prop"><span>Game name</span><input id="pName" value="${esc(level.name)}" maxlength="40"></div>
        <div class="prop"><span>Sky</span><select id="pSky"><option value="day">☀️ Day</option><option value="sunset">🌅 Sunset</option><option value="night">🌙 Night</option></select></div>
        <div class="prop"><span>Parts</span><b>${level.parts.length}</b></div>
        <div class="help">Click a part to edit it. Use the <b>HOME</b> tab to add parts, and <b>GAMEPLAY</b> to add a spawn, checkpoints, kill bricks, jump pads, coins and a finish. Press <b>▶ Play</b> to test your game.</div>`;
      $('pSky').value = level.sky;
      $('pName').addEventListener('change', (e) => { pushUndo(); level.name = e.target.value.slice(0, 40) || 'My game'; drawAll(); changed(); });
      $('pSky').addEventListener('change', (e) => { pushUndo(); level.sky = e.target.value; $('skySel').value = level.sky; RT.applySky(scene, level.sky); changed(); });
      return;
    }
    const xyz = (key, step) => `<div class="xyz">${[0, 1, 2].map((i) => `<input type="number" step="${step}" data-v="${key}" data-i="${i}" value="${+p[key][i].toFixed(2)}">`).join('')}</div>`;
    el.innerHTML = `<div class="prop"><span>Name</span><input data-k="name" value="${esc(p.name)}" maxlength="40"></div>
      <div class="prop"><span>Shape</span><select data-k="shape"><option value="block">Block</option><option value="sphere">Sphere</option><option value="cylinder">Cylinder</option></select></div>
      <div class="prop"><span>Type</span><select data-k="type"><option value="part">Part</option><option value="spawn">Spawn location</option><option value="checkpoint">Checkpoint</option><option value="kill">Kill brick (lava)</option><option value="jump">Jump pad</option><option value="coin">Coin</option><option value="finish">Finish</option></select></div>
      <div class="sect">Transform</div>
      <div class="prop"><span>Position</span>${xyz('pos', 0.5)}</div>
      <div class="prop"><span>Size</span>${xyz('size', 0.5)}</div>
      <div class="sect">Appearance</div>
      <div class="prop"><span>Color</span><input type="color" data-k="color" value="${p.color}"></div>
      <div class="prop"><span>Material</span><select data-k="material"><option value="plastic">Plastic</option><option value="neon">Neon</option><option value="checker">Checker</option><option value="glass">Glass</option></select></div>
      <div class="sect">Behaviour</div>
      <div class="prop"><span>Can collide</span><input type="checkbox" data-k="collide" ${p.collide ? 'checked' : ''}></div>
      <div class="prop"><span>Moves by</span>${xyz('move', 1)}</div>
      <div class="prop"><span>Move time (s)</span><input type="number" step="0.5" min="0.5" data-k="moveTime" value="${p.moveTime}"></div>
      <div class="prop"><span>Spins</span><input type="checkbox" data-k="spin" ${p.spin ? 'checked' : ''}></div>
      <div class="prop"><span>Spin speed</span><input type="number" step="0.5" data-k="spinSpeed" value="${p.spinSpeed}"></div>
      <div class="help">${{ part: 'A normal part to stand on.', spawn: 'Players start here.', checkpoint: 'Touch it to save your spot. You come back here if you fall.', kill: 'Touching it sends players back to their last checkpoint.', jump: 'Launches players high into the air.', coin: 'Collect them all! Players can walk through coins.', finish: 'Touch it to win.' }[p.type]}${p.move.some((v) => v) ? ' It moves back and forth, and carries players with it.' : ''}</div>`;
    for (const s of el.querySelectorAll('select[data-k]')) s.value = p[s.dataset.k];
    el.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('change', () => {
      pushUndo();
      const k = inp.dataset.k;
      if (inp.type === 'checkbox') p[k] = inp.checked;
      else if (inp.type === 'number') p[k] = +inp.value || 0;
      else p[k] = k === 'name' ? inp.value.slice(0, 40) || 'Part' : inp.value;
      syncPart(p); drawAll(); changed();
    }));
    el.querySelectorAll('[data-v]').forEach((inp) => inp.addEventListener('change', () => {
      pushUndo();
      const v = +inp.value || 0, k = inp.dataset.v, i = +inp.dataset.i;
      p[k][i] = k === 'size' ? Math.max(0.1, v) : v;
      syncPart(p); drawGizmo(); drawExplorer(); changed();
    }));
  }
  function drawAll() { drawExplorer(); drawProps(); drawGizmo(); $('levelName').textContent = '· ' + level.name; $('matSel').value = (byId(selId) || {}).material || 'plastic'; }
  function select(id) { selId = id; drawAll(); }

  // ---------------------------------------------------------------
  // Adding, deleting, duplicating, rotating
  // ---------------------------------------------------------------
  const snapV = (v) => (snap > 0 ? Math.round(v / snap) * snap : Math.round(v * 100) / 100);
  function placeInFront(size) {
    const hit = pick(0, 0, true), f = cam.forward();
    let x, z, y;
    if (hit && hit.t < 80) { x = hit.point[0]; z = hit.point[2]; y = hit.top + size[1] / 2; }
    else { x = cam.position[0] + f[0] * 14; z = cam.position[2] + f[2] * 14; y = size[1] / 2; }
    return [snapV(x), Math.round((y) * 100) / 100, snapV(z)];
  }
  const PRESETS = {
    block: () => ({ name: 'Part', size: [4, 1, 2] }),
    sphere: () => ({ name: 'Ball', shape: 'sphere', size: [3, 3, 3], color: '#00a2ff' }),
    cylinder: () => ({ name: 'Cylinder', shape: 'cylinder', size: [2, 4, 2], color: '#da8541' }),
    wall: () => ({ name: 'Wall', size: [12, 6, 1], color: '#cda68a' }),
    spawn: () => ({ name: 'SpawnLocation', type: 'spawn', size: [6, 0.5, 6], color: '#3ee06a' }),
    checkpoint: () => ({ name: 'Checkpoint', type: 'checkpoint', size: [5, 0.5, 5], color: '#3a86ff' }),
    finish: () => ({ name: 'Finish', type: 'finish', size: [6, 0.5, 6], color: '#f5cd30', material: 'checker' }),
    kill: () => ({ name: 'KillBrick', type: 'kill', size: [6, 0.6, 3], color: '#ff4757', material: 'neon' }),
    jump: () => ({ name: 'JumpPad', type: 'jump', size: [3, 0.4, 3], color: '#b44cff', material: 'neon' }),
    coin: () => ({ name: 'Coin', type: 'coin', shape: 'cylinder', size: [1.2, 0.25, 1.2], color: '#ffd23a', collide: false }),
    mover: () => ({ name: 'MovingPlatform', size: [5, 1, 5], color: '#ff7a2f', move: [0, 0, 12], moveTime: 4 }),
    spinner: () => ({ name: 'Spinner', size: [10, 0.8, 1], color: '#c4281c', spin: true, spinSpeed: 2 }),
  };
  function addPart(kind) {
    if (mode !== 'edit') return;
    pushUndo();
    if (kind === 'stairs') {
      const base = placeInFront([4, 1, 2]); let last = null;
      for (let k = 0; k < 6; k++) { last = part({ name: 'Step', pos: [base[0], 0.5 + k, base[2] - k * 2], size: [4, 1 + 0 * k, 2], color: '#a3a2a5' }); last.pos[1] = 0.5 + k; level.parts.push(last); syncPart(last); }
      select(last.id); changed(); log('Inserted stairs'); return;
    }
    const pr = part(PRESETS[kind]());
    pr.pos = placeInFront(pr.size);
    level.parts.push(pr); syncPart(pr); select(pr.id);
    if (tool === 'select') setTool('move');
    changed(); log('Inserted ' + pr.name);
    if (kind === 'spawn' && level.parts.filter((p) => p.type === 'spawn').length > 1) log('Tip: there are several spawn locations. Players start on the first one.', 'warn');
  }
  function deleteSel() { const p = byId(selId); if (!p) return; pushUndo(); level.parts = level.parts.filter((q) => q !== p); const e = ents.get(p.id); if (e) e.destroy(); ents.delete(p.id); select(null); changed(); log('Deleted ' + p.name); }
  function duplicate() { const p = byId(selId); if (!p) return; pushUndo(); const c = part(JSON.parse(JSON.stringify(Object.assign({}, p, { id: undefined })))); c.id = uid(); c.pos = [p.pos[0] + (snap || 1) * 2, p.pos[1], p.pos[2]]; level.parts.push(c); syncPart(c); select(c.id); changed(); log('Duplicated ' + p.name); }
  function rotate() { const p = byId(selId); if (!p) return; pushUndo(); [p.size[0], p.size[2]] = [p.size[2], p.size[0]]; [p.move[0], p.move[2]] = [p.move[2], -p.move[0]]; syncPart(p); drawAll(); changed(); }
  function setColor(c) { const p = byId(selId); if (!p) { log('Select a part first, then pick a colour.', 'warn'); return; } pushUndo(); p.color = c; syncPart(p); drawProps(); changed(); }
  function setTool(t) { tool = t; document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t)); drawGizmo(); }

  // ---------------------------------------------------------------
  // Picking parts with the mouse
  // ---------------------------------------------------------------
  function rayAt(nx, ny) {
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight), t = Math.tan(cam.fov / 2);
    const f = cam.forward(), r = Vec3.normalize(Vec3.cross(f, [0, 1, 0])), u = Vec3.cross(r, f);
    return { o: [...cam.position], d: Vec3.normalize(Vec3.add(f, Vec3.add(Vec3.scale(r, nx * t * aspect), Vec3.scale(u, ny * t)))) };
  }
  function rayBox(ray, c, half) {
    let t0 = -1e9, t1 = 1e9, n = 0;
    for (let i = 0; i < 3; i++) {
      const inv = 1 / (ray.d[i] || 1e-9), a = (c[i] - half[i] - ray.o[i]) * inv, b = (c[i] + half[i] - ray.o[i]) * inv;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (lo > t0) { t0 = lo; n = i; }
      t1 = Math.min(t1, hi);
    }
    return t1 >= Math.max(t0, 0) ? Math.max(t0, 0) : -1;
  }
  function pick(nx, ny, partsOnly) {
    const ray = rayAt(nx, ny);
    if (!partsOnly && mode === 'edit') {
      let best = null, bt = 1e9;
      for (const h of handles) for (const e of [h.head, h.shaft]) {
        if (!e.visible) continue;
        const t = rayBox(ray, e.position, e.scale.map((v) => v / 2 + 0.15));
        if (t >= 0 && t < bt) { bt = t; best = h; }
      }
      if (best) return { handle: best, ray };
    }
    let best = null, bt = 1e9;
    for (const p of level.parts) {
      const t = rayBox(ray, p.pos, p.size.map((v) => v / 2));
      if (t >= 0 && t < bt) { bt = t; best = p; }
    }
    if (!best) return null;
    const point = Vec3.add(ray.o, Vec3.scale(ray.d, bt));
    return { part: best, t: bt, point, top: best.pos[1] + best.size[1] / 2, ray };
  }
  // where along an axis line (through c) the mouse ray comes closest
  function axisParam(ray, c, u) {
    const w = Vec3.sub(ray.o, c), b = Vec3.dot(u, ray.d), d = Vec3.dot(u, w), e = Vec3.dot(ray.d, w), den = 1 - b * b;
    if (Math.abs(den) < 1e-4) return null;
    return (d - b * e) / den;
  }

  // ---------------------------------------------------------------
  // Mouse and touch in the viewport
  // ---------------------------------------------------------------
  let drag = null, look = null;
  const ndc = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1)]; };
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'edit') { input.lockPointer(); return; }
    canvas.setPointerCapture(e.pointerId);
    const [nx, ny] = ndc(e);
    if (e.button === 2 || e.button === 1) { look = { x: e.clientX, y: e.clientY, moved: 0 }; return; }
    const hit = pick(nx, ny);
    if (hit && hit.handle) {
      const p = byId(selId), u = AX[hit.handle.a];
      const t0 = axisParam(hit.ray, p.pos, u);
      if (t0 !== null) { pushUndo(); drag = { h: hit.handle, p, t0, pos0: [...p.pos], size0: [...p.size], u }; }
      return;
    }
    // touch: drag on empty space (or anywhere with one finger) looks around; a quick tap selects
    look = { x: e.clientX, y: e.clientY, moved: 0, tapSelect: true, nx, ny };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const [nx, ny] = ndc(e), ray = rayAt(nx, ny), t = axisParam(ray, drag.pos0, drag.u);
      if (t === null) return;
      let d = t - drag.t0;
      if (snap > 0) d = Math.round(d / snap) * snap;
      const p = drag.p, a = drag.h.a;
      if (tool === 'move') p.pos[a] = Math.round((drag.pos0[a] + d) * 100) / 100;
      else {
        const s = drag.h.sign, ns = Math.max(snap > 0 ? snap : 0.2, drag.size0[a] + d * s);
        p.size[a] = Math.round(ns * 100) / 100; p.pos[a] = Math.round((drag.pos0[a] + (ns - drag.size0[a]) / 2 * s) * 100) / 100;
      }
      syncPart(p); drawGizmo();
      return;
    }
    if (look) {
      const dx = e.clientX - look.x, dy = e.clientY - look.y;
      look.moved += Math.abs(dx) + Math.abs(dy); look.x = e.clientX; look.y = e.clientY;
      if (!look.tapSelect || look.moved > 6) { cam.yaw += dx * 0.005; cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - dy * 0.005)); }
    }
  });
  canvas.addEventListener('pointerup', () => {
    if (drag) { drawProps(); changed(); drag = null; return; }
    if (look && look.tapSelect && look.moved <= 6) { const hit = pick(look.nx, look.ny, true); select(hit ? hit.part.id : null); }
    look = null;
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const f = cam.forward(), k = -Math.sign(e.deltaY) * (e.shiftKey ? 8 : 3); cam.position = Vec3.add(cam.position, Vec3.scale(f, k)); drawGizmo(); }, { passive: false });
  let pinch = null;
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2 || mode !== 'edit') { pinch = null; return; }
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (pinch) cam.position = Vec3.add(cam.position, Vec3.scale(cam.forward(), (d - pinch) * 0.05));
    pinch = d; look = null;
  }, { passive: true });

  // ---------------------------------------------------------------
  // Keyboard
  // ---------------------------------------------------------------
  const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA'); };
  addEventListener('keydown', (e) => {
    if (!$('modal').hidden && e.code === 'Escape') { closeModal(); return; }
    if (mode === 'play') { if (e.code === 'Escape' && !document.pointerLockElement) stopPlay(); return; }
    if (!$('modal').hidden || document.querySelector('dialog[open]') || typing()) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (mod && e.code === 'KeyY') { e.preventDefault(); doRedo(); }
    else if (mod && e.code === 'KeyD') { e.preventDefault(); duplicate(); }
    else if (mod && e.code === 'KeyS') { e.preventDefault(); saveAs(); }
    else if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); deleteSel(); }
    else if (!mod && e.code === 'Digit1') setTool('select');
    else if (!mod && e.code === 'Digit2') setTool('move');
    else if (!mod && e.code === 'Digit3') setTool('scale');
    else if (!mod && (e.code === 'Digit4' || e.code === 'KeyR')) rotate();
    else if (!mod && e.code === 'KeyF') focusSel();
    else if (e.code === 'F5') { e.preventDefault(); startPlay(); }
  });
  function focusSel() { const p = byId(selId); if (!p) return; const r = Math.max(...p.size) * 1.2 + 6; const f = cam.forward(); cam.position = Vec3.sub(p.pos, Vec3.scale(f, r)); drawGizmo(); }

  // the editor camera flies with W A S D (Q / E for down / up)
  engine.onUpdate = editorUpdate;
  function editorUpdate(dt) {
    previewWorld?.update(dt);
    input.consumeMouse();
    if (!$('modal').hidden || document.querySelector('dialog[open]') || typing()) return;
    const f = cam.forward(), r = Vec3.normalize(Vec3.cross(f, [0, 1, 0]));
    const sp = (input.isDown('ShiftLeft') || input.isDown('ShiftRight') ? 60 : 22) * dt;
    const mv = (k, v) => { if (input.isDown(k)) cam.position = Vec3.add(cam.position, Vec3.scale(v, sp)); };
    if (!(input.isDown('MetaLeft') || input.isDown('ControlLeft'))) { mv('KeyW', f); mv('KeyS', Vec3.scale(f, -1)); mv('KeyD', r); mv('KeyA', Vec3.scale(r, -1)); mv('KeyE', [0, 1, 0]); mv('KeyQ', [0, -1, 0]); }
    drawGizmo();
  }

  // ---------------------------------------------------------------
  // Play testing
  // ---------------------------------------------------------------
  let editCam = null;
  function startPlay() {
    if (mode === 'play') return;
    if (!level.parts.some((p) => p.type === 'spawn')) log('No spawn location: players will start above the middle. Add one from GAMEPLAY.', 'warn');
    previewWorld?.stop();previewWorld=null;
    mode = 'play';
    editCam = { pos: [...cam.position], yaw: cam.yaw, pitch: cam.pitch };
    for (const e of ents.values()) e.destroy();
    ents.clear();
    drawGizmo();
    runtime = RT.start(engine, level, { reward: false, container: document.querySelector('.vpwrap') });
    $('testing').hidden = false; $('vpinfo').hidden = true;
    $('playBtn').textContent = '■ Stop'; $('playBtn').classList.add('stop');
    input.lockPointer();
    log('▶ Testing "' + level.name + '". Click the game to look around, W A S D to move, Space to jump.', 'ok');
  }
  function stopPlay() {
    if (mode !== 'play') return;
    runtime.stop(); runtime = null;
    mode = 'edit';
    engine.onUpdate = editorUpdate;
    cam.position = editCam.pos; cam.yaw = editCam.yaw; cam.pitch = editCam.pitch;
    rebuild();
    $('testing').hidden = true; $('vpinfo').hidden = false;
    $('playBtn').textContent = '▶ Play'; $('playBtn').classList.remove('stop');
    log('■ Stopped testing.');
  }

  // ---------------------------------------------------------------
  // Files: new, open, save, share, export
  // ---------------------------------------------------------------
  function saves() {
    try {
      const data = JSON.parse(localStorage.getItem('forge-studio-saves') ?? '{}');
      if (data && typeof data === 'object' && !Array.isArray(data)) return Object.assign(Object.create(null), data);
    } catch {}
    log('Could not read saved games. Export your current game to keep a copy.', 'warn');
    return null;
  }
  function modal(html) { $('modalBox').innerHTML = html; $('modal').hidden = false; }
  const closeModal = () => { $('modal').hidden = true; };
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });
  function afterLoad() { selId = null; rebuild(); drawAll(); changed(); $('skySel').value = level.sky; }
  $('worldTool').onclick=()=>{
    if(mode!=='edit')return;
    const draft=RT.readWorld(level.world)||{cells:Array(225).fill(0),weather:'clear'};
    const cells=draft.cells,history=[];
    modal(`<h2>World builder</h2>
      <p>Drag to paint the 60 × 60 area around the origin. Each step raises terrain by half a unit. The star marks spawn.</p>
      <div class="worldControls"><select id="terrainBrush" aria-label="Brush"><option>Raise</option><option>Lower</option><option>Water</option><option>Tree</option><option>Erase</option></select>
      <select id="weather" aria-label="Weather"><option value="clear">Clear</option><option value="rain">Rain</option><option value="snow">Snow</option></select>
      <button class="btn ghost" id="forest">Lake preset</button><button class="btn ghost" id="undoPaint">Undo stroke</button></div>
      <canvas id="heightMap" width="450" height="450" aria-label="Terrain map"></canvas>
      <div class="btns"><button class="btn ghost" id="cancelWorld">Cancel</button><button class="btn" id="applyWorld">Apply world</button></div>`);
    $('weather').value=draft.weather;
    const canvas=$('heightMap'),ctx=canvas.getContext('2d');
    const spawn=level.parts.find(p=>p.type==='spawn');
    const cell=p=>Math.round(p/4)+7;
    const safe=new Set();
    for(const p of level.parts.filter(p=>p.type==='spawn')){
      for(let i=0;i<225;i++)if(Math.abs(i%15-cell(p.pos[0]))<=1&&Math.abs(Math.floor(i/15)-cell(p.pos[2]))<=1)safe.add(i);
    }
    function draw(){
      ctx.font='bold 14px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
      cells.forEach((v,i)=>{
        const x=i%15*30,y=Math.floor(i/15)*30,h=v&63;
        ctx.fillStyle=v&64?'#318bab':h?'hsl(101 32% '+(28+h*2.4)+'%)':safe.has(i)?'#353d49':'#222c38';
        ctx.fillRect(x,y,29,29);ctx.fillStyle='#f6ffff';
        const label=spawn&&cell(spawn.pos[0])===i%15&&cell(spawn.pos[2])===Math.floor(i/15)?'★':v&128?'▲':v&64?'≈':h||'';
        ctx.fillText(label,x+14,y+15);
      });
      $('undoPaint').disabled=!history.length;
    }
    const remember=()=>{history.push(cells.slice());if(history.length>60)history.shift()};
    $('undoPaint').onclick=()=>{if(history.length)cells.splice(0,225,...history.pop());draw()};
    $('forest').onclick=()=>{
      remember();
      for(let i=0;i<225;i++){
        const x=i%15-7,z=Math.floor(i/15)-7,r=Math.hypot(x-2,z+4);
        const height=Math.max(1,Math.round(.32*Math.hypot(x,z)+Math.sin(x*.7)+Math.cos(z)));
        cells[i]=safe.has(i)?0:r<2.6?64:height+((i*43%17)<4?128:0);
      }
      draw();
    };
    const touched=new Set();
    function paint(e){
      const rect=canvas.getBoundingClientRect(),x=Math.floor((e.clientX-rect.left)*15/rect.width),z=Math.floor((e.clientY-rect.top)*15/rect.height);
      if(x<0||x>=15||z<0||z>=15)return;
      const i=z*15+x,v=cells[i],h=v&63,brush=$('terrainBrush').value;
      if(touched.has(i)||safe.has(i)&&brush!=='Erase')return;
      touched.add(i);
      cells[i]=({Raise:(v&192)+Math.min(16,h+1),Lower:(v&192)+Math.max(0,h-1),Tree:h+128,Water:h+64,Erase:0})[brush];
      draw();
    }
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);remember();touched.clear();paint(e)};
    canvas.onpointermove=e=>{if(canvas.hasPointerCapture(e.pointerId))paint(e)};
    $('cancelWorld').onclick=closeModal;
    $('applyWorld').onclick=()=>{
      pushUndo();draft.weather=$('weather').value;level.world=draft;
      closeModal();afterLoad();log('World updated. Play to explore it.','ok');
    };
    draw();
  };
  function saveAs() {
    const all = saves(); if (!all) return; all[level.name] = level;
    try { localStorage.setItem('forge-studio-saves', JSON.stringify(all)); log('💾 Saved "' + level.name + '" on this device.', 'ok'); } catch (e) { log('Could not save: storage is full.', 'warn'); }
  }
  function openDialog() {
    const all = saves(); if (!all) return; const names = Object.keys(all);
    modal(`<h2>📂 Open a game</h2><div class="saves">${names.length ? names.map((n) => `<div><span>${esc(n)}</span><button class="btn" data-open="${esc(n)}">Open</button><button class="btn ghost" data-del="${esc(n)}">Delete</button></div>`).join('') : '<p>No saved games yet. Use <b>FILE → Save</b>.</p>'}</div>
      <p style="margin-top:14px">Or paste a <b>share link</b>:</p><textarea id="pasteLink" placeholder="https://…/play-level.html#L=…"></textarea>
      <div class="btns"><button class="btn ghost" id="mClose">Cancel</button><button class="btn" id="mPaste">Open link</button></div>`);
    $('mClose').onclick = closeModal;
    $('modalBox').querySelectorAll('[data-open]').forEach((b) => b.onclick = () => {
      const saved = saves()?.[b.dataset.open];
      if (!Array.isArray(saved?.parts)) { closeModal(); log('Game missing or unreadable. Current game kept.', 'warn'); return; }
      pushUndo(); level = cleanLevel(saved); afterLoad(); closeModal(); log('Opened "' + level.name + '"');
    });
    $('modalBox').querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const a = saves();
      if (!a || !confirm('Delete saved game "' + b.dataset.del + '"?')) return;
      delete a[b.dataset.del];
      try { localStorage.setItem('forge-studio-saves', JSON.stringify(a)); openDialog(); }
      catch { closeModal(); log('Could not delete saved game.', 'warn'); }
    });
    $('mPaste').onclick = async () => {
      const m = /#L=([A-Za-z0-9_-]+)/.exec($('pasteLink').value);
      if (!m) { log('That doesn\'t look like a Forge Studio link.', 'warn'); return; }
      try { pushUndo(); level = cleanLevel(await decodeLevel(m[1])); afterLoad(); closeModal(); log('Opened "' + level.name + '" from a link'); } catch (e) { log('Could not open that link.', 'warn'); }
    };
  }
  async function encodeLevel(l) {
    const slim = { v: 1, name: l.name, sky: l.sky, world:l.world, parts: l.parts.map((p) => { const o = { n: p.name, s: p.shape[0], p: p.pos, z: p.size, c: p.color.slice(1), m: p.material[0], t: p.type }; if (!p.collide) o.x = 0; if (p.move.some((v) => v)) { o.mv = p.move; o.mt = p.moveTime; } if (p.spin) o.sp = p.spinSpeed; return o; }) };
    const bytes = new TextEncoder().encode(JSON.stringify(slim));
    const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const buf = new Uint8Array(await new Response(cs).arrayBuffer());
    let s = ''; for (const b of buf) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function decodeLevel(code) {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/')), bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const slim = JSON.parse(await new Response(ds).text());
    const SH = { b: 'block', s: 'sphere', c: 'cylinder' }, MT = { p: 'plastic', n: 'neon', c: 'checker', g: 'glass' };
    return { v: 1, name: slim.name, sky: slim.sky, world:slim.world, parts: (slim.parts || []).map((o) => ({ name: o.n, shape: SH[o.s] || 'block', pos: o.p, size: o.z, color: '#' + o.c, material: MT[o.m] || 'plastic', type: o.t, collide: o.x !== 0, move: o.mv || [0, 0, 0], moveTime: o.mt || 4, spin: !!o.sp, spinSpeed: o.sp || 1.5 })) };
  }
  window.ForgeStudioCodec = { encodeLevel, decodeLevel };
  async function share() {
    try {
      const code = await encodeLevel(level);
      const url = location.href.replace(/studio\.html.*$/, 'play-level.html') + '#L=' + code;
      modal(`<h2>🔗 Share your game</h2><p>Anyone with this link can play <b>${esc(level.name)}</b>:</p><textarea id="shareUrl" readonly>${esc(url)}</textarea>
        <p style="color:var(--soft)">${url.length > 7000 ? '⚠️ This game is very big, so the link is long. It may not work in every app.' : 'Tip: change your game and share again to update the link.'}</p>
        <div class="btns"><button class="btn ghost" id="mClose">Close</button><button class="btn ghost" id="mOpen">Try it</button><button class="btn" id="mCopy">Copy link</button></div>`);
      $('mClose').onclick = closeModal; $('mOpen').onclick = () => window.open(url, '_blank');
      $('mCopy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(url).then(() => log('🔗 Link copied!', 'ok')); $('shareUrl').select(); };
      log('Made a share link (' + url.length + ' characters).', 'ok');
    } catch (e) { log('Sharing needs a newer browser.', 'warn'); }
  }
  async function exportGame() {
    try {
      const [forge, rt] = await Promise.all([fetch('engine/forge.js').then((r) => r.text()), fetch('studio-runtime.js').then((r) => r.text())]);
      const title = level.name.replace(/[<>&"]/g, '');
      const game = `// ${title}, made in Forge Studio with Forge Engine.\nconst LEVEL = ${JSON.stringify(level)};\n\nconst canvas = document.getElementById('view');\nconst engine = new Forge.Engine(canvas);\nconst scene = engine.scene;\nconst overlay = document.getElementById('overlay');\nlet game = null;\noverlay.addEventListener('click', () => {\n  overlay.hidden = true;\n  engine.input.lockPointer();\n  if (!game) game = ForgeStudioRuntime.start(engine, LEVEL);\n});\naddEventListener('keydown', (e) => { if (e.code === 'Escape') overlay.hidden = false; });\nscene.camera.position = [0, 8, 20];\nForgeStudioRuntime.applySky(scene, LEVEL.sky);\nengine.start();\n`;
      const html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<style>html,body{margin:0;height:100%;overflow:hidden;background:#000;font-family:system-ui,sans-serif}#view{display:block;width:100vw;height:100vh}#overlay{position:fixed;inset:0;display:grid;place-items:center;background:#0008;color:#fff;text-align:center;cursor:pointer}#overlay[hidden]{display:none}#overlay h1{font-size:44px;margin:0 0 8px}</style>\n</head>\n<body>\n<canvas id="view"></canvas>\n<div id="overlay"><div><h1>${title}</h1><p>Click to play · W A S D move · Space jump · Esc pause</p><small>Made in Forge Studio</small></div></div>\n<script src="forge.js"></script>\n<script src="studio-runtime.js"></script>\n<script src="game.js"></script>\n</body>\n</html>\n`;
      const folder = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'my-game';
      const blob = ForgeGameMaker.zip([[folder + '/index.html', html], [folder + '/game.js', game], [folder + '/forge.js', forge], [folder + '/studio-runtime.js', rt]]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = folder + '.zip'; a.click();
      log('📦 Exported ' + folder + '.zip: a real Forge Engine game. Submit it on the Make a game page to put it on Forge Arcade!', 'ok');
    } catch (e) { log('Export failed: ' + e.message, 'warn'); }
  }

  // ---------------------------------------------------------------
  // Ribbon wiring
  // ---------------------------------------------------------------
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== b.dataset.tab; });
  }));
  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => addPart(b.dataset.add)));
  const ACTS = { rotate, dup: duplicate, del: deleteSel, undo: doUndo, redo: doRedo, focus: focusSel, play: startPlay, stop: stopPlay,
    new: () => { if (!confirm('Start a new game? Save first if you want to keep this one.')) return; pushUndo(); level = newLevel(); afterLoad(); log('New game'); },
    open: openDialog, save: saveAs, share, export: exportGame,
    submit: () => { log('To put your game on Forge Arcade: Export game, then send the zip on the Make a game page.', 'ok'); window.open('create.html#submit', '_blank'); } };
  document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => ACTS[b.dataset.act]()));
  $('playBtn').addEventListener('click', () => (mode === 'play' ? stopPlay() : startPlay()));
  const sw = $('swatches');
  for (const c of SWATCHES) { const b = document.createElement('button'); b.style.background = c; b.title = c; b.addEventListener('click', () => setColor(c)); sw.appendChild(b); }
  $('matSel').addEventListener('change', (e) => { const p = byId(selId); if (!p) return; pushUndo(); p.material = e.target.value; syncPart(p); drawProps(); changed(); });
  $('snapSel').addEventListener('change', (e) => { snap = +e.target.value; });
  $('skySel').addEventListener('change', (e) => { pushUndo(); level.sky = e.target.value; RT.applySky(scene, level.sky); drawProps(); changed(); });

  // ---------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------
  cam.position = [0, 13, 26]; cam.yaw = 0; cam.pitch = -0.42;
  $('skySel').value = level.sky;
  rebuild(); drawAll();
  engine.start();
  log('Welcome to Forge Studio! Add parts from the HOME tab, then press ▶ Play to test.', 'ok');
  window.__studio = { get level() { return level; }, select, addPart, setTool, startPlay, stopPlay, encodeLevel, rotate, get mode() { return mode; } };
})();
