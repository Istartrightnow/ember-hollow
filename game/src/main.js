// Boot: read the seed (and any staged screenshot scene) from the URL, build the hollow, wire
// Keep boot synchronous up to the first frame so the staged shots render deterministically.
// the two overlay screens, and run one requestAnimationFrame loop for the life of the page.
import { Game } from './game.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(window.location.search);

// ?seed=<n> makes a run repeatable; ?shot=start|play|build|end freezes a staged scene.
const parsed = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isFinite(parsed) ? parsed : 424242;
const shot = params.get('shot');

const game = new Game(canvas);
game.load(seed);
if (shot) applyShot(game, shot);

// Each overlay covers the canvas, so one listener per screen is enough: the buttons bubble up
// to it. Wiring the buttons separately would start the same run twice.
document.getElementById('title').addEventListener('click', () => game.begin());
document.getElementById('over').addEventListener('click', () => game.restart());

// A click after Esc takes the mouse back without restarting the run.
canvas.addEventListener('mousedown', () => {
  if (game.state === 'playing' && !game.input.locked) game.input.requestLock();
});

// The screenshot tool waits on __shotReady; the debug harness reads __ember.
window.__ember = game;
window.__shotReady = false;

let last = performance.now();
let frames = 0;

function frame(now) {
  // Clamp dt so a background tab that wakes up cannot teleport the player through a wall.
  const dt = Math.min(0.06, Math.max(0, (now - last) / 1000));
  last = now;

  game.update(dt);
  frames++;
  if (shot && frames === 45) window.__shotReady = true;

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
