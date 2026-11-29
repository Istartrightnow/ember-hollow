// Verification harness: exercises the game's real methods and the real DOM over the DevTools
// Run after edits to catch regressions in movement and lighting.
// protocol, prints one JSON report, then reloads the staged scenes and writes their frames to
// .shots/. Serve the game first (`node serve.ts`); run with `node .shots/verify.mjs`.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080/';
const PORT = 9223;

const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ember-verify-profile')}`,
  '--window-size=1280,720', `${BASE}?seed=7`,
], { stdio: 'ignore' });

/** Connect to the page target and give it small promise-based CDP wrappers. */
async function connect() {
  let target = null;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {
      // not listening yet
    }
  }
  if (!target) throw new Error('no page target');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    const resolve = msg.id && pending.get(msg.id);
    if (resolve) {
      pending.delete(msg.id);
      resolve(msg);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params?.exceptionDetails;
      exceptions.push(d?.exception?.description ?? d?.text ?? 'exception');
    }
    if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
      consoleErrors.push(msg.params.entry.text);
    }
  });

  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = nextId++;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      const d = r.result.exceptionDetails;
      return { error: d.exception?.description ?? d.text ?? 'exception' };
    }
    return r.result?.result?.value;
  };

  return { ws, send, evaluate, exceptions, consoleErrors };
}

/** Load a staged scene and wait until its first frames have rendered. */
async function waitReady(evaluate) {
  for (let i = 0; i < 120; i++) {
    if (await evaluate('window.__shotReady === true')) return true;
    await sleep(200);
  }
  return false;
}

let ws;
try {
  const cdp = await connect();
  ws = cdp.ws;
  const { send, evaluate } = cdp;

  await sleep(2500);
  const out = {};
  out.loaded = await evaluate('typeof window.__ember');

  // Camera: the title screen must drift, and play must be locked to the eye.
  out.camera = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    // Headless Chrome cannot grant pointer lock; without this the game correctly pauses on the
    // resulting pointerlockerror and the movement checks would measure a frozen run.
    g.input.requestLock = () => {};
    g.load(7); g.state = 'title'; g.hud.showTitle(true);
    await wait(120);
    const a = g.view.camera.position.clone();
    await wait(600);
    const b = g.view.camera.position;
    const drift = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    document.getElementById('title').click();
    await wait(200);
    const e = g.player.eye, c = g.view.camera.position;
    const locked = Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z);
    return { drift: +drift.toFixed(3), stateAfterClick: g.state, lockedToEye: +locked.toFixed(4) };
  })()`);

  // Physics: falls to the ground, walks under W, a single jump rises and lands.
  out.physics = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    await wait(900);
    const start = { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, onGround: g.player.onGround };
    g.player.yaw = 0;
    g.input.keys.add('KeyW');
    await wait(700);
    g.input.keys.delete('KeyW');
    await wait(300);
    const walked = Math.hypot(g.player.pos.x - start.x, g.player.pos.z - start.z);
    // Wait out any step-up settling before measuring a jump.
    for (let i = 0; i < 60 && !g.player.onGround; i++) await wait(25);
    await wait(200);
    const y0 = g.player.pos.y;
    let peak = y0;
    // Hold until a frame actually sees the key; headless frames can be slow.
    g.input.keys.add('Space');
    const jumpAt = performance.now();
    while (performance.now() - jumpAt < 1000 && g.player.vel.y <= 0) await wait(16);
    g.input.keys.delete('Space');
    const t0 = performance.now();
    while (performance.now() - t0 < 1300) { await wait(16); peak = Math.max(peak, g.player.pos.y); }
    // Slow headless frames stretch the fall; wait for the landing instead of guessing.
    const t1 = performance.now();
    while (performance.now() - t1 < 4000 && !g.player.onGround) await wait(25);
    await wait(200);
    return {
      start,
      walked: +walked.toFixed(2),
      jumpRise: +(peak - y0).toFixed(2),
      landed: g.player.onGround,
      yAfter: +g.player.pos.y.toFixed(2),
    };
  })()`);

  // Collision: a three-high stone wall must stop the walker (one block he steps over).
  out.wall = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    await wait(900);
    g.player.yaw = 0;
    const px = Math.floor(g.player.pos.x), pz = Math.floor(g.player.pos.z);
    const feet = Math.floor(g.player.pos.y);
    // Flatten a corridor first, so this measures collision and not the terrain.
    for (let dz = -6; dz <= 2; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        g.world.set(px + dx, feet - 1, pz + dz, 1);
        for (let dy = 0; dy < 4; dy++) g.world.set(px + dx, feet + dy, pz + dz, 0);
      }
    }
    const zWall = pz - 3;
    for (let dy = 0; dy < 3; dy++) for (let dx = -2; dx <= 2; dx++) g.world.set(px + dx, feet + dy, zWall, 1);
    await wait(150);
    const z0 = g.player.pos.z;
    g.input.keys.add('KeyW');
    await wait(1400);
    g.input.keys.delete('KeyW');
    const z1 = g.player.pos.z;
    return {
      z0: +z0.toFixed(2),
      z1: +z1.toFixed(2),
      wallZ: zWall,
      inferredStop: +(zWall + 1 + 0.32).toFixed(2),
      passedThrough: z1 < zWall + 1,
      embeddedInWall: g.player.collides(g.world, 0.32, 1.8),
    };
  })()`);

  // Compass: points at the nearest unlit Hearthstone relative to the camera's facing.
  out.compass = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    await wait(300);
    const hearth = (g.hearths || []).find((h) => !h.lit);
    if (!hearth) return { error: 'no unlit hearth' };
    const groundY = hearth.y - 1;
    const readArrow = () => {
      const el = document.getElementById('compassArrow');
      const m = (el?.style?.transform || '').match(/rotate\\(([-0-9.]+)rad\\)/);
      return m ? +parseFloat(m[1]) : null;
    };
    g.player.spawnAt({ x: hearth.x + 0.5, y: groundY, z: hearth.z + 0.5 + 5 }, 0);
    g.player.yaw = 0; g.updateCompass();
    const up = readArrow();
    g.player.yaw = Math.PI / 2; g.updateCompass();
    const right = readArrow();
    g.player.yaw = Math.PI; g.updateCompass();
    const down = readArrow();
    const ok = up !== null && right !== null && down !== null &&
      Math.abs(up) < 1e-3 &&
      Math.abs(right - Math.PI / 2) < 1e-3 &&
      (Math.abs(down - Math.PI) < 1e-3 || Math.abs(down + Math.PI) < 1e-3);
    if (!ok) throw new Error('compass check failed: ' + JSON.stringify({ up, right, down }));
    return { up: +up.toFixed(6), right: +right.toFixed(6), down: +down.toFixed(6), ok };
  })()`);

  // Mining and placing still pay out the right things.
  out.minePlace = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    await wait(900);
    g.player.pitch = -1.5;
    const hit = g.player.raycast(g.world, 6);
    if (!hit) return 'no hit';
    const before = { score: g.stats.score, inv: { ...g.inventory } };
    g.mine(hit);
    const mined = { id: hit.id, now: g.world.get(hit.x, hit.y, hit.z), gain: g.stats.score - before.score };
    g.player.pitch = -1.5;
    const hit2 = g.player.raycast(g.world, 6);
    if (!hit2) return { mined, place: 'no hit' };
    g.selected = 0;
    const n0 = g.inventory[1];
    g.place(hit2);
    return { mined, place: { spent: n0 - g.inventory[1], at: g.world.get(hit2.x + hit2.nx, hit2.y + hit2.ny, hit2.z + hit2.nz) } };
  })()`);

  // An ember seam: lantern gain, +2 glowbloom, +1 ember, sparks.
  out.ember = await evaluate(`(() => {
    const g = window.__ember;
    let found = null;
    for (const s of g.light.sources.values()) if (s.kind === 5) { found = s; break; }
    if (!found) return 'none generated';
    const before = {
      light: g.lightLevel,
      glow: g.inventory[4],
      ember: g.inventory[5],
      sparks: g.view.sparks.parts.filter((p) => p.life > 0).length,
    };
    g.lightLevel = 40;
    g.mine({ x: found.x, y: found.y, z: found.z, id: 5, nx: 0, ny: 1, nz: 0 });
    return {
      light: +g.lightLevel.toFixed(1),
      glowGain: g.inventory[4] - before.glow,
      emberGain: g.inventory[5] - before.ember,
      sparksBefore: before.sparks,
      sparksAfter: g.view.sparks.parts.filter((p) => p.life > 0).length,
    };
  })()`);

  // Glowbloom mining also throws sparks, so the scene stays alive.
  out.glow = await evaluate(`(() => {
    const g = window.__ember;
    const s = [...g.light.sources.values()].find((v) => v.kind === 4);
    if (!s) return 'none generated';
    const before = g.view.sparks.parts.filter((p) => p.life > 0).length;
    g.mine({ x: s.x, y: s.y, z: s.z, id: 4, nx: 0, ny: 1, nz: 0 });
    return { sparksBefore: before, sparksAfter: g.view.sparks.parts.filter((p) => p.life > 0).length, glowTilesLeft: g.inventory[4] };
  })()`);

  // Lantern drain: one direct second and one second of real frames.
  out.drain = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    await wait(300);
    g.lightLevel = 60;
    const direct = 60;
    g.burnLantern(1);
    const afterDirect = g.lightLevel;
    g.lightLevel = 60;
    const t0 = g.time;
    await wait(1000);
    const simSeconds = g.time - t0;
    return {
      directDrop: +(direct - afterDirect).toFixed(2),
      perSecond: +((60 - g.lightLevel) / Math.max(0.001, simSeconds)).toFixed(2),
      simSeconds: +simSeconds.toFixed(2),
    };
  })()`);

  // A mite in dim light closes in and bites.
  out.miteBite = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    g.lightLevel = 18;
    const eye = g.player.eye;
    const fx = -Math.sin(g.player.yaw), fz = -Math.cos(g.player.yaw);
    const x = eye.x + fx * 2.2, y = eye.y, z = eye.z + fz * 2.2;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) g.world.set(Math.floor(x) + dx, Math.floor(y), Math.floor(z) + dz, 0);
    const lit = g.light.sampleVisible(x, y, z);
    g.mites.spawnAt(x, y, z);
    const before = g.lightLevel;
    let bit = false;
    const original = g.bitten.bind(g);
    g.bitten = (p) => { bit = true; original(p); };
    const t0 = performance.now();
    while (performance.now() - t0 < 3000 && !bit) await wait(16);
    g.bitten = original;
    return { lit: +lit.toFixed(2), bit, loss: +(before - g.lightLevel).toFixed(1), mitesLeft: g.mites.list.length };
  })()`);

  // A mite in bright light burns away and pays score.
  out.miteBurn = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.load(7); g.state = 'title'; g.begin();
    g.mites.reset(); g.mites.timer = 1e9;
    g.lightLevel = 95;
    const eye = g.player.eye;
    const y = eye.y, x = eye.x + 2.2, z = eye.z;
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) g.world.set(Math.floor(x) + dx, Math.floor(y), Math.floor(z) + dz, 0);
    g.mites.spawnAt(x, y, z);
    const score = g.stats.score;
    await wait(500);
    return { left: g.mites.list.length, scoreGain: g.stats.score - score };
  })()`);

  // The lantern guttering out ends the run, and the real restart button starts a new one.
  out.gameOver = await evaluate(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const g = window.__ember;
    g.mites.reset(); g.mites.timer = 1e9;
    g.lightLevel = 0.4;
    const t0 = performance.now();
    while (performance.now() - t0 < 6000 && g.state === 'playing') await wait(25);
    const over = {
      state: g.state,
      light: g.lightLevel,
      overShown: !document.getElementById('over').classList.contains('hide'),
      hudHidden: !document.getElementById('hud').classList.contains('on'),
    };
    const seedBefore = g.seed;
    document.getElementById('restartCta').click();
    await wait(700);
    const after = {
      state: g.state,
      light: Math.round(g.lightLevel),
      score: g.stats.score,
      overHidden: document.getElementById('over').classList.contains('hide'),
      hudOn: document.getElementById('hud').classList.contains('on'),
      newSeed: g.seed !== seedBefore,
      onGround: g.player.onGround,
    };
    return { over, after };
  })()`);

  out.exceptions = cdp.exceptions;
  out.consoleErrors = cdp.consoleErrors;
  console.log(JSON.stringify(out, null, 2));

  // Staged shots: each scene is its own navigation, so the world is freshly generated.
  for (const name of ['start', 'play', 'build', 'end', 'win']) {
    await send('Page.navigate', { url: `${BASE}?seed=7&shot=${name}` });
    await sleep(1600);
    const ready = await waitReady(evaluate);
    await sleep(350);
    const png = await send('Page.captureScreenshot', { format: 'png' });
    if (png.result?.data) {
      writeFileSync(`.shots/${name}.png`, Buffer.from(png.result.data, 'base64'));
      console.log(`captured .shots/${name}.png (ready=${ready})`);
    } else {
      console.log(`capture failed for ${name}`, JSON.stringify(png.error));
    }
  }

  // One more frame from the real mining path: break an ember seam in the build scene and
  // photograph the sparks it throws.
  await send('Page.navigate', { url: `${BASE}?seed=7&shot=build` });
  await sleep(1600);
  await waitReady(evaluate);
  const sparkBurst = await evaluate(`(async () => {
    const g = window.__ember;
    const eye = g.player.eye;
    let best = null;
    for (const s of g.light.sources.values()) {
      if (s.kind !== 5) continue;
      const d = Math.hypot(s.x + 0.5 - eye.x, s.y + 0.5 - eye.y, s.z + 0.5 - eye.z);
      if (!best || d < best.d) best = { s, d };
    }
    if (!best) return { error: 'no ember seam' };
    g.mine({ x: best.s.x, y: best.s.y, z: best.s.z, id: 5, nx: 0, ny: 1, nz: 0 });
    await new Promise((r) => setTimeout(r, 110));
    return { distance: +best.d.toFixed(1), live: g.view.sparks.parts.filter((p) => p.life > 0).length };
  })()`);
  await sleep(30);
  const sparkPng = await send('Page.captureScreenshot', { format: 'png' });
  if (sparkPng.result?.data) {
    writeFileSync('.shots/sparks.png', Buffer.from(sparkPng.result.data, 'base64'));
    console.log(`captured .shots/sparks.png (${JSON.stringify(sparkBurst)})`);
  }
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}
