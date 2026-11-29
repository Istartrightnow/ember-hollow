// The walker in the dark: axis-aligned box collision against the voxel grid, gravity, a
// one-block step so the ash hills do not stop you, and a DDA ray for mining and placing.
import { B, PLAYER, WORLD } from './config.js';

export class Player {
  constructor() {
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
  }

  spawnAt(point, yaw = 0) {
    this.pos.x = point.x;
    this.pos.y = point.y + 0.02;
    this.pos.z = point.z;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.yaw = yaw;
    this.pitch = -0.05;
    this.onGround = false;
  }

  get eye() {
    return { x: this.pos.x, y: this.pos.y + PLAYER.eye, z: this.pos.z };
  }

  get forward() {
    const cp = Math.cos(this.pitch);
    return {
      x: -Math.sin(this.yaw) * cp,
      y: Math.sin(this.pitch),
      z: -Math.cos(this.yaw) * cp,
    };
  }

  update(dt, input, world, speedScale = 1) {
    const wish = { x: 0, z: 0 };
    if (input.held('KeyW') || input.held('ArrowUp')) wish.z -= 1;
    if (input.held('KeyS') || input.held('ArrowDown')) wish.z += 1;
    if (input.held('KeyA') || input.held('ArrowLeft')) wish.x -= 1;
    if (input.held('KeyD') || input.held('ArrowRight')) wish.x += 1;
    const len = Math.hypot(wish.x, wish.z);
    const speed = (input.held('ShiftLeft') || input.held('ShiftRight') ? PLAYER.sprint : PLAYER.walk) * speedScale;

    if (len > 0) {
      wish.x /= len;
      wish.z /= len;
      const cos = Math.cos(this.yaw);
      const sin = Math.sin(this.yaw);
      const dx = wish.x * cos - wish.z * sin;
      const dz = wish.x * sin + wish.z * cos;
      this.vel.x = dx * speed;
      this.vel.z = dz * speed;
    } else {
      const damp = Math.exp(-14 * dt);
      this.vel.x *= damp;
      this.vel.z *= damp;
    }

    if (input.held('Space') && this.onGround) {
      this.vel.y = PLAYER.jump;
      this.onGround = false;
    }
    this.vel.y -= PLAYER.gravity * dt;
    if (this.vel.y < -48) this.vel.y = -48;

    this.moveWithCollision(dt, world);
  }

  moveWithCollision(dt, world) {
    const r = PLAYER.radius;
    const h = PLAYER.height;
    // Remember whether the step began on the ground: the axis moves reset onGround, and only
    // a walker who was already standing gets to step up a single block.
    const grounded = this.onGround;

    const tryAxis = (axis, delta) => {
      if (delta === 0) return;
      const before = this.pos[axis];
      this.pos[axis] += delta;
      if (!this.collides(world, r, h)) return;
      // step over a single block when there is headroom for it
      if (axis !== 'y' && grounded) {
        const lift = this.pos.y;
        this.pos.y = lift + 1.02;
        if (!this.collides(world, r, h)) return;
        this.pos.y = lift;
      }
      this.pos[axis] = before;
      if (axis === 'y') {
        if (delta < 0) this.onGround = true;
        this.vel.y = 0;
      } else {
        this.vel[axis] = 0;
      }
    };

    this.onGround = false;
    tryAxis('x', this.vel.x * dt);
    tryAxis('z', this.vel.z * dt);
    tryAxis('y', this.vel.y * dt);

    // safety net: if a block appeared around the player, nudge them up to the surface
    if (this.collides(world, r, h)) {
      for (let i = 0; i < 6; i++) {
        this.pos.y += 1;
        if (!this.collides(world, r, h)) break;
      }
    }
    this.pos.y = Math.max(0, Math.min(WORLD.y - 1, this.pos.y));
  }

  collides(world, r, h) {
    const minX = Math.floor(this.pos.x - r);
    const maxX = Math.floor(this.pos.x + r - 1e-4);
    const minY = Math.floor(this.pos.y);
    const maxY = Math.floor(this.pos.y + h - 1e-4);
    const minZ = Math.floor(this.pos.z - r);
    const maxZ = Math.floor(this.pos.z + r - 1e-4);
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (world.get(x, y, z) !== B.air) return true;
        }
      }
    }
    return false;
  }

  /** Amanatides & Woo: walk the grid until a solid block is hit. */
  raycast(world, maxDist = PLAYER.reach) {
    const o = this.eye;
    const d = this.forward;
    let x = Math.floor(o.x);
    let y = Math.floor(o.y);
    let z = Math.floor(o.z);
    const stepX = Math.sign(d.x) || 1;
    const stepY = Math.sign(d.y) || 1;
    const stepZ = Math.sign(d.z) || 1;
    const tDeltaX = d.x === 0 ? Infinity : Math.abs(1 / d.x);
    const tDeltaY = d.y === 0 ? Infinity : Math.abs(1 / d.y);
    const tDeltaZ = d.z === 0 ? Infinity : Math.abs(1 / d.z);
    const boundary = (p, i, step) => (step > 0 ? i + 1 - p : p - i);
    let tMaxX = d.x === 0 ? Infinity : boundary(o.x, x, stepX) * tDeltaX;
    let tMaxY = d.y === 0 ? Infinity : boundary(o.y, y, stepY) * tDeltaY;
    let tMaxZ = d.z === 0 ? Infinity : boundary(o.z, z, stepZ) * tDeltaZ;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let t = 0;

    while (t <= maxDist) {
      const id = world.get(x, y, z);
      if (id !== B.air) return { x, y, z, id, nx, ny, nz, distance: t };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    }
    return null;
  }

  /** Would a block at (x, y, z) intersect the player's body? */
  intersectsBlock(x, y, z) {
    const r = PLAYER.radius;
    return (
      x + 1 > this.pos.x - r && x < this.pos.x + r &&
      z + 1 > this.pos.z - r && z < this.pos.z + r &&
      y + 1 > this.pos.y && y < this.pos.y + PLAYER.height
    );
  }
}
