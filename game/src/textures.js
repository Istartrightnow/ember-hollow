// The whole look of the hollow is drawn here, pixel by pixel, into one small canvas atlas,
// One atlas keeps texture switches out of the render hot path.
// plus a second atlas that holds only the light the glowing kinds give off. No image file is
// loaded and no texture is borrowed: every tile is arithmetic on a seed.
import * as THREE from '../vendor/three.module.min.js';
import { hash2 } from './random.js';

export const TILE = 32;
export const ATLAS_TILES = 4; // 4 x 4 tiles of 32px (tiles 0-8 painted, the rest stay black)
const SIZE = TILE * ATLAS_TILES;

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const mix = (a, b, t) => a + (b - a) * t;

// A few crystal centres, so the same shards sit on every block of that kind.
const GLOW_SHARDS = [[9, 12, 4.2], [21, 10, 3.4], [14, 23, 4.6], [23, 22, 2.6]];
const EMBER_SHARDS = [[12, 15, 5.2], [21, 18, 4.0], [16, 9, 3.2]];
const CRYSTAL_SHARDS = [[10, 20, 4.6], [19, 11, 5.4], [23, 23, 3.0], [8, 8, 2.8]];

const shardHeat = (x, y, shards) => {
  let hot = 0;
  for (const [cx, cy, size] of shards) {
    const d = Math.abs(x - cx) + Math.abs(y - cy);
    if (d < size) hot = Math.max(hot, 1 - d / (size + 2));
  }
  return hot;
};

/** One tile's painter: (x, y, rnd) -> [r, g, b, emissive 0..1]. */
const PAINTERS = [
  // 0 stone: a cold grey rock with darker seams
  (x, y, r) => {
    const grain = hash2(x, y, 11) * 26 - 13;
    const seam = hash2(Math.floor(x / 4), Math.floor(y / 6), 12) > 0.82 ? -22 : 0;
    const blot = hash2(Math.floor(x / 8), Math.floor(y / 8), 13) * 16 - 8;
    const v = 104 + grain + seam + blot + r * 8;
    // cold stone: it should read blue-grey until the lantern warms it
    return [v * 0.94, v * 0.98, v * 1.08, 0];
  },
  // 1 dirt: warm brown, clumpy
  (x, y, r) => {
    const clump = hash2(Math.floor(x / 3), Math.floor(y / 3), 21) * 30 - 15;
    const grit = hash2(x, y, 22) * 18 - 9;
    const v = 96 + clump + grit + r * 6;
    return [v * 1.02, v * 0.74, v * 0.56, 0];
  },
  // 2 deadwood: bark with long vertical striations
  (x, y, r) => {
    const strip = hash2(Math.floor(x / 2), 7, 31) * 34 - 17;
    const rings = Math.sin(y * 0.55 + x * 0.2) * 9;
    const knot = hash2(Math.floor(x / 6), Math.floor(y / 9), 32) > 0.88 ? -26 : 0;
    const v = 92 + strip + rings + knot + r * 7;
    return [v * 0.86, v * 0.66, v * 0.48, 0];
  },
  // 3 glowbloom: a dark husk of stone with a few cold shards flowering out of it
  (x, y, r) => {
    const hot = shardHeat(x, y, GLOW_SHARDS);
    const halo = Math.max(0, 1 - Math.hypot(x - 16, y - 16) / 19) * 0.22;
    const husk = 46 + hash2(x, y, 42) * 20 + r * 5;
    if (hot > 0) {
      const k = 0.3 + hot * 0.7;
      return [mix(70, 158, k), mix(130, 244, k), mix(125, 226, k), 0.3 + hot * 0.45];
    }
    return [husk * (0.84 + halo), husk * (0.98 + halo * 2.2), husk * (0.95 + halo * 2), 0];
  },
  // 4 ember seam: stone split by a cluster of hot orange crystal
  (x, y, r) => {
    const hot = shardHeat(x, y, EMBER_SHARDS);
    const fleck = hash2(x, y, 52) > 0.972 ? 0.45 : 0;
    const stone = 66 + hash2(x, y, 53) * 24 + r * 6;
    const k = Math.max(hot, fleck);
    if (k > 0) {
      return [mix(stone, 255, k * 0.95), mix(stone, 126 + k * 96, k * 0.9), mix(stone, 34 + k * 52, k * 0.75), 0.3 + k * 0.55];
    }
    return [stone, stone * 0.94, stone * 0.99, 0];
  },
  // 5 ash: the fine grey dust that settles on the hollow's floor
  (x, y, r) => {
    const dune = Math.sin(y * 0.24 + hash2(Math.floor(x / 7), 2, 61) * 4) * 10;
    const fine = hash2(x, y, 62) * 22 - 11;
    const v = 58 + dune + fine + r * 5;
    return [v * 0.93, v * 0.97, v * 1.08, 0];
  },
  // 6 veilstone: unbreakable, near black with a violet sheen
  (x, y, r) => {
    const facet = Math.sin(x * 0.5) * Math.cos(y * 0.42) * 8;
    const v = 26 + hash2(x, y, 71) * 12 + facet + r * 3;
    return [v * 1.05, v * 0.86, v * 1.4, 0];
  },
  // 7 mossstone: cold green growth that creeps over the wet stones
  (x, y, r) => {
    const clump = hash2(Math.floor(x / 4), Math.floor(y / 4), 81) * 34 - 17;
    const vein = hash2(Math.floor(x / 3), Math.floor(y / 5), 82) > 0.78 ? 20 : 0;
    const grit = hash2(x, y, 83) * 14 - 7;
    const v = 52 + clump + vein + grit + r * 5;
    return [v * 0.64, v * 1.08, v * 0.82, 0];
  },
  // 8 cold crystal: a pale shard cluster locked in the deep stone
  (x, y, r) => {
    const hot = shardHeat(x, y, CRYSTAL_SHARDS);
    const halo = Math.max(0, 1 - Math.hypot(x - 16, y - 16) / 20) * 0.5;
    const v = 50 + hash2(x, y, 91) * 16 + r * 4;
    if (hot > 0) {
      const k = 0.3 + hot * 0.7;
      return [mix(70, 176, k), mix(150, 232, k), mix(200, 255, k), 0.12 + hot * 0.3];
    }
    return [v * (0.68 + halo * 0.4), v * (0.9 + halo * 0.7), v * (1.2 + halo), 0];
  },
  // 9 hearthstone: a cold standing stone with a dead fire ring cut into it
  (x, y, r) => {
    const grain = hash2(x, y, 101) * 18 - 9;
    const v = 58 + grain + r * 5;
    const ring = Math.abs(Math.hypot(x - 16, y - 17) - 9);
    const crack = hash2(Math.floor(x / 5), Math.floor(y / 4), 102) > 0.9 ? 1 : 0;
    const heat = Math.max(0, 1 - ring / 2.2) * 0.5 + crack * 0.2;
    return [v * 0.98 + heat * 70, v * 0.9 + heat * 32, v * 0.98, heat * 0.55];
  },
  // 10 hearthstone relit: the same stone with fire running through the ring
  (x, y, r) => {
    const grain = hash2(x, y, 101) * 18 - 9;
    const v = 64 + grain + r * 5;
    const ring = Math.abs(Math.hypot(x - 16, y - 17) - 9);
    const spokes = Math.abs(Math.sin(x * 0.42) * Math.cos(y * 0.37)) > 0.82 ? 1 : 0;
    const heat = Math.max(0, 1 - ring / 3) * 0.9 + spokes * 0.35 + hash2(x, y, 103) * 0.12;
    const k = Math.min(1, heat);
    // hot gold at the ring, falling to deep ember orange: fire, not a portal
    return [mix(v, 255, k), mix(v * 0.9, 118 + k * 92, k), mix(v * 0.98, 22 + k * 38, k), 0.18 + k * 0.8];
  },
];

function paint(seed, emissive) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(SIZE, SIZE);
  const data = img.data;

  for (let tile = 0; tile < PAINTERS.length; tile++) {
    const painter = PAINTERS[tile];
    const ox = (tile % ATLAS_TILES) * TILE;
    const oy = Math.floor(tile / ATLAS_TILES) * TILE;
    const rnd = ((seed * 9301 + tile * 49297) % 233280) / 233280;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const px = painter(x, y, rnd);
        const i = ((oy + y) * SIZE + (ox + x)) * 4;
        if (emissive) {
          const e = px[3];
          data[i] = clamp255(px[0] * e);
          data[i + 1] = clamp255(px[1] * e);
          data[i + 2] = clamp255(px[2] * e);
        } else {
          data[i] = clamp255(px[0]);
          data[i + 1] = clamp255(px[1]);
          data[i + 2] = clamp255(px[2]);
        }
        data[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function toTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function buildAtlas(seed = 1) {
  return toTexture(paint(seed, false));
}

/** The light-only atlas: black everywhere except the shards and creases that glow. */
export function buildEmissiveAtlas(seed = 1) {
  return toTexture(paint(seed, true));
}

/** UV rectangle of a tile, inset half a texel so nearest sampling never bleeds. */
export function tileUV(tile) {
  const col = tile % ATLAS_TILES;
  const row = Math.floor(tile / ATLAS_TILES);
  const pad = 0.5 / SIZE;
  const u0 = (col * TILE) / SIZE + pad;
  const u1 = ((col + 1) * TILE) / SIZE - pad;
  // canvas rows run down, UV v runs up
  const v1 = 1 - (row * TILE) / SIZE - pad;
  const v0 = 1 - ((row + 1) * TILE) / SIZE + pad;
  return { u0, u1, v0, v1 };
}
