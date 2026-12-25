# Forge Engine API reference (v0.11.0)

Everything lives in one global, `Forge`, created by `engine/forge.js`.

- [Engine](#engine)
- [Scene](#scene)
- [Entity](#entity)
- [Component](#component)
- [Camera](#camera)
- [Mesh](#mesh)
- [Physics](#physics)
- [Input](#input)
- [Audio](#audio)
- [Math](#math)
- [Forge Arcade: ForgeBucks](#forge-arcade-forgebucks)
- [Ready-made components](#ready-made-components)

Conventions: vectors are plain arrays `[x, y, z]`, colors are `[r, g, b]` from 0 to 1, angles are in radians, and **+Y is up**. With yaw 0 the camera looks toward **−Z**.

---

## Engine

```js
const engine = new Forge.Engine(canvas, { tickRate: 60 });
engine.start();
```

| Option | Description |
|---|---|
| `tickRate` | Simulation updates per second (default 60) |
| `pixelHeight` | Pixel-art mode: draws the game this many pixels tall (e.g. `200`) and scales it up with crisp, chunky pixels |

| Member | Description |
|---|---|
| `renderer` | The `Forge.Renderer`; `renderer.drawCalls` is the number of draws last frame |
| `input` | The `Forge.Input` for this canvas |
| `scene` | The active `Forge.Scene` |
| `setScene(scene)` | Swap to another scene (for example, a new level) |
| `start()` / `stop()` | Run or stop the loop |
| `paused` | When `true`, updates stop but rendering continues |
| `timeScale` | `0.5` = slow motion, `2` = double speed |
| `fps` | Measured frames per second |
| `onUpdate = (dt) => {}` | Optional hook called after every simulation step |

Game logic runs at a fixed `tickRate` (60 Hz by default), so `dt` is always the same, whatever the monitor's refresh rate. Rendering happens once per display frame.

## Scene

| Member | Description |
|---|---|
| `spawn(options)` | Create an `Entity` from options and add it. Returns the entity. |
| `add(entity)` | Add an existing entity |
| `find(name)` | First entity with that name, or `null` |
| `findByTag(tag)` | Array of entities with that tag |
| `entities` | All live entities |
| `camera` | The scene's `Camera` |
| `light` | `{ direction: [x,y,z], color: [r,g,b] }`: the sun. `direction` is the way the light travels. |
| `ambient` | Ambient light color |
| `fogColor` | Fog color, also used as the sky color |
| `fogDensity` | `0` turns fog off; about `0.01` gives light haze |
| `time` | Seconds of simulated time |

Entities spawned during an update appear at the start of the next one.

## Entity

```js
const crate = scene.spawn({
  name: 'crate',
  tags: ['pushable'],
  mesh: Forge.Mesh.shared.box,
  position: [0, 1, 0],
  rotation: [0, Math.PI / 4, 0],
  scale: [1, 1, 1],
  color: [0.8, 0.5, 0.2],
  solid: true,
});
```

| Option / property | Default | Description |
|---|---|---|
| `name` | auto | For `scene.find` |
| `tags` | `[]` | Stored as a `Set` in `entity.tags` |
| `position`, `rotation`, `scale` | origin, none, 1 | Rotation is Euler `[x, y, z]`, applied Y, then X, then Z |
| `mesh` | `null` | Entities without a mesh are invisible, which is useful for players and triggers |
| `color` | white | Base color |
| `emissive` | `0` | `1` ignores lighting (glowing) |
| `checker` | `0` | Checker tile size in world units; `0` turns it off |
| `opacity` | `1` | Below 1 makes the entity transparent |
| `visible` | `true` | |
| `solid` | `false` | Blocks `Physics.moveAndSlide` |
| `collider` | scale / 2 | `{ half: [x, y, z] }` sets a custom box size |

Methods: `add(component)`, `get(ComponentClass)`, `destroy()`, `bounds()` (returns `{min, max}`), `halfExtents()`, `worldMatrix()`.

Colliders are axis-aligned boxes and ignore rotation.

## Component

Extend `Forge.Component` to give entities behavior. Every method is optional.

```js
class Bobber extends Forge.Component {
  constructor(height) { super(); this.height = height; }
  start() { this.baseY = this.entity.position[1]; }          // once, when added to the scene
  update(dt) {                                              // every tick
    const t = this.entity.scene.time;
    this.entity.position[1] = this.baseY + Math.sin(t) * this.height;
  }
  onDestroy() {}                                            // when the entity is removed
}
entity.add(new Bobber(0.5));
```

Inside a component, `this.entity` is the owner and `this.entity.scene` is its scene.

## Camera

| Property | Default | Description |
|---|---|---|
| `position` | `[0, 2, 5]` | |
| `yaw` | `0` | Turn left/right; positive turns right |
| `pitch` | `0` | Look up/down; positive looks up |
| `fov` | 70° | Vertical field of view in radians |
| `near`, `far` | `0.05`, `500` | Clip distances |
| `ortho` | `0` | Above 0 switches to a flat 2D view with no perspective. The number is how many world units fit from the centre of the screen to the top edge |
| `up` | `[0, 1, 0]` | Which way is "up" on screen. For a camera looking straight down, use `[0, 0, -1]` |

### Making a 2D game

Put the camera above the world looking straight down, switch to the flat view, and turn on pixel-art mode. Then build your sprites from flat boxes with `emissive: 1` so the colours stay crisp:

```js
const engine = new Forge.Engine(canvas, { pixelHeight: 200 });
const cam = engine.scene.camera;
cam.ortho = 9;                 // 18 world units from top to bottom of the screen
cam.position = [0, 40, 0];
cam.pitch = -Math.PI / 2;      // look straight down
cam.up = [0, 0, -1];           // -Z is the top of the screen
cam.near = 1; cam.far = 100;
engine.scene.fogDensity = 0;
```

Things with a higher y are drawn on top. See `games/pixel-highway` on Forge Arcade for a full example.

`forward()` returns the unit vector the camera faces.

## Mesh

Use `Forge.Mesh.shared.box`, `.sphere` or `.plane`. These are unit size (1×1×1) and centered on the origin; size them with `scale`.

To build your own geometry, call `new Forge.Mesh(vertices, indices)`. Vertices are interleaved `[x, y, z, nx, ny, nz, ...]`. Indices are triangles wound counter-clockwise when viewed from the front.

## Physics

| Function | Description |
|---|---|
| `Physics.moveAndSlide(entity, delta, scene)` | Move by `delta`, sliding along solid entities. Returns `{ ground, ceiling, hitX, hitY, hitZ }`; `ground` is the entity landed on. |
| `Physics.overlapping(entity, scene, tag?)` | Entities whose bounds overlap this one, optionally filtered by tag. Use it for pickups and triggers. |
| `Physics.raycast(origin, dir, maxDist, scene, filter?)` | Nearest hit `{ entity, distance, point }` or `null`. `dir` must be normalized. By default it tests solid entities only. |
| `Physics.overlap(boxA, boxB)` | Test two `{min, max}` boxes |

Gravity and velocity are handled by your own components. See `PlayerController` in `examples/sky-orbs/game.js` for a full character controller with jumping, coyote time and moving platforms.

## Input

Key names are [`KeyboardEvent.code`](https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code) values, for example `'KeyW'`, `'Space'`, `'ShiftLeft'` or `'ArrowUp'`.

| Method | Description |
|---|---|
| `isDown(code)` | Key is held |
| `wasPressed(code)` | Key went down this tick |
| `wasClicked(button = 0)` | Mouse button went down this tick |
| `axis(negKeys, posKeys)` | −1, 0 or 1, e.g. `axis(['KeyA'], ['KeyD'])` |
| `consumeMouse()` | `[dx, dy]` mouse movement since the last call (while the pointer is locked) |
| `lockPointer()` | Capture the mouse for FPS controls; call it from a click |
| `locked` | Whether the pointer is captured |

### Controllers

Game controllers (Xbox, PlayStation, Switch Pro, Steam Deck) work automatically and press the same key names, so keyboard games need no changes:

| Controller | Acts like |
|---|---|
| Left stick | `KeyW` `KeyA` `KeyS` `KeyD` and the arrow keys |
| Right stick | Mouse movement (look around) |
| A / Cross | `Space` |
| X / Square | `ShiftLeft` |
| Y / Triangle | `KeyM` |
| Right / left trigger | `KeyW` + `ArrowUp` / `KeyS` + `ArrowDown` |
| D-pad | Arrow keys |
| Start | `Escape` (pause) |

On a start screen with the id `overlay`, the D-pad moves between its buttons and A presses them.

### Touch controls

On touch screens, Forge shows on-screen controls automatically: a joystick, swipe-to-look, **Jump** and **Sprint** buttons, and a pause button. They hide while `#overlay` is showing. Change them for your game:

```js
if (engine.input.touch) engine.input.setTouchControls({
  stick: 'move',          // 'move' (4 directions), 'horizontal', or false
  look: true,             // swipe on the right side to look around
  left: [],               // extra buttons on the left: { label, key }
  buttons: [{ label: 'Jump', key: 'Space' }],   // buttons on the right; key 'Click' acts like a mouse click
  pause: true,            // show the pause button (sends Escape)
});
```

Add `?touch` to the end of your game's address to see touch controls on a computer. While they're showing, the page body has the class `forge-touch-on`, so you can move your HUD out of the way.

## Audio

```js
Forge.Audio.tone({ freq: 440, to: 880, duration: 0.2, type: 'square', volume: 1 });
```

`type` is `'sine'`, `'square'`, `'sawtooth'` or `'triangle'`. `to` slides the pitch. `Forge.Audio.volume` sets the master volume. Browsers only allow sound after the first click or key press, and the engine handles that for you.

## Math

`Forge.Vec3`: `add`, `sub`, `scale`, `dot`, `cross`, `length`, `normalize`, `distance`, `lerp`. Every function returns a new array.

`Forge.Mat4`: `identity`, `multiply`, `perspective`, `orthographic`, `lookAt`, `rotationX/Y/Z`, `fromTRS`, `normalMatrix`. These use column-major `Float32Array`s, the same layout as WebGL.

## Ready-made components

### `Forge.FirstPersonController(input, options)`

A complete first-person player: mouse or arrow-key look, WASD movement, Shift to sprint, Space to jump (with coyote time), gravity, riding `Mover` platforms, and respawning after a fall. It also moves the camera.

```js
const player = scene.spawn({ position: [0, 1, 0] });
const controls = player.add(new Forge.FirstPersonController(engine.input, {
  speed: 6.5, sprintSpeed: 10, jumpSpeed: 9, gravity: 25,
  eyeHeight: 0.65, sensitivity: 0.0025, fallLimit: -25,
  onLand: (ground) => {},   // landed on an entity; check ground.tags for bounce pads, checkpoints and so on
  onJump: () => {},
  onFall: () => {},         // fell below fallLimit, just before respawning
}));
controls.respawnPoint = [0, 1, 0];  // move the respawn spot (for example, at a checkpoint)
controls.velocity[1] = 16;          // launch the player upward (bounce pad)
```

Read `controls.grounded` and `controls.ground` to find out what the player is standing on.

### `Forge.Mover(from, to, period = 4)`

Slides an entity smoothly between two positions. `period` is the seconds for a full round trip. Players using `FirstPersonController` ride along when standing on it.

### `Forge.Spinner(speed = 1.5, bob = 0.25)`

Spins an entity and bobs it up and down. Good for collectibles.

## Forge Arcade: ForgeBucks

Players spend ForgeBucks in the ForgeBucks Shop.

### `Forge.Arcade.earn(amount, reason)`

This legacy call has no effect on a player's balance. Track points and coins inside your game.

### `Forge.Arcade.onItems(fn)`

Runs `fn(items)` straight away and again when the arcade sends the player's equipped shop items. `items` maps a slot to a value, for example `{ 'pixel-highway-paint': '#ffd23a' }`. Only games that have items in the shop receive any.

## Multiplayer

On Forge Arcade, games marked `multiplayer: true` show a **Solo / Multiplayer** choice. Players make a room, share its 4-letter code (up to 6 players), and the host presses **Start**. Your game finds out through `Forge.Multiplayer`. Players can't chat, which keeps them safe.

| Member | Description |
|---|---|
| `active` | `true` when the game was started from a multiplayer room |
| `on('start', fn)` | Runs when the room starts. Build your level here |
| `random()` | Gives every player the same random numbers. Use it to build levels, so everyone gets the same one |
| `mode` | The difficulty the host picked (if your game lists `modes`) |
| `me`, `players` | You (`{ id, name, color }`) and a `Map` of everyone in the room, with their latest `state` and `result` |
| `send(state)` | Share your state (at most 10 times a second). Include `pos` and `yaw` to appear in other players' worlds, and `score` for the scoreboard |
| `ghosts(scene)` | Draws the other players as coloured figures with name tags |
| `scoreboard(title, format)` | A live list of players. `format(state)` returns the text for each player |
| `waitForStart(fn)` | Shows 3, 2, 1, GO! and runs `fn` when everyone starts |
| `finish(score, label, better)` | You're done. Shows the results screen. `better` is `'higher'` or `'lower'` |
| `on('state' / 'join' / 'leave' / 'finish', fn)` | React to other players |

```js
const MP = Forge.Multiplayer;
MP.on('start', () => {
  buildLevel(MP.random);
  MP.ghosts(scene);
  MP.scoreboard('Coins', (s) => `${s.score} / ${total}`);
  MP.waitForStart(() => { engine.paused = false; });
});
engine.onUpdate = (dt) => {
  MP.send({ pos: [...player.position], yaw: scene.camera.yaw, score: coins });
};
// when the player wins:
MP.finish(time, `${time.toFixed(1)}s`, 'lower');
```

To test on one computer, open your game on Forge Arcade with `?nettest` in the address (for example `play.html?nettest#coin-hop`) in two browser tabs.

## Forge Modeler

Open [Modeler](../modeler.html) in a WebGL 2 browser. Save a .forge file to keep
the whole project, including materials and animation. OBJ exports the visible
geometry at the current frame. OBJ import accepts positions and faces, including
relative indices, and triangulates convex polygons as a fan. UVs, normals and
external material files are ignored. Meshes support up to 65,535 vertices each.

### Using a saved model in a game

Serve the .forge file alongside your game. Call this function once with a Forge
scene, then call its returned function with elapsed seconds on each update.

```js
async function loadCar(scene) {
  const response = await fetch('./car.forge');
  if (!response.ok) throw Error('Could not load car');
  const project = await response.json();
  const parts = project.objects.map(o => Forge.Model.spawn(scene, o));
  return seconds => {
    project.objects.forEach((o, i) => {
      const pose = Forge.Model.sample(o, (seconds * 24) % 121);
      for (const field of ['position', 'rotation', 'scale']) {
        parts[i][field] = pose[field].slice();
      }
    });
  };
}
```

- `Mesh.cylinder(segments = 32)` runs along Y. `Mesh.torus(radius = .38, tube = .12)` lies in XY.
- `Model.geometry(mesh)` and `Model.parseOBJ(text)` return local XYZ points and flat triangle indices in `{points, faces}`. `Model.mesh(g)` builds a renderable mesh with area-weighted normals. Dispose replaced meshes with `renderer.disposeMesh(mesh)`.
- `Model.subdivide(g)` splits each triangle into four. `Model.extrude(g, offset, distance)` moves one triangle along its normal and adds side walls. Offset is the first index in faces, a multiple of three. Both return geometry and share unchanged point arrays with the input.
- Set entity roughness, metalness and clearcoat from 0 to 1 for studio reflections. Omitting roughness preserves legacy shading. Object materials use studio reflections by default. The optional mirror floor reflects scene geometry.
- Transform keys use frames 0 through 120 at 24 fps. Rotation is in radians in files and degrees in the editor. Keys are sorted and linearly interpolated. Once a part has a key, editing a transform at a new frame creates another key.

## 4K texture library

Skin materials share a tile derived from [Human Skin.jpg by Bot1036](https://commons.wikimedia.org/wiki/File:Human_Skin.jpg) (CC0). The engine uses the photograph’s fine lines and pores for color variation and estimated relief across 15 tones. Raise Repeat for finer detail on larger parts. Adjust Relief to soften or emphasize the surface under side lighting.

For character parts, click **Skin · 15** (IDs 76–90) or **Clothing · 10** (IDs 91–100). These shortcuts apply a nonmetallic finish and adjust roughness and relief for the material. Clear restores your earlier color and surface settings. Use separate parts for skin and clothing. Textures stay attached as you pose or animate a part.

Select a part in Modeler and click **Browse 100 textures**. Search by name or category. Choosing a texture sets the base tint to white. Use the color picker to tint the surface, Repeat to adjust pattern size, or Clear to restore the original color. Scale with object keeps the same pattern when resizing uniformly. When stretching one axis, Forge keeps the pattern proportional by repeating along the long dimension. Tile per unit repeats the pattern at a fixed physical size as you enlarge the mesh. Lane markings stay centered across the road width in both modes. Stretch to fit restores the original mapping. Use the arrow button to turn a pattern in 90-degree steps. Projects save the ID, tint, mapping, angle and repeat value. In code use textureFit ("Tile" for Scale with object, "World" for Tile per unit or "Stretch") and textureAngle (0, 90, 180 or 270 degrees). OBJ files contain geometry only.

```js
const finish = Forge.Textures.catalog.find(t => t.name === 'Silver Twill');
const part = scene.spawn({
  mesh: Forge.Mesh.box(), texture: finish.id, textureScale: 2,
  roughness: 0.24, metalness: 0.4, clearcoat: 0.8
});
```

The 100 original procedural color maps use triplanar projection in object space. No UV unwrap is needed. Roughness and metalness stay separate material controls. ID 0 disables texturing. IDs 1 through 100 identify built-in patterns. Use `Forge.Textures.pixels(id, 4096)` to generate sRGB RGBA pixels on demand.

The renderer uses 256 px previews while a worker generates the 4096 px maps. Two distinct finishes can occupy full resolution simultaneously, prioritizing `renderer.textureFocus` and then scene order. The next eight visible finishes target 1024 px, and additional finishes target 512 px. The device texture limit applies, and browsers without worker support keep 256 px previews. Use `renderer.textureSize(id)` to check residency. For still scenes, assign `renderer.onTextureReady = () => renderer.render(scene)` for progressive redraws.

## Building models and scenes

Choose **Templates** for the starter gallery, or **New** for an empty scene. Pick a shape and press **Add** to place it at the orbit center. Each part can be moved, reshaped, textured and animated separately.

Use **Save project** before switching projects to keep a separate .forge file. **Open** replaces the current scene with a saved project. **Import model** adds another project's parts alongside the current model and preserves their relative positions and animation. **Add template to current scene** does the same for gallery models. OBJ files add geometry only. The combined scene uses the current lighting and timeline.

### Draw your own mesh

A fresh workspace starts empty. **Draw shape** opens a drawing grid. Place corners with clicks or drag to draw freehand, up to 256 points. Drag existing points to refine the outline. Use **Snap to grid** for exact spacing. Five squares equal one model unit.

The dotted edge closes one continuous outline. The shape may bend inward, but it cannot have holes or crossing edges. Choose a view plane and depth, then select **Make 3D**. Each sketch becomes a separate mesh at the orbit center. Use Vertex or Face mode to refine it, then save the project or export OBJ.

### Transform a part

Select a part, then use the toolbar or press G, R or S. These tools switch to Object mode. Press Escape while dragging to cancel. A finished drag is one undo step. When a part already has animation keys, edits affect the current frame.

- **Move (G)** uses world axes. Drag a colored handle along X, Y or Z, or drag the gold center in the plane of the screen.
- **Rotate (R)** changes the X, Y or Z rotation in degrees. Drag around the labeled ring.
- **Scale (S)** stretches along local axes. Drag a colored square outward to stretch, or drag the gold center upward to enlarge all three dimensions proportionally.
- **Snap** rounds movement to 0.1-unit increments, rotation to 15 degrees and scale factors to 10% steps.
- **Ground** puts the lowest point on the floor. **Center** places the pivot at the origin. Reset rotation sets all angles to zero, and Reset scale returns all scale values to one.

### Studio lighting in 0.8

Click **Lighting** to hide the grid and transform handles and preview the scene. Set the environment, direction and height of the key light, brightness, ambient fill and rim light. Control shadow darkness and softness, then enable the floor and adjust its reflection. Click **Done** to return to editing. Lighting saves in .forge files and appears in PNG captures. OBJ exports only the geometry.

In game code, set the light direction, color and ambient as usual, then opt into the extra rendering passes.

```js
scene.light.direction = [-0.83, -1, 0.46];
scene.studio = { shadow: 0.8, softness: 1.45, rim: 0.38, floor: true, reflection: 0.42 };
```

Shadow and reflection strength range from 0 to 1. Modeler supports softness from 0 to 3 and rim from 0 to 2. Opaque geometry casts directional shadows using a filtered 2048 px depth map. The horizontal floor follows the lowest opaque point and mirrors opaque objects above it. Object materials can also capture neighboring geometry. Set scene.studio to null to disable these passes.

### Surface relief, bevels and reflections in 0.9

Choose a texture and drag **Relief** to change how surface details catch light. The renderer generates height alongside color, including rounded shoulders on bricks. This shading leaves the outline unchanged. **Bake relief into mesh** subdivides and displaces real vertices, then resets Relief to zero. Bake after sizing, beveling and positioning the texture. The baked shape persists in OBJ exports. Fine details depend on the vertex budget. Undo before changing the pattern if you want to remove baked detail.

For a closed solid, choose **Geometry → Bevel**. Radius uses scene units at the current frame. Segments controls the number of steps around an edge from 1 to 8. Use a small radius on narrow parts. Complex or intersecting geometry may require cleanup. In code, Forge.Model.bevel(geometry, radius, segments) works in local mesh units. Forge.Model.bakeRelief(object) returns displaced geometry. Both keep the original mesh intact.

Choose **Chrome**, **Glass** or **Car paint**, or adjust Reflections manually. Opacity controls transparency. Up to four reflective parts capture nearby opaque meshes, with priority given to the selected part. Each capture uses six 256 px views from the part center. Roughness blurs the result. Reflections approximate nearby geometry and exclude the studio floor, transparent objects and recursive reflections. Glass uses transparency without refraction. Set Reflections to zero to skip captures on a part.

```js
const chrome = scene.spawn({
  mesh: Forge.Mesh.sphere(), roughness: .08, metalness: 1, reflections: 1
});
const brick = scene.spawn({
  mesh: Forge.Mesh.box(), position: [1.3, 0, 0],
  texture: 31, relief: .6, roughness: .7
});
```

### Sculpting and mirror symmetry

Choose **Sculpt a sphere** in a blank scene, or select a part and click **Sculpt**. Drag on the mesh with Draw to raise it or Push to dent it. Grab pulls a patch, Inflate expands along individual normals, Smooth averages neighboring vertices, and Flatten brings points toward a plane. Radius is in screen pixels. Strength controls displacement. Wheel zoom changes the size of the brush relative to the model.

X mirror starts enabled. Combine X, Y and Z for up to eight brush locations around the selected part's local origin. Uncheck all three for free sculpting. Mirroring applies to new strokes and leaves existing asymmetry in place. Use a smaller radius for thin surfaces because a large brush may reach through the mesh.

Hold Option or Alt and drag to orbit, Shift-drag to pan, press Escape to cancel a stroke or use Undo to revert a complete stroke. Auto-subdivision adds detail to low-resolution meshes when you sculpt. Subdivide once adds a further level if the mesh budget allows. Sculpting changes the mesh across every animation frame. Save the project or export OBJ to keep the geometry.

## Characters and animation

Open **Character → Add catch animation** for a five-second example. Pause playback and drag the timeline to frame 68. In **Hands**, change a finger curl. In **Face**, animate Blink, Smile and Talk. Use **Style** to choose skin, fabric, hair length and color, or play the cape simulation with wind. The skin scattering control approximates diffusion with wrapped light and a warm backlight.

- **Add rigged character** inserts a stylized figure alongside your work. In Pose, drag the end of a forearm to guide the wrist with inverse kinematics. The chain length controls how many joints follow. For precision use the bone menu, then rotate around X, Y or Z. Finger joints are also in the menu.
- **Rig selected mesh** fits a chain to a custom mesh. Finish sculpting and subdivision first. In Bones, adjust the root and joint positions and append child bones to any parent. Auto weights binds vertices to the two closest bones and replaces manual weights.
- **Weights** paints the selected bone’s influence. A second bone supplies the remainder. Red indicates full influence and blue indicates zero. Use Option or Alt to orbit. Undo reverses a stroke.
- **Set key** records the current pose and transform. Once the first key exists, editing a pose on a different frame creates a new key. Styling, weights and the skeleton stay constant across frames. Save a .forge project for editing. OBJ captures the visible pose and accessory geometry at one frame.
- The built-in figure has a fixed skeleton, procedural hair strands, brows, lashes, expression shapes and an optional ball attached to the palm. The catch example scripts the ball trajectory. Cloth physics uses a pinned cape with gravity, distance constraints and wind. For optional box contacts and garment collisions, see Studio 0.11 below.

### Forge.Character

Use `Character.sample(object, frame)` to get the interpolated pose. Each bone has local bind endpoints `a` and `b` and a parent index. Parents precede children. The pose stores three rotation angles in degrees per bone followed by three expression values. `Character.solve(rig, pose)` returns the posed bones. `Character.skin(points, rig.weights, bones)` produces deformed points without changing the bind mesh. Call `Character.reach(rig, pose, boneIndex, localTarget, chainLength)` to adjust the pose in place. The Modeler generates companion meshes for the example figure.

### Grabbing objects

Choose a rigged character, open **Character → Hands**, pick either hand and a visible unrigged object, then click **Grab**. A cube or sphere can also be created here. The prop snaps to the palm on that frame, with automatic finger curl. Disable **Fit large props to palm** to retain its full size. Set pose keys to animate the arm. On a later frame choose **Release**. The prop stays at the release transform and interpolates toward any later object key. The teal timeline bar shows each grip. Click its entry in Hands to jump to the pickup or × to remove that interval.

The prop’s holds array records half-open intervals by character index, hand, start and optional end. Each hand can carry one object at a time. The grip uses mesh bounds and the palm pose, without collision or gravity simulation. Save .forge for editable animation or export OBJ for the current pose. Download the grab example from Character and load it with Open to inspect both hands.

## Studio 0.11

Open **Studio-take.forge** and press Play for a camera move with an animated figure and simulated skirt. The Camera panel includes the example download. The existing stylized character and older projects remain available.

- **Character → Add detailed human** creates a clothed human with anatomical landmarks and articulated hands. The fitted character, weights and wardrobe use a modified [MakeHuman base mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj) under [CC0](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md). Select **Style** for hair, cape, skirt, fabric and wind. Pinned fabric uses distance constraints and simplified torso, hip and leg colliders. It can intersect during extreme poses. The shirt and trousers follow the skeleton.
- **Inspector → Physics** controls unrigged scene meshes. Enable gravity on a prop and set platforms to Solid obstacle. Playback uses four steps per frame with world-aligned box contacts and a floor at Y = 0. Up to 100 colliders can participate. Keys reset motion. A grabbed prop follows its hand and inherits velocity on release. The simulation does not calculate angular impulses, mesh contacts or cloth self-collision.
- **Curves** edits timing between consecutive keys on the selection or camera. Choose the interval and drag the orange Bézier handles. Timing applies to all channels in the interval. The white point indicates playhead progress.
- **Camera** stores the perspective orbit view at each keyed frame. Key two views, then scrub or play. Set focus distance in scene units, aperture radius and shutter width in frames. Render PNG accumulates lens and time samples at the viewport resolution. The regular viewport shows the camera move without the lens effects.
- **Export 3D** writes binary GLB or FBX. GLB can bake the five-second timeline, camera, physics, 24 fps transforms and mesh morphs every two frames plus object keyframes. The binary payload limit is 144 MiB. FBX 7.4 captures visible world-space geometry and colors at the selected frame. Both formats approximate procedural textures with average colors. Keep a .forge project for editable bones, lighting, texture detail and simulation settings.
- **Layout** adjusts panel widths, scene visibility, resolution and letter shortcuts. Use Tab from the viewport to toggle both side panels. Space plays or pauses. Lower the viewport resolution for large scenes. If normal autosave runs out of space, Restore large project reopens the latest oversized project saved in IndexedDB in this browser. Use Save project for a permanent copy.
