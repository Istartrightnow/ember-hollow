// The layer of words and numbers over the dark: the lantern meter, the score, the lit area,
// All HUD text is rebuilt from state each frame, so it never drifts out of sync.
// the hotbar, and the title and game-over screens. Pure DOM, so it costs the renderer nothing.
import { B, BLOCKS, HOTBAR } from './config.js';

const SWATCH = {
  [B.stone]: 'linear-gradient(145deg, #7c7885, #565360 70%, #6a6673)',
  [B.dirt]: 'linear-gradient(145deg, #7a5a45, #4a3527 70%, #634831)',
  [B.wood]: 'linear-gradient(145deg, #6d5138, #3f2c1e 70%, #5a4029)',
  [B.glow]: 'radial-gradient(circle at 50% 45%, #d6fff5 0%, #7fe6d0 40%, #235d55 100%)',
  [B.ember]: 'radial-gradient(circle at 46% 52%, #fff0c0 0%, #ff9a3c 30%, #b02a10 75%, #3a1208 100%)',
};

const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class Hud {
  constructor() {
    this.root = document.getElementById('hud');
    this.lightValue = document.getElementById('lightValue');
    this.lightFill = document.getElementById('lightFill');
    this.lightRow = document.getElementById('lightRow');
    this.scoreValue = document.getElementById('scoreValue');
    this.litValue = document.getElementById('litValue');
    this.toastEl = document.getElementById('toast');
    this.title = document.getElementById('title');
    this.over = document.getElementById('over');
    this.vignette = document.getElementById('vignette');
    this.flashEl = document.getElementById('flash');
    this.crosshair = document.getElementById('crosshair');
    this.hotbarEl = document.getElementById('hotbar');
    this.finalScore = document.getElementById('finalScore');
    this.finalSeams = document.getElementById('finalSeams');
    this.finalLit = document.getElementById('finalLit');
    this.finalTime = document.getElementById('finalTime');
    this.goalEl = document.getElementById('goal');

    this.slots = [];
    for (let i = 0; i < HOTBAR.length; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      const swatch = document.createElement('div');
      swatch.className = 'swatch';
      swatch.style.background = SWATCH[HOTBAR[i]] ?? '#444';
      const glyph = document.createElement('div');
      glyph.className = 'glyph';
      glyph.textContent = String(i + 1);
      const count = document.createElement('div');
      count.className = 'count';
      count.textContent = '0';
      slot.append(swatch, glyph, count);
      this.hotbarEl.append(slot);
      this.slots.push({ el: slot, count });
    }
    this.toastTimer = 0;
    this.flashTimer = 0;
  }

  setVisible(on) {
    this.root.classList.toggle('on', on);
    this.crosshair.classList.toggle('on', on);
  }

  setStats(light, score, lit) {
    const l = Math.max(0, Math.min(100, Math.round(light)));
    this.lightValue.textContent = String(l);
    this.lightFill.style.width = `${l}%`;
    this.lightRow.classList.toggle('low', l <= 25);
    this.scoreValue.textContent = String(score);
    this.litValue.textContent = String(lit);
    // the goal line follows the moment: it tells you what to do before the dark does
    if (this.goalEl) {
      this.goalEl.innerHTML = l <= 25
        ? 'Goal · <b>the lantern is dying</b> — break an ember seam before the dark closes in'
        : 'Goal · <b>feed the lantern</b> from ember seams and hold the dark back with glowbloom';
    }
    // the dark closes in as the lantern dies
    this.vignette.style.opacity = String(0.42 + (1 - l / 100) * 0.5);
  }

  setHotbar(counts, active) {
    for (let i = 0; i < this.slots.length; i++) {
      const id = HOTBAR[i];
      const n = counts[id] ?? 0;
      const slot = this.slots[i];
      slot.count.textContent = String(n);
      slot.el.classList.toggle('empty', n <= 0);
      slot.el.classList.toggle('active', i === active);
      slot.el.title = BLOCKS[id]?.name ?? '';
    }
  }

  toast(text, ms = 1800) {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = '1';
    this.toastTimer = ms / 1000;
  }

  flash(strength = 1) {
    this.flashEl.style.opacity = String(Math.min(1, strength));
    this.flashTimer = 0.28;
  }

  showTitle(on) {
    this.title.classList.toggle('hide', !on);
  }

  showGameOver(on, stats) {
    this.over.classList.toggle('hide', !on);
    if (on && stats) {
      this.finalScore.textContent = String(stats.score);
      this.finalSeams.textContent = String(stats.seams);
      this.finalLit.textContent = String(stats.peakLit ?? stats.lit ?? 0);
      this.finalTime.textContent = formatTime(stats.time ?? 0);
    }
  }

  update(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.style.opacity = '0';
    }
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashEl.style.opacity = '0';
    }
  }
}
