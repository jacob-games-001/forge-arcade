// =====================================================================
//  COIN HOP — the Forge Engine starter kit
//
//  Open index.html in a browser to play.
//  Then change this file to make it your own game!
//  Engine docs: https://github.com/jacob-games-001/forge-engine/blob/main/docs/API.md
// =====================================================================

const engine = new Forge.Engine(document.getElementById('view'));
const scene = engine.scene;
const { Mesh, Physics, Audio } = Forge;

// ---------------------------------------------------------------------
// 1. THE LOOK OF YOUR WORLD — try changing these colors (0 to 1)
// ---------------------------------------------------------------------
scene.fogColor = [0.98, 0.74, 0.55];   // sky + fog: a warm sunset
scene.fogDensity = 0.02;
scene.ambient = [0.55, 0.45, 0.45];
scene.light = { direction: [0.6, -0.7, -0.4], color: [1, 0.85, 0.7] };

// ---------------------------------------------------------------------
// 2. HELPERS — little functions that build things for you
// ---------------------------------------------------------------------

// A solid block you can stand on. (x, top, z) is the middle of its top face.
function block(x, top, z, width, depth, color = [0.45, 0.72, 0.38]) {
  return scene.spawn({
    mesh: Mesh.shared.box,
    position: [x, top - 0.5, z],
    scale: [width, 1, depth],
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
    color: [1, 0.8, 0.2],
    emissive: 0.8,
    tags: ['coin'],
    collider: { half: [0.5, 0.5, 0.5] },
  });
  c.add(new Forge.Spinner(3, 0.15));
  return c;
}

// ---------------------------------------------------------------------
// 3. THE LEVEL — add, move and resize blocks and coins here
// ---------------------------------------------------------------------
block(0, 0, 0, 8, 8, [0.62, 0.6, 0.58]);     // start
block(0, 1, -7, 3, 3);       coin(0, 2.2, -7);
block(4, 2, -11, 3, 3);      coin(4, 3.2, -11);

// A moving platform: give it a start and end point and how many seconds a round trip takes.
const lift = block(4, 2, -17, 3, 3, [0.95, 0.6, 0.25]);
lift.add(new Forge.Mover([4, 1.5, -17], [-4, 1.5, -17], 5));
coin(0, 3.4, -17);

block(-8, 3, -17, 3, 3);     coin(-8, 4.2, -17);
block(-8, 4, -11, 3, 3);
block(-4, 5, -6, 3, 3, [0.4, 0.6, 0.95]);   coin(-4, 6.2, -6);

// ---------------------------------------------------------------------
// 4. THE PLAYER — a ready-made first-person player from Forge Engine
// ---------------------------------------------------------------------
const player = scene.spawn({ position: [0, 1, 2] });
const controls = player.add(new Forge.FirstPersonController(engine.input, {
  speed: 6.5,       // walking speed
  jumpSpeed: 9,     // how high you jump
  onJump: () => Audio.tone({ freq: 300, to: 600, duration: 0.12, type: 'triangle', volume: 0.6 }),
  onFall: () => Audio.tone({ freq: 400, to: 90, duration: 0.4, volume: 0.4 }),
}));

// Boost from the Forge Arcade shop (Solo only)
Forge.Arcade.onItems((items) => { if (items.activeBoost === 'boost-super-jump' && !Forge.Multiplayer.active) controls.jumpSpeed = 11.7; });

// ---------------------------------------------------------------------
// 5. THE RULES — runs 60 times every second
// ---------------------------------------------------------------------
let coins = 0;
let won = false;
let time = 0;
const hud = document.getElementById('hud');

engine.onUpdate = (dt) => {
  time += dt;
  for (const c of Physics.overlapping(player, scene, 'coin')) {
    c.destroy();
    coins++;
    Forge.Arcade.earn(2, 'coin');   // ForgeBucks on Forge Arcade
    Audio.tone({ freq: 880, to: 1760, duration: 0.15, volume: 0.5 });
    if (coins === totalCoins) {
      won = true;
      Forge.Arcade.earn(20, 'all coins');
      if (Forge.Multiplayer.active) Forge.Multiplayer.finish(time, `${time.toFixed(1)}s`, 'lower');   // see section 7
      else showMessage('You win!', 'You collected every coin');
    }
  }
  hud.textContent = `Coins: ${coins} / ${totalCoins}`;
  // Multiplayer: tell the other players where you are and how many coins you have
  Forge.Multiplayer.send({ pos: [...player.position], yaw: scene.camera.yaw, score: coins });
};

// ---------------------------------------------------------------------
// 6. START + PAUSE SCREEN — you can leave this part as it is
// ---------------------------------------------------------------------
const overlay = document.getElementById('overlay');
function showMessage(title, text) {
  overlay.querySelector('h1').textContent = title;
  overlay.querySelector('p').textContent = text;
  overlay.hidden = false;
  engine.paused = true;
  if (document.exitPointerLock) document.exitPointerLock();
}
overlay.addEventListener('click', () => {
  if (won) return location.reload();
  overlay.hidden = true;
  engine.paused = false;
  engine.input.lockPointer();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && overlay.hidden && !won) showMessage('Paused', 'Click to keep playing');
});
addEventListener('keydown', (e) => {
  if ((e.code === 'Escape' || e.code === 'KeyP') && overlay.hidden) showMessage('Paused', 'Click to keep playing');
});

// ---------------------------------------------------------------------
// 7. MULTIPLAYER — on Forge Arcade, players can race each other
// ---------------------------------------------------------------------
// When this game is started from a multiplayer room, 'start' runs. Show the other players,
// a scoreboard, and start everyone together after a countdown.
Forge.Multiplayer.on('start', () => {
  overlay.hidden = true;
  Forge.Multiplayer.ghosts(scene);                                            // other players
  Forge.Multiplayer.scoreboard('Coins', (s) => `${s.score} / ${totalCoins}`);  // live scores
  Forge.Multiplayer.waitForStart(() => { engine.paused = false; });           // 3, 2, 1, GO!
});

scene.camera.position = [0, 1.65, 2];
engine.paused = true;
engine.start();
