// PIXEL HIGHWAY — a top-down pixel-art highway racer. Made with Forge Engine.
// Uses Forge's 2D camera (camera.ortho) and pixel-art mode (pixelHeight).
const engine = new Forge.Engine(document.getElementById('view'), { pixelHeight: 200 });
const scene = engine.scene;
const input = engine.input;
const { Mesh, Physics, Audio, Component } = Forge;
// Touch screens: steer on the left, pedals on the right
if (input.touch) input.setTouchControls({ stick: false, look: false, left: [{ label: '◀', key: 'ArrowLeft' }, { label: '▶', key: 'ArrowRight' }], buttons: [{ label: 'Gas', key: 'ArrowUp' }, { label: 'Brake', key: 'ArrowDown' }] });

// ---- Colours: written as normal hex colours, converted for the renderer ----
const hex = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const C = {
  grass: hex('#3e8948'), grassDark: hex('#2a6a3a'), road: hex('#3a3a46'), roadEdge: hex('#2b2b35'),
  line: hex('#f4f4f4'), yellow: hex('#ffd23a'), curbRed: hex('#e43b44'), curbWhite: hex('#f4f4f4'),
  tree: hex('#1f5a32'), treeLight: hex('#3e8948'), treeTop: hex('#63c74d'), trunk: hex('#743f39'), rock: hex('#8b9bb4'), flower: hex('#feae34'),
  glass: hex('#9ad1f5'), glassDark: hex('#5a8fb8'), tyre: hex('#1a1a24'), outline: hex('#121218'), shadow: hex('#000000'),
  head: hex('#fff6c2'), tail: hex('#ff3030'), tailDim: hex('#8e2433'), brakeGlow: hex('#ff2a2a'), amber: hex('#ffa300'), coin: hex('#ffd23a'), coinDark: hex('#c98a10'), nitro: hex('#2ce8f5'), nitroDark: hex('#0a8ea8'),
  fire1: hex('#feae34'), fire2: hex('#e43b44'), smoke: hex('#5a6988'),
};
const CAR_COLORS = ['#e43b44', '#0099db', '#feae34', '#b55088', '#63c74d', '#f77622', '#c0cbdc', '#262b44'].map(hex);

// ---- Difficulty modes ----
const MODES = {
  easy:   { label: 'Easy',   maxSpeed: 22, trafficGap: 1.5,  trafficMin: 7, trafficMax: 11, laneChangers: 0.1,  brakers: 0.12, trucks: 0.1 },
  normal: { label: 'Normal', maxSpeed: 27, trafficGap: 1.0,  trafficMin: 8, trafficMax: 14, laneChangers: 0.25, brakers: 0.22, trucks: 0.2 },
  hard:   { label: 'Hard',   maxSpeed: 32, trafficGap: 0.65, trafficMin: 9, trafficMax: 17, laneChangers: 0.4,  brakers: 0.35, trucks: 0.3 },
};

// ---- Camera: flat, looking straight down, pixel-art resolution ----
const cam = scene.camera;
cam.ortho = 9;                  // 18 world units from top to bottom of the screen
cam.position = [0, 40, 0];
cam.yaw = 0;
cam.pitch = -Math.PI / 2;
cam.up = [0, 0, -1];            // the road goes "up" the screen
cam.near = 1;
cam.far = 100;
scene.fogDensity = 0;
scene.fogColor = C.grass;       // the background colour

const LANES = [-3.6, -1.2, 1.2, 3.6];
const ROAD_HALF = 4.8;
const VIEW_TOP = -14, VIEW_BOTTOM = 14, WRAP = 28;
const flat = (opts) => scene.spawn({ mesh: Mesh.shared.box, emissive: 1, ...opts });

// ---- The road and roadside (these scroll down to make it feel like driving) ----
const scrollers = [];   // { e, wrap } things that move with the road and loop around
flat({ position: [0, 0.05, 0], scale: [ROAD_HALF * 2, 0.1, 60], color: C.road });
for (const side of [-1, 1]) flat({ position: [side * (ROAD_HALF - 0.15), 0.12, 0], scale: [0.3, 0.1, 60], color: C.roadEdge });
for (let z = VIEW_TOP; z < VIEW_BOTTOM; z += 1) {
  for (const side of [-1, 1]) {
    const curb = flat({ position: [side * (ROAD_HALF + 0.4), 0.1, z], scale: [0.8, 0.1, 1], color: (z & 1) ? C.curbRed : C.curbWhite });
    scrollers.push({ e: curb, wrap: WRAP });
  }
}
for (let z = VIEW_TOP; z < VIEW_BOTTOM; z += 3.5) {
  for (const x of [-2.4, 2.4]) scrollers.push({ e: flat({ position: [x, 0.15, z], scale: [0.22, 0.1, 1.6], color: C.line }), wrap: WRAP });
  scrollers.push({ e: flat({ position: [0, 0.15, z], scale: [0.22, 0.1, 2.2], color: C.yellow }), wrap: WRAP });
}
// Grass texture stripes and scenery
for (let z = VIEW_TOP; z < VIEW_BOTTOM; z += 2) {
  for (const side of [-1, 1]) {
    scrollers.push({ e: flat({ position: [side * (ROAD_HALF + 6 + Math.random() * 10), 0.02, z], scale: [Math.random() * 3 + 1, 0.02, 0.4], color: C.grassDark }), wrap: WRAP });
  }
}
function tree(x, z) {
  const parts = [
    flat({ position: [x + 0.3, 0.3, z + 0.3], scale: [2, 0.1, 2], color: C.shadow, opacity: 0.25, emissive: 1 }),
    flat({ position: [x, 1, z], scale: [2, 0.2, 2], color: C.tree }),
    flat({ position: [x - 0.1, 1.2, z - 0.1], scale: [1.4, 0.2, 1.4], color: C.treeLight }),
    flat({ position: [x - 0.3, 1.4, z - 0.35], scale: [0.6, 0.2, 0.6], color: C.treeTop }),
  ];
  parts.forEach((e) => scrollers.push({ e, wrap: WRAP }));
}
for (let z = VIEW_TOP; z < VIEW_BOTTOM; z += 2.8) {
  for (const side of [-1, 1]) {
    const x = side * (ROAD_HALF + 2.2 + Math.random() * 12);
    const r = Math.random();
    if (r < 0.55) tree(x, z + Math.random());
    else if (r < 0.8) scrollers.push({ e: flat({ position: [x, 0.3, z], scale: [0.9, 0.2, 0.7], color: C.rock }), wrap: WRAP });
    else for (let k = 0; k < 3; k++) scrollers.push({ e: flat({ position: [x + k * 0.5, 0.2, z + (k % 2) * 0.4], scale: [0.3, 0.1, 0.3], color: C.flower }), wrap: WRAP });
  }
}

// ---- Cars, built from little boxes like pixel sprites ----
// Each car is a list of parts with offsets from the car's centre.
function buildCar(color, kind) {
  const L = kind === 'truck' ? 5 : 3, W = kind === 'truck' ? 1.9 : 1.6;
  const dark = color.map((c) => c * 0.55);
  const parts = [
    [0.25, -0.15, [W, 0.1, L], C.shadow, 0.3],      // drop shadow (under the car)
    [0, 0, [W + 0.22, 0.2, L + 0.22], C.outline],    // outline
    [0, 0.1, [W, 0.2, L], color, 1, 0, 'body'],       // body
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push([sx * (W / 2 + 0.05), 0.05, [0.28, 0.2, 0.7], C.tyre, 1, sz * (L / 2 - 0.75)]);
  if (kind === 'truck') {
    parts.push([0, 0.3, [W - 0.3, 0.1, 1.2], dark, 1, -L / 2 + 0.8]);                 // cab roof
    parts.push([0, 0.32, [W - 0.4, 0.1, 0.4], C.glass, 1, -L / 2 + 0.25]);            // windscreen
    parts.push([0, 0.3, [W - 0.1, 0.1, L - 1.8], hex('#c0cbdc'), 1, 0.7]);           // trailer top
    parts.push([0, 0.32, [W - 0.5, 0.1, 0.12], hex('#8b9bb4'), 1, 0.2]);             // trailer line
  } else {
    parts.push([0, 0.3, [W - 0.3, 0.1, 0.6], C.glass, 1, -0.5]);                       // windscreen
    parts.push([0, 0.3, [W - 0.3, 0.1, 0.95], dark, 1, 0.25, 'roof']);                 // roof
    parts.push([0, 0.3, [W - 0.3, 0.1, 0.35], C.glassDark, 1, 0.95]);                  // back window
  }
  for (const sx of [-1, 1]) {
    parts.push([sx * (W / 2 - 0.3), 0.25, [0.3, 0.1, 0.15], C.head, 1, -L / 2 + 0.05]);  // headlights
    parts.push([sx * (W / 2 - 0.3), 0.25, [0.3, 0.1, 0.12], C.tailDim, 1, L / 2 - 0.05, 'tail']);       // tail lights
    parts.push([sx * (W / 2 - 0.3), 0.24, [0.6, 0.1, 0.55], C.brakeGlow, 0.85, L / 2 + 0.25, 'glow']);    // brake glow
    for (const sz of [-1, 1]) parts.push([sx * (W / 2 + 0.05), 0.3, [0.42, 0.1, 0.42], C.amber, 1, sz * (L / 2 - 0.12), sx < 0 ? 'indL' : 'indR']);  // turn signals
  }
  return {
    kind, length: L, width: W, x: 0, z: 0, speed: 0, cruise: 0, lane: 0, targetX: 0, angle: 0, signal: 0, braking: false,
    parts: parts.map(([ox, oy, scale, col, op = 1, oz = 0, role = '']) => {
      const e = flat({ scale, color: col, opacity: op });
      if (role === 'glow' || role === 'indL' || role === 'indR') e.visible = false;
      return { e, ox, oy: 0.4 + oy, oz, role };
    }),
  };
}
function placeCar(car) {
  // turn every part around the car's centre by car.angle (cars tilt while changing lanes)
  const c = Math.cos(car.angle), s = Math.sin(car.angle);
  for (const p of car.parts) {
    p.e.position = [car.x + c * p.ox + s * p.oz, p.oy, car.z - s * p.ox + c * p.oz];
    p.e.rotation[1] = car.angle;
  }
}
// signal: -1 left, 1 right, 0 off. blinkOn: the indicator's on/off flash
function setLights(car, signal, braking, blinkOn) {
  for (const p of car.parts) {
    if (p.role === 'indL') p.e.visible = signal === -1 && blinkOn;
    else if (p.role === 'indR') p.e.visible = signal === 1 && blinkOn;
    else if (p.role === 'glow') p.e.visible = braking;
    else if (p.role === 'tail') p.e.color = braking ? C.tail : C.tailDim;
  }
}
function removeCar(car) { car.parts.forEach((p) => p.e.destroy()); }

// Player car with racing stripes
const player = buildCar(hex('#e43b44'), 'car');
player.parts.push({ e: flat({ scale: [0.25, 0.1, 3], color: C.line }), ox: -0.25, oy: 0.75, oz: 0 });
player.parts.push({ e: flat({ scale: [0.25, 0.1, 3], color: C.line }), ox: 0.25, oy: 0.75, oz: 0 });
player.x = LANES[2];
player.z = 5.6;
player.lane = -1;   // the player steers freely; traffic checks the player's position instead
// Car paint bought in the ForgeBucks Shop on Forge Arcade
Forge.Arcade.onItems((items) => {
  if (!items['pixel-highway-paint']) return;
  const paint = hex(items['pixel-highway-paint']);
  for (const p of player.parts) {
    if (p.role === 'body') p.e.color = paint;
    if (p.role === 'roof') p.e.color = paint.map((c) => c * 0.55);
  }
});
placeCar(player);
const flame = [flat({ scale: [0.5, 0.1, 0.6], color: C.fire1 }), flat({ scale: [0.3, 0.1, 0.9], color: C.nitro })];
flame.forEach((f) => { f.visible = false; });

// ---- Pickups ----
function makePickup(type, x, z) {
  const outer = flat({ position: [x, 0.5, z], scale: [0.9, 0.1, 0.9], color: type === 'coin' ? C.coinDark : C.nitroDark, tags: [type] });
  const inner = flat({ position: [x, 0.6, z], scale: [0.5, 0.1, 0.5], color: type === 'coin' ? C.coin : C.nitro });
  return { type, x, z, outer, inner };
}

// ---- Pixel explosion particles ----
class Spark extends Component {
  constructor(v, life) { super(); this.v = v; this.life = life; }
  update(dt) {
    const e = this.entity;
    e.position = [e.position[0] + this.v[0] * dt, e.position[1], e.position[2] + this.v[2] * dt + roadSpeed * dt * 0.3];
    this.v[0] *= 0.94; this.v[2] *= 0.94;
    this.life -= dt;
    if (this.life <= 0) e.destroy();
  }
}
function explode(x, z) {
  const cols = [C.fire1, C.fire2, C.yellow, C.smoke, C.smoke];
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 10, s = [0.3, 0.5, 0.7, 0.9][i % 4];
    flat({ position: [x, 3 + i * 0.01, z], scale: [s, 0.1, s], color: cols[i % cols.length] })
      .add(new Spark([Math.cos(a) * sp, 0, Math.sin(a) * sp], 0.7 + Math.random() * 1.2));
  }
  // a few pieces of the car fly off too
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * Math.PI * 2;
    flat({ position: [x, 3.2, z], scale: [0.6, 0.1, 0.4], color: i % 2 ? hex('#e43b44') : C.tyre })
      .add(new Spark([Math.cos(a) * 6, 0, Math.sin(a) * 6], 1.4));
  }
}

// ---- Game state ----
let mode = null, cfg = null;
let state = 'menu';        // menu → countdown → driving → crashed
let speed = 0, roadSpeed = 0, steer = 0, distance = 0, coins = 0, nitro = 0;
let nitroStart = false;   // Nitro Start boost from the Forge Arcade shop
Forge.Arcade.onItems((items) => { if (items.activeBoost === 'boost-nitro-start') nitroStart = true; });
let countdown = 0, spawnTimer = 0, pickupTimer = 2, shake = 0, engineTone = 0, best = 0, blinkClock = 0;
const traffic = [], pickups = [];
const hud = { score: document.getElementById('score'), best: document.getElementById('best'), speed: document.getElementById('speed'),
  big: document.getElementById('big'), nitro: document.getElementById('nitro') };
const score = () => Math.floor(distance / 2) + coins * 50;
const pad = (n, len) => String(n).padStart(len, '0');

function spawnTraffic() {
  const truck = Math.random() < cfg.trucks;
  const car = buildCar(CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)], truck ? 'truck' : 'car');
  // pick a lane that is clear near the top of the screen
  const free = LANES.map((x, i) => i).filter((i) => !traffic.some((t) => (t.lane === i || Math.abs(t.x - LANES[i]) < 1.5) && t.z < VIEW_TOP + 9));
  if (!free.length) { removeCar(car); return; }
  car.lane = free[Math.floor(Math.random() * free.length)];
  car.x = car.targetX = LANES[car.lane];
  car.z = VIEW_TOP - car.length;
  car.cruise = car.speed = (truck ? 0.75 : 1) * (cfg.trafficMin + Math.random() * (cfg.trafficMax - cfg.trafficMin));
  car.changer = Math.random() < cfg.laneChangers && !truck;
  // lane changers are fast cars overtaking, close to your speed, so you see them signal and move over
  if (car.changer) car.cruise = car.speed = cfg.maxSpeed * (0.7 + Math.random() * 0.12);
  car.braker = Math.random() < cfg.brakers;
  car.brakeAt = 0.15 + Math.random() * 0.35;   // brakes suddenly when this far down the screen
  car.brakeFor = 0;
  car.changeAt = 0.19 + Math.random() * 0.08; // starts signalling just after it appears at the top of the screen
  placeCar(car);
  traffic.push(car);
}

function start(m) {
  mode = m;
  cfg = MODES[m];
  try { best = +localStorage.getItem('pixel-highway-best-' + m) || 0; } catch (e) { /* storage blocked */ }
  state = 'countdown';
  countdown = 3.99;
  speed = 0;
}

engine.onUpdate = (dt) => {
  // Countdown
  if (state === 'countdown') {
    const before = Math.ceil(countdown);
    countdown -= dt;
    const now = Math.ceil(countdown);
    hud.big.textContent = now > 0 ? String(now) : 'GO!';
    if (now !== before) Audio.tone({ freq: now > 0 ? 440 : 880, duration: now > 0 ? 0.15 : 0.35, type: 'square', volume: 0.35 });
    if (countdown <= 0) { state = 'driving'; if (nitroStart) { nitroStart = false; nitro = 3; } setTimeout(() => { if (state === 'driving') hud.big.textContent = ''; }, 600); }
  }

  // Player controls
  if (state === 'driving') {
    const gas = input.isDown('ArrowUp') || input.isDown('KeyW');
    const brake = input.isDown('ArrowDown') || input.isDown('KeyS');
    const top = nitro > 0 ? cfg.maxSpeed * 1.45 : cfg.maxSpeed;
    const target = brake ? 6 : gas || nitro > 0 ? top : cfg.maxSpeed * 0.7;
    speed += (target - speed) * Math.min(1, (brake ? 2.5 : 0.9) * dt);
    const s = input.axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']);
    steer += (s * 10 - steer) * Math.min(1, 10 * dt);
    player.x += steer * dt;
    const edge = ROAD_HALF - player.width / 2 - 0.1;
    if (Math.abs(player.x) > edge) {
      player.x = Math.sign(player.x) * edge;
      speed *= 0.985;                 // scraping the barrier slows you down
      if (Math.random() < 0.3) Audio.tone({ freq: 120 + Math.random() * 60, duration: 0.05, type: 'sawtooth', volume: 0.15 });
    }
    nitro = Math.max(0, nitro - dt);
    distance += speed * dt;
  } else if (state === 'crashed') {
    speed *= 0.9;
  }
  roadSpeed = state === 'menu' ? 6 : speed;
  blinkClock += dt;
  const blinkOn = Math.floor(blinkClock * 4) % 2 === 0;

  // Scroll the world
  for (const s of scrollers) {
    s.e.position[2] += roadSpeed * dt;
    if (s.e.position[2] > VIEW_BOTTOM) s.e.position[2] -= s.wrap;
  }

  // Traffic
  if (state === 'driving') {
    spawnTimer -= dt;
    if (spawnTimer <= 0) { spawnTraffic(); spawnTimer = cfg.trafficGap * (0.6 + Math.random() * 0.8) * (20 / Math.max(12, speed)); }
    pickupTimer -= dt;
    if (pickupTimer <= 0) {
      pickups.push(makePickup(Math.random() < 0.2 ? 'nitro' : 'coin', LANES[Math.floor(Math.random() * 4)], VIEW_TOP));
      pickupTimer = 1.2 + Math.random() * 1.8;
    }
  }
  for (let i = traffic.length - 1; i >= 0; i--) {
    const t = traffic[i];
    const progress = (t.z - VIEW_TOP) / (VIEW_BOTTOM - VIEW_TOP);   // 0 = top of the screen, 1 = bottom
    const laneFree = (l) => l >= 0 && l < 4 && ![...traffic, player].some((o) => o !== t && (o.lane === l || Math.abs(o.x - LANES[l]) < 1.5) && Math.abs(o.z - t.z) < (o.length + t.length) / 2 + (o === player ? 5 : 2.5));

    // Speed: cruise, brake suddenly sometimes, and slow down behind slower cars
    let desired = t.cruise;
    if (t.braker && !t.braked && progress > t.brakeAt) { t.braked = true; t.brakeFor = 1.2 + Math.random() * 1.2; }
    if (t.brakeFor > 0) { t.brakeFor -= dt; desired = t.cruise * 0.3; }
    for (const o of traffic) {
      if (o === t || o.z >= t.z || Math.abs(o.x - t.x) > 1.5) continue;   // only cars ahead in this lane
      const gap = t.z - o.z - (o.length + t.length) / 2;
      if (gap < 4.5) desired = Math.min(desired, gap < 1.5 ? o.speed - 3 : o.speed);
    }
    t.braking = desired < t.speed - 0.4;
    t.speed += (desired - t.speed) * Math.min(1, (t.braking ? 3.5 : 1.2) * dt);
    t.speed = Math.max(2, t.speed);
    t.z += (roadSpeed - t.speed) * dt;

    // Lane changes: signal first, then move over
    if (t.changer && !t.changed && progress > t.changeAt) {
      // pick a side to move to (a lane that exists), signal, then wait for a gap
      const sides = [t.lane - 1, t.lane + 1].filter((l) => l >= 0 && l < 4);
      const free = sides.filter(laneFree);
      t.nextLane = (free.length ? free : sides)[Math.floor(Math.random() * (free.length ? free : sides).length)];
      t.signal = t.nextLane > t.lane ? 1 : -1;
      t.signalTime = 0.8;                       // blink for at least this long before moving
      t.changed = true;
    }
    if (t.signal && t.signalTime > 0) {
      t.signalTime -= dt;
      if (t.signalTime <= 0) {
        if (laneFree(t.nextLane)) { t.lane = t.nextLane; t.targetX = LANES[t.lane]; }
        else if (progress < 0.85) t.signalTime = 0.25;   // still busy: keep signalling and check again
        else t.signal = 0;                                 // ran out of road: give up
      }
    }
    t.x += (t.targetX - t.x) * Math.min(1, 3.5 * dt);
    if (t.signal && t.signalTime <= 0 && Math.abs(t.targetX - t.x) < 0.08) t.signal = 0;   // made it: signal off
    setLights(t, t.signal, t.braking, blinkOn);
    placeCar(t);
    if (t.z > VIEW_BOTTOM + 4 || t.z < VIEW_TOP - 12) { removeCar(t); traffic.splice(i, 1); continue; }
    // Crash?
    if (state === 'driving' && Math.abs(t.x - player.x) < (t.width + player.width) / 2 - 0.15 && Math.abs(t.z - player.z) < (t.length + player.length) / 2 - 0.2) crash();
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.z += roadSpeed * dt;
    const blink = Math.floor(performance.now() / 150) % 2;
    p.outer.position = [p.x, 0.5, p.z];
    p.inner.position = [p.x, 0.6, p.z];
    p.inner.scale = blink ? [0.5, 0.1, 0.5] : [0.3, 0.1, 0.6];
    const got = state === 'driving' && Math.abs(p.x - player.x) < 1.2 && Math.abs(p.z - player.z) < 1.9;
    if (got || p.z > VIEW_BOTTOM) {
      if (got && p.type === 'coin') { coins++; Forge.Arcade.earn(1, 'coin'); Audio.tone({ freq: 988, to: 1319, duration: 0.12, type: 'square', volume: 0.3 }); }
      if (got && p.type === 'nitro') { nitro = 3; Audio.tone({ freq: 220, to: 880, duration: 0.5, type: 'sawtooth', volume: 0.3 }); }
      p.outer.destroy(); p.inner.destroy();
      pickups.splice(i, 1);
    }
  }

  // Player car + nitro flame
  if (state !== 'crashed') {
    const braking = state === 'driving' && (input.isDown('ArrowDown') || input.isDown('KeyS'));
    setLights(player, Math.abs(steer) > 3 ? Math.sign(steer) : 0, braking, blinkOn);
    placeCar(player);
  }
  const flick = Math.floor(performance.now() / 60) % 2;
  flame[0].visible = flame[1].visible = nitro > 0 && state === 'driving';
  flame[0].position = [player.x, 0.45, player.z + player.length / 2 + 0.35 + flick * 0.15];
  flame[1].position = [player.x, 0.5, player.z + player.length / 2 + 0.5 + flick * 0.25];

  // Engine sound: a soft buzz that rises with speed
  engineTone -= dt;
  if (state === 'driving' && engineTone <= 0) {
    Audio.tone({ freq: 55 + speed * 3, duration: 0.09, type: 'sawtooth', volume: 0.05 });
    engineTone = 0.08;
  }

  // Screen shake
  shake = Math.max(0, shake - dt);
  cam.position = [(Math.random() - 0.5) * shake * 1.5, 40, (Math.random() - 0.5) * shake * 1.5];

  // HUD
  hud.score.textContent = 'SCORE ' + pad(score(), 6);
  hud.best.textContent = 'BEST ' + pad(best, 6);
  hud.speed.textContent = pad(Math.round(speed * 7), 3) + ' KM/H';
  hud.nitro.style.width = (nitro / 3) * 100 + '%';
};

function crash() {
  state = 'crashed';
  shake = 0.6;
  player.parts.forEach((p) => { p.e.visible = false; });
  explode(player.x, player.z);
  Audio.tone({ freq: 160, to: 40, duration: 0.6, type: 'sawtooth', volume: 0.5 });
  Audio.tone({ freq: 90, to: 30, duration: 0.8, type: 'square', volume: 0.3 });
  const final = score();
  Forge.Arcade.earn(Math.floor(final / 250), 'score');
  const newBest = final > best;
  if (newBest) { best = final; try { localStorage.setItem('pixel-highway-best-' + mode, best); } catch (e) { /* ignore */ } }
  hud.big.textContent = 'CRASH!';
  setTimeout(() => show('GAME OVER', `${cfg.label} · Score ${final}${newBest ? ' · NEW BEST!' : ' · Best ' + best} · click to play again`), 1300);
}

// ---- Start / pause screen ----
const overlay = document.getElementById('overlay');
const modeButtons = overlay.querySelector('.modes');
function show(title, text) {
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  modeButtons.hidden = true;
  overlay.hidden = false;
  if (state !== 'crashed') engine.paused = true;
}
overlay.addEventListener('click', (e) => {
  if (state === 'crashed') return location.reload();
  if (!mode) {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return; // pick a difficulty first
    modeButtons.hidden = true;
    start(btn.dataset.mode);
  }
  overlay.hidden = true;
  engine.paused = false;
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden && mode && state !== 'crashed') show('PAUSED', 'Click to keep driving');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});

engine.start();
