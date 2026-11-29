// Turns a chunk of voxels into two triangle soups: the ordinary rock that the lantern must
// Remesh a chunk only when one of its blocks actually changes.
// light, and the self-lit blocks (glowbloom and ember seams) that shine on their own.
// Only faces that touch air are emitted, so a 16x16x48 chunk costs a few thousand triangles.
import * as THREE from '../vendor/three.module.min.js';
import { B, BLOCKS, WORLD } from './config.js';
import { hash3 } from './random.js';
import { tileUV } from './textures.js';

// Corner order is counter-clockwise seen from outside; uv order matches it.
const FACES = [
  { n: [1, 0, 0], shade: 0.74, c: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { n: [-1, 0, 0], shade: 0.74, c: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { n: [0, 1, 0], shade: 1.0, c: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], uv: [[0, 0], [0, 1], [1, 1], [1, 0]] },
  { n: [0, -1, 0], shade: 0.44, c: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]], uv: [[0, 0], [0, 1], [1, 1], [1, 0]] },
  { n: [0, 0, 1], shade: 0.86, c: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  { n: [0, 0, -1], shade: 0.86, c: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
];

const SELF_LIT = new Set([B.glow, B.ember, B.crystal, B.hearth, B.hearthLit]);

class Builder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.col = [];
    this.index = [];
    this.count = 0;
  }

  quad(x, y, z, face, uvr, tint) {
    const [r0, g0, b0] = tint;
    const shade = face.shade;
    for (let i = 0; i < 4; i++) {
      const c = face.c[i];
      this.pos.push(x + c[0], y + c[1], z + c[2]);
      this.nrm.push(face.n[0], face.n[1], face.n[2]);
      const uv = face.uv[i];
      this.uv.push(
        uv[0] === 0 ? uvr.u0 : uvr.u1,
        uv[1] === 0 ? uvr.v0 : uvr.v1,
      );
      this.col.push(r0 * shade, g0 * shade, b0 * shade);
    }
    const b = this.count;
    this.index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    this.count += 4;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** Build the two geometries for one chunk column. */
export function buildChunk(world, cx, cz) {
  const lit = new Builder();
  const glowing = new Builder();
  const size = WORLD.chunk;
  const x0 = cx * size;
  const z0 = cz * size;
  const uvCache = new Map();

  for (let z = z0; z < z0 + size; z++) {
    for (let x = x0; x < x0 + size; x++) {
      for (let y = 0; y < WORLD.y; y++) {
        const id = world.get(x, y, z);
        if (id === B.air) continue;
        const info = BLOCKS[id];
        if (!info) continue;
        let uvr = uvCache.get(info.tile);
        if (!uvr) {
          uvr = tileUV(info.tile);
          uvCache.set(info.tile, uvr);
        }
        // a whisper of per-block variation keeps flat walls from looking printed
        const v = 0.9 + hash3(x, y, z, 0x3c1d) * 0.18;
        const tint = SELF_LIT.has(id) ? [1, 1, 1] : [v, v, v * 1.02];
        const target = SELF_LIT.has(id) ? glowing : lit;

        for (const face of FACES) {
          const nx = x + face.n[0];
          const ny = y + face.n[1];
          const nz = z + face.n[2];
          if (world.get(nx, ny, nz) !== B.air) continue;
          target.quad(x, y, z, face, uvr, tint);
        }
      }
    }
  }

  return { lit: lit.geometry(), glowing: glowing.geometry() };
}
