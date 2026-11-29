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
    this.hearthValue = document.getElementById('hearthValue');
    this.compass = document.getElementById('compass');
    this.compassArrow = document.getElementById('compassArrow');
    this.compassText = document.getElementById('compassText');
    this.edgeLeft = document.getElementById('miteEdgeLeft');
    this.edgeRight = document.getElementById('miteEdgeRight');
    this.alarmEl = document.getElementById('alarm');
    this.pausedEl = document.getElementById('paused');
    this.pauseHint = document.getElementById('pauseHint');
    this.won = document.getElementById('won');
    this.wonScore = document.getElementById('wonScore');
    this.wonSeams = document.getElementById('wonSeams');
    this.wonTime = document.getElementById('wonTime');
    this.wonLit = document.getElementById('wonLit');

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
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = BLOCKS[HOTBAR[i]]?.name ?? '';
      slot.append(swatch, glyph, count, name);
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
    // the dark closes in as the lantern dies
    this.vignette.style.opacity = String(0.42 + (1 - l / 100) * 0.5);
  }

  /** The guided first minute, one instruction at a time. */
  setGuide(step) {
    if (!this.goalEl) return;
    const steps = [
      'Mine the glowing seam (left click)',
      'Plant a glowbloom (right click, slot with glowbloom)',
      'Find a Hearthstone',
    ];
    this.goalEl.innerHTML = step < steps.length
      ? `<b>${step + 1}/3</b> ${steps[step]}`
      : '<b>Relight all 3 Hearthstones</b> — the hollow remembers fire';
  }

  setHearthstones(lit, total) {
    if (this.hearthValue) this.hearthValue.textContent = `${lit}/${total}`;
  }

  /** Point the compass at an unlit hearthstone; `angle` is a CSS rotation in radians. */
  setCompass(angle, distance, on) {
    if (!this.compass) return;
    this.compass.classList.toggle('hide', !on);
    if (!on) return;
    this.compassArrow.style.transform = `rotate(${angle}rad)`;
    this.compassText.textContent = `Hearthstone · ${distance} ${distance === 1 ? 'block' : 'blocks'}`;
  }

  /** A red pulse on the screen edge the nearest mite is coming from. */
  setMiteEdge(side, strength) {
    const value = String(Math.max(0, Math.min(0.85, strength)));
    this.edgeLeft.style.opacity = side === 'left' ? value : '0';
    this.edgeRight.style.opacity = side === 'right' ? value : '0';
  }

  /** The failing-lantern state: a flashing light bar and the standing warning line. */
  setLightAlarm(on) {
    this.lightRow.classList.toggle('failing', on);
    this.alarmEl.classList.toggle('on', on);
  }

  showPause(on, hint = 'Click to take the mouse back') {
    this.pausedEl.classList.toggle('hide', !on);
    if (on) this.pauseHint.textContent = hint;
  }

  showVictory(on, stats) {
    this.won.classList.toggle('hide', !on);
    if (on && stats) {
      this.wonScore.textContent = String(stats.score);
      this.wonSeams.textContent = String(stats.seams);
      this.wonLit.textContent = String(stats.peakLit ?? stats.lit ?? 0);
      this.wonTime.textContent = formatTime(stats.time ?? 0);
    }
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
