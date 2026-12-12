# Forge Engine

A tiny, original 3D game engine for the web browser, written from scratch on WebGL2.
**One file. No libraries. No build step. No install.**

![version](https://img.shields.io/badge/version-0.2.0-blue)

> 🎮 **Forge Engine now lives at [Forge Arcade](https://jacob-games-001.github.io/forge-arcade/).** Get the starter kit there, make a game, and post it on the arcade.

## Try it

Download or clone this repository and open `index.html` in Chrome, Safari, Firefox or Edge.

- **Sky Orbs** (`examples/sky-orbs`): a first-person platformer showing off the engine
- **Hello Cube** (`examples/hello-cube`): the smallest Forge program; start here

## Use it in your game

Copy `engine/forge.js` into your project and load it with a script tag:

```html
<canvas id="c" style="width:100vw;height:100vh;display:block"></canvas>
<script src="forge.js"></script>
<script>
  const engine = new Forge.Engine(document.getElementById('c'));
  const cube = engine.scene.spawn({ mesh: Forge.Mesh.shared.box, color: [1, 0.4, 0.2] });

  cube.add(new (class extends Forge.Component {
    update(dt) { this.entity.rotation[1] += dt; }
  })());

  engine.scene.camera.position = [0, 1, 4];
  engine.scene.camera.pitch = -0.2;
  engine.start();
</script>
```

## Features

- **Rendering:** WebGL2 with directional light, ambient light, specular highlights, distance fog, checker texturing, and emissive and transparent materials
- **Entities and components:** attach behavior with `start`, `update(dt)` and `onDestroy`
- **Physics:** axis-aligned box collision with `moveAndSlide`, trigger overlaps and raycasts
- **Input:** keyboard, mouse and pointer-lock mouse look
- **Audio:** synthesized sound effects, so you don't need audio files
- **Game loop:** fixed 60 Hz simulation, pause and time scale
- **Ready-made components:** a first-person player controller, moving platforms and spinners

Full documentation is in **[docs/API.md](docs/API.md)**.

## Publishing your game

Games made with Forge Engine are published on **[Forge Arcade](https://jacob-games-001.github.io/forge-arcade/create.html)**. Zip your game folder and submit it there.

## Project layout

```
engine/forge.js        the engine
examples/hello-cube/   minimal example
examples/sky-orbs/     full demo game
docs/API.md            API reference
```

## License

Copyright (c) 2026 Jacob Burbea. Released under the [Forge Engine License](LICENSE): free to use for making games, and **games made with Forge Engine may be published only on [Forge Arcade](https://jacob-games-001.github.io/forge-arcade/).** Version 0.1.0 was released under the MIT License, and copies of 0.1.0 obtained under it stay MIT.
