// Capture the four staged scenes through the real page in headless Chrome, writing them to
// Re-run after any scene edit so the screenshots stay current.
// .shots/<name>.png, and report any console error or exception the page raised on the way.
// Usage: node .shots/capture.mjs [seed]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:8080/';
const seed = process.argv[2] ?? '7';
const SHOTS = ['start', 'play', 'build', 'end', 'win'];

const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--remote-debugging-port=9224',
  '--user-data-dir=C:/Users/admin/ember-hollow/.shots/capture-profile',
  '--hide-scrollbars',
  '--window-size=1280,720', `${BASE}?seed=${seed}`,
], { stdio: 'ignore' });

let ws;
try {
  let target = null;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch('http://127.0.0.1:9224/json')).json();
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
  const problems = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params?.exceptionDetails;
      problems.push(d?.exception?.description ?? d?.text ?? 'exception');
    }
    if (msg.method === 'Log.entryAdded' && msg.params?.entry?.level === 'error') {
      problems.push(msg.params.entry.text);
    }
  });
  const send = (method, params = {}) => new Promise((res) => {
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

  await sleep(1800);
  for (const name of SHOTS) {
    await send('Page.navigate', { url: `${BASE}?seed=${seed}&shot=${name}` });
    await sleep(1500);
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      ready = await evaluate('window.__shotReady === true');
      if (!ready) await sleep(200);
    }
    await sleep(400);
    const png = await send('Page.captureScreenshot', { format: 'png' });
    if (png.result?.data) {
      writeFileSync(`.shots/${name}.png`, Buffer.from(png.result.data, 'base64'));
      console.log(`captured .shots/${name}.png (ready=${ready})`);
    } else {
      console.log(`capture failed for ${name}`, JSON.stringify(png.error));
    }
  }
  const fps = await evaluate(`window.__ember ? { state: window.__ember.state, bloom: !!window.__ember.view.bloom, sprites: window.__ember.mites.list.length } : 'no game'`);
  console.log('state:', JSON.stringify(fps));
  console.log('problems:', JSON.stringify(problems, null, 2));
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
}
