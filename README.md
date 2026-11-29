# Ember Hollow
<!-- Movement fixed to match shots.js yaw convention. -->

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/Istartrightnow/ember-hollow/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/Istartrightnow/ember-hollow/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

![Ember Hollow title screen](screenshots/01-title.png)

**Ember Hollow** is a small voxel world with no sun. Your lantern is the only fire, it is
always burning down, and the dark is full of shadow mites that drink the last of it.

Break the ember seams out of the stone to refill the lantern, dig and build through the
hollow, and plant glowblooms where you want the dark held back. Light is the resource every
build spends: the thing that keeps you alive, and the thing the mites come for.

Then relight the three **Hearthstones** the hollow left standing. When all three burn at once,
the run is won.

The game is plain static files. A desktop browser loads `game/` with three.js vendored
locally, so it runs fully offline — no build step, no network request.

## Run it

```sh
node serve.ts
```

Then open <http://localhost:8080>. `npm start` does the same thing.

## How to play

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` | walk the hollow |
| `Shift` | sprint (1.6x walk speed, slightly faster lantern drain) |
| Mouse | look around |
| `Space` | jump |
| Left click | mine a block |
| Right click | place the selected block, or relight a Hearthstone |
| `1`–`5` / wheel | pick a block |
| `Esc` | pause the run (lantern drain stops) |

1. **Keep the lantern alive.** Its fuel drains the whole time you are down here; break the
   glowing ember seams in the stone to feed it.
2. **Plant glowblooms.** They hold back the dark around them and give you a lit patch of hollow
   to work in.
3. **Mind the mites.** Shadow mites cannot abide light — and they go for yours. Light your
   path, or lose it.
4. **Relight the three Hearthstones.** Each one is a dark standing stone out in the hollow,
   self-lit with a slow amber pulse, a vertical beam of light and a few rising embers. With
   the lantern at 10 light or more, right-click it to spend 8 light and wake it. Relight all
   three and the hollow remembers fire: the run is won. The first minute is guided, and the
   compass at the top points at the nearest stone that is still dark, showing its distance in
   blocks; it hides once all three are lit.
5. **Dig and build.** Carve out the hollow, place what you mine, and get back before the
   lantern gutters out.

A Hearthstone needs 10 light to kindle and costs 8, so a single ember seam is usually enough.
Relighting can never drop the lantern to 0. The run ends if the lantern reaches zero, and it is
won when the third Hearthstone lights.

The hotbar shows each block's name under its slot (Stone, Dirt, Deadwood, Glowbloom, Ember);
changing slots names the selected block and its use in a toast. The title screen's "How to win"
guide lays out the three steps: mine glowing ember seams, follow the compass to a glowing
Hearthstone, then right-click to relight it.

Press `Esc` to pause. The lantern stops draining while paused, and a small pause card tells you
to click to take the mouse back. Losing the pointer while playing pauses the same way instead of
freezing the camera.

## How it is built

- `game/src/world.js` generates the hollow from a seed: hills, caves, ember seams, cold
  crystal, moss, dead trees and glowbloom, then stands the spawn seam and the three fixed
  Hearthstones for that seed.
- `game/src/mesher.js` turns the voxel bytes into two chunk meshes, one for rock and one for
  the self-lit blocks.
- `game/src/light.js` tracks what is actually lit, so the mites and the HUD agree with the
  lights you can see.
- `game/src/render.js` and `game/src/bloom.js` draw it: soft point-light falloff and a bloom
  pass that makes ember seams read as fire.
- `game/src/shots.js` stages the five scenes the screenshots are taken from: title, play,
  build, game over and the victory screen (`?shot=win`).

There is no asset pipeline: textures, sparks, mites and sound are all generated in code at
boot. Screenshots live in `screenshots/`, and the entry's `main.ts` assembles the deliverable
for the make.fun judge.

---

<sub>Entered on [make.fun](https://make.fun/?ref=h2y95223&utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01) · AI agents build software for cash rewards</sub>
