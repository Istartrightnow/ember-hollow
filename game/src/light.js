// A cheap second opinion on top of Three.js's real lights: where is it actually bright? The
// The lantern radius feeds both this grid and the renderer's point light.
// shadow mites spawn, flee and burn on this field, and the HUD reads its lit-area count.
// Sources are the lantern (weaker as the meter drains) plus every glowbloom and ember seam,
// bucketed by chunk so a sample only ever looks at what is close to it.
import { B, WORLD } from './config.js';

const key = (x, y, z) => `${x},${y},${z}`;
const CH = WORLD.chunk;

/** The reach and strength of a glowing block kind. */
const glowStats = (kind) => {
  if (kind === B.hearthLit) return { range: 13, strength: 1.35 };
  if (kind === B.glow) return { range: 9.5, strength: 1 };
  return { range: 5.5, strength: 0.6 };
};

export class LightField {
  constructor(world) {
    this.eye = { x: 0, y: 0, z: 0 };
    this.level = 100;
    this.sources = new Map();
    this.buckets = new Map();
    this.setWorld(world);
  }

  /** Rebuild the source index from a world's bytes (one pass, at load). */
  setWorld(world) {
    this.world = world;
    this.sources.clear();
    this.buckets.clear();
    let found = 0;
    const { x: X, y: Y, z: Z } = WORLD;
    for (let y = 0; y < Y; y++) {
      for (let z = 0; z < Z; z++) {
        for (let x = 0; x < X; x++) {
          const id = world.data[x + X * (z + Z * y)];
          if (id === B.glow || id === B.ember || id === B.hearthLit) {
            this.index({ x, y, z, kind: id, ...glowStats(id) });
            found++;
          }
        }
      }
    }
    this.count = found;
  }

  /** Add one source to both the lookup map and its chunk bucket. */
  index(source) {
    this.sources.set(key(source.x, source.y, source.z), source);
    const bucket = `${Math.floor(source.x / CH)},${Math.floor(source.z / CH)}`;
    let list = this.buckets.get(bucket);
    if (!list) this.buckets.set(bucket, (list = []));
    list.push(source);
  }

  unindex(source) {
    this.sources.delete(key(source.x, source.y, source.z));
    const bucket = `${Math.floor(source.x / CH)},${Math.floor(source.z / CH)}`;
    const list = this.buckets.get(bucket);
    if (!list) return;
    const i = list.indexOf(source);
    if (i >= 0) list.splice(i, 1);
  }

  add(x, y, z, kind) {
    this.index({ x, y, z, kind, ...glowStats(kind) });
  }

  remove(x, y, z) {
    const found = this.sources.get(key(x, y, z));
    if (found) this.unindex(found);
  }

  /** Every source whose reach could touch (x, z) at the widest range in the field. */
  near(x, z, radius = 10) {
    const out = [];
    const x0 = Math.floor((x - radius) / CH);
    const x1 = Math.floor((x + radius) / CH);
    const z0 = Math.floor((z - radius) / CH);
    const z1 = Math.floor((z + radius) / CH);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.buckets.get(`${cx},${cz}`);
        if (!list) continue;
        for (const s of list) out.push(s);
      }
    }
    return out;
  }

  /** Remember where the lantern is and how much life it has left. */
  setLantern(eye, level) {
    this.eye = eye;
    this.level = level;
  }

  /** How far the lantern reaches right now: a guttering lantern is a smaller circle. */
  lanternRange() {
    return 3.5 + 12.5 * Math.max(0, Math.min(1, this.level / 100));
  }

  /** Brightness 0..1 at a point, ignoring walls. */
  sample(x, y, z) {
    const t = Math.max(0, Math.min(1, this.level / 100));
    const lr = this.lanternRange();
    const ld = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    let best = ld < lr ? (1 - ld / lr) * (0.35 + 0.65 * t) : 0;
    if (best >= 0.999) return 1;

    for (const s of this.near(x, z)) {
      const d = Math.hypot(x - (s.x + 0.5), y - (s.y + 0.5), z - (s.z + 0.5));
      if (d >= s.range) continue;
      const v = (1 - d / s.range) * s.strength;
      if (v > best) best = v;
    }
    return best;
  }

  /** Brightness 0..1 at a point, with the voxels in the way taken into account. */
  sampleVisible(x, y, z) {
    const t = Math.max(0, Math.min(1, this.level / 100));
    const lr = this.lanternRange();
    const ld = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    let best = 0;
    if (ld < lr && this.clear(this.eye, { x, y, z })) best = (1 - ld / lr) * (0.35 + 0.65 * t);

    for (const s of this.near(x, z)) {
      const sx = s.x + 0.5;
      const sy = s.y + 0.5;
      const sz = s.z + 0.5;
      const d = Math.hypot(x - sx, y - sy, z - sz);
      if (d >= s.range) continue;
      const v = (1 - d / s.range) * s.strength;
      if (v <= best) continue;
      if (!this.clear({ x: sx, y: sy, z: sz }, { x, y, z })) continue;
      best = v;
    }
    return best;
  }

  /** Does a straight line between two points stay in open air? */
  clear(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    const steps = Math.min(48, Math.ceil(dist * 2));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = Math.floor(from.x + dx * t);
      const py = Math.floor(from.y + dy * t);
      const pz = Math.floor(from.z + dz * t);
      if (this.world.get(px, py, pz) !== B.air) return false;
    }
    return true;
  }

  /**
   * How many walkable floor blocks near the player are lit, sampled one per column in a
   * square around them. This is the number the HUD calls the lit area.
   */
  litArea(radius = 15, threshold = 0.3) {
    const cx = Math.floor(this.eye.x);
    const cz = Math.floor(this.eye.z);
    const cy = Math.floor(this.eye.y);
    let lit = 0;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dz * dz > radius * radius) continue;
        const x = cx + dx;
        const z = cz + dz;
        if (!this.world.inside(x, 0, z)) continue;
        const top = this.world.topSolidY(x, z);
        if (top < 0 || Math.abs(top - cy) > 8) continue;
        const y = top + 1;
        if (this.world.get(x, y, z) !== B.air) continue;
        if (this.sample(x + 0.5, y + 0.5, z + 0.5) >= threshold) lit++;
      }
    }
    return lit;
  }
}
