// Shadow mites: small knots of the dark that only exist where the light does not reach.
// They drift at you, and every one that touches you takes a bite of your lantern. Plant a
// glowbloom and the ones inside its reach come apart.
import * as THREE from '../vendor/three.module.min.js';
import { B, COLORS, MITE } from './config.js';

export class Mites {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = [];
    this.timer = 0;

    this.coreGeo = new THREE.OctahedronGeometry(0.3, 0);
    this.shellGeo = new THREE.OctahedronGeometry(0.46, 0);
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0x12060f });
    this.shellMat = new THREE.MeshBasicMaterial({
      color: COLORS.mite,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
  }

  reset() {
    for (const mite of this.list) this.group.remove(mite.mesh);
    this.list.length = 0;
    this.timer = 0.6;
  }

  spawn(player, light, world) {
    const angle = Math.random() * Math.PI * 2;
    const radius = MITE.spawnMin + Math.random() * (MITE.spawnMax - MITE.spawnMin);
    const eye = player.eye;
    const x = eye.x + Math.cos(angle) * radius;
    const z = eye.z + Math.sin(angle) * radius;
    const y = eye.y + (Math.random() * 3.4 - 2.2);
    if (!world.inside(Math.floor(x), Math.floor(y), Math.floor(z))) return false;
    if (world.get(Math.floor(x), Math.floor(y), Math.floor(z)) !== B.air) return false;
    if (light.sampleVisible(x, y, z) > MITE.spawnBelow) return false;

    this.spawnAt(x, y, z);
    return true;
  }

  /** Put a mite exactly where it is asked to go, for the staged screenshots. */
  spawnAt(x, y, z) {
    const mesh = new THREE.Group();
    const core = new THREE.Mesh(this.coreGeo, this.coreMat);
    // each mite fades on its own phase, so give it its own shell material
    const shell = new THREE.Mesh(this.shellGeo, this.shellMat.clone());
    mesh.add(core, shell);
    mesh.position.set(x, y, z);
    const scale = 0.8 + Math.random() * 0.5;
    mesh.scale.setScalar(scale);
    this.group.add(mesh);
    this.list.push({ mesh, shell, phase: Math.random() * Math.PI * 2, scale, alive: true });
    return mesh;
  }

  update(dt, player, light, world, { onBite, onBurn }) {
    this.timer -= dt;
    if (this.list.length < MITE.max && this.timer <= 0) {
      this.timer = MITE.spawnEvery * (0.7 + Math.random() * 0.7);
      this.spawn(player, light, world);
    }

    const eye = player.eye;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const mite = this.list[i];
      mite.phase += dt * 3.4;
      const p = mite.mesh.position;

      // something in the light burns
      const lit = light.sampleVisible(p.x, p.y, p.z);
      if (lit > MITE.burnAbove) {
        this.kill(i);
        onBurn?.(p);
        continue;
      }

      const dx = eye.x - p.x;
      const dy = eye.y - p.y;
      const dz = eye.z - p.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      if (d < MITE.biteRange) {
        this.kill(i);
        onBite?.(p);
        continue;
      }

      const speed = MITE.speed * (1 + Math.max(0, 1 - lit / MITE.burnAbove) * 0.5);
      p.x += (dx / d) * speed * dt;
      p.y += (dy / d) * speed * dt + Math.sin(mite.phase) * dt * 0.7;
      p.z += (dz / d) * speed * dt;

      mite.mesh.lookAt(eye.x, eye.y, eye.z);
      const pulse = 0.75 + Math.sin(mite.phase * 1.7) * 0.25;
      mite.mesh.scale.setScalar(mite.scale * pulse);
      mite.shell.material.opacity = 0.18 + pulse * 0.16;

      // mites cannot follow you into solid rock
      if (world.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) !== B.air) {
        this.kill(i);
      }
    }
  }

  kill(index) {
    const mite = this.list[index];
    this.group.remove(mite.mesh);
    this.list.splice(index, 1);
  }
}
