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

// Sky (v6 graphics): a painted sky drawn by one full-screen shader quad behind everything. A soft
// three-stop gradient, a sun glow, slowly drifting cartoon cloud banks (two parallax layers, lit from
// the sun side), a warm sunset/sunrise band while day turns to night, and a crescent moon with
// twinkling stars at night. "Fast" graphics (post disabled, see createPost) uses one cloud layer.
// setNight(a) only sets uniforms; time comes from the clock in onBeforeRender. scene.userData.sky = api.
export function createSky(scene) {
  const U = {
    uTime: { value: 0 }, uNight: { value: 0 }, uDusk: { value: 0 }, uAspect: { value: 1 }, uFast: { value: 0 },
    // calm, slightly deep day (as v4), deep purple night, peach/rose dusk
    uD0: { value: new THREE.Color('rgb(88,164,214)') }, uD1: { value: new THREE.Color('rgb(158,206,234)') }, uD2: { value: new THREE.Color('rgb(214,232,226)') },
    uN0: { value: new THREE.Color('rgb(22,26,70)') }, uN1: { value: new THREE.Color('rgb(52,48,112)') }, uN2: { value: new THREE.Color('rgb(92,78,138)') },
    uS0: { value: new THREE.Color('rgb(88,96,170)') }, uS1: { value: new THREE.Color('rgb(222,140,150)') }, uS2: { value: new THREE.Color('rgb(255,196,138)') },
    // v8 lava theme: smoky maroon to dusky orange by day, near-black red with a volcanic glow low down by night
    uLava: { value: 0 },
    uL0: { value: new THREE.Color('rgb(70,30,32)') }, uL1: { value: new THREE.Color('rgb(150,62,40)') }, uL2: { value: new THREE.Color('rgb(232,128,62)') },
    uLN0: { value: new THREE.Color('rgb(16,8,14)') }, uLN1: { value: new THREE.Color('rgb(46,16,20)') }, uLN2: { value: new THREE.Color('rgb(120,38,20)') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `uniform float uTime, uNight, uDusk, uAspect, uFast, uLava; uniform vec3 uD0, uD1, uD2, uN0, uN1, uN2, uS0, uS1, uS2, uL0, uL1, uL2, uLN0, uLN1, uLN2; varying vec2 vUv;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.3) * 0.15; }
vec3 grad3(vec3 a, vec3 b, vec3 c, float y) { return y > 0.45 ? mix(b, a, smoothstep(0.45, 1.0, y)) : mix(c, b, smoothstep(0.0, 0.45, y)); }
// a row of cartoon cumulus puffs drifting right: each cell along x may hold one cloud made of four
// round lobes with a flat bottom and a wobbly edge; lit from above (x = alpha, y = light)
vec2 puffs(vec2 p, float y0, float cf, float sp, float seed) {
  float x = p.x + uTime * sp, cid = floor(x * cf), a = 0.0, lit = 0.0;
  for (int k = -1; k <= 1; k++) {
    float id = cid + float(k), r1 = h21(vec2(id, seed)), r2 = h21(vec2(seed, id * 1.7 + 3.1)), r3 = h21(vec2(id * 2.3 + 1.9, seed + 5.0));
    if (r1 < 0.38) continue;
    float w = (0.3 + 0.45 * r2) / cf * 0.5;
    vec2 d = vec2(x, p.y) - vec2((id + 0.5 + (r3 - 0.5) * 0.35) / cf, y0 + (r2 - 0.5) * 0.07);
    float f = length(d - vec2(-0.58 * w, 0.0)) - 0.42 * w;
    f = min(f, length(d - vec2(0.0, 0.2 * w)) - 0.6 * w);
    f = min(f, length(d - vec2(0.6 * w, 0.03 * w)) - 0.44 * w);
    f = min(f, length(d - vec2(0.18 * w + (r3 - 0.5) * 0.3 * w, 0.55 * w)) - 0.36 * w);
    f += (vn(d / w * 3.0 + id * 7.0) - 0.5) * 0.09 * w;
    f = max(f, -(d.y + 0.16 * w));
    float aa = smoothstep(0.004, -0.004, f);
    float l = clamp((d.y + 0.16 * w) / (1.0 * w) + d.x / w * 0.12 + 0.15, 0.0, 1.0);
    l = l * 0.8 + 0.2 * smoothstep(-0.03 * w, -0.0, f + 0.06 * w);   // a bright rim near the outline (sun-lit edge)
    lit = mix(lit, l, aa); a = max(a, aa);
  }
  return vec2(a, lit);
}
void main() {
  vec2 uv = vUv, p = vec2((uv.x - 0.5) * uAspect + 0.5, uv.y);
  float y = uv.y;
  vec3 day = grad3(uD0, uD1, uD2, y), nig = grad3(uN0, uN1, uN2, y), dus = grad3(uS0, uS1, uS2, y);
  day = mix(day, grad3(uL0, uL1, uL2, y), uLava); nig = mix(nig, grad3(uLN0, uLN1, uLN2, y), uLava);
  vec3 col = mix(day, nig, uNight);
  col = mix(col, dus, uDusk * smoothstep(1.05, 0.15, y) * 0.85 * (1.0 - 0.7 * uLava));
  // v8 lava: smoke billows drifting across, and a hot glow from below the horizon
  if (uLava > 0.001) {
    float sm = fb(vec2(p.x * 2.2 + uTime * 0.012, y * 3.5 - uTime * 0.006)) * 0.7 + fb(vec2(p.x * 5.0 - uTime * 0.02, y * 7.0)) * 0.3;
    col = mix(col, mix(vec3(0.07, 0.035, 0.035), vec3(0.012, 0.006, 0.008), uNight), smoothstep(0.42, 0.78, sm) * 0.55 * uLava * smoothstep(0.1, 0.6, y));
    col += vec3(0.55, 0.12, 0.02) * uLava * (1.0 - smoothstep(0.0, 0.42, y)) * (0.35 + 0.3 * uNight) * (0.85 + 0.15 * sin(uTime * 0.7));
  }
  // sun glow (day) / moon glow (night): top right
  vec2 sp = vec2((0.8 - 0.5) * uAspect + 0.5, 0.84);
  float sd = length((p - sp) * vec2(1.0, 1.15));
  vec3 glowC = mix(vec3(1.0, 0.96, 0.82), vec3(0.75, 0.78, 1.0), uNight);
  glowC = mix(glowC, vec3(1.0, 0.72, 0.45), uDusk);
  glowC = mix(glowC, vec3(1.0, 0.42, 0.18), uLava);
  col = mix(col, mix(vec3(1.0, 0.62, 0.32), vec3(0.85, 0.3, 0.16), uNight), (1.0 - smoothstep(0.052, 0.058, length((p - vec2((0.8 - 0.5) * uAspect + 0.5, 0.84)) * vec2(1.0, 1.15)))) * uLava * 0.85);   // a hazy red sun disc
  col += glowC * (exp(-sd * 5.0) * mix(0.32, 0.16, uNight) + exp(-sd * 16.0) * mix(0.25, 0.1, uNight)) * (1.0 + uDusk);
  // sun rays: very soft spokes
  float ang = atan(p.y - sp.y, p.x - sp.x);
  col += glowC * (1.0 - uNight) * 0.045 * smoothstep(0.75, 0.05, sd) * (0.5 + 0.5 * sin(ang * 9.0 + uTime * 0.05)) * smoothstep(0.03, 0.12, sd);
  // stars and moon
  if (uNight > 0.01) {
    vec2 g = p * vec2(70.0, 46.0); vec2 id = floor(g), f = fract(g) - 0.5;
    float r = h21(id), st = step(0.9, r) * smoothstep(0.32, 0.55, y);
    vec2 o = vec2(h21(id + 3.1), h21(id + 7.7)) - 0.5;
    float tw = 0.55 + 0.45 * sin(uTime * (1.2 + r * 3.0) + r * 40.0);
    col += vec3(1.0, 0.97, 0.88) * st * smoothstep(0.12, 0.0, length(f - o * 0.6)) * tw * uNight * (1.0 - 0.75 * uLava);
    float md = length((p - sp) * vec2(1.0, 1.0)), mc = length((p - sp - vec2(0.022, 0.012)));
    float moon = smoothstep(0.052, 0.046, md) * smoothstep(0.042, 0.048, mc);
    col = mix(col, vec3(1.0, 0.97, 0.86), moon * uNight);
  }
  // drifting cloud banks (far, slow, faint; then nearer)
  vec3 cLit = mix(vec3(1.0, 0.99, 0.96), vec3(0.42, 0.42, 0.66), uNight), cSh = mix(vec3(0.72, 0.8, 0.9), vec3(0.2, 0.2, 0.42), uNight);
  cLit = mix(cLit, vec3(1.0, 0.8, 0.66), uDusk * 0.8); cSh = mix(cSh, vec3(0.62, 0.48, 0.62), uDusk * 0.7);
  cLit = mix(cLit, mix(vec3(0.42, 0.2, 0.14), vec3(0.16, 0.05, 0.05), uNight), uLava); cSh = mix(cSh, mix(vec3(0.11, 0.05, 0.05), vec3(0.03, 0.012, 0.015), uNight), uLava);   // v8: smoke banks
  vec2 c1 = puffs(p, 0.8, 2.6, 0.004, 11.0);
  col = mix(col, mix(cSh, cLit, c1.y), c1.x * 0.4);
  vec2 c2 = puffs(p, 0.05, 1.5, 0.008, 23.0);
  col = mix(col, mix(cSh, cLit, c2.y), c2.x * 0.6);
  if (uFast < 0.5) {
    vec2 c3 = puffs(p + vec2(0.37, 0.0), 0.62, 3.4, 0.0025, 37.0);
    col = mix(col, mix(cSh, cLit, c3.y), c3.x * 0.24);
  }
  // a little flock of birds gliding across now and then (day and dusk only)
  if (uNight < 0.9 && uLava < 0.5) {
    float fl = uTime * 0.011, lap = floor(fl), bx0 = fract(fl) * (uAspect + 0.6) - 0.3 + 0.5 - uAspect * 0.5;
    float by0 = 0.8 + 0.1 * h21(vec2(lap, 2.0));
    float bird = 0.0;
    for (int i = 0; i < 5; i++) {
      float fi = float(i), sz = 0.0105 + 0.004 * h21(vec2(fi, lap));
      vec2 c = vec2(bx0 - abs(fi - 2.0) * 0.022 - fi * 0.004, by0 - abs(fi - 2.0) * 0.012 + (fi - 2.0) * 0.004 + 0.004 * sin(uTime * 0.9 + fi));
      vec2 q = (p - c) / sz; q.x = abs(q.x);
      float flap = 0.25 * sin(uTime * 5.0 + fi * 1.7);
      float d = abs(length(q - vec2(0.55, -0.15 - flap)) - 0.55);
      d = q.y < -0.15 - flap ? 9.0 : d;
      bird = max(bird, smoothstep(0.2, 0.05, d) * step(q.x, 1.15));
    }
    col = mix(col, mix(vec3(0.16, 0.2, 0.32), vec3(0.3, 0.16, 0.24), uDusk), bird * 0.75 * (1.0 - uNight));
  }
  col += (h21(uv * 913.0 + fract(uTime)) - 0.5) / 255.0;   // dither: no banding
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false; quad.renderOrder = -1000; quad.name = 'sky';
  const clock = new THREE.Clock();
  const vp = new THREE.Vector4();
  quad.onBeforeRender = (r) => { U.uTime.value = clock.getElapsedTime(); U.uLava.value = scene.userData.theme === 'lava' ? 1 : 0; r.getCurrentViewport(vp); U.uAspect.value = vp.w > 0 ? vp.z / vp.w : 1; };
  scene.background = null;
  scene.add(quad);
  const api = {
    setNight(a) { a = Math.min(1, Math.max(0, a)); U.uNight.value = a; U.uDusk.value = Math.pow(Math.sin(Math.PI * a), 1.4); },
    setFast(f) { U.uFast.value = f ? 1 : 0; },
    setTheme(name) { U.uLava.value = name === 'lava' ? 1 : 0; },        // v8 (world.setTheme calls this)
    mesh: quad,
  };
  api.setNight(0);
  scene.userData.sky = api;
  return api;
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
      // v6 split tone: shadows lean a touch cool, lights a touch warm (keeps the toys popping)
      c.rgb *= mix(vec3(0.975, 0.995, 1.04), vec3(1.015, 1.0, 0.985), smoothstep(0.03, 0.45, l));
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
    set enabled(v) { on = v; scene.userData.gfxFast = !v; scene.userData.sky?.setFast(!v); },
    render() { if (on) composer.render(); else renderer.render(scene, camera); },
    passes: { bloom, hBlur, vBlur, grade },
    setNight(a) { bloom.strength = 0.5 + 0.3 * a; bloom.threshold = 2.2 - 1.0 * a; grade.uniforms.warm.value = 0.03 - 0.05 * a; },
  };
}
