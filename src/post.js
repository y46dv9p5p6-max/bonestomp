// Picture polish: the sky backdrop, and a post-processing stack that makes the diorama read as a
// real miniature: tilt-shift blur at the top and bottom of the screen, soft bloom on glowing
// things (lanterns, lava, coins), a gentle vignette and warm grading. "Fast" mode skips it all.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';

// Sky: a soft gradient with clouds of light by day, a starry purple night. Drawn on a canvas and
// redrawn only while day turns to night.
export function createSky(scene) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
  const stars = Array.from({ length: 90 }, () => [Math.random(), Math.random() * 0.65, 0.6 + Math.random() * 1.6, Math.random()]);
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rgb = a => `rgb(${a[0]},${a[1]},${a[2]})`;
  // v4 (world contributor, brightness only): calmer, slightly deeper day sky (was [118,205,240],[196,236,248],[246,251,230])
  const DAY = [[96, 172, 216], [164, 208, 232], [214, 228, 222]], NIGHT = [[27, 31, 77], [58, 53, 119], [96, 82, 140]];
  let last = -1;
  function draw(a) {
    if (Math.abs(a - last) < 0.01) return;
    last = a;
    const gr = g.createLinearGradient(0, 0, 0, 512);
    [0, 0.55, 1].forEach((s, i) => gr.addColorStop(s, rgb(mix(DAY[i], NIGHT[i], a))));
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    // soft sun glow / moon
    const sx = 400, sy = 90;
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, 160);
    glow.addColorStop(0, `rgba(255,248,215,${0.38 * (1 - a) + 0.25 * a})`); glow.addColorStop(1, 'rgba(255,250,215,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 512, 512);
    if (a > 0.02) {
      g.fillStyle = `rgba(255,248,220,${a})`;
      g.beginPath(); g.arc(sx, sy, 26, 0, Math.PI * 2); g.fill();
      g.fillStyle = `rgba(${mix(DAY[0], NIGHT[0], a).join(',')},${a})`;
      g.beginPath(); g.arc(sx + 12, sy - 6, 22, 0, Math.PI * 2); g.fill();
      for (const [x, y, r, tw] of stars) { g.fillStyle = `rgba(255,255,240,${a * (0.5 + 0.5 * tw)})`; g.beginPath(); g.arc(x * 512, y * 512, r, 0, Math.PI * 2); g.fill(); }
    }
    tex.needsUpdate = true;
  }
  draw(0);
  return { setNight: draw };
}

const GradeShader = {
  // v4 (world contributor, grading numbers only): a little less saturation boost and a slightly stronger vignette (was vig 0.9, sat 1.12)
  uniforms: { tDiffuse: { value: null }, vig: { value: 1.1 }, sat: { value: 1.06 }, warm: { value: 0.03 },
    punch: { value: 0 }, ctr: { value: new THREE.Vector2(0.5, 0.5) }, edge: { value: 0 }, edgeCol: { value: new THREE.Color(1, 0.8, 0.2) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig, sat, warm, punch, edge; uniform vec2 ctr; uniform vec3 edgeCol; varying vec2 vUv;
    void main(){
      // v5c stomp punch: a quick zoom pulse toward the impact plus a colour split
      vec2 dc = vUv - ctr;
      vec2 uv = vUv - dc * punch * 0.03;
      vec4 c = texture2D(tDiffuse, uv);
      if (punch > 0.001) { float ca = punch * 0.012; c.r = texture2D(tDiffuse, uv + dc * ca).r; c.b = texture2D(tDiffuse, uv - dc * ca).b; }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, sat);
      c.rgb *= vec3(1.0 + warm, 1.0, 1.0 - warm);
      vec2 d = vUv - 0.5; d.x *= 0.8;
      c.rgb *= mix(1.0, smoothstep(0.85, 0.2, length(d)), vig * 0.35);
      c.rgb += edgeCol * edge * smoothstep(0.3, 0.78, length(d));   // combo glow around the edges
      gl_FragColor = c;
    }`,
};

export function createPost(renderer, scene, camera) {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: renderer.capabilities.isWebGL2 === false ? 0 : 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.5, 0.4, 2.2);
  composer.addPass(bloom);
  const hBlur = new ShaderPass(HorizontalTiltShiftShader), vBlur = new ShaderPass(VerticalTiltShiftShader);
  hBlur.uniforms.r.value = vBlur.uniforms.r.value = 0.5;   // sharp band across the middle of the field
  composer.addPass(hBlur); composer.addPass(vBlur);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  let on = true;
  function resize() {
    renderer.getDrawingBufferSize(size);
    composer.setPixelRatio(1);
    composer.setSize(size.x, size.y);
    bloom.resolution.set(size.x / 2, size.y / 2);
    const amount = 1.6;   // blur strength in pixels at the screen edges
    hBlur.uniforms.h.value = amount / size.x;
    vBlur.uniforms.v.value = amount / size.y;
  }
  resize();
  return {
    resize,
    get enabled() { return on; },
    set enabled(v) { on = v; },
    render() { if (on) composer.render(); else renderer.render(scene, camera); },
    passes: { bloom, hBlur, vBlur, grade },
    setNight(a) { bloom.strength = 0.5 + 0.3 * a; bloom.threshold = 2.2 - 1.0 * a; grade.uniforms.warm.value = 0.03 - 0.05 * a; },
  };
}
