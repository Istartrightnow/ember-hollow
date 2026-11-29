// Temporary harness: drives the real page over the DevTools protocol and exercises the game's
// own methods, so the interactive logic is checked without a human at the keyboard.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const url = process.argv[2] ?? 'http://localhost:8080/?seed=7';
const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=9222',
  '--user-data-dir=C:/Users/admin/ember-hollow/.shots/drive-profile',
  '--window-size=1280,720', url,
], { stdio: 'ignore' });

let ws;
try {
  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch('http://127.0.0.1:9222/json')).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {}
  }
  if (!target) throw new Error('no page target');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const id = nextId++;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description ?? 'exception' };
    return r.result?.result?.value;
  };

  await sleep(2500);
  const out = {};
  out.loaded = await evaluate('typeof window.__ember');
  out.state = await evaluate('window.__ember.state');
  out.seed = await evaluate('window.__ember.seed');
  out.worldSize = await evaluate('[window.__ember.world.data.length, window.__ember.world.edits.size]');
  out.blocks = await evaluate(`(() => {
    const w = window.__ember.world; const c = {};
    for (const v of w.data) c[v] = (c[v] ?? 0) + 1;
    return c;
  })()`);

  // start a run without a gesture (pointer lock will simply not engage in headless)
  await evaluate('window.__ember.begin()');
  await sleep(800);
  out.afterBegin = await evaluate('[window.__ember.state, window.__ember.player.pos.y.toFixed(2), window.__ember.player.onGround]');

  // look straight down, mine whatever is underfoot
  out.mine = await evaluate(`(() => {
    const g = window.__ember;
    g.player.pitch = -1.5;
    const hit = g.player.raycast(g.world, 6);
    if (!hit) return 'no hit';
    const before = { score: g.stats.score, inv: { ...g.inventory }, id: hit.id };
    g.mine(hit);
    return {
      id: hit.id,
      scoreGain: g.stats.score - before.score,
      invGain: Object.keys(g.inventory).filter((k) => g.inventory[k] !== before.inv[k]).map((k) => k + ':' + (g.inventory[k] - (before.inv[k] ?? 0))),
      nowAir: g.world.get(hit.x, hit.y, hit.z),
    };
  })()`);

  // place a block into the hole we just made
  out.place = await evaluate(`(() => {
    const g = window.__ember;
    g.player.pitch = -1.5;
    const hit = g.player.raycast(g.world, 6);
    if (!hit) return 'no hit';
    g.selected = 0;
    const before = g.inventory[1];
    g.place(hit);
    const at = [hit.x + hit.nx, hit.y + hit.ny, hit.z + hit.nz];
    return { before, after: g.inventory[1], block: g.world.get(...at) };
  })()`);

  // an ember seam feeds the lantern, as the whole game is built around
  out.ember = await evaluate(`(() => {
    const g = window.__ember;
    g.lightLevel = 40;
    const w = g.world;
    let found = null;
    for (let y = 3; y < 40 && !found; y++) for (let z = 0; z < 96 && !found; z++) for (let x = 0; x < 96 && !found; x++) {
      if (w.get(x, y, z) === 5) found = [x, y, z];
    }
    if (!found) return 'none generated';
    g.mine({ x: found[0], y: found[1], z: found[2], id: 5, nx: 0, ny: 1, nz: 0 });
    return { lantern: Math.round(g.lightLevel), seams: g.stats.seams, glow: g.inventory[4], ember: g.inventory[5] };
  })()`);

  // the lantern runs dry and the run ends
  out.death = await evaluate(`(async () => {
    const g = window.__ember;
    g.lightLevel = 0.4;
    await new Promise((r) => setTimeout(r, 900));
    return { state: g.state, light: Math.round(g.lightLevel), overShown: !document.getElementById('over').classList.contains('hide') };
  })()`);

  out.restart = await evaluate(`(() => {
    const g = window.__ember;
    g.restart();
    return { state: g.state, light: Math.round(g.lightLevel), score: g.stats.score, selected: g.selected };
  })()`);

  // mites spawn in the dark and burn in the light
  out.mites = await evaluate(`(() => {
    const g = window.__ember;
    g.mites.reset();
    const spawned = g.mites.spawn(g.player, g.light, g.world);
    const layer = g.mites.spawnAt(g.player.eye.x + 2, g.player.eye.y, g.player.eye.z + 2);
    const before = g.mites.list.length;
    g.mites.update(0.5, g.player, g.light, g.world, { onBite() {}, onBurn() {} });
    return { spawned, before, after: g.mites.list.length, hasMesh: !!layer };
  })()`);

  out.errors = await evaluate('window.__lastError ?? null');

  console.log(JSON.stringify(out, null, 2));
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}
