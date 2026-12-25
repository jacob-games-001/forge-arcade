// Forge Arcade Game maker: builds a complete, ready-to-play game.js from 5 game types.
// Paste the result over everything in the starter kit's game.js.
(() => {
  'use strict';
  const arr = (a) => '[' + a.map((n) => +(+n).toFixed(3)).join(', ') + ']';

  const TYPES = {
    coins:   { emoji: '🪙', name: 'Coin Collector', blurb: 'Jump up a spiral tower of platforms and grab every coin.' },
    obby:    { emoji: '🧗', name: 'Obby', blurb: 'An obstacle course over lava with kill bricks, checkpoints and a finish line.' },
    targets: { emoji: '🎯', name: 'Target Blaster', blurb: 'Shoot glowing targets before time runs out. Gold ones are worth 3.' },
    dodge:   { emoji: '☄️', name: 'Dodge Arena', blurb: 'Blocks fall from the sky. Watch for the red warning squares and survive!' },
    maze:    { emoji: '🌀', name: 'Maze Run', blurb: 'Find your way out of a big maze. Coins along the way, fastest time wins.' },
  };

  const THEMES = {
    sunset: { name: 'Sunset', fog: [0.98, 0.74, 0.55], density: 0.02, ambient: [0.55, 0.45, 0.45], light: [1, 0.85, 0.7], ground: [0.62, 0.6, 0.58], block: [0.45, 0.72, 0.38], accent: [0.95, 0.6, 0.25] },
    day:    { name: 'Sunny day', fog: [0.62, 0.8, 1], density: 0.015, ambient: [0.5, 0.55, 0.6], light: [1, 1, 0.95], ground: [0.5, 0.75, 0.4], block: [0.85, 0.7, 0.45], accent: [0.3, 0.55, 0.95] },
    night:  { name: 'Night', fog: [0.06, 0.07, 0.16], density: 0.025, ambient: [0.3, 0.32, 0.45], light: [0.65, 0.7, 0.95], ground: [0.28, 0.3, 0.38], block: [0.38, 0.44, 0.75], accent: [0.3, 0.9, 0.95] },
    space:  { name: 'Space', fog: [0.03, 0.01, 0.08], density: 0.012, ambient: [0.32, 0.27, 0.48], light: [0.9, 0.85, 1], ground: [0.32, 0.32, 0.38], block: [0.58, 0.38, 0.88], accent: [1, 0.4, 0.8] },
    candy:  { name: 'Candy land', fog: [1, 0.8, 0.92], density: 0.018, ambient: [0.62, 0.52, 0.62], light: [1, 0.92, 0.95], ground: [1, 0.93, 0.97], block: [1, 0.5, 0.75], accent: [0.45, 0.85, 0.95] },
  };
  const JUMPS = { normal: 9, high: 11, super: 13 };

  // ---------------------------------------------------------------
  // Pieces every game shares
  // ---------------------------------------------------------------
  function top(o, t, howTo, controls) {
    const th = THEMES[o.theme];
    return `// =====================================================================
//  ${o.name.replace(/[\r\n]/g, ' ')}: a ${t.name} game
//  Made with the Forge Arcade Game maker.
//
//  HOW TO USE: in the Forge starter kit, open game.js, select everything
//  (Cmd+A on Mac, Ctrl+A on Windows), delete it, paste this in, save,
//  then refresh index.html in your browser.
//
//  Every part has notes, so change anything you like!
// =====================================================================

const GAME_NAME = ${JSON.stringify(o.name).replace(/</g, '\\u003c')};
const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
const { Mesh, Physics, Audio } = Forge;

// Random numbers that are the same every time, so everyone gets the same level.
// Change SEED to any number for a brand new level!
const SEED = ${o.seed};
function makeRandom(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = makeRandom(SEED);
const between = (a, b) => a + rnd() * (b - a);

// ---------------------------------------------------------------------
// 1. THE LOOK OF YOUR WORLD: colours go from 0 to 1 ([red, green, blue])
// ---------------------------------------------------------------------
scene.fogColor = ${arr(th.fog)};   // sky + fog (${th.name})
scene.fogDensity = ${th.density};
scene.ambient = ${arr(th.ambient)};
scene.light = { direction: [0.6, -0.7, -0.4], color: ${arr(th.light)} };
const COLORS = {
  ground: ${arr(th.ground)},
  block: ${arr(th.block)},
  accent: ${arr(th.accent)},
  coin: [1, 0.8, 0.2],
  danger: [1, 0.2, 0.1],
  win: [1, 0.85, 0.2],
};

// The start screen text
document.title = GAME_NAME;
const overlay = document.getElementById('overlay');
overlay.querySelector('h1').textContent = GAME_NAME;
overlay.querySelector('p').textContent = ${JSON.stringify(howTo)};
overlay.querySelector('small').innerHTML = ${JSON.stringify(controls)};
const hud = document.getElementById('hud');

// ---------------------------------------------------------------------
// 2. HELPERS: little functions that build things for you
// ---------------------------------------------------------------------

// A solid block you can stand on. (x, top, z) is the middle of its top face.
function block(x, top, z, width, depth, color = COLORS.block, height = 1) {
  return scene.spawn({
    mesh: Mesh.shared.box,
    position: [x, top - height / 2, z],
    scale: [width, height, depth],
    color,
    checker: 1,
    solid: true,
  });
}

// A spinning coin to collect.
let totalCoins = 0;
function coin(x, y, z) {
  totalCoins++;
  const c = scene.spawn({
    mesh: Mesh.shared.box,
    position: [x, y, z],
    scale: [0.5, 0.5, 0.12],
    color: COLORS.coin,
    emissive: 0.8,
    tags: ['coin'],
    collider: { half: [0.5, 0.5, 0.5] },
  });
  c.add(new Forge.Spinner(3, 0.15));
  return c;
}

// Sounds
const sounds = {
  coin: () => Audio.tone({ freq: 880, to: 1760, duration: 0.15, volume: 0.5 }),
  jump: () => Audio.tone({ freq: 300, to: 600, duration: 0.12, type: 'triangle', volume: 0.6 }),
  ouch: () => Audio.tone({ freq: 400, to: 90, duration: 0.4, volume: 0.4 }),
  good: () => Audio.tone({ freq: 660, to: 1320, duration: 0.18, type: 'square', volume: 0.4 }),
  win: () => {
    Audio.tone({ freq: 523, duration: 0.15, type: 'triangle' });
    setTimeout(() => Audio.tone({ freq: 659, duration: 0.15, type: 'triangle' }), 150);
    setTimeout(() => Audio.tone({ freq: 784, duration: 0.4, type: 'triangle' }), 300);
  },
};

// The player: a ready-made first-person player from Forge Engine
function makePlayer(x, y, z, faceYaw = 0, extra = {}) {
  const p = scene.spawn({ position: [x, y, z] });
  p.add(new Forge.FirstPersonController(engine.input, Object.assign({
    speed: 6.5,          // walking speed
    jumpSpeed: ${JUMPS[o.jump]},        // how high you jump (9 is normal)
    onJump: sounds.jump,
    onFall: sounds.ouch,
  }, extra)));
  scene.camera.position = [x, y + 0.65, z];
  scene.camera.yaw = faceYaw;
  return p;
}
`;
  }

  function bottom(o, mp) {
    return `
// ---------------------------------------------------------------------
// START + PAUSE SCREEN: you can leave this part as it is
// ---------------------------------------------------------------------
let gameOver = false;
function showMessage(title, text) {
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  overlay.querySelector('small').textContent = '';
  overlay.hidden = false;
  engine.paused = true;
  if (document.exitPointerLock) document.exitPointerLock();
}
function endGame(title, text) {
  gameOver = true;
  sounds.win();
  showMessage(title, text + ' · click to play again');
}
overlay.addEventListener('click', () => {
  if (gameOver) return location.reload();
  overlay.hidden = true;
  engine.paused = false;
  engine.input.lockPointer();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && overlay.hidden && !gameOver) showMessage('Paused', 'Click to keep playing');
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden && !gameOver) showMessage('Paused', 'Click to keep playing');
});

// ---------------------------------------------------------------------
// MULTIPLAYER: on Forge Arcade, friends can play this together
// ---------------------------------------------------------------------
const MP = Forge.Multiplayer;
MP.on('start', () => {
  overlay.hidden = true;
  MP.ghosts(scene);                                         // show the other players
  MP.scoreboard(${JSON.stringify(mp.label)}, (s) => String(s.score));   // live scores
  MP.waitForStart(() => { engine.paused = false; });        // 3, 2, 1, GO!
});
// Ends the game: in multiplayer everyone sees the results, otherwise you see a message
function finish(value, text, better, title) {
  if (MP.active) MP.finish(value, text, better);
  else endGame(title, text);
}

engine.paused = true;
engine.start();
`;
  }

  // ---------------------------------------------------------------
  // The 5 games
  // ---------------------------------------------------------------
  const GAMES = {};

  GAMES.coins = (o) => {
    const d = { easy: { gap: 3.4, rise: 0.6, size: 3.4, movers: 0 }, normal: { gap: 4.2, rise: 0.85, size: 3, movers: 6 }, hard: { gap: 5, rise: 1.05, size: 2.4, movers: 3 } }[o.difficulty];
    const count = { small: 10, medium: 16, big: 24 }[o.size];
    return top(o, TYPES.coins, 'Collect every coin on the tower · click to play', 'WASD move · mouse or drag to look · Space jump · Shift sprint · Esc pause<br>🎮 Controllers and 👆 touch screens work too') + `
// ---------------------------------------------------------------------
// 3. SETTINGS: change these numbers to change the game
// ---------------------------------------------------------------------
const PLATFORMS = ${count};        // how many platforms in the tower
const GAP = ${d.gap};            // distance from one platform to the next
const RISE = ${d.rise};           // how much higher each platform is
const SIZE = ${d.size};           // how big each platform is
const MOVER_EVERY = ${d.movers};      // every Nth platform moves (0 = none)

// ---------------------------------------------------------------------
// 4. THE LEVEL: a spiral tower (8 platforms for each turn around)
// ---------------------------------------------------------------------
const RADIUS = GAP / (2 * Math.sin(Math.PI / 8));
const spots = [];
for (let i = 0; i < PLATFORMS; i++) {
  const angle = i * (Math.PI / 4);
  spots.push([Math.cos(angle) * RADIUS, i * RISE, Math.sin(angle) * RADIUS]);
}
// a glowing pillar in the middle
block(0, PLATFORMS * RISE + 2, 0, 1.4, 1.4, COLORS.accent, PLATFORMS * RISE + 6);
spots.forEach(([x, y, z], i) => {
  const first = i === 0, last = i === PLATFORMS - 1;
  const p = block(x, y, z, first ? SIZE + 2 : SIZE, first ? SIZE + 2 : SIZE, last ? COLORS.win : i % 2 ? COLORS.block : COLORS.ground);
  if (MOVER_EVERY && i > 1 && !last && i % MOVER_EVERY === 0) {
    // moving platforms slide in and out from the middle
    const out = 1 + 1.2 / RADIUS;
    p.add(new Forge.Mover([x, y - 0.5, z], [x * out, y - 0.5, z * out], 4));
  }
  if (!first) coin(x, y + 1.2, z);
});
// the ground far below
block(0, -6, 0, 80, 80, COLORS.ground);

// ---------------------------------------------------------------------
// 5. THE PLAYER
// ---------------------------------------------------------------------
const [sx, sy, sz] = spots[0], [nx, , nz] = spots[1];
const player = makePlayer(sx, sy + 1, sz, Math.atan2(nx - sx, -(nz - sz)), { fallLimit: -4 });

// ---------------------------------------------------------------------
// 6. THE RULES: runs 60 times every second
// ---------------------------------------------------------------------
let coins = 0, time = 0;
engine.onUpdate = (dt) => {
  if (gameOver) return;
  time += dt;
  for (const c of Physics.overlapping(player, scene, 'coin')) {
    c.destroy();
    coins++;
    sounds.coin();
    Forge.Arcade.earn(1, 'coin');   // ForgeBucks on Forge Arcade
    if (coins === totalCoins) {
      Forge.Arcade.earn(10, 'all coins');
      finish(time, time.toFixed(1) + 's', 'lower', 'You win!');
    }
  }
  hud.textContent = 'Coins ' + coins + ' / ' + totalCoins + '   ·   ' + time.toFixed(1) + 's';
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: coins });
};
` + bottom(o, { label: 'Coins' });
  };

  GAMES.obby = (o) => {
    const d = { easy: { gap: 1.3, beam: 1.6, kill: 0.15, move: 0.1 }, normal: { gap: 2, beam: 1.2, kill: 0.3, move: 0.2 }, hard: { gap: 2.7, beam: 0.9, kill: 0.4, move: 0.3 } }[o.difficulty];
    const count = { small: 12, medium: 20, big: 30 }[o.size];
    return top(o, TYPES.obby, "Reach the gold finish. Don't touch the red! · click to play", 'WASD move · mouse or drag to look · Space jump · Shift sprint · Esc pause<br>Green pads are checkpoints · 🎮 Controllers and 👆 touch screens work too') + `
// ---------------------------------------------------------------------
// 3. SETTINGS: change these numbers to change the game
// ---------------------------------------------------------------------
const STAGES = ${count};          // how many jumps in the course
const GAP = ${d.gap};              // space between platforms
const BEAM_WIDTH = ${d.beam};       // how wide the thin beams are
const KILL_CHANCE = ${d.kill};     // how often a platform has a red kill brick
const MOVE_CHANCE = ${d.move};     // how often a platform moves
const CHECKPOINT_EVERY = 5;    // a green checkpoint every 5 stages

// ---------------------------------------------------------------------
// 4. THE LEVEL: the course goes forward (towards -z)
// ---------------------------------------------------------------------
// Lava far below: fall in and you go back to your last checkpoint
scene.spawn({ mesh: Mesh.shared.box, position: [0, -5, -STAGES * 3], scale: [200, 1, STAGES * 10 + 80], color: COLORS.danger, emissive: 0.9 });

// A red brick that sends you back if you touch it
function killBrick(x, top, z, w, d) {
  return scene.spawn({ mesh: Mesh.shared.box, position: [x, top + 0.15, z], scale: [w, 0.3, d], color: COLORS.danger, emissive: 0.7, tags: ['kill'],
    collider: { half: [w / 2, 0.35, d / 2] } });
}
// A green pad that saves your spot
function checkpoint(x, top, z) {
  return scene.spawn({ mesh: Mesh.shared.box, position: [x, top + 0.05, z], scale: [2, 0.1, 2], color: [0.3, 1, 0.45], emissive: 0.8, tags: ['checkpoint'],
    collider: { half: [1, 0.6, 1] } });
}

block(0, 0, 0, 6, 6, COLORS.ground);   // start
let edge = -3, x = 0, y = 0;
for (let i = 1; i <= STAGES; i++) {
  const last = i === STAGES;
  const isCheckpoint = !last && i % CHECKPOINT_EVERY === 0;
  const kind = last || isCheckpoint ? 'big' : rnd() < 0.3 ? 'beam' : 'normal';
  const depth = kind === 'beam' ? 6 : kind === 'big' ? 5 : 3;
  const width = kind === 'beam' ? BEAM_WIDTH : kind === 'big' ? 5 : 3;
  x = Math.max(-6, Math.min(6, x + between(-2, 2)));
  y = Math.max(0, y + between(-0.4, 0.8));
  const z = edge - GAP - depth / 2;
  edge = z - depth / 2;
  const p = block(x, y, z, width, depth, last ? COLORS.win : isCheckpoint ? COLORS.ground : i % 2 ? COLORS.block : COLORS.accent);
  if (kind === 'normal' && rnd() < MOVE_CHANCE) p.add(new Forge.Mover([x - 2, y - 0.5, z], [x + 2, y - 0.5, z], 4));
  else if (kind === 'normal' && rnd() < KILL_CHANCE) killBrick(x, y, z, 3, 0.8);
  if (isCheckpoint) checkpoint(x, y, z);
  if (last) scene.spawn({ position: [x, y + 1, z], tags: ['finish'], collider: { half: [2.5, 1, 2.5] } });
  else if (rnd() < 0.5) coin(x, y + 1.3, z);
}

// ---------------------------------------------------------------------
// 5. THE PLAYER
// ---------------------------------------------------------------------
const player = makePlayer(0, 1, 1, 0, { fallLimit: -3 });
const controls = player.get(Forge.FirstPersonController);

// ---------------------------------------------------------------------
// 6. THE RULES: runs 60 times every second
// ---------------------------------------------------------------------
let time = 0, deaths = 0, stage = 0, coins = 0;
let lastCheckpoint = null;
controls.onFall = () => { deaths++; sounds.ouch(); };
engine.onUpdate = (dt) => {
  if (gameOver) return;
  time += dt;
  if (Physics.overlapping(player, scene, 'kill').length) {   // touched red!
    deaths++;
    sounds.ouch();
    controls.respawn();
  }
  for (const c of Physics.overlapping(player, scene, 'checkpoint')) {
    if (c === lastCheckpoint) continue;
    lastCheckpoint = c;
    stage++;
    controls.respawnPoint = [c.position[0], c.position[1] + 1, c.position[2]];
    c.color = [1, 1, 1];
    sounds.good();
    Forge.Arcade.earn(2, 'checkpoint');
  }
  for (const c of Physics.overlapping(player, scene, 'coin')) { c.destroy(); coins++; sounds.coin(); Forge.Arcade.earn(1, 'coin'); }
  if (Physics.overlapping(player, scene, 'finish').length) {
    Forge.Arcade.earn(15, 'finished');
    finish(time, time.toFixed(1) + 's', 'lower', 'You made it!');
  }
  hud.textContent = time.toFixed(1) + 's   ·   Deaths ' + deaths + '   ·   Coins ' + coins;
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: stage });
};
` + bottom(o, { label: 'Checkpoints' });
  };

  GAMES.targets = (o) => {
    const d = { easy: { life: 5, max: 3, time: 60 }, normal: { life: 3.5, max: 4, time: 45 }, hard: { life: 2.4, max: 5, time: 40 } }[o.difficulty];
    const arena = { small: 18, medium: 26, big: 36 }[o.size];
    return top(o, TYPES.targets, 'Shoot as many targets as you can · click to play', 'Aim with the mouse · Click to shoot · WASD move · Space jump · Esc pause<br>Gold targets are worth 3 · 🎮 👆 Controllers and touch screens work too') + `
// ---------------------------------------------------------------------
// 3. SETTINGS: change these numbers to change the game
// ---------------------------------------------------------------------
const ARENA = ${arena};             // how big the arena is
const TIME_LIMIT = ${d.time};        // seconds to play
const TARGET_LIFE = ${d.life};      // seconds before a target disappears
const MAX_TARGETS = ${d.max};        // targets at the same time
const GOLD_CHANCE = 0.12;     // how often a gold target (3 points) appears

// ---------------------------------------------------------------------
// 4. THE LEVEL: an arena with walls and a few blocks to hide behind
// ---------------------------------------------------------------------
const H = ARENA / 2;
block(0, 0, 0, ARENA, ARENA, COLORS.ground);
block(0, 1.5, -H, ARENA, 1, COLORS.block, 3); block(0, 1.5, H, ARENA, 1, COLORS.block, 3);
block(-H, 1.5, 0, 1, ARENA, COLORS.block, 3); block(H, 1.5, 0, 1, ARENA, COLORS.block, 3);
for (let i = 0; i < ARENA / 4; i++) {
  const x = between(-H + 3, H - 3), z = between(-H + 3, H - 3);
  if (Math.abs(x) < 3 && Math.abs(z) < 3) continue;   // keep the middle clear
  block(x, between(1, 2.5), z, between(1, 2.5), between(1, 2.5), COLORS.accent, 3);
}

// A crosshair in the middle of the screen
const cross = document.createElement('div');
cross.textContent = '+';
cross.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);color:#fff;font:700 34px system-ui;text-shadow:0 0 4px #000;pointer-events:none';
document.body.appendChild(cross);

// Targets: glowing spinning blocks. They hide again after TARGET_LIFE seconds.
class Target extends Forge.Component {
  constructor(life) { super(); this.life = life; }
  update(dt) {
    this.life -= dt;
    if (this.life <= 0) this.entity.destroy();
  }
}
function spawnTarget() {
  const gold = Math.random() < GOLD_CHANCE;
  const t = scene.spawn({
    mesh: Mesh.shared.box,
    position: [between(-H + 2, H - 2), between(1.5, 6), between(-H + 2, H - 2)],
    scale: gold ? [0.8, 0.8, 0.8] : [1.2, 1.2, 1.2],
    color: gold ? COLORS.win : COLORS.danger,
    emissive: 0.9,
    tags: gold ? ['target', 'gold'] : ['target'],
  });
  t.add(new Target(gold ? TARGET_LIFE * 0.6 : TARGET_LIFE));
  t.add(new Forge.Spinner(2, 0.3));
}

// ---------------------------------------------------------------------
// 5. THE PLAYER (on touch screens there's a Shoot button)
// ---------------------------------------------------------------------
const player = makePlayer(0, 1, H - 3, 0);
if (engine.input.touch) engine.input.setTouchControls({ stick: 'move', look: true, buttons: [{ label: 'Shoot', key: 'Click' }, { label: 'Jump', key: 'Space' }] });

// ---------------------------------------------------------------------
// 6. THE RULES: runs 60 times every second
// ---------------------------------------------------------------------
let score = 0, timeLeft = TIME_LIMIT;
engine.onUpdate = (dt) => {
  if (gameOver) return;
  timeLeft -= dt;
  if (scene.findByTag('target').length < MAX_TARGETS) spawnTarget();
  if (engine.input.wasClicked(0)) {
    Audio.tone({ freq: 900, to: 200, duration: 0.08, type: 'square', volume: 0.25 });
    const hit = Physics.raycast(scene.camera.position, scene.camera.forward(), 80, scene, (e) => e.tags.has('target'));
    if (hit) {
      const points = hit.entity.tags.has('gold') ? 3 : 1;
      score += points;
      hit.entity.destroy();
      sounds.good();
      Forge.Arcade.earn(points, 'target');
    }
  }
  if (timeLeft <= 0) { timeLeft = 0; finish(score, score + ' points', 'higher', 'Time!'); }
  hud.textContent = 'Score ' + score + '   ·   ' + Math.ceil(timeLeft) + 's';
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score });
};
` + bottom(o, { label: 'Score' });
  };

  GAMES.dodge = (o) => {
    const d = { easy: { warn: 1.1, start: 1.3, fastest: 0.5, big: 2 }, normal: { warn: 0.85, start: 1, fastest: 0.35, big: 2.6 }, hard: { warn: 0.65, start: 0.8, fastest: 0.22, big: 3.2 } }[o.difficulty];
    const arena = { small: 14, medium: 20, big: 26 }[o.size];
    return top(o, TYPES.dodge, 'Dodge the falling blocks! · click to play', 'WASD move · mouse or drag to look · Space jump · Shift sprint · Esc pause<br>Red squares show where blocks will land · 🎮 👆 Controllers and touch screens work too') + `
// ---------------------------------------------------------------------
// 3. SETTINGS: change these numbers to change the game
// ---------------------------------------------------------------------
const ARENA = ${arena};             // how big the arena is
const LIVES = 3;               // hits before game over
const WARNING_TIME = ${d.warn};     // seconds of red warning before a block falls
const FIRST_DELAY = ${d.start};      // seconds between blocks at the start
const FASTEST_DELAY = ${d.fastest};   // seconds between blocks when it's fastest
const BIGGEST_BLOCK = ${d.big};     // size of the biggest falling blocks

// ---------------------------------------------------------------------
// 4. THE LEVEL: a walled arena
// ---------------------------------------------------------------------
const H = ARENA / 2;
block(0, 0, 0, ARENA, ARENA, COLORS.ground);
block(0, 1, -H, ARENA, 1, COLORS.block, 2); block(0, 1, H, ARENA, 1, COLORS.block, 2);
block(-H, 1, 0, 1, ARENA, COLORS.block, 2); block(H, 1, 0, 1, ARENA, COLORS.block, 2);

// A falling block: first a red warning square, then the block drops
class Faller extends Forge.Component {
  constructor(size) { super(); this.size = size; this.wait = WARNING_TIME; this.speed = 0; this.block = null; }
  update(dt) {
    const e = this.entity;   // the warning square
    if (this.wait > 0) {
      this.wait -= dt;
      e.opacity = 0.4 + 0.4 * Math.sin(this.wait * 30);   // flashing
      if (this.wait <= 0) {
        this.block = scene.spawn({ mesh: Mesh.shared.box, position: [e.position[0], 14, e.position[2]], scale: [this.size, this.size, this.size],
          color: COLORS.accent, tags: ['hazard'] });
      }
      return;
    }
    this.speed += 40 * dt;
    const b = this.block;
    b.position = [b.position[0], b.position[1] - this.speed * dt, b.position[2]];
    if (b.position[1] < this.size / 2) {
      Audio.tone({ freq: 120, to: 50, duration: 0.2, type: 'sawtooth', volume: 0.25 });
      b.destroy();
      e.destroy();
    }
  }
}
function dropBlock() {
  const size = between(1.2, BIGGEST_BLOCK);
  const limit = H - 0.5 - size / 2;
  scene.spawn({ mesh: Mesh.shared.box, position: [between(-limit, limit), 0.03, between(-limit, limit)], scale: [size, 0.05, size],
    color: COLORS.danger, emissive: 1, opacity: 0.6 }).add(new Faller(size));
}

// ---------------------------------------------------------------------
// 5. THE PLAYER
// ---------------------------------------------------------------------
const player = makePlayer(0, 1, 0, 0);

// ---------------------------------------------------------------------
// 6. THE RULES: runs 60 times every second
// ---------------------------------------------------------------------
let time = 0, lives = LIVES, safe = 0, nextDrop = 1.5;
engine.onUpdate = (dt) => {
  if (gameOver) return;
  time += dt;
  safe -= dt;
  nextDrop -= dt;
  if (nextDrop <= 0) {
    dropBlock();
    nextDrop = Math.max(FASTEST_DELAY, FIRST_DELAY - time * 0.02);   // faster and faster
  }
  if (safe <= 0 && Physics.overlapping(player, scene, 'hazard').length) {
    lives--;
    safe = 1.5;   // can't be hit again for 1.5 seconds
    sounds.ouch();
    if (lives <= 0) {
      Forge.Arcade.earn(Math.min(20, Math.floor(time / 5)), 'survived');
      finish(Math.floor(time), Math.floor(time) + ' seconds', 'higher', 'Squashed!');
    }
  }
  hud.textContent = '❤️'.repeat(Math.max(0, lives)) + '   ·   ' + Math.floor(time) + 's';
  hud.style.opacity = safe > 0 && Math.floor(safe * 8) % 2 ? 0.3 : 1;
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: Math.floor(time) });
};
` + bottom(o, { label: 'Seconds' });
  };

  GAMES.maze = (o) => {
    const d = { easy: { fog: 0.03, beacon: true }, normal: { fog: 0.045, beacon: true }, hard: { fog: 0.065, beacon: false } }[o.difficulty];
    const cells = { small: 7, medium: 10, big: 13 }[o.size];
    return top(o, TYPES.maze, 'Find the glowing exit! · click to play', 'WASD move · mouse or drag to look · Space jump · Shift sprint · Esc pause<br>🎮 Controllers and 👆 touch screens work too') + `
// ---------------------------------------------------------------------
// 3. SETTINGS: change these numbers to change the game
// ---------------------------------------------------------------------
const CELLS = ${cells};             // the maze is CELLS × CELLS rooms
const CELL = 4;               // size of each room
const WALL_HEIGHT = 4;        // tall enough that you can't jump over
const SHOW_BEACON = ${d.beacon};    // a tall light above the exit
scene.fogDensity = ${d.fog};     // thicker fog = harder to see

// ---------------------------------------------------------------------
// 4. THE LEVEL: a random maze (change SEED at the top for a new one)
// ---------------------------------------------------------------------
// Every room starts with walls on all sides. Then we wander through the maze,
// knocking down walls, until every room has been visited.
const wallSouth = [], wallEast = [], visited = [];
for (let r = 0; r < CELLS; r++) { wallSouth.push(Array(CELLS).fill(true)); wallEast.push(Array(CELLS).fill(true)); visited.push(Array(CELLS).fill(false)); }
const path = [[0, 0]];
visited[0][0] = true;
while (path.length) {
  const [c, r] = path[path.length - 1];
  const next = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]].filter(([nc, nr]) => nc >= 0 && nr >= 0 && nc < CELLS && nr < CELLS && !visited[nr][nc]);
  if (!next.length) { path.pop(); continue; }
  const [nc, nr] = next[Math.floor(rnd() * next.length)];
  if (nc > c) wallEast[r][c] = false; else if (nc < c) wallEast[r][nc] = false;
  else if (nr > r) wallSouth[r][c] = false; else wallSouth[nr][c] = false;
  visited[nr][nc] = true;
  path.push([nc, nr]);
}
// Room (c, r) is at x = c * CELL, z = -r * CELL
const SIZE = CELLS * CELL;
block(SIZE / 2 - CELL / 2, 0, -SIZE / 2 + CELL / 2, SIZE + 2, SIZE + 2, COLORS.ground);
const wall = (x, z, w, d) => block(x, WALL_HEIGHT, z, w, d, COLORS.block, WALL_HEIGHT);
wall(SIZE / 2 - CELL / 2, CELL / 2, SIZE + 0.4, 0.4);                 // outside walls
wall(SIZE / 2 - CELL / 2, -SIZE + CELL / 2, SIZE + 0.4, 0.4);
wall(-CELL / 2, -SIZE / 2 + CELL / 2, 0.4, SIZE + 0.4);
wall(SIZE - CELL / 2, -SIZE / 2 + CELL / 2, 0.4, SIZE + 0.4);
for (let r = 0; r < CELLS; r++) {
  for (let c = 0; c < CELLS; c++) {
    if (r < CELLS - 1 && wallSouth[r][c]) wall(c * CELL, -(r + 0.5) * CELL, CELL + 0.4, 0.4);
    if (c < CELLS - 1 && wallEast[r][c]) wall((c + 0.5) * CELL, -r * CELL, 0.4, CELL + 0.4);
    if (rnd() < 0.12 && (r || c)) coin(c * CELL, 1.2, -r * CELL);
  }
}
// The exit, in the far corner
const ex = (CELLS - 1) * CELL, ez = -(CELLS - 1) * CELL;
scene.spawn({ mesh: Mesh.shared.box, position: [ex, 0.05, ez], scale: [2.5, 0.1, 2.5], color: COLORS.win, emissive: 1, tags: ['exit'], collider: { half: [1.25, 1, 1.25] } });
if (SHOW_BEACON) scene.spawn({ mesh: Mesh.shared.box, position: [ex, 12, ez], scale: [0.6, 24, 0.6], color: COLORS.win, emissive: 1, opacity: 0.5 });

// ---------------------------------------------------------------------
// 5. THE PLAYER
// ---------------------------------------------------------------------
const player = makePlayer(0, 1, 0, wallEast[0][0] ? 0 : Math.PI / 2);

// ---------------------------------------------------------------------
// 6. THE RULES: runs 60 times every second
// ---------------------------------------------------------------------
let time = 0, coins = 0;
engine.onUpdate = (dt) => {
  if (gameOver) return;
  time += dt;
  for (const c of Physics.overlapping(player, scene, 'coin')) { c.destroy(); coins++; sounds.coin(); Forge.Arcade.earn(1, 'coin'); }
  if (Physics.overlapping(player, scene, 'exit').length) {
    Forge.Arcade.earn(15, 'escaped');
    finish(time, time.toFixed(1) + 's', 'lower', 'You escaped!');
  }
  hud.textContent = time.toFixed(1) + 's   ·   Coins ' + coins + ' / ' + totalCoins;
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: coins });
};
` + bottom(o, { label: 'Coins' });
  };

  function make(type, opts) {
    const o = Object.assign({ name: TYPES[type].name, theme: 'sunset', difficulty: 'normal', jump: 'normal', size: 'medium', seed: 1234 }, opts);
    o.name = String(o.name || TYPES[type].name).trim().slice(0, 40) || TYPES[type].name;
    o.seed = Math.abs(Math.floor(+o.seed)) || 1234;
    return GAMES[type](o);
  }

  // The starter kit's index.html, with the game's name
  function indexHtml(name, inlineGame, engineBase) {
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${engineBase ? `<base href="${engineBase}">\n` : ''}<title>${esc(name)}</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; font-family: system-ui, -apple-system, sans-serif; }
  #view { display: block; width: 100vw; height: 100vh; }
  #hud { position: fixed; top: 14px; left: 16px; color: #fff; font-size: 24px; font-weight: 700; text-shadow: 0 2px 4px #0008; }
  #overlay { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
             background: #2a1a2ecc; color: #fff; cursor: pointer; text-align: center; padding: 20px; }
  #overlay[hidden] { display: none; }
  #overlay h1 { font-size: 52px; margin: 0; }
  #overlay p { font-size: 18px; margin: 8px 0 20px; }
  #overlay small { opacity: .8; }
</style>
</head>
<body>
<canvas id="view"></canvas>
<div id="hud"></div>
<div id="overlay">
  <h1>${esc(name)}</h1>
  <p>Click to play</p>
  <small></small>
</div>
<script>
  // Show any error on screen instead of failing silently.
  addEventListener('error', (e) => {
    const o = document.getElementById('overlay');
    if (!o) return;
    o.hidden = false;
    const p = o.querySelector('p') || o;
    p.textContent = 'Something went wrong: ' + e.message + ' (line ' + e.lineno + ')';
  });
</script>
<script src="forge.js"></script>
${inlineGame ? '<script>\n' + inlineGame.replace(/<\/script/gi, '<\\/script') + '\n</script>' : '<script src="game.js"></script>'}
</body>
</html>
`;
  }

  // ---- A tiny .zip maker (files stored, not compressed) ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    for (const [name, text] of files) {
      const data = typeof text === 'string' ? enc.encode(text) : text, nm = enc.encode(name), crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, 0, 2], [12, 0x21, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, nm.length, 2], [28, 0, 2]]
        .forEach(([at, v, n]) => (n === 4 ? local.setUint32(at, v, true) : local.setUint16(at, v, true)));
      const cen = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, 0, 2], [14, 0x21, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, nm.length, 2],
       [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, offset, 4]].forEach(([at, v, n]) => (n === 4 ? cen.setUint32(at, v, true) : cen.setUint16(at, v, true)));
      parts.push(new Uint8Array(local.buffer), nm, data);
      central.push(new Uint8Array(cen.buffer), nm);
      offset += 30 + nm.length + data.length;
    }
    const size = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, offset, 4], [20, 0, 2]]
      .forEach(([at, v, n]) => (n === 4 ? end.setUint32(at, v, true) : end.setUint16(at, v, true)));
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  window.ForgeGameMaker = { TYPES, THEMES, make, indexHtml, zip };
})();
