# Forge Arcade

**Play free 3D browser games made with Forge Engine, or make and post your own.**

▶ **Play:** https://jacob-games-001.github.io/forge-arcade/
🛠 **Make a game:** https://jacob-games-001.github.io/forge-arcade/create.html

Forge Arcade is the home of games made with **Forge Engine**, a tiny 3D game engine for the browser written from scratch on WebGL2. The engine is free to use, and games made with it are published here.

## Make a game

1. Download the [starter kit](starter-kit.zip). It has Forge Engine and a small working game.
2. Open `index.html` to play it, then edit `game.js` to make it your own.
3. [Submit it](https://jacob-games-001.github.io/forge-arcade/create.html). Approved games go live on the arcade.

Engine documentation: [docs/API.md](docs/API.md)

## License

Forge Engine © 2026 Jacob Burbea, under the [Forge Engine License](LICENSE). It's free to use for making games, and **games made with Forge Engine may be published only on Forge Arcade.** Creators keep ownership of their games.

---

## For the arcade owner: approving a game

1. Open the submission under **Issues** and download the attached `.zip`.
2. Play it on your computer and check that it follows the rules on the *Make a game* page.
3. Choose a short id with no spaces, e.g. `lava-run`, and put the game's files in `games/lava-run/`.
4. Add an entry at the **top** of the list in `games.js`.
5. Upload the changes to GitHub, then close the issue with a comment like "Approved and live!"

Every game runs in a sandboxed frame, so it can't affect the arcade, other games, or players' data.

## Layout

```
index.html      arcade home (game library)
play.html       plays a game: play.html#<game-id>
create.html     how to make and submit a game
games.js        the list of approved games
games/<id>/     one folder per game: index.html, game.js, forge.js, cover
engine/         the latest Forge Engine
starter-kit.zip what creators download
docs/API.md     engine documentation
```
