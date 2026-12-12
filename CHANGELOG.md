# Changelog

## 0.6.0
- Multiplayer: rooms with codes, shared random seed, other players with name tags, live scoreboard, 3-2-1 countdown and results

## 0.5.0
- Game controller support (Xbox, PlayStation, Switch Pro, Steam Deck), including menus
- Automatic on-screen touch controls, customisable with `input.setTouchControls()`

## 0.4.0
- `Forge.Arcade.earn(amount)`: reward players with ForgeBucks on Forge Arcade
- `Forge.Arcade.onItems(fn)`: receive the player's equipped ForgeBucks Shop items

## 0.3.0
- 2D games: `camera.ortho` for a flat view with no perspective, and `camera.up` to choose which way is up on screen
- Pixel-art mode: `new Forge.Engine(canvas, { pixelHeight: 200 })`
- `Mat4.orthographic`
- New example on Forge Arcade: Pixel Highway

## 0.2.0
- New ready-made components: `FirstPersonController`, `Mover`, `Spinner`
- Click-and-drag look when the mouse can't be captured
- License changed to the Forge Engine License: games made with Forge Engine are published on Forge Arcade

## 0.1.0 — first public release
- WebGL2 renderer with directional light, ambient, specular, fog, checker texturing, emissive and transparent materials
- Entity / Component scene model
- AABB physics: moveAndSlide, overlap triggers, raycast
- Keyboard, mouse and pointer-lock input
- Synthesized audio
- Fixed-timestep game loop
- Examples: Hello Cube, Sky Orbs
