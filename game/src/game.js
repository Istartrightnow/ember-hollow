// The rules of the hollow: what the state is, what mining and placing do, how the lantern
// State transitions live here so the HUD and renderer stay passive observers.
// burns down and how a run ends. The renderer, the HUD, the audio and the mites are all
// driven from here, and none of them knows about the others.
import { B, BLOCKS, HOTBAR, LIGHT, PLAYER, START_STOCK, WORLD } from './config.js';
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
    this.stats = { score: 0, seams: 0, lit: 0, peakLit: 0, time: 0 };
    this.inventory = {};
    this.selected = 0;
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.hudTimer = 0;
    this.joltTimer = 0;
    this.onGameOver = null;

    this.lightTimer = 0;
    this.input.onGesture = () => {
      this.audio.start();
      if (this.state === 'title') this.begin();
      else if (this.state === 'playing' && !this.input.locked) {
        this.paused = false;
        this.input.requestLock();
      }
    };
    this.input.onLockChange = (locked) => {
      if (this.state !== 'playing') return;
      this.paused = !locked;
    };
  }

  /** Build (or rebuild) the world for a seed and put the walker on the surface. */
  load(seed) {
    this.seed = seed >>> 0;
    this.world = new World(this.seed);
    this.view.setWorld(this.world);
    this.light = new LightField(this.world);
    this.mites.reset();
    const point = this.world.spawnPoint(WORLD.x / 2 + 3, WORLD.z / 2 - 2);
    this.player.spawnAt(point, 0.6);
    this.view.camera.position.set(point.x, point.y + PLAYER.eye, point.z);

    this.inventory = { ...START_STOCK };
    this.selected = 0;
    this.lightLevel = LIGHT.start;
    this.stats = { score: 0, seams: 0, lit: 0, peakLit: 0, time: 0 };
    this.mineCooldown = 0;
    this.placeCooldown = 0;
    this.paused = false;
    this.hud.setHotbar(this.inventory, this.selected);
    this.hud.setStats(this.lightLevel, 0, 0);
  }

  begin() {
    if (this.state === 'playing') return;
    if (this.state === 'over') {
      this.load((Math.random() * 1e9) >>> 0);
    }
    this.state = 'playing';
    this.hud.showTitle(false);
    this.hud.showGameOver(false);
    this.hud.setVisible(true);
    this.input.requestLock();
    this.audio.start();
    this.hud.toast('the lantern is lit — find ember seams below', 2600);
  }

  endRun() {
    this.state = 'over';
    this.hud.setVisible(false);
    this.hud.showGameOver(true, this.stats);
    document.exitPointerLock?.();
    this.audio.gameOver();
    this.onGameOver?.(this.stats);
  }

  restart() {
    this.load((Math.random() * 1e9) >>> 0);
    this.state = 'title';
    this.hud.showGameOver(false);
    this.hud.showTitle(true);
    this.hud.setVisible(false);
    this.begin();
  }

  update(dt) {
    this.time += dt;
    this.hud.update(dt);

    if (this.input.tapped('KeyR') && this.state === 'over') this.restart();

    if (this.state === 'playing') {
      this.turnHead();
      if (!this.paused) this.step(dt);
      this.applyCamera();
    } else if (!this.cameraLock) {
      // the title and the death screen get their own slow drift; nothing else may move the camera
      this.idleCamera(dt, this.state === 'posed');
    }

    this.tickLights(dt);
    this.view.sparks?.update(dt);
    this.view.render();
    this.input.endFrame();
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
      const nearby = this.light.near(eye.x, eye.z, 24).filter((s) => s.kind === B.glow || s.kind === B.ember);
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

    if (this.input.mouse.left && this.mineCooldown <= 0) {
      this.mine(hit);
      this.mineCooldown = PLAYER.mineInterval;
    }
    if (this.input.mouse.right && this.placeCooldown <= 0) {
      this.place(hit);
      this.placeCooldown = PLAYER.placeInterval;
    }

    this.burnLantern(dt);
    this.mites.update(dt, this.player, this.light, this.world, {
      onBite: (p) => this.bitten(p),
      onBurn: () => {
        this.stats.score += LIGHT.miteBurnScore;
        this.audio.burn();
        this.hud.toast('the light burns a shadow away', 1100);
      },
    });

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      this.stats.lit = this.light.litArea(15, 0.3);
      this.stats.peakLit = Math.max(this.stats.peakLit, this.stats.lit);
    }
    this.hud.setStats(this.lightLevel, this.stats.score, this.stats.lit);

    if (this.lightLevel <= 0) this.endRun();
  }

  select(index) {
    this.selected = index;
    this.hud.setHotbar(this.inventory, this.selected);
  }

  mine(hit) {
    if (!hit) return;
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
    } else {
      this.audio.mine(hit.id === B.wood ? 'wood' : hit.id === B.dirt || hit.id === B.ash ? 'soft' : 'stone');
    }
    this.hud.setHotbar(this.inventory, this.selected);
  }

  place(hit) {
    if (!hit) return;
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

  burnLantern(dt) {
    let drain = LIGHT.drainPerSecond;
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
