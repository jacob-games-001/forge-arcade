// MAZE ESCAPE — a new random maze every game. Find the green light. Made with Forge Engine.
const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
const { Mesh, Physics, Audio, Component } = Forge;
// Touch screens: joystick to walk, swipe to look, plus Sprint and Map buttons
if (engine.input.touch) engine.input.setTouchControls({ stick: 'move', look: true, buttons: [{ label: 'Sprint', key: 'ShiftLeft' }, { label: 'Map', key: 'KeyM' }] });

// ---- Difficulty modes ----
const MODES = {
  easy:   { label: 'Easy',   rooms: 7,  fog: 0.035, compass: true,  map: true  },
  normal: { label: 'Normal', rooms: 10, fog: 0.04,  compass: true,  map: true  },
  hard:   { label: 'Hard',   rooms: 14, fog: 0.055, compass: false, map: false },
};

scene.fogColor = [0.07, 0.08, 0.12];
scene.fogDensity = 0.04;
scene.ambient = [0.32, 0.33, 0.42];
scene.light = { direction: [-0.3, -1, -0.5], color: [0.6, 0.62, 0.8] };

const S = 3;             // world size of one grid square
const H = 3.2;           // wall height
let R = Math.random;   // the maze's random numbers (shared in multiplayer)
const rand = (a, b) => a + R() * (b - a);
const pick = (list) => list[Math.floor(R() * list.length)];
const STONE = [[0.44, 0.42, 0.46], [0.4, 0.39, 0.44], [0.47, 0.44, 0.42]];
const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

let mode = null, cfg = null;
let W = 0, grid = [], seen = [], ex = 0, ez = 0, player = null, controls = null;
const isOpen = (x, z) => x >= 0 && z >= 0 && x < W && z < W && grid[x][z] === 0;

class Flicker extends Component {
  constructor() { super(); this.t = Math.random() * 10; }
  start() { this.base = [...this.entity.scale]; }
  update(dt) {
    this.t += dt * 12;
    const k = 0.85 + Math.sin(this.t) * 0.08 + Math.sin(this.t * 2.7) * 0.07;
    this.entity.scale = [this.base[0] * k, this.base[1] * (k + 0.1), this.base[2] * k];
  }
}

function build(c) {
  scene.fogDensity = c.fog;
  W = c.rooms * 2 + 1;

  // Random maze (recursive backtracker)
  grid = Array.from({ length: W }, () => Array(W).fill(1)); // 1 = wall, 0 = open
  seen = Array.from({ length: W }, () => Array(W).fill(false));
  const stack = [[1, 1]];
  grid[1][1] = 0;
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const options = [[2, 0], [-2, 0], [0, 2], [0, -2]]
      .map(([dx, dz]) => [x + dx, z + dz, dx, dz])
      .filter(([nx, nz]) => nx > 0 && nz > 0 && nx < W - 1 && nz < W - 1 && grid[nx][nz] === 1);
    if (!options.length) { stack.pop(); continue; }
    const [nx, nz, dx, dz] = pick(options);
    grid[x + dx / 2][z + dz / 2] = 0;
    grid[nx][nz] = 0;
    stack.push([nx, nz]);
  }

  R = Math.random;   // decorations don't need to match between players

  // Walls: long stone blocks with a lighter cap on top
  for (let z = 0; z < W; z++) {
    let x = 0;
    while (x < W) {
      if (grid[x][z] !== 1) { x++; continue; }
      const startX = x;
      while (x < W && grid[x][z] === 1) x++;
      const len = x - startX;
      const cx = (startX + len / 2 - 0.5) * S;
      scene.spawn({ mesh: Mesh.shared.box, position: [cx, H / 2, z * S], scale: [len * S, H, S], color: pick(STONE), checker: 0.8, solid: true });
      scene.spawn({ mesh: Mesh.shared.box, position: [cx, H + 0.12, z * S], scale: [len * S + 0.2, 0.24, S + 0.2], color: [0.58, 0.56, 0.58] });
    }
  }
  scene.spawn({ mesh: Mesh.shared.box, position: [(W / 2 - 0.5) * S, -0.5, (W / 2 - 0.5) * S], scale: [W * S, 1, W * S], color: [0.26, 0.24, 0.24], checker: 1.5, solid: true });

  // Decorations, scaled to the maze size
  const openCells = [];
  for (let x = 1; x < W - 1; x++) for (let z = 1; z < W - 1; z++) if (isOpen(x, z)) openCells.push([x, z]);
  const amount = openCells.length / 180;

  for (let i = 0; i < 40 * amount; i++) { // wall torches
    const [x, z] = pick(openCells);
    const walls = dirs.filter(([dx, dz]) => !isOpen(x + dx, z + dz));
    if (!walls.length) continue;
    const [dx, dz] = pick(walls);
    const wx = x * S + dx * (S / 2 - 0.12), wz = z * S + dz * (S / 2 - 0.12);
    scene.spawn({ mesh: Mesh.shared.box, position: [wx, 1.75, wz], scale: [0.14, 0.5, 0.14], color: [0.25, 0.18, 0.12], rotation: [dz * 0.4, 0, -dx * 0.4] });
    scene.spawn({ mesh: Mesh.shared.sphere, position: [wx - dx * 0.1, 2.1, wz - dz * 0.1], scale: [0.22, 0.34, 0.22], color: [1, 0.62, 0.22], emissive: 1 }).add(new Flicker());
    scene.spawn({ mesh: Mesh.shared.sphere, position: [wx - dx * 0.1, 2.1, wz - dz * 0.1], scale: [0.9, 0.9, 0.9], color: [1, 0.55, 0.2], emissive: 1, opacity: 0.18 });
  }
  for (let i = 0; i < 70 * amount; i++) { // moss and rubble
    const [x, z] = pick(openCells);
    const px = x * S + rand(-1, 1), pz = z * S + rand(-1, 1);
    if (Math.random() < 0.5) {
      scene.spawn({ mesh: Mesh.shared.box, position: [px, 0.01, pz], scale: [rand(0.6, 1.6), 0.02, rand(0.6, 1.6)], rotation: [0, rand(0, 3), 0], color: [0.25, 0.42, 0.22] });
    } else {
      const s = rand(0.12, 0.3);
      scene.spawn({ mesh: Mesh.shared.box, position: [px, s / 2, pz], scale: [s, s, s * 1.3], rotation: [0, rand(0, 3), 0], color: pick(STONE) });
    }
  }
  for (let i = 0; i < 30 * amount; i++) { // hanging vines
    const [x, z] = pick(openCells);
    const walls = dirs.filter(([dx, dz]) => !isOpen(x + dx, z + dz));
    if (!walls.length) continue;
    const [dx, dz] = pick(walls);
    const len = rand(0.8, 2);
    scene.spawn({
      mesh: Mesh.shared.box,
      position: [x * S + dx * (S / 2 - 0.03) + (dz ? rand(-1, 1) : 0), H - len / 2, z * S + dz * (S / 2 - 0.03) + (dx ? rand(-1, 1) : 0)],
      scale: [dx ? 0.04 : 0.25, len, dz ? 0.04 : 0.25],
      color: [0.22, 0.48, 0.2],
    });
  }

  // Exit: glowing archway with a light beam
  ex = (W - 2) * S;
  ez = (W - 2) * S;
  scene.spawn({ mesh: Mesh.shared.box, position: [ex, 0.05, ez], scale: [2.4, 0.1, 2.4], color: [0.3, 1, 0.5], emissive: 1, tags: ['exit'], collider: { half: [1.2, 1, 1.2] } });
  for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    scene.spawn({ mesh: Mesh.shared.box, position: [ex + ox * 1.15, 1.3, ez + oz * 1.15], scale: [0.25, 2.6, 0.25], color: [0.55, 0.9, 0.65], emissive: 0.6 });
  }
  scene.spawn({ mesh: Mesh.shared.box, position: [ex, 25, ez], scale: [1.2, 50, 1.2], color: [0.45, 1, 0.6], emissive: 1, opacity: 0.45 });
  scene.spawn({ mesh: Mesh.shared.box, position: [ex, 25, ez], scale: [2.6, 50, 2.6], color: [0.45, 1, 0.6], emissive: 1, opacity: 0.15 });

  // Player
  player = scene.spawn({ position: [S, 1, S] });
  controls = player.add(new Forge.FirstPersonController(engine.input, { speed: 5.5, sprintSpeed: 8.5 }));
  scene.camera.position = [S, 1.65, S];
  scene.camera.yaw = isOpen(2, 1) ? Math.PI / 2 : Math.PI; // face the open corridor

  // HUD extras for this mode
  const boosted = mapBoost && !Forge.Multiplayer.active;   // Maze Map boost from the Forge Arcade shop
  compass.style.display = c.compass || boosted ? '' : 'none';
  map.width = map.height = W * 8;
  showMap = c.map || boosted;
  map.style.display = mapHint.style.display = showMap ? '' : 'none';
}

// ---- HUD: compass arrow + mini map that fills in as you explore ----
const hud = document.getElementById('hud');
const css = document.createElement('style');
css.textContent = `
  #compass { position: fixed; top: 12px; left: 50%; width: 64px; height: 64px; margin-left: -32px; pointer-events: none; }
  #compass svg { width: 100%; height: 100%; filter: drop-shadow(0 2px 3px #000); transition: transform .08s linear; }
  #map { position: fixed; right: 14px; top: 14px; width: 168px; height: 168px; background: #000a; border: 2px solid #ffffff55; border-radius: 8px; image-rendering: pixelated; pointer-events: none; }
  #maphint { position: fixed; right: 16px; top: 188px; color: #fffa; font-size: 12px; pointer-events: none; }
  @media (orientation: portrait) and (max-width: 600px) {   /* upright phones: smaller map, compass below the text */
    #map { width: 112px; height: 112px; } #maphint { display: none; }
    #compass { top: 70px; left: 16px; margin-left: 0; width: 52px; height: 52px; }
  }`;
document.head.appendChild(css);
const compass = document.createElement('div');
compass.id = 'compass';
compass.style.display = 'none';
compass.innerHTML = '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="#0008" stroke="#7dffa0" stroke-width="3"/><path d="M32 8 L44 38 L32 31 L20 38 Z" fill="#7dffa0"/></svg>';
document.body.appendChild(compass);
const map = document.createElement('canvas');
map.id = 'map';
map.style.display = 'none';
document.body.appendChild(map);
const mapHint = document.createElement('div');
mapHint.id = 'maphint';
mapHint.style.display = 'none';
mapHint.textContent = 'M: hide map';
document.body.appendChild(mapHint);
const mctx = map.getContext('2d');
let showMap = false;
let mapBoost = false;
Forge.Arcade.onItems((items) => { if (items.activeBoost === 'boost-maze-map') mapBoost = true; });

function drawMap() {
  const c = 8;
  mctx.clearRect(0, 0, map.width, map.height);
  for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) {
    if (!seen[x][z]) continue;
    mctx.fillStyle = grid[x][z] ? '#8a8794' : '#2b2a30';
    mctx.fillRect(x * c, z * c, c, c);
  }
  mctx.fillStyle = '#7dffa0';
  mctx.fillRect((W - 2) * c + 1, (W - 2) * c + 1, c - 2, c - 2);
  mctx.save();
  mctx.translate((player.position[0] / S + 0.5) * c, (player.position[2] / S + 0.5) * c);
  mctx.rotate(scene.camera.yaw);
  mctx.fillStyle = '#ffd23a';
  mctx.beginPath(); mctx.moveTo(0, -6); mctx.lineTo(4, 4); mctx.lineTo(-4, 4); mctx.closePath(); mctx.fill();
  mctx.restore();
}

// Glowing breadcrumbs mark where you've already been
const crumbs = [];
let lastCrumb = [S, S];
function dropCrumb() {
  const c = scene.spawn({ mesh: Mesh.shared.sphere, position: [player.position[0], 0.05, player.position[2]], scale: [0.18, 0.06, 0.18], color: [0.4, 0.7, 1], emissive: 1 });
  crumbs.push(c);
  if (crumbs.length > 250) crumbs.shift().destroy();
}

// ---- Rules ----
let time = 0, done = false, stepTimer = 0;

engine.onUpdate = (dt) => {
  if (done || !mode) return;
  time += dt;
  const dx = ex - player.position[0], dz = ez - player.position[2];
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: Math.round(Math.hypot(dx, dz)) });
  hud.textContent = cfg.compass ? `${cfg.label} · ${time.toFixed(1)}s\nexit ${Math.round(Math.hypot(dx, dz))}m away` : `${cfg.label} · ${time.toFixed(1)}s`;

  if (cfg.compass) compass.firstChild.style.transform = `rotate(${Math.atan2(dx, -dz) - scene.camera.yaw}rad)`;

  if (cfg.map) {
    const gx = Math.round(player.position[0] / S), gz = Math.round(player.position[2] / S);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      if (gx + ox >= 0 && gz + oz >= 0 && gx + ox < W && gz + oz < W) seen[gx + ox][gz + oz] = true;
    }
    if (engine.input.wasPressed('KeyM')) {
      showMap = !showMap;
      map.style.display = showMap ? '' : 'none';
      mapHint.textContent = showMap ? 'M: hide map' : 'M: show map';
    }
    if (showMap) drawMap();
  }

  if (Math.hypot(player.position[0] - lastCrumb[0], player.position[2] - lastCrumb[1]) > 1.6) {
    lastCrumb = [player.position[0], player.position[2]];
    dropCrumb();
  }

  const moving = Math.hypot(controls.velocity[0], controls.velocity[2]) > 1;
  stepTimer -= dt;
  if (moving && controls.grounded && stepTimer <= 0) {
    Audio.tone({ freq: 90 + Math.random() * 20, duration: 0.05, type: 'sine', volume: 0.25 });
    stepTimer = 0.38;
  }

  if (Physics.overlapping(player, scene, 'exit').length) {
    done = true;
    Forge.Arcade.earn({ easy: 15, normal: 25, hard: 40 }[mode], 'escaped');
    if (MP.active) { MP.finish(time, `${time.toFixed(1)}s`, 'lower'); if (document.exitPointerLock) document.exitPointerLock(); return; }
    const key = 'maze-escape-best-' + mode;
    let best = 0;
    try { best = +localStorage.getItem(key) || 0; } catch (e) { /* storage blocked */ }
    if (!best || time < best) { best = time; try { localStorage.setItem(key, best); } catch (e) { /* ignore */ } }
    Audio.tone({ freq: 523, duration: 0.15, type: 'triangle' });
    setTimeout(() => Audio.tone({ freq: 659, duration: 0.15, type: 'triangle' }), 150);
    setTimeout(() => Audio.tone({ freq: 1047, duration: 0.4, type: 'triangle' }), 300);
    show('You escaped!', `${cfg.label} · ${time.toFixed(1)} seconds · best ${best.toFixed(1)}s · click for a new maze`);
  }
};

// ---- Start / pause screen ----
const overlay = document.getElementById('overlay');
const modeButtons = overlay.querySelector('.modes');
function show(title, text) {
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  modeButtons.hidden = true;
  overlay.hidden = false;
  engine.paused = true;
  if (document.exitPointerLock) document.exitPointerLock();
}
overlay.addEventListener('click', (e) => {
  if (done) return location.reload();
  if (!mode) {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return; // pick a difficulty first
    mode = btn.dataset.mode;
    cfg = MODES[mode];
    build(cfg);
    modeButtons.hidden = true;
  }
  overlay.hidden = true;
  engine.paused = false;
  engine.input.lockPointer();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && overlay.hidden && !done && mode) show('Paused', 'Click to keep playing');
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden && mode) show('Paused', 'Click to keep playing');
});

// ---- Multiplayer: everyone gets the same maze (shared seed) and races to the exit ----
const MP = Forge.Multiplayer;
MP.on('start', () => {
  mode = MP.mode || 'normal';
  cfg = MODES[mode];
  R = MP.random;            // same maze for everyone in the room
  build(cfg);
  modeButtons.hidden = true;
  overlay.hidden = true;
  MP.ghosts(scene);
  MP.scoreboard('To the exit', (s) => s.score + 'm');
  MP.waitForStart(() => { engine.paused = false; });
});

engine.paused = true;
engine.start();
