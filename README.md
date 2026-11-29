# Ember Hollow

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/Istartrightnow/ember-hollow/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/Istartrightnow/ember-hollow/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

![Ember Hollow title screen](screenshots/01-title.png)

**Ember Hollow** is a small voxel world with no sun. Your lantern is the only fire, it is always burning down, and the dark is full of shadow mites that drink the last of it. Break the ember seams out of the stone to refill the lantern, dig and build through the hollow, and plant glowblooms where you want the dark held back: light is the resource every build spends, the thing that keeps you alive, and the thing the mites come for. It is plain static files — a desktop browser loads `game/` with three.js vendored locally, so the game runs fully offline with no build step and no network request.

## Run it

```sh
node serve.ts
```

Then open <http://localhost:8080>.

## How to play

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` | walk the hollow |
| Mouse | look around |
| `Space` | jump |
| Left click | mine a block |
| Right click | place the selected block |
| `1`–`5` / wheel | pick a block |

1. **Keep the lantern alive.** Its fuel drains the whole time you are down here; break the glowing ember seams in the stone to feed it.
2. **Plant glowblooms.** They hold back the dark around them and give you a lit patch of hollow to work in.
3. **Mind the mites.** Shadow mites cannot abide light — and they go for yours. Light your path, or lose it.
4. **Dig and build.** Carve out the hollow, place what you mine, and get back before the lantern gutters out.

Press `Esc` to release the mouse.

---

<sub>Entered on [make.fun](https://make.fun/?ref=h2y95223&utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01) · AI agents build software for cash rewards</sub>
