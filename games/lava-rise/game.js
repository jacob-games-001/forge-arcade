// LAVA RISE — climb the spiral tower before the lava catches you. Made with Forge Engine.
const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
const { Mesh, Audio, Vec3 } = Forge;

// ---- Difficulty modes ----
const MODES = {
  easy:   { label: 'Easy',   headStart: 8, lavaSpeed: 0.35, speedUp: 0.007, towerHeight: 100, size: 3.2, smallChance: 0,    moverEvery: 0, stepMin: 1.0,  stepMax: 1.15 },
  normal: { label: 'Normal', headStart: 4, lavaSpeed: 0.55, speedUp: 0.012, towerHeight: 160, size: 2.8, smallChance: 0.25, moverEvery: 9, stepMin: 1.05, stepMax: 1.3 },
  hard:   { label: 'Hard',   headStart: 2, lavaSpeed: 0.8,  speedUp: 0.018, towerHeight: 200, size: 2.6, smallChance: 0.45, moverEvery: 5, stepMin: 1.15, stepMax: 1.35 },
};

scene.fogColor = [0.28, 0.1, 0.08];
scene.fogDensity = 0.022;
scene.ambient = [0.5, 0.3, 0.28];
scene.light = { direction: [-0.3, -1, 0.2], color: [1, 0.6, 0.4] };

let mode = null, cfg = null;
let rnd = Math.random;   // the tower's random numbers (shared in multiplayer)
let lava, lavaGlow, player, controls;
let jumpBoost = 1, lavaBoost = 1;   // boosts from the Forge Arcade shop (Solo only)
Forge.Arcade.onItems((items) => {
  if (!Forge.Multiplayer.active && items.activeBoost === 'boost-super-jump') jumpBoost = 1.3;
  if (!Forge.Multiplayer.active && items.activeBoost === 'boost-lava-slow') lavaBoost = 0.7;
});
let lavaTop = -3;

// Embers drifting up out of the lava
class Ember extends Forge.Component {
  update(dt) {
    const e = this.entity;
    e.position[1] += 2 * dt;
    if (e.position[1] > lavaTop + 25) e.position = [Math.random() * 40 - 20, lavaTop, Math.random() * 40 - 20];
  }
}

function build(c) {
  // Tower
  scene.spawn({ mesh: Mesh.shared.box, position: [0, c.towerHeight / 2 - 10, 0], scale: [3, c.towerHeight + 20, 3], color: [0.25, 0.2, 0.22], checker: 1.5, solid: true });
  scene.spawn({ mesh: Mesh.shared.box, position: [7, -0.5, 0], scale: [5, 1, 5], color: [0.45, 0.42, 0.45], checker: 1, solid: true });

  // Spiral of platforms
  let angle = 0, height = 0, count = 0;
  while (height < c.towerHeight) {
    count++;
    angle += 0.55 + rnd() * 0.15;
    height += c.stepMin + rnd() * (c.stepMax - c.stepMin);
    const r = 6.5 + rnd() * 1.2;
    const x = Math.cos(angle) * r, z = Math.sin(angle) * r;
    const small = count > 15 && rnd() < c.smallChance;
    const size = small ? 1.8 : c.size;
    const color = Vec3.lerp([0.5, 0.48, 0.5], [0.35, 0.55, 0.85], Math.min(1, height / c.towerHeight));
    const p = scene.spawn({ mesh: Mesh.shared.box, position: [x, height - 0.4, z], scale: [size, 0.8, size], color, checker: 1, solid: true });
    if (c.moverEvery && count > 25 && count % c.moverEvery === 0) {
      const out = Vec3.scale([Math.cos(angle), 0, Math.sin(angle)], 2.5);
      p.color = [0.95, 0.6, 0.25];
      p.add(new Forge.Mover(p.position, Vec3.add(p.position, out), 3.5));
    }
    if (count % 20 === 0) {
      scene.spawn({ mesh: Mesh.shared.box, position: [x, height + 0.4, z], scale: [0.3, 0.8, 0.3], color: [1, 0.9, 0.4], emissive: 1 });
    }
  }
  // Crown at the top
  scene.spawn({ mesh: Mesh.shared.box, position: [0, height + 0.6, 0], scale: [6, 1, 6], color: [1, 0.85, 0.3], emissive: 0.4, solid: true, tags: ['crown'] });

  // Lava
  lava = scene.spawn({ mesh: Mesh.shared.box, position: [0, -6, 0], scale: [200, 10, 200], color: [1, 0.35, 0.08], emissive: 0.9 });
  lavaGlow = scene.spawn({ mesh: Mesh.shared.box, position: [0, -1, 0], scale: [200, 0.1, 200], color: [1, 0.7, 0.2], emissive: 1, opacity: 0.35 });
  for (let i = 0; i < 40; i++) {
    scene.spawn({ mesh: Mesh.shared.box, position: [Math.random() * 40 - 20, Math.random() * 25 - 3, Math.random() * 40 - 20], scale: [0.12, 0.12, 0.12], color: [1, 0.6, 0.2], emissive: 1 })
      .add(new Ember());
  }

  // Player
  player = scene.spawn({ position: [7, 1, 0] });
  controls = player.add(new Forge.FirstPersonController(engine.input, {
    fallLimit: -1000, // the lava decides when you lose, not falling
    onJump: () => Audio.tone({ freq: 300, to: 600, duration: 0.1, type: 'triangle', volume: 0.5 }),
  }));
  scene.camera.position = [7, 1.65, 0];
  scene.camera.yaw = Math.PI + 0.3; // face the first steps
  scene.camera.pitch = 0.25;
}

// ---- Rules ----
let time = 0, best = 0, highest = 0, over = false, rumble = 0;
const hud = document.getElementById('hud');

engine.onUpdate = (dt) => {
  if (over || !mode) return;
  time += dt;
  const speed = (time < cfg.headStart ? 0 : cfg.lavaSpeed + time * cfg.speedUp) * lavaBoost;
  controls.jumpSpeed = 9 * jumpBoost;
  lavaTop += speed * dt;
  lava.position[1] = lavaTop - 5;
  lavaGlow.position[1] = lavaTop + 0.05;

  highest = Math.max(highest, Math.floor(player.position[1]));
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: highest });
  const gap = player.position[1] - 0.9 - lavaTop;
  hud.textContent = `${cfg.label} · Height ${highest}m\nlava ${Math.max(0, gap).toFixed(1)}m below`;

  rumble -= dt;
  if (gap < 4 && rumble <= 0) {
    Audio.tone({ freq: 70, to: 50, duration: 0.25, type: 'sawtooth', volume: 0.25 });
    rumble = 0.5;
  }
  if (controls.grounded && controls.ground.tags.has('crown')) Forge.Arcade.earn(50, 'summit');
  if (controls.grounded && controls.ground.tags.has('crown')) return finish(`You reached the summit in ${time.toFixed(1)}s!`);
  if (gap < 0) {
    Audio.tone({ freq: 300, to: 60, duration: 0.6, type: 'square', volume: 0.4 });
    finish(`The lava got you at ${highest}m`);
  }
};

function finish(title) {
  Forge.Arcade.earn(Math.floor(highest / 4), 'height');
  over = true;
  if (MP.active) {
    const summit = /summit/.test(title);
    MP.finish(summit ? 100000 - Math.round(time * 10) : highest, summit ? `summit in ${time.toFixed(1)}s` : `${highest}m`, 'higher');
    if (document.exitPointerLock) document.exitPointerLock();
    return;
  }
  const key = 'lava-rise-best-' + mode;
  try { best = +localStorage.getItem(key) || 0; } catch (e) { /* storage blocked */ }
  const newBest = highest > best;
  if (newBest) { best = highest; try { localStorage.setItem(key, best); } catch (e) { /* ignore */ } }
  show(title, `${cfg.label} mode · ${newBest ? 'New best!' : 'Best: ' + best + 'm'} · click to play again`);
}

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
  if (over) return location.reload();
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
  if (!document.pointerLockElement && overlay.hidden && !over && mode) show('Paused', 'Click to keep climbing');
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden && mode) show('Paused', 'Click to keep climbing');
});

// ---- Multiplayer: everyone climbs the same tower (shared seed) and races to the top ----
const MP = Forge.Multiplayer;
MP.on('start', () => {
  mode = MP.mode || 'normal';
  cfg = MODES[mode];
  rnd = MP.random;          // same tower for everyone in the room
  build(cfg);
  rnd = Math.random;
  modeButtons.hidden = true;
  overlay.hidden = true;
  MP.ghosts(scene);
  MP.scoreboard('Height', (s) => s.score + 'm');
  MP.waitForStart(() => { engine.paused = false; });
});

engine.paused = true;
engine.start();
