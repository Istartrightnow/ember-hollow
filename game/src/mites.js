// Shadow mites: small knots of the dark that only exist where the light does not reach.
// Mites never spawn inside the lantern radius, only at its edge.
// They drift at you, and every one that touches you takes a bite of your lantern. Plant a
// glowbloom and the ones inside its reach come apart.
import * as THREE from '../vendor/three.module.min.js';
import { B, COLORS, MITE } from './config.js';

// A soft violet cloud, so a mite reads as a smudge of the dark with two coals in it rather
// than a floating gem. One texture is painted at boot and shared by every aura.
let auraTexture = null;
function makeAura() {
  if (auraTexture) return auraTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(150, 90, 210, 0.85)');
  grad.addColorStop(0.35, 'rgba(90, 40, 160, 0.42)');
  grad.addColorStop(1, 'rgba(30, 10, 60, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  auraTexture = new THREE.CanvasTexture(canvas);
  auraTexture.colorSpace = THREE.SRGBColorSpace;
  return auraTexture;
}

export class Mites {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.list = [];
    this.timer = 0;

    this.coreGeo = new THREE.OctahedronGeometry(0.3, 0);
    this.shellGeo = new THREE.OctahedronGeometry(0.46, 0);
    this.eyeGeo = new THREE.SphereGeometry(0.07, 8, 6);
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0x12060f });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3a5c, fog: false });
    this.shellMat = new THREE.MeshBasicMaterial({
      color: COLORS.mite,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const auraMat = new THREE.SpriteMaterial({
      map: makeAura(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.auraMat = auraMat;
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
    const aura = new THREE.Sprite(this.auraMat.clone());
    aura.scale.set(1.9, 1.9, 1);
    // two hot eyes on the face that turns toward the walker
    const eyeA = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    const eyeB = new THREE.Mesh(this.eyeGeo, this.eyeMat);
    eyeA.position.set(-0.13, 0.06, 0.36);
    eyeB.position.set(0.13, 0.06, 0.36);
    mesh.add(aura, core, shell, eyeA, eyeB);
    mesh.position.set(x, y, z);
    const scale = 0.8 + Math.random() * 0.5;
    mesh.scale.setScalar(scale);
    this.group.add(mesh);
    this.list.push({ mesh, shell, aura, phase: Math.random() * Math.PI * 2, scale, alive: true });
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
      mite.shell.material.opacity = 0.22 + pulse * 0.2;
      if (mite.aura) mite.aura.material.opacity = 0.34 + pulse * 0.26;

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
