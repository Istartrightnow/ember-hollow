// Bloom: the scene is drawn once into a render target, the bright parts are pulled out at a
// Keep the threshold in sync with the lantern meter so bloom tracks the player's light.
// quarter of the size, blurred both ways, and added back over the frame. It is what makes an
// ember seam feel like a light source rather than a bright texture, and what gives the lantern
// its soft halo. No library beyond three.js, no extra file, four small shaders.
import * as THREE from '../vendor/three.module.min.js';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform float threshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float level = max(max(c.r, c.g), c.b);
    float k = smoothstep(threshold, threshold + 0.32, level);
    gl_FragColor = vec4(c * k, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 dir;
  varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tInput, vUv).rgb * 0.227027;
    s += texture2D(tInput, vUv + dir * 1.384615).rgb * 0.316216;
    s += texture2D(tInput, vUv - dir * 1.384615).rgb * 0.316216;
    s += texture2D(tInput, vUv + dir * 3.230769).rgb * 0.070270;
    s += texture2D(tInput, vUv - dir * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(s, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float strength;
  uniform float vignette;
  varying vec2 vUv;
  void main() {
    vec3 base = texture2D(tScene, vUv).rgb;
    vec3 glow = texture2D(tBloom, vUv).rgb;
    vec3 c = base + glow * strength;
    float d = distance(vUv, vec2(0.5));
    c *= 1.0 - smoothstep(0.32, 0.98, d) * vignette;
    gl_FragColor = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0);
  }
`;

function fullscreen(material) {
  const geometry = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { mesh, scene, camera };
}

export class Bloom {
  constructor(renderer, { threshold = 0.62, strength = 1.15, vignette = 0.25 } = {}) {
    this.renderer = renderer;
    this.width = 1;
    this.height = 1;
    this.has = THREE.WebGLRenderTarget !== undefined;

    if (this.has) {
      const common = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false };
      this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, { ...common, depthBuffer: true, samples: 4 });
      this.brightTarget = new THREE.WebGLRenderTarget(1, 1, common);
      this.blurA = new THREE.WebGLRenderTarget(1, 1, common);
      this.blurB = new THREE.WebGLRenderTarget(1, 1, common);

      this.brightMaterial = new THREE.ShaderMaterial({
        uniforms: { tScene: { value: this.sceneTarget.texture }, threshold: { value: threshold } },
        vertexShader: VERT,
        fragmentShader: BRIGHT_FRAG,
        depthTest: false,
        depthWrite: false,
      });
      this.blurMaterial = new THREE.ShaderMaterial({
        uniforms: { tInput: { value: null }, dir: { value: new THREE.Vector2() } },
        vertexShader: VERT,
        fragmentShader: BLUR_FRAG,
        depthTest: false,
        depthWrite: false,
      });
      this.compositeMaterial = new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: this.sceneTarget.texture },
          tBloom: { value: this.blurB.texture },
          strength: { value: strength },
          vignette: { value: vignette },
        },
        vertexShader: VERT,
        fragmentShader: COMPOSITE_FRAG,
        depthTest: false,
        depthWrite: false,
      });

      this.brightPass = fullscreen(this.brightMaterial);
      this.blurPass = fullscreen(this.blurMaterial);
      this.compositePass = fullscreen(this.compositeMaterial);
    }
  }

  setSize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    if (!this.has) return;
    const quarterW = Math.max(1, Math.floor(this.width / 4));
    const quarterH = Math.max(1, Math.floor(this.height / 4));
    this.sceneTarget.setSize(this.width, this.height);
    this.brightTarget.setSize(quarterW, quarterH);
    this.blurA.setSize(quarterW, quarterH);
    this.blurB.setSize(quarterW, quarterH);
    this.blurMaterial.uniforms.dir.value.set(1 / quarterW, 0);
  }

  render(scene, camera) {
    const renderer = this.renderer;
    if (!this.has) {
      renderer.render(scene, camera);
      return;
    }

    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(scene, camera);

    renderer.setRenderTarget(this.brightTarget);
    renderer.render(this.brightPass.scene, this.brightPass.camera);

    this.blurMaterial.uniforms.tInput.value = this.brightTarget.texture;
    this.blurMaterial.uniforms.dir.value.set(1 / this.brightTarget.width, 0);
    renderer.setRenderTarget(this.blurA);
    renderer.render(this.blurPass.scene, this.blurPass.camera);

    this.blurMaterial.uniforms.tInput.value = this.blurA.texture;
    this.blurMaterial.uniforms.dir.value.set(0, 1 / this.brightTarget.height);
    renderer.setRenderTarget(this.blurB);
    renderer.render(this.blurPass.scene, this.blurPass.camera);

    renderer.setRenderTarget(null);
    renderer.render(this.compositePass.scene, this.compositePass.camera);
  }
}
