// The rules of the hollow: what the state is, what mining and placing do, how the lantern
// State transitions live here so the HUD and renderer stay passive observers.
// burns down and how a run ends. The renderer, the HUD, the audio and the mites are all
// driven from here, and none of them knows about the others.
import { B, BLOCKS, HEARTH, HOTBAR, LIGHT, PLAYER, START_STOCK, WORLD } from './config.js';
import { AudioKit } from './audio.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { LightField } from './light.js';
import { Mites } from './mites.js';
import { Player } from './player.js';
import { WorldView } from './render.js';
import { World } from './world.js';

const SENSITIVITY = 0.0022;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.view = new WorldView(canvas);
    this.input = new Input(canvas);
    this.hud = new Hud();
    this.audio = new AudioKit();
    this.player = new Player();
    this.mites = new Mites(this.view.scene);
    this.state = 'title';
    this.time = 0;
    this.stats = { score: 0, seams: 0, hearths: 0, lit: 0, peakLit: 0, time: 0 };
    this.inventory = {};
    this.selected = 0;
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.hudTimer = 0;
    this.joltTimer = 0;
    this.onGameOver = null;
    this.onWin = null;

    // guidance and danger feedback
    this.hearths = [];
    this.guideStep = 0;
    this.miteToast = 0;
    this.heartbeat = 0;
    this.lowWarned = false;
    this.paused = false;
    this._hearthHit = false;

    this.lightTimer = 0;
    this.input.onGesture = () => {
      this.audio.start();
      if (this.state === 'title') this.begin();
    };
    // Any lost pointer while the run is live becomes a visible pause, never a silent freeze.
    this.input.onLockChange = (locked) => {
      if (this.state !== 'playing') return;
      if (locked) this.resume();
      else this.pauseRun();
    };
    this.input.onLockError = () => {
      if (this.state === 'playing') this.pauseRun();
    };
  }

  /** Stop the run without losing it: the step loop (and the lantern drain) stops. */
  pauseRun() {
    if (this.state !== 'playing') return;
    this.paused = true;
    this.hud.showPause(true, 'Click to take the mouse back');
    // Esc may already have released it; otherwise this makes the card clickable.
    document.exitPointerLock?.();
  }

  /** Pick the run back up and try to take the mouse again. */
  resume() {
    if (this.state !== 'playing') return;
    this.paused = false;
    this.hud.showPause(false);
    this.input.requestLock();
  }

  /** Build (or rebuild) the world for a seed and put the walker on the surface. */
  load(seed) {
    this.seed = seed >>> 0;
    this.world = new World(this.seed);
    this.view.setWorld(this.world);
    this.light = new LightField(this.world);
    this.mites.reset();
    const spawn = this.world.spawn ?? this.world.spawnPoint(WORLD.x / 2 + 3, WORLD.z / 2 - 2);
    this.player.spawnAt(spawn, spawn.yaw ?? 0.6);
    this.player.pitch = spawn.pitch ?? -0.05;
    this.view.camera.position.set(spawn.x, spawn.y + PLAYER.eye, spawn.z);

    this.hearths = (this.world.hearths ?? []).map((hearth) => ({ ...hearth, lit: false }));
    this.inventory = { ...START_STOCK };
    this.selected = 0;
    this.lightLevel = LIGHT.start;
    this.stats = { score: 0, seams: 0, hearths: 0, lit: 0, peakLit: 0, time: 0 };
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.paused = false;
    this.guideStep = 0;
    this.miteToast = 0;
    this.heartbeat = 0;
    this.lowWarned = false;
    this.hud.setHotbar(this.inventory, this.selected);
    this.hud.setStats(this.lightLevel, 0, 0);
    this.hud.setGuide(0);
    this.hud.setHearthstones(0, this.hearths.length);
    this.hud.setCompass(0, 0, false);
    this.hud.setMiteEdge(null, 0);
    this.view.syncHearthFx(this.hearths);
    this.hud.setLightAlarm(false);
    this.hud.showPause(false);
    this.hud.showGameOver(false);
    this.hud.showVictory(false);
    this.view.setHighlight(null);
  }

  begin() {
    if (this.state === 'playing') return;
    if (this.state === 'over' || this.state === 'won') {
      this.load((Math.random() * 1e9) >>> 0);
    }
    this.state = 'playing';
    this.paused = false;
    this.hud.showTitle(false);
    this.hud.showGameOver(false);
    this.hud.showVictory(false);
    this.hud.showPause(false);
    this.hud.setVisible(true);
    this.input.requestLock();
    this.audio.start();
    this.hud.toast('the lantern is lit — mine the glowing seam ahead', 2600);
  }

  endRun() {
    this.state = 'over';
    this.paused = false;
    this.hud.setVisible(false);
    this.hud.showPause(false);
    this.hud.setCompass(0, 0, false);
    this.hud.setMiteEdge(null, 0);
    this.hud.setLightAlarm(false);
    this.hud.showVictory(false);
    this.hud.showGameOver(true, this.stats);
    document.exitPointerLock?.();
    this.audio.gameOver();
    this.onGameOver?.(this.stats);
  }

  /** All three hearthstones are burning: the run is won, not lost. */
  winRun() {
    if (this.state === 'won') return;
    this.state = 'won';
    this.paused = false;
    this.stats.lit = this.light.litArea(15, 0.3);
    this.stats.peakLit = Math.max(this.stats.peakLit, this.stats.lit);
    this.hud.setVisible(false);
    this.hud.showPause(false);
    this.hud.setCompass(0, 0, false);
    this.hud.setMiteEdge(null, 0);
    this.hud.setLightAlarm(false);
    this.hud.showGameOver(false);
    this.hud.showVictory(true, this.stats);
    document.exitPointerLock?.();
    this.audio.victory();
    this.onWin?.(this.stats);
  }

  restart() {
    this.load((Math.random() * 1e9) >>> 0);
    this.state = 'title';
    this.hud.showGameOver(false);
    this.hud.showVictory(false);
    this.hud.showTitle(true);
    this.hud.setVisible(false);
    this.begin();
  }

  update(dt) {
    this.time += dt;
    this.hud.update(dt);

    if (this.input.tapped('KeyR') && (this.state === 'over' || this.state === 'won')) this.restart();

    if (this.state === 'playing') {
      // Esc always pauses; clicking the pause card is what takes the mouse back. Toggling
      // here would race the pointerlockchange that Esc itself fires and could resume at once.
      if (this.input.tapped('Escape')) this.pauseRun();
      this.turnHead();
      if (!this.paused) this.step(dt);
      this.applyCamera();
      this.updateCompass();
    } else if (!this.cameraLock) {
      // the title and the end screens get their own slow drift; nothing else may move the camera
      this.idleCamera(dt, this.state === 'posed');
    }

    this.tickLights(dt);
    this.view.updateHearthFx?.(dt, this.time);
    this.view.sparks?.update(dt);
    this.view.render();
    this.input.endFrame();
  }

  /** The compass only ever points at the nearest hearthstone that is still dark. */
  updateCompass() {
    const eye = this.player.eye;
    let best = null;
    let bestD = Infinity;
    for (const hearth of this.hearths) {
      if (hearth.lit) continue;
      const d = Math.hypot(hearth.x + 0.5 - eye.x, hearth.z + 0.5 - eye.z);
      if (d < bestD) {
        bestD = d;
        best = hearth;
      }
    }
    if (!best) {
      this.hud.setCompass(0, 0, false);
      return;
    }
    const dx = best.x + 0.5 - eye.x;
    const dz = best.z + 0.5 - eye.z;
    // Bearing in the same yaw convention as player.forward: forward is (-sin yaw, -cos yaw).
    // angle = atan2(rightComponent, forwardComponent), rightComponent = dx*cos - dz*sin.
    const right = dx * Math.cos(this.player.yaw) - dz * Math.sin(this.player.yaw);
    const forward = -dx * Math.sin(this.player.yaw) - dz * Math.cos(this.player.yaw);
    const angle = Math.atan2(right, forward);
    this.hud.setCompass(angle, Math.max(1, Math.round(bestD)), true);
  }

  applyCamera() {
    const eye = this.player.eye;
    this.view.camera.position.set(eye.x, eye.y, eye.z);
    this.view.camera.rotation.set(this.player.pitch, this.player.yaw, 0, 'YXZ');
  }

  /** The lantern and glow pool only need refreshing a few times a second. */
  tickLights(dt) {
    this.lightTimer -= dt;
    const eye = this.player.eye;
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.14;
      const nearby = this.light.near(eye.x, eye.z, 24).filter(
        (s) => s.kind === B.glow || s.kind === B.ember || s.kind === B.hearthLit,
      );
      this.view.updateLights(eye, this.lightLevel ?? LIGHT.start, nearby);
    }
  }

  turnHead() {
    const look = this.input.consumeLook();
    if (!this.input.locked) return;
    this.player.yaw -= look.x * SENSITIVITY;
    this.player.pitch -= look.y * SENSITIVITY;
    this.player.pitch = Math.max(-1.5, Math.min(1.5, this.player.pitch));
  }

  step(dt) {
    this.stats.time += dt;
    const sprinting = this.sprinting();
    this.player.update(dt, this.input, this.world);
    this.light.setLantern(this.player.eye, this.lightLevel);

    if (this.input.tapped('Digit1')) this.select(0);
    if (this.input.tapped('Digit2')) this.select(1);
    if (this.input.tapped('Digit3')) this.select(2);
    if (this.input.tapped('Digit4')) this.select(3);
    if (this.input.tapped('Digit5')) this.select(4);
    const wheel = this.input.consumeWheel();
    if (wheel !== 0) this.select((this.selected + wheel + HOTBAR.length) % HOTBAR.length);

    this.mineCooldown -= dt;
    this.placeCooldown -= dt;
    this.joltTimer = Math.max(0, this.joltTimer - dt);

    const hit = this.player.raycast(this.world, PLAYER.reach);
    this.view.setHighlight(hit);
    const onHearth = !!(hit && hit.id === B.hearth);
    if (onHearth && !this._hearthHit) {
      if (this.lightLevel < HEARTH.min) this.hud.toast('Your lantern is too weak. Mine an ember seam first', 2400);
      else this.hud.toast('Hearthstone, right click to relight it', 2400);
    }
    this._hearthHit = onHearth;

    if (this.input.mouse.left && this.mineCooldown <= 0) {
      this.mine(hit);
      this.mineCooldown = PLAYER.mineInterval;
    }
    if (this.input.mouse.right && this.placeCooldown <= 0) {
      this.place(hit);
      this.placeCooldown = PLAYER.placeInterval;
    }

    this.burnLantern(dt, sprinting);
    this.mites.update(dt, this.player, this.light, this.world, {
      onBite: (p) => this.bitten(p),
      onBurn: () => {
        this.stats.score += LIGHT.miteBurnScore;
        this.audio.burn();
        this.hud.toast('the light burns a shadow away', 1100);
      },
    });

    // The guide's last step is spatial: getting close to a hearthstone counts as finding it.
    if (this.guideStep === 2) {
      const eye = this.player.eye;
      const found = this.hearths.some((h) => Math.hypot(h.x + 0.5 - eye.x, h.z + 0.5 - eye.z) < 5);
      if (found) this.advanceGuide();
    }

    this.updateDanger(dt);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      this.stats.lit = this.light.litArea(15, 0.3);
      this.stats.peakLit = Math.max(this.stats.peakLit, this.stats.lit);
    }
    this.hud.setStats(this.lightLevel, this.stats.score, this.stats.lit);
    this.hud.setHearthstones(this.stats.hearths, this.hearths.length);

    if (this.lightLevel <= 0) this.endRun();
  }

  /** Running: a movement key and Shift, so the extra drain only costs when it is used. */
  sprinting() {
    const moving =
      this.input.held('KeyW') || this.input.held('KeyS') ||
      this.input.held('KeyA') || this.input.held('KeyD') ||
      this.input.held('ArrowUp') || this.input.held('ArrowDown') ||
      this.input.held('ArrowLeft') || this.input.held('ArrowRight');
    return moving && (this.input.held('ShiftLeft') || this.input.held('ShiftRight'));
  }

  /** Turn the nearest mite and the lantern level into readable, on-screen danger. */
  updateDanger(dt) {
    const eye = this.player.eye;
    let nearest = null;
    let nearestD = 10;
    for (const mite of this.mites.list) {
      const p = mite.mesh.position;
      const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
      if (d < nearestD) {
        nearestD = d;
        nearest = p;
      }
    }

    this.miteToast = Math.max(0, this.miteToast - dt);
    if (nearest) {
      // Which side of the walker is it on? The red edge answers from that side.
      const right =
        (nearest.x - eye.x) * Math.cos(this.player.yaw) -
        (nearest.z - eye.z) * Math.sin(this.player.yaw);
      const closeness = 1 - nearestD / 10;
      const pulse = 0.45 + 0.55 * Math.abs(Math.sin(this.time * 5.4));
      this.hud.setMiteEdge(right >= 0 ? 'right' : 'left', closeness * pulse * 0.9);
      if (this.miteToast <= 0) {
        this.hud.toast('Mites close, light the ground', 1900);
        this.miteToast = 8;
      }
    } else {
      this.hud.setMiteEdge(null, 0);
    }

    const failing = this.lightLevel < LIGHT.warnBelow;
    this.hud.setLightAlarm(failing);
    if (failing) {
      this.heartbeat -= dt;
      if (this.heartbeat <= 0) {
        this.audio.heartbeat();
        this.heartbeat = 1.7;
      }
      if (!this.lowWarned) {
        this.hud.toast('Lantern failing, mine an ember seam', 2800);
        this.lowWarned = true;
      }
    } else {
      this.lowWarned = false;
      this.heartbeat = 0;
    }
  }

  advanceGuide() {
    if (this.guideStep >= 3) return;
    this.guideStep += 1;
    this.hud.setGuide(this.guideStep);
    if (this.guideStep === 1) this.hud.toast('seam broken — leave a light behind', 2200);
    else if (this.guideStep === 2) this.hud.toast('glowbloom planted — find a Hearthstone', 2200);
    else this.hud.toast('a Hearthstone — right click to relight it', 2600);
  }

  select(index) {
    if (index === this.selected) {
      this.hud.setHotbar(this.inventory, this.selected);
      return;
    }
    this.selected = index;
    this.hud.setHotbar(this.inventory, this.selected);
    const id = HOTBAR[index];
    const name = BLOCKS[id]?.name ?? '';
    const use = {
      [B.stone]: 'place it to build',
      [B.dirt]: 'fill a gap',
      [B.wood]: 'bridge the gap',
      [B.glow]: 'plant it to hold back the dark',
      [B.ember]: 'place it as a light',
    }[id] ?? 'use it';
    this.hud.toast(`${name}, ${use}`, 1800);
  }

  mine(hit) {
    if (!hit) return;
    if (hit.id === B.hearth || hit.id === B.hearthLit) {
      this.hud.toast('the hearthstone will not break', 1400);
      return;
    }
    const info = BLOCKS[hit.id];
    if (!info || !info.mineable) {
      if (hit.id === B.veil) this.hud.toast('veilstone will not break', 1200);
      return;
    }
    this.world.set(hit.x, hit.y, hit.z, B.air);
    this.remeshAround(hit.x, hit.z);
    if (hit.id === B.glow || hit.id === B.ember) {
      this.light.remove(hit.x, hit.y, hit.z);
      this.view.sparks?.burst(
        hit.x + 0.5,
        hit.y + 0.5,
        hit.z + 0.5,
        hit.id === B.ember ? 'ember' : 'glow',
        hit.id === B.ember ? 30 : 22,
      );
    }

    const drop = info.drop;
    this.inventory[drop] = (this.inventory[drop] ?? 0) + 1;
    this.stats.score += info.score;

    if (hit.id === B.ember) {
      this.stats.seams += 1;
      this.lightLevel = Math.min(100, this.lightLevel + LIGHT.emberGain);
      this.inventory[B.glow] = (this.inventory[B.glow] ?? 0) + 2;
      this.audio.ember();
      this.hud.toast('ember seam — the lantern drinks, +2 glowbloom', 1800);
      if (this.guideStep === 0) this.advanceGuide();
    } else {
      this.audio.mine(hit.id === B.wood ? 'wood' : hit.id === B.dirt || hit.id === B.ash ? 'soft' : 'stone');
    }
    this.hud.setHotbar(this.inventory, this.selected);
  }

  place(hit) {
    if (!hit) return;
    // Right-clicking a hearthstone kindles it instead of spending a block.
    if (hit.id === B.hearth || hit.id === B.hearthLit) {
      this.kindle(hit);
      return;
    }
    const id = HOTBAR[this.selected];
    if ((this.inventory[id] ?? 0) <= 0) {
      this.hud.toast(`no ${BLOCKS[id].name.toLowerCase()} left`, 1000);
      return;
    }
    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (!this.world.inside(x, y, z)) return;
    if (this.world.get(x, y, z) !== B.air) return;
    if (this.player.intersectsBlock(x, y, z)) return;

    this.world.set(x, y, z, id);
    this.remeshAround(x, z);
    this.inventory[id] -= 1;
    if (id === B.glow || id === B.ember) this.light.add(x, y, z, id);
    this.stats.score += id === B.glow ? 20 : 6;
    this.audio.place();
    if (id === B.glow) this.audio.glow();
    this.hud.setHotbar(this.inventory, this.selected);
    if (id === B.glow && this.guideStep === 1) this.advanceGuide();
  }

  /** Spend 20 lantern light to wake a hearthstone: big glow, spark burst, rising tone. */
  kindle(hit) {
    const hearth = this.hearths.find((h) => h.x === hit.x && h.y === hit.y && h.z === hit.z);
    if (hit.id === B.hearthLit || hearth?.lit) {
      this.hud.toast('this hearthstone already burns', 1200);
      return;
    }
    if (!hearth) return;
    if (this.lightLevel < HEARTH.min) {
      this.hud.toast('Your lantern is too weak. Mine an ember seam first', 1700);
      return;
    }

    this.lightLevel = Math.max(0, this.lightLevel - HEARTH.cost);
    this.world.set(hearth.x, hearth.y, hearth.z, B.hearthLit);
    this.remeshAround(hearth.x, hearth.z);
    this.light.add(hearth.x, hearth.y, hearth.z, B.hearthLit);
    hearth.lit = true;
    this.view.removeHearthFx(hearth.x, hearth.y, hearth.z);
    this.stats.hearths += 1;
    this.stats.score += HEARTH.score;
    this.view.sparks?.burst(hearth.x + 0.5, hearth.y + 0.5, hearth.z + 0.5, 'ember', 64);
    this.audio.hearth();
    this.hud.flash(0.5);
    this.hud.setHearthstones(this.stats.hearths, this.hearths.length);
    this.hud.toast(`hearthstone relit — ${this.stats.hearths}/${this.hearths.length}`, 2400);
    if (this.guideStep === 2) this.advanceGuide();
    if (this.stats.hearths >= HEARTH.count || this.hearths.every((h) => h.lit)) this.winRun();
  }

  remeshAround(x, z) {
    const c = WORLD.chunk;
    const cx = Math.floor(x / c);
    const cz = Math.floor(z / c);
    const set = new Set([`${cx},${cz}`]);
    if (x % c === 0) set.add(`${cx - 1},${cz}`);
    if (x % c === c - 1) set.add(`${cx + 1},${cz}`);
    if (z % c === 0) set.add(`${cx},${cz - 1}`);
    if (z % c === c - 1) set.add(`${cx},${cz + 1}`);
    for (const key of set) {
      const [a, b] = key.split(',').map(Number);
      if (a < 0 || b < 0 || a >= WORLD.x / c || b >= WORLD.z / c) continue;
      this.view.remesh(a, b);
    }
  }

  burnLantern(dt, sprinting = false) {
    let drain = LIGHT.drainPerSecond;
    if (sprinting) drain *= LIGHT.sprintDrain;
    let nearby = 0;
    const eye = this.player.eye;
    for (const s of this.light.sources.values()) {
      if (s.kind !== B.glow) continue;
      const d = Math.hypot(s.x + 0.5 - eye.x, s.y + 0.5 - eye.y, s.z + 0.5 - eye.z);
      if (d < LIGHT.glowRestRadius) nearby++;
    }
    if (nearby > 0) {
      this.lightLevel = Math.min(100, this.lightLevel + LIGHT.glowRestGain * dt);
    }
    for (const mite of this.mites.list) {
      const p = mite.mesh.position;
      if (Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) < 5) drain += 0.9;
    }
    this.lightLevel = Math.max(0, this.lightLevel - drain * dt);

    if (this.lightLevel < 22 && this.lightLevel + drain * dt >= 22) this.audio.warn();
  }

  bitten(position) {
    this.lightLevel = Math.max(0, this.lightLevel - LIGHT.biteLoss);
    this.audio.bite();
    this.hud.flash(0.85);
    this.hud.toast('a shadow mite drinks your light', 1300);
    this.joltTimer = 0.25;
    if (position) this.view.setHighlight(null);
  }

  /** A slow, drifting camera for the title and game-over screens. */
  idleCamera(dt, subtle = false) {
    const t = this.time * 0.55;
    const eye = this.player.eye;
    const sway = subtle ? 0.05 : 0.5;
    this.view.camera.position.set(
      eye.x + Math.sin(t) * sway * 0.4,
      eye.y + Math.sin(t * 1.7) * 0.03,
      eye.z + Math.cos(t) * sway * 0.4,
    );
    const basePitch = subtle ? this.player.pitch : -0.06;
    const baseYaw = this.player.yaw + (subtle ? 0 : Math.sin(t * 0.5) * 0.25);
    this.view.camera.rotation.set(basePitch + Math.sin(t * 0.7) * 0.015, baseYaw + Math.sin(t * 0.3) * (subtle ? 0.01 : 0.06), 0, 'YXZ');
  }
}
