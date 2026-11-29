// Boot: read the seed (and any staged screenshot scene) from the URL, build the hollow, wire
// Keep boot synchronous up to the first frame so the staged shots render deterministically.
// the overlay screens, and run one requestAnimationFrame loop for the life of the page. A page
// that cannot get WebGL, or whose world throws on the way up, says so instead of going blank.
import { Game } from './game.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('view');
const params = new URLSearchParams(window.location.search);

// ?seed=<n> makes a run repeatable; ?shot=start|play|build|end|win freezes a staged scene.
const parsed = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isFinite(parsed) ? parsed : 424242;
const shot = params.get('shot');

/** The one page that always renders: why the hollow did not open. */
function showFatal(reason) {
  const fatal = document.getElementById('fatal');
  if (!fatal) return;
  const detail = document.getElementById('fatalDetail');
  if (detail) detail.textContent = reason ? String(reason) : '';
  for (const id of ['title', 'over', 'won', 'paused']) {
    document.getElementById(id)?.classList.add('hide');
  }
  document.getElementById('hud')?.classList.remove('on');
  fatal.classList.remove('hide');
}

/** A cheap check before a renderer is built: the failure is clearer than a thrown constructor. */
function hasWebGL() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(
      probe.getContext('webgl2') ||
        probe.getContext('webgl') ||
        probe.getContext('experimental-webgl'),
    );
  } catch {
    return false;
  }
}

let game = null;
try {
  if (!hasWebGL()) {
    throw new Error('The browser did not provide a WebGL context.');
  }
  game = new Game(canvas);
  game.load(seed);
  if (shot) applyShot(game, shot);
} catch (err) {
  console.error('Ember Hollow failed to boot:', err);
  showFatal(err instanceof Error ? err.message : String(err));
  // Do not start a frame loop (or wire clicks) for a world that never finished loading.
  game = null;
}

// The screenshot tool waits on __shotReady; the debug harness reads __ember.
window.__ember = game;
window.__shotReady = false;

if (game) {
  // Each overlay covers the canvas, so one listener per screen is enough: the buttons bubble up
  // to it. Wiring the buttons separately would start the same run twice.
  document.getElementById('title').addEventListener('click', () => game.begin());
  document.getElementById('over').addEventListener('click', () => game.restart());
  document.getElementById('won').addEventListener('click', () => game.restart());
  document.getElementById('paused').addEventListener('click', () => game.resume());

  // A click after Esc takes the mouse back without restarting the run.
  canvas.addEventListener('mousedown', () => {
    if (game.state === 'playing' && !game.input.locked) game.resume();
  });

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
}
