// The hollow itself: a block world generated from a seed, stored as one flat byte array,
// Generation is deterministic from the seed so worlds are reproducible.
// with caves, ember seams, glowbloom pockets and dead trees. Reads and writes are plain
// array indexing so meshing, collision, rays and light all agree on the same bytes.
import { B, BLOCKS, HEARTH, WORLD } from './config.js';
import { fbm2, hash3, mulberry32, noise2, noise3, rangeInt } from './random.js';

const V = WORLD.x * WORLD.z * WORLD.y;
const idx = (x, y, z) => x + WORLD.x * (z + WORLD.z * y);

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(V);
    this.heights = new Uint8Array(WORLD.x * WORLD.z);
    this.edits = new Set();
    this.spawn = null;
    this.hearths = [];
    this.generate();
  }

  generate() {
    const seed = this.seed;
    const { x: X, y: Y, z: Z, seaLevel } = WORLD;

    for (let z = 0; z < Z; z++) {
      for (let x = 0; x < X; x++) {
        let h = seaLevel + 8.5 * (fbm2(x * 0.032, z * 0.032, seed, 4) - 0.5) * 2;
        h += 4.2 * (noise2(x * 0.11, z * 0.11, seed ^ 0x51ed) - 0.5) * 2;
        // jagged ridges so the horizon is more than one smooth hill
        const ridge = Math.abs(fbm2(x * 0.021 + 11, z * 0.021 - 7, seed ^ 0x7f1b, 3) - 0.5) * 13;
        h += ridge;
        // a basin in the middle so the spawn point sits in a hollow rather than on a peak
        h -= 4 * Math.max(0, 1 - Math.hypot(x - X / 2, z - Z / 2) / 26) ** 2;
        const height = Math.max(8, Math.min(Y - 6, Math.round(h)));
        this.heights[z * X + x] = height;

        const wet = height < seaLevel + 3;
        const mossy = noise2(x * 0.085, z * 0.085, seed ^ 0x3a17) > 0.56;
        const bare = height > seaLevel + 11;
        for (let y = 0; y < height; y++) {
          let kind;
          if (y === 0) kind = B.veil;
          else if (y < height - 4) kind = B.stone;
          else if (y < height - 1) kind = wet ? B.moss : B.dirt;
          else if (bare) kind = B.stone;
          else kind = wet && mossy ? B.moss : B.ash;
          this.data[idx(x, y, z)] = kind;
        }
      }
    }

    this.carveCaves();
    this.seedEmbers();
    this.seedCrystal();
    this.seedMoss();
    this.seedGlowbloom();
    this.plantDeadwood();
    this.wallTheEdge();
    // The first minute is guided: a seam sits within reach of the spawn, and three
    // hearthstones wait out in the hollow. Both are deterministic from the seed.
    this.prepareSpawn();
    this.placeHearthstones();
  }

  /**
   * Choose where the run starts and stand an ember seam on a stone cairn four blocks ahead,
   * so the player's first look is fuel. The heading comes from the seed, and the same seed
   * always starts the same way.
   */
  prepareSpawn() {
    const point = this.spawnPoint(WORLD.x / 2 + 3, WORLD.z / 2 - 2);
    const base = hash3(this.seed, 0x5eed, 0x51a7, 0x2f) * Math.PI * 2;
    const groundY = point.y - 1;
    let closest = null;

    for (let i = 0; i < 16; i++) {
      const candidate = base + (i * Math.PI) / 8;
      const dx = -Math.sin(candidate);
      const dz = -Math.cos(candidate);
      const x = Math.round(point.x + dx * 4);
      const z = Math.round(point.z + dz * 4);
      if (x < 4 || z < 4 || x > WORLD.x - 5 || z > WORLD.z - 5) continue;
      const top = this.topSolidY(x, z);
      if (top < 1) continue;
      if (this.get(x, top, z) === B.veil) continue;
      const entry = { x, z, top, diff: Math.abs(top - groundY) };
      if (!closest || entry.diff < closest.diff) closest = entry;
      // Keep the seam near the walker's eye line, so it is visible on the first look.
      if (entry.diff <= 1) {
        closest = entry;
        break;
      }
    }

    let yaw = base;
    let pitch = -0.05;
    let seam = null;

    if (closest) {
      const { x, z, top } = closest;
      let baseY = top + 1;
      if (top < groundY) {
        // The best landing is below the spawn: raise a cairn up to the walker's level so
        // the seam still sits on the eye line instead of far down a slope.
        for (let y = top + 1; y < point.y; y++) this.data[idx(x, y, z)] = B.stone;
        baseY = point.y;
      }
      // A cairn with the seam at eye height: it reads as a target from the spawn tile.
      this.data[idx(x, baseY, z)] = B.stone;
      this.data[idx(x, baseY + 1, z)] = B.ember;
      for (let dy = 2; dy <= 4 && baseY + dy < WORLD.y; dy++) this.data[idx(x, baseY + dy, z)] = B.air;
      // Aim the first look at the seam itself, not merely in its direction.
      const aimX = x + 0.5 - point.x;
      const aimZ = z + 0.5 - point.z;
      yaw = Math.atan2(-aimX, -aimZ);
      pitch = Math.atan2(baseY + 1.5 - (point.y + 1.64), Math.hypot(aimX, aimZ));
      seam = { x, y: baseY + 1, z };
    }

    if (!seam) {
      // A broken seed still gets a target: set the seam into the ground just ahead.
      const x = Math.floor(point.x);
      const z = Math.floor(point.z) - 3;
      const top = this.topSolidY(x, z);
      if (top > 0 && this.get(x, top, z) !== B.veil) {
        this.data[idx(x, top, z)] = B.ember;
        seam = { x, y: top, z };
        yaw = 0;
        pitch = Math.atan2(top + 0.5 - (point.y + 1.64), 3);
      }
    }

    this.spawn = { ...point, yaw, pitch, seam };
  }

  /**
   * Three fixed hearthstones per seed: dim standing stones on the surface around spawn. The
   * bearings and radii are drawn from the seed, so the same seed has the same three stones.
   */
  placeHearthstones() {
    const rand = mulberry32(this.seed ^ 0x4ea27);
    const start = this.spawn ?? this.spawnPoint(WORLD.x / 2, WORLD.z / 2);
    const groundY = start.y - 1;
    const base = rand() * Math.PI * 2;
    const radii = [12, 15, 18];
    this.hearths = [];

    for (let i = 0; i < HEARTH.count; i++) {
      let placed = null;
      for (let attempt = 0; attempt < 48 && !placed; attempt++) {
        const angle = base + (i * Math.PI * 2) / HEARTH.count + (rand() - 0.5) * 1.2;
        const radius = radii[i] + (rand() - 0.5) * 4;
        const x = Math.round(start.x + Math.cos(angle) * radius);
        const z = Math.round(start.z + Math.sin(angle) * radius);
        if (x < 5 || z < 5 || x > WORLD.x - 6 || z > WORLD.z - 6) continue;
        if (Math.hypot(x + 0.5 - start.x, z + 0.5 - start.z) < 9) continue;
        if (this.hearths.some((h) => Math.hypot(h.x - x, h.z - z) < 4)) continue;
        if (start.seam && Math.hypot(start.seam.x - x, start.seam.z - z) < 4) continue;
        const top = this.topSolidY(x, z);
        if (top < 1 || Math.abs(top - groundY) > 4) continue;
        const ground = this.get(x, top, z);
        if (ground === B.veil || ground === B.wood) continue;
        if (this.get(x, top + 1, z) !== B.air) continue;
        placed = { x, y: top + 1, z };
      }

      if (!placed) {
        // The ring found no footing: put the stone on the first clear ground beside spawn.
        for (let r = 9; r <= 20 && !placed; r++) {
          for (let a = 0; a < 16 && !placed; a++) {
            const angle = (a * Math.PI) / 8;
            const x = Math.round(start.x + Math.cos(angle) * r);
            const z = Math.round(start.z + Math.sin(angle) * r);
            if (x < 4 || z < 4 || x > WORLD.x - 5 || z > WORLD.z - 5) continue;
            if (this.hearths.some((h) => Math.hypot(h.x - x, h.z - z) < 3)) continue;
            const top = this.topSolidY(x, z);
            if (top < 1 || this.get(x, top + 1, z) !== B.air) continue;
            placed = { x, y: top + 1, z };
          }
        }
      }

      if (!placed) continue;
      // Clear the air above so the stone is visible, then set the dim block.
      for (let dy = 1; dy <= 2 && placed.y + dy < WORLD.y; dy++) {
        this.data[idx(placed.x, placed.y + dy, placed.z)] = B.air;
      }
      this.data[idx(placed.x, placed.y, placed.z)] = B.hearth;
      this.hearths.push({ ...placed, lit: false });
    }
  }

  // Winding tunnels and chambers left by whatever was here before the dark.
  carveCaves() {
    const seed = this.seed ^ 0x1d3f;
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 1; z < Z - 1; z++) {
      for (let x = 1; x < X - 1; x++) {
        const top = this.heights[z * X + x];
        for (let y = 2; y < Math.min(top - 2, Y - 2); y++) {
          const worm = noise3(x * 0.075, y * 0.105, z * 0.075, seed);
          const pocket = noise3(x * 0.16, y * 0.2, z * 0.16, seed ^ 0xa5a5) * 0.45;
          if (worm * 0.6 + pocket > 0.36) this.data[idx(x, y, z)] = B.air;
        }
      }
    }
  }

  // Ember seams: the fuel the lantern lives on, buried in the stone and thicker deeper down.
  seedEmbers() {
    const seed = this.seed ^ 0x7ea1;
    const rand = mulberry32(seed);
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 2; z < Z - 2; z++) {
      for (let x = 2; x < X - 2; x++) {
        const top = this.heights[z * X + x];
        for (let y = 3; y < Math.min(top - 5, Y - 1); y++) {
          if (this.data[idx(x, y, z)] !== B.stone) continue;
          const depth = Math.max(0, top - y);
          const chance = hash3(x, y, z, seed);
          const richness = 0.0024 + Math.min(0.007, depth * 0.00014);
          if (chance < richness) {
            this.data[idx(x, y, z)] = B.ember;
            const spread = rangeInt(rand, 1, 3);
            for (let i = 0; i < spread; i++) {
              const nx = x + rangeInt(rand, -1, 1);
              const ny = y + rangeInt(rand, -1, 1);
              const nz = z + rangeInt(rand, -1, 1);
              if (this.inside(nx, ny, nz) && this.data[idx(nx, ny, nz)] === B.stone) {
                this.data[idx(nx, ny, nz)] = B.ember;
              }
            }
          }
        }
      }
    }
  }

  // Cold crystal: pale blue shard clusters locked deep in the stone. They catch the
  // lantern like wet glass, so a deep wall reads as more than one flat grey.
  seedCrystal() {
    const seed = this.seed ^ 0x2c9d;
    const rand = mulberry32(seed);
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 2; z < Z - 2; z++) {
      for (let x = 2; x < X - 2; x++) {
        const top = this.heights[z * X + x];
        for (let y = 4; y < Math.min(top - 8, Y - 1); y++) {
          if (this.data[idx(x, y, z)] !== B.stone) continue;
          if (hash3(x, y, z, seed) < 0.9965) continue;
          this.data[idx(x, y, z)] = B.crystal;
          const spread = rangeInt(rand, 1, 4);
          for (let i = 0; i < spread; i++) {
            const nx = x + rangeInt(rand, -1, 1);
            const ny = y + rangeInt(rand, -1, 1);
            const nz = z + rangeInt(rand, -1, 1);
            if (this.inside(nx, ny, nz) && this.data[idx(nx, ny, nz)] === B.stone) {
              this.data[idx(nx, ny, nz)] = B.crystal;
            }
          }
        }
      }
    }
  }

  // Moss creeps over stone next to open caves, so the deep walls are green as well as grey.
  seedMoss() {
    const seed = this.seed ^ 0x4e11;
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 1; z < Z - 1; z++) {
      for (let x = 1; x < X - 1; x++) {
        const top = this.heights[z * X + x];
        for (let y = 2; y < Math.min(top - 2, Y - 1); y++) {
          if (this.data[idx(x, y, z)] !== B.stone) continue;
          let open = this.data[idx(x + 1, y, z)] === B.air || this.data[idx(x - 1, y, z)] === B.air ||
            this.data[idx(x, y, z + 1)] === B.air || this.data[idx(x, y, z - 1)] === B.air ||
            this.data[idx(x, y + 1, z)] === B.air;
          if (open && hash3(x, y, z, seed) > 0.9) this.data[idx(x, y, z)] = B.moss;
        }
      }
    }
  }

  // Glowbloom grows on stone that a cave has opened up, mostly down in the wet dark.
  seedGlowbloom() {
    const seed = this.seed ^ 0x91c3;
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 1; z < Z - 1; z++) {
      for (let x = 1; x < X - 1; x++) {
        const top = this.heights[z * X + x];
        for (let y = 2; y < Math.min(top - 1, Y - 1); y++) {
          if (this.data[idx(x, y, z)] !== B.stone) continue;
          let open = false;
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (this.data[idx(x + dx, y, z + dz)] === B.air) open = true;
          }
          if (open && hash3(x, y, z, seed) > 0.994) this.data[idx(x, y, z)] = B.glow;
        }
      }
    }
  }

  // Dead trees: bare trunks and a couple of crooked limbs, standing on the ash.
  plantDeadwood() {
    const seed = this.seed ^ 0x5b7d;
    const rand = mulberry32(seed);
    const { x: X, y: Y, z: Z } = WORLD;
    const trunk = (tx, tz) => {
      if (tx < 2 || tx >= X - 2 || tz < 2 || tz >= Z - 2) return;
      const top = this.heights[tz * X + tx];
      const ground = this.data[idx(tx, top - 1, tz)];
      if (ground !== B.ash && ground !== B.dirt && ground !== B.moss) return;
      const height = rangeInt(rand, 4, 7);
      for (let i = 0; i < height; i++) {
        const y = top + i;
        if (y >= Y - 1) break;
        this.data[idx(tx, y, tz)] = B.wood;
        if (i === height - 1) {
          // a ragged crown of stubs
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (rand() > 0.45) this.data[idx(tx + dx, y - 1, tz + dz)] = B.wood;
          }
        }
      }
    };
    for (let i = 0; i < 150; i++) {
      trunk(rangeInt(rand, 2, X - 3), rangeInt(rand, 2, Z - 3));
    }
  }

  // Veilstone walls hold the hollow in and stop the player walking off the edge of the world.
  wallTheEdge() {
    const { x: X, y: Y, z: Z } = WORLD;
    for (let z = 0; z < Z; z++) {
      for (let x = 0; x < X; x++) {
        if (x !== 0 && z !== 0 && x !== X - 1 && z !== Z - 1) continue;
        for (let y = 0; y < Y; y++) this.data[idx(x, y, z)] = B.veil;
      }
    }
  }

  inside(x, y, z) {
    return x >= 0 && x < WORLD.x && y >= 0 && y < WORLD.y && z >= 0 && z < WORLD.z;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return y < 0 ? B.veil : B.air;
    return this.data[idx(x, y, z)];
  }

  solidAt(x, y, z) {
    const id = this.get(Math.floor(x), Math.floor(y), Math.floor(z));
    return id !== B.air;
  }

  /** Write a block. Returns true when the byte actually changed. */
  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return false;
    const i = idx(x, y, z);
    if (this.data[i] === id) return false;
    this.data[i] = id;
    this.edits.add(`${Math.floor(x / WORLD.chunk)},${Math.floor(z / WORLD.chunk)}`);
    return true;
  }

  /** Highest solid block in a column, or -1 when the column is open to the top. */
  topSolidY(x, z) {
    for (let y = WORLD.y - 1; y >= 0; y--) {
      if (this.get(x, y, z) !== B.air) return y;
    }
    return -1;
  }

  /** A flat, clear place to stand near (x, z): the surface if it is open sky, else any floor. */
  spawnPoint(hx, hz) {
    const cx = Math.floor(hx);
    const cz = Math.floor(hz);
    for (let r = 0; r < 12; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = cx + dx;
          const z = cz + dz;
          if (x < 3 || z < 3 || x > WORLD.x - 4 || z > WORLD.z - 4) continue;
          const y = this.topSolidY(x, z);
          if (y < 1) continue;
          if (this.get(x, y, z) === B.veil) continue;
          return { x: x + 0.5, y: y + 1, z: z + 0.5 };
        }
      }
    }
    return { x: WORLD.x / 2, y: WORLD.seaLevel + 4, z: WORLD.z / 2 };
  }

  /** True when the block kind lets light through (air only, in this world). */
  static transparent(id) {
    return id === B.air;
  }

  static info(id) {
    return BLOCKS[id] ?? BLOCKS[B.stone];
  }
}
