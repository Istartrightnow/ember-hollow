// Everything Three.js: the renderer, the camera, the materials, the chunk meshes and the
// Materials are created once and reused across chunks to keep draw calls low.
// small fixed pool of point lights that the lantern and the glowblooms share. The pool never
// grows, so the shaders compile once and the frame time stays flat however much you light up.
import * as THREE from '../vendor/three.module.min.js';
import { Bloom } from './bloom.js';
import { B, COLORS, WORLD } from './config.js';
import { buildChunk } from './mesher.js';
import { Sparks } from './sparks.js';
import { buildAtlas, buildEmissiveAtlas } from './textures.js';

const GLOW_LIGHTS = 6;

export class WorldView {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.setClearColor(COLORS.fog, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;

    this.bloom = new Bloom(this.renderer, { threshold: 0.5, strength: 1.6, vignette: 0.22 });

    this.scene = new THREE.Scene();
    // a cold, dense haze so depth reads as blue-black rather than plain black
    this.scene.fog = new THREE.FogExp2(COLORS.fog, 0.03);

    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 260);
    this.camera.rotation.order = 'YXZ';

    this.atlas = buildAtlas(7);
    this.emissiveAtlas = buildEmissiveAtlas(7);
    this.litMaterial = new THREE.MeshLambertMaterial({ map: this.atlas, vertexColors: true });
    // the glowing kinds are ordinary stone with a hot core: lit like the rest, plus their own light
    this.glowMaterial = new THREE.MeshLambertMaterial({
      map: this.atlas,
      emissiveMap: this.emissiveAtlas,
      emissive: 0xffffff,
      emissiveIntensity: 1.05,
      vertexColors: true,
    });

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.chunks = new Map();
    this.hearthFx = new Map();

    this.ambient = new THREE.AmbientLight(COLORS.ambient, COLORS.ambientIntensity);
    this.scene.add(this.ambient);
    // a cold fill from above: keeps the stone blue in shadow so the warm lantern reads as fire
    this.skyFill = new THREE.HemisphereLight(0x33507e, 0x0c0710, 0.75);
    this.scene.add(this.skyFill);

    this.lantern = new THREE.PointLight(COLORS.lantern, 18, 20, 2);
    this.lanternBase = 18;
    this.scene.add(this.lantern);

    this.glowPool = [];
    for (let i = 0; i < GLOW_LIGHTS; i++) {
      const light = new THREE.PointLight(COLORS.glow, 0, 12, 2);
      light.position.set(0, -100, 0);
      this.scene.add(light);
      this.glowPool.push(light);
    }

    this.highlight = this.makeHighlight();
    this.scene.add(this.highlight);

    this.sparks = new Sparks(this.scene);

    window.addEventListener('resize', () => this.resize());
    const buffer = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.bloom.setSize(buffer.x, buffer.y);
  }

  makeHighlight() {
    const box = new THREE.BoxGeometry(1.006, 1.006, 1.006);
    const edges = new THREE.EdgesGeometry(box);
    const line = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0xffd9a8, transparent: true, opacity: 0.55, fog: false }),
    );
    line.visible = false;
    return line;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.bloom.setSize(size.x, size.y);
  }

  setWorld(world) {
    for (const { lit, glowing } of this.chunks.values()) {
      lit.geometry.dispose();
      glowing.geometry.dispose();
      this.worldGroup.remove(lit, glowing);
    }
    this.chunks.clear();
    this.world = world;
    const nx = WORLD.x / WORLD.chunk;
    const nz = WORLD.z / WORLD.chunk;
    for (let cz = 0; cz < nz; cz++) {
      for (let cx = 0; cx < nx; cx++) this.remesh(cx, cz);
    }
  }

  remesh(cx, cz) {
    const key = `${cx},${cz}`;
    const old = this.chunks.get(key);
    if (old) {
      this.worldGroup.remove(old.lit, old.glowing);
      old.lit.geometry.dispose();
      old.glowing.geometry.dispose();
    }
    const geos = buildChunk(this.world, cx, cz);
    const lit = new THREE.Mesh(geos.lit, this.litMaterial);
    const glowing = new THREE.Mesh(geos.glowing, this.glowMaterial);
    lit.matrixAutoUpdate = false;
    glowing.matrixAutoUpdate = false;
    this.worldGroup.add(lit, glowing);
    this.chunks.set(key, { lit, glowing });
  }

  setHighlight(block) {
    if (!block) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(block.x + 0.5, block.y + 0.5, block.z + 0.5);
  }

  /** Create pulsing visuals for every unlit Hearthstone; remove them for lit ones. */
  syncHearthFx(hearths) {
    for (const fx of this.hearthFx.values()) this.scene.remove(fx.group);
    this.hearthFx.clear();
    for (const hearth of hearths ?? []) {
      if (hearth.lit) continue;
      const key = `${hearth.x},${hearth.y},${hearth.z}`;
      const group = new THREE.Group();

      const shellGeo = new THREE.BoxGeometry(1.06, 1.06, 1.06);
      const shellMat = new THREE.MeshBasicMaterial({
        color: 0xff9a3c, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      });
      const shell = new THREE.Mesh(shellGeo, shellMat);
      shell.position.set(hearth.x + 0.5, hearth.y + 0.5, hearth.z + 0.5);
      group.add(shell);

      const beamGeo = new THREE.CylinderGeometry(0.07, 0.07, 12, 8);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xffb060, transparent: true, opacity: 0.2,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(hearth.x + 0.5, hearth.y + 0.5 + 6, hearth.z + 0.5);
      group.add(beam);

      const light = new THREE.PointLight(0xff9a3c, 2, 9, 2);
      light.position.set(hearth.x + 0.5, hearth.y + 0.5, hearth.z + 0.5);
      group.add(light);

      this.scene.add(group);
      this.hearthFx.set(key, { group, shell, shellMat, beam, beamMat, light, sparkTimer: 0 });
    }
  }

  removeHearthFx(x, y, z) {
    const key = `${x},${y},${z}`;
    const fx = this.hearthFx.get(key);
    if (!fx) return;
    this.scene.remove(fx.group);
    fx.shell.geometry.dispose();
    fx.shellMat.dispose();
    fx.beam.geometry.dispose();
    fx.beamMat.dispose();
    this.hearthFx.delete(key);
  }

  updateHearthFx(dt, time) {
    for (const fx of this.hearthFx.values()) {
      const pulse = 0.5 + 0.5 * Math.sin(time * Math.PI); // ~2s breath
      fx.shellMat.opacity = 0.12 + pulse * 0.3;
      fx.beamMat.opacity = 0.1 + pulse * 0.18;
      fx.light.intensity = 1.4 + pulse * 1.6;
      fx.sparkTimer -= dt;
      if (fx.sparkTimer <= 0) {
        fx.sparkTimer = 0.45 + Math.random() * 0.35;
        this.sparks?.burst(
          fx.light.position.x,
          fx.light.position.y,
          fx.light.position.z,
          'ember',
          3,
        );
      }
    }
  }

  /** Drive the lantern and hand the glowblooms the pool, nearest first. */
  updateLights(eye, level, glowBlocks) {
    const t = Math.max(0, Math.min(1, level / 100));
    this.lantern.position.copy(eye);
    this.lantern.distance = 8 + 18 * t;
    this.lanternBase = 10 + 58 * t;
    this.lantern.intensity = this.lanternBase;
    this.lantern.color.setHex(t > 0.3 ? COLORS.lantern : 0xff5a24);

    const ranked = glowBlocks
      .map((g) => ({ g, d: (g.x - eye.x) ** 2 + (g.y - eye.y) ** 2 + (g.z - eye.z) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, GLOW_LIGHTS);

    for (let i = 0; i < this.glowPool.length; i++) {
      const light = this.glowPool[i];
      const entry = ranked[i];
      if (!entry || entry.d > 46 * 46) {
        light.intensity = 0;
        continue;
      }
      const kind = entry.g.kind === B.ember ? 'ember' : entry.g.kind === B.hearthLit ? 'hearth' : 'glow';
      light.position.set(entry.g.x + 0.5, entry.g.y + 0.55, entry.g.z + 0.5);
      light.color.setHex(kind === 'ember' ? COLORS.ember : kind === 'hearth' ? COLORS.lantern : COLORS.glow);
      light.distance = kind === 'ember' ? 7.5 : kind === 'hearth' ? 17 : 9.5;
      light.intensity = kind === 'ember' ? 9 : kind === 'hearth' ? 24 : 8;
    }
  }

  render() {
    // a slow two-rate flicker keeps the lantern feeling like fire rather than a bulb
    if (this.lanternBase > 0) {
      const s = performance.now() * 0.001;
      this.lantern.intensity = this.lanternBase * (1 + Math.sin(s * 11.3) * 0.035 + Math.sin(s * 5.1 + 1.7) * 0.022);
    }
    this.bloom.render(this.scene, this.camera);
  }
}

export { THREE };
