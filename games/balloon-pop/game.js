// BALLOON POP — pop as many balloons as you can in 60 seconds. Made with Forge Engine.
const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
const input = engine.input;
const { Mesh, Physics, Audio, Component, Vec3 } = Forge;
// Touch screens: swipe to aim, tap Pop to fire
if (input.touch) input.setTouchControls({ stick: false, look: true, buttons: [{ label: 'Pop', key: 'Space' }] });

scene.fogColor = [0.36, 0.25, 0.5];
scene.fogDensity = 0.018;
scene.ambient = [0.55, 0.45, 0.65];
scene.light = { direction: [-0.3, -1, 0.4], color: [1, 0.85, 0.75] };

const COLORS = [[0.95, 0.25, 0.3], [0.25, 0.6, 0.95], [0.3, 0.85, 0.4], [0.75, 0.35, 0.95], [1, 0.55, 0.2]];
const GAME_TIME = 60;

// ---- Carnival booth ----
scene.spawn({ mesh: Mesh.shared.box, position: [0, -0.5, -14], scale: [40, 1, 34], color: [0.32, 0.55, 0.3], checker: 2 });
scene.spawn({ mesh: Mesh.shared.box, position: [0, 0.6, -1.5], scale: [6, 1.2, 0.6], color: [0.85, 0.2, 0.25] });   // counter
for (let i = -2; i <= 2; i++) {
  scene.spawn({ mesh: Mesh.shared.box, position: [i * 1.2, 0.61, -1.19], scale: [0.6, 1.2, 0.02], color: [1, 0.95, 0.9] }); // stripes
}
for (const x of [-3.2, 3.2]) {
  scene.spawn({ mesh: Mesh.shared.box, position: [x, 2, -1.5], scale: [0.25, 4, 0.25], color: [0.9, 0.85, 0.8] });
}
scene.spawn({ mesh: Mesh.shared.box, position: [0, 4.1, -1.5], scale: [7, 0.4, 1.2], color: [0.95, 0.75, 0.2] }); // sign
// Back wall + string lights
scene.spawn({ mesh: Mesh.shared.box, position: [0, 4, -30], scale: [40, 10, 1], color: [0.25, 0.18, 0.4] });
for (let i = 0; i < 24; i++) {
  scene.spawn({ mesh: Mesh.shared.sphere, position: [-18 + i * 1.55, 8.4 + Math.sin(i * 0.8) * 0.3, -29.3], scale: [0.35, 0.35, 0.35], color: COLORS[i % COLORS.length], emissive: 1 });
}

// ---- Balloons ----
class Balloon extends Component {
  constructor(speed, value) { super(); this.speed = speed; this.value = value; this.phase = Math.random() * 6; }
  start() {
    const e = this.entity;
    this.string = scene.spawn({ mesh: Mesh.shared.box, scale: [0.03, 1.2, 0.03], color: [0.9, 0.9, 0.9] });
    this.baseX = e.position[0];
  }
  update(dt) {
    const e = this.entity;
    e.position[1] += this.speed * dt;
    e.position[0] = this.baseX + Math.sin(scene.time * 1.3 + this.phase) * 0.6;
    this.string.position = [e.position[0], e.position[1] - e.scale[1] / 2 - 0.6, e.position[2]];
    if (e.position[1] > 16) e.destroy();
  }
  onDestroy() { this.string.destroy(); }
}

let rnd = Math.random;   // balloon random numbers (shared in multiplayer, so everyone gets the same balloons)
function spawnBalloon() {
  const golden = rnd() < 0.12;
  const s = golden ? 0.8 : 1 + rnd() * 0.3;
  const b = scene.spawn({
    mesh: Mesh.shared.sphere,
    position: [rnd() * 22 - 11, -2, -8 - rnd() * 16],
    scale: [s, s * 1.2, s],
    color: golden ? [1, 0.82, 0.2] : COLORS[Math.floor(rnd() * COLORS.length)],
    emissive: golden ? 0.5 : 0.15,
    tags: ['balloon'],
  });
  const speed = (golden ? 3.2 : 1.6 + rnd() * 1.2) * (1 + (GAME_TIME - timeLeft) / 60);
  b.add(new Balloon(speed, golden ? 5 : 1));
}

class Confetti extends Component {
  constructor(v) { super(); this.v = v; this.life = 0.8; }
  update(dt) {
    const e = this.entity;
    this.v[1] -= 6 * dt;
    e.position = Vec3.add(e.position, Vec3.scale(this.v, dt));
    e.rotation[0] += 8 * dt;
    this.life -= dt;
    if (this.life <= 0) e.destroy();
  }
}
function pop(b) {
  for (let i = 0; i < 14; i++) {
    const p = scene.spawn({ mesh: Mesh.shared.box, position: [...b.position], scale: [0.12, 0.12, 0.02], color: b.color, emissive: 0.8 });
    p.add(new Confetti([Math.random() * 6 - 3, Math.random() * 5, Math.random() * 6 - 3]));
  }
  b.destroy();
}

// ---- Game state ----
let score = 0, timeLeft = GAME_TIME, spawnTimer = 0, playing = false, finished = false;
// Extra Time boost from the Forge Arcade shop (Solo only)
Forge.Arcade.onItems((items) => { if (items.activeBoost === 'boost-extra-time' && !Forge.Multiplayer.active && !playing) timeLeft = GAME_TIME + 15; });
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
let best = 0;
try { best = +localStorage.getItem('balloon-pop-best') || 0; } catch (e) { /* storage blocked */ }

scene.camera.position = [0, 1.7, 0];
scene.camera.pitch = 0.12;

engine.onUpdate = (dt) => {
  if (!playing) return;
  const [mx, my] = input.consumeMouse();
  const cam = scene.camera;
  cam.yaw = Math.max(-1.1, Math.min(1.1, cam.yaw + mx * 0.0025 + input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']) * 1.8 * dt));
  cam.pitch = Math.max(-0.3, Math.min(1.2, cam.pitch - my * 0.0025 + input.axis(['ArrowDown', 'KeyS'], ['ArrowUp', 'KeyW']) * 1.5 * dt));

  if (input.wasClicked(0) || input.wasPressed('Space')) {
    const hit = Physics.raycast(cam.position, cam.forward(), 80, scene, (e) => e.tags.has('balloon'));
    if (hit) {
      const v = hit.entity.get(Balloon).value;
      score += v;
      pop(hit.entity);
      Audio.tone({ freq: v > 1 ? 900 : 500 + Math.random() * 200, to: 120, duration: 0.12, type: 'square', volume: 0.5 });
      if (v > 1) Audio.tone({ freq: 1200, to: 1800, duration: 0.2, type: 'triangle', volume: 0.4 });
    } else {
      Audio.tone({ freq: 180, to: 140, duration: 0.05, type: 'sine', volume: 0.3 });
    }
  }

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnBalloon();
    spawnTimer = Math.max(0.25, 0.7 - (GAME_TIME - timeLeft) * 0.008);
  }
  timeLeft -= dt;
  if (timeLeft <= 0) endGame();
  hud.textContent = `Score ${score}   ·   ${Math.ceil(Math.max(0, timeLeft))}s`;
};

function show(title, text) {
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  overlay.hidden = false;
  engine.paused = true;
  if (document.exitPointerLock) document.exitPointerLock();
}
function endGame() {
  playing = false;
  finished = true;
  Forge.Arcade.earn(Math.floor(score / 10), 'score');
  if (Forge.Multiplayer.active) { Forge.Multiplayer.finish(score, `${score} points`, 'higher'); if (document.exitPointerLock) document.exitPointerLock(); return; }
  if (score > best) { best = score; try { localStorage.setItem('balloon-pop-best', best); } catch (e) { /* ignore */ } }
  Audio.tone({ freq: 523, duration: 0.15, type: 'triangle' });
  setTimeout(() => Audio.tone({ freq: 784, duration: 0.3, type: 'triangle' }), 150);
  show(`${score} points!`, `Best: ${best} · click to play again`);
}
overlay.addEventListener('click', () => {
  if (finished) return location.reload();
  overlay.hidden = true;
  playing = true;
  engine.paused = false;
  input.lockPointer();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && overlay.hidden && !finished) show('Paused', 'Click to keep playing');
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden) show('Paused', 'Click to keep playing');
});

// ---- Multiplayer: everyone gets the same balloons; highest score after 60 seconds wins ----
Forge.Multiplayer.on('start', () => {
  rnd = Forge.Multiplayer.random;
  overlay.hidden = true;
  Forge.Multiplayer.scoreboard('Score', (s) => String(s.score));
  Forge.Multiplayer.waitForStart(() => { playing = true; engine.paused = false; });
});
setInterval(() => { if (playing) Forge.Multiplayer.send({ score }, true); }, 300);

engine.paused = true;
engine.start();
