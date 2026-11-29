// Debug: navigate to a staged scene and photograph it from a locked overhead camera.
// Useful for checking block placement without the HUD.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080/';
const shot = process.argv[2] ?? 'build';

const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=9225',
  '--user-data-dir=C:/Users/admin/ember-hollow/.shots/debug-profile',
  '--hide-scrollbars', '--window-size=1280,720', `${BASE}?seed=7&shot=${shot}`,
], { stdio: 'ignore' });

let ws;
try {
  let target = null;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch('http://127.0.0.1:9225/json')).json();
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    } catch {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const id = nextId++;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  await sleep(2500);
  const info = await evaluate(`(() => {
    const g = window.__ember, p = g.player;
    return { eye: p.eye, yaw: p.yaw, pos: p.pos, floor: Math.round(p.pos.y) - 1 };
  })()`);
  console.log('player', JSON.stringify(info));

  const views = {
    top: [0, 22, 0.01, -1.55, 0],
    side: [10, 6, 0, -0.25, 1.4],
  };
  for (const [name, [dx, dy, dz, pitch, yaw]] of Object.entries(views)) {
    await evaluate(`(() => {
      const g = window.__ember, e = g.player.eye;
      g.cameraLock = true;
      g.view.camera.position.set(e.x + ${dx}, e.y + ${dy}, e.z + ${dz});
      g.view.camera.rotation.set(${pitch}, g.player.yaw + ${yaw}, 0, 'YXZ');
      g.view.render();
    })()`);
    await sleep(200);
    const png = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`.shots/debug-${shot}-${name}.png`, Buffer.from(png.result.data, 'base64'));
    console.log(`wrote .shots/debug-${shot}-${name}.png`);
  }
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}
