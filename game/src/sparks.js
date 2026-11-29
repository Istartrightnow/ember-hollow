// Crystal sparks: the only loose light in the hollow. Breaking an ember seam or a glowbloom
// Sparks fade with the lantern so the world dims in step with the player.
// throws a handful of additive points that arc out, fall and burn out. One fixed pool and one
// draw call; a dead point is parked far below the world instead of resizing the buffers.
import * as THREE from '../vendor/three.module.min.js';

const MAX = 420;
const GRAVITY = 9.5;
const PARKED_Y = -999;

const EMBER_PALETTE = [
  [1.0, 0.64, 0.24],
  [1.0, 0.46, 0.12],
  [0.92, 0.28, 0.05],
];
const GLOW_PALETTE = [
  [0.6, 1.0, 0.94],
  [0.32, 0.86, 0.8],
  [0.18, 0.62, 0.6],
];

let texture = null;

/** A soft white dot, so a point reads as an ember rather than a hard pixel square. */
function sparkTexture() {
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Sparks {
  constructor(scene) {
    this.positions = new Float32Array(MAX * 3);
    this.colors = new Float32Array(MAX * 3);
    for (let i = 0; i < MAX; i++) this.positions[i * 3 + 1] = PARKED_Y;

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage),
    );

    this.material = new THREE.PointsMaterial({
      map: sparkTexture(),
      size: 0.09,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      fog: false,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.parts = [];
    for (let i = 0; i < MAX; i++) {
      this.parts.push({ x: 0, y: PARKED_Y, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, r: 0, g: 0, b: 0 });
    }
    this.next = 0;
    this.dirty = false;
  }

  /** Throw a burst of sparks out of a block centre. `kind` picks the palette. */
  burst(x, y, z, kind = 'ember', count = 24) {
    const palette = kind === 'glow' ? GLOW_PALETTE : EMBER_PALETTE;
    for (let i = 0; i < count; i++) {
      const p = this.parts[this.next];
      this.next = (this.next + 1) % MAX;

      const angle = Math.random() * Math.PI * 2;
      const speed = 0.7 + Math.random() * 2.5;
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = y + (Math.random() - 0.5) * 0.45;
      p.z = z + (Math.random() - 0.5) * 0.45;
      p.vx = Math.cos(angle) * speed * (0.35 + Math.random() * 0.65);
      p.vy = 0.7 + Math.random() * 2.6;
      p.vz = Math.sin(angle) * speed * (0.35 + Math.random() * 0.65);
      p.max = 0.4 + Math.random() * 0.7;
      p.life = p.max;

      const c = palette[(Math.random() * palette.length) | 0];
      p.r = c[0];
      p.g = c[1];
      p.b = c[2];
    }
  }

  /** Step every live particle: gravity, drag, fade and upload the changed buffers. */
  update(dt) {
    if (dt <= 0) return;
    const drag = Math.exp(-1.8 * dt);

    for (let i = 0; i < MAX; i++) {
      const p = this.parts[i];
      const o = i * 3;
      if (p.life <= 0) continue;

      this.dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.positions[o + 1] = PARKED_Y;
        this.colors[o] = this.colors[o + 1] = this.colors[o + 2] = 0;
        continue;
      }

      p.vy -= GRAVITY * dt;
      p.vx *= drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // smooth fade toward the end of the life
      const k = p.life / p.max;
      const fade = k * k * (3 - 2 * k);
      this.positions[o] = p.x;
      this.positions[o + 1] = p.y;
      this.positions[o + 2] = p.z;
      this.colors[o] = p.r * fade;
      this.colors[o + 1] = p.g * fade;
      this.colors[o + 2] = p.b * fade;
    }

    if (this.dirty) {
      this.geometry.getAttribute('position').needsUpdate = true;
      this.geometry.getAttribute('color').needsUpdate = true;
      this.dirty = false;
    }
  }
}
