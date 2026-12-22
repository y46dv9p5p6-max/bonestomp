// The world: a cheerful claymation diorama of a meadow graveyard with a treasure hoard at the front.
// Every prop is modelled in Blender (blender/world_props.py, blender/world_slab.py) as squeezed
// plasticine blobs and shipped as base64 GLB modules. At load time each prop's coloured pieces are
// merged into one vertex-coloured geometry and share one clay material with a procedural
// fingerprint/smudge normal map painted on a canvas. Grass is thousands of instanced clay tufts that
// sway in the wind and get squashed flat by stomps (all in the vertex shader).
// Layout (SPEC.md): slab top at y = 0, x in [-8, 8], z in [-6, 6]; graves over the back two-thirds,
// v5: no garden line any more: a treasure hoard (HOARD) sits at the front centre and the enemies come to steal from it.
// LINE_Z is still exported for older code; nothing is drawn there.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLB } from './glb.js';

export const W = 16, D = 12, LINE_Z = 3.6;
export const PLAY = { x0: -6.6, x1: 6.6, z0: -5, z1: 3.6 };
export const HOARD = { x: 0, z: 3.7, r: 0.95 };       // v5: treasure hoard (footprint radius r, at most 1.0 tall)

const HX = 8, HZ = 6, RC = 0.75, LIP = 0.2;           // slab half extents, corner radius, rim radius
const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- small helpers
function mulberry32(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
let R = mulberry32(1234);
const rnd = (a, b) => a + R() * (b - a);
const pick = a => a[R() * a.length | 0];
const clamp01 = x => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function hash2(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 5.2, y * 2.1 + 1.3) * 0.3 + vnoise(x * 4.3 + 9.1, y * 4.3 + 7.7) * 0.15;

// is (x, z) inside the rounded rectangle with half extents hx, hz and corner radius r?
function inRoundRect(x, z, hx, hz, r) {
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax > hx || az > hz) return false;
  const cx = ax - (hx - r), cz = az - (hz - r);
  return cx <= 0 || cz <= 0 || cx * cx + cz * cz <= r * r;
}

// world-space box projection UVs (the clay normal map then has the same size on every prop)
function boxUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
function slim(g) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

// ---------------------------------------------------------------- clay fingerprint / smudge normal map
function clayNormalMap() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  const rr = mulberry32(99), r = (a, b) => a + rr() * (b - a);
  const wrap = draw => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); draw(); g.restore(); } };
  // soft smudges (big, low frequency)
  for (let i = 0; i < 40; i++) {
    const x = r(0, S), y = r(0, S), rad = r(30, 110), light = rr() < 0.5;
    wrap(() => {
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, light ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'); gr.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    });
  }
  // fingerprints: partial concentric ellipse arcs (whorls), pressed in
  g.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const x = r(0, S), y = r(0, S), rot = r(0, 6.3), sx = r(0.6, 1), rings = 9 + (rr() * 6 | 0), a0 = r(0, 6.3), span = r(3.2, 5.6);
    wrap(() => {
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, sx);
      for (let k = 1; k <= rings; k++) {
        g.lineWidth = 2.6;
        g.strokeStyle = `rgba(0,0,0,${0.16 * (1 - k / (rings + 2))})`;
        g.beginPath(); g.ellipse(0, 0, k * 4.6, k * 3.4, 0, a0 + k * 0.15, a0 + span + k * 0.1); g.stroke();
      }
      g.restore();
    });
  }
  // small dents and tool marks
  for (let i = 0; i < 260; i++) {
    const x = r(0, S), y = r(0, S), rad = r(1.5, 5), light = rr() < 0.35;
    wrap(() => { g.fillStyle = light ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.14)'; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); });
  }
  for (let i = 0; i < 30; i++) {
    const x = r(0, S), y = r(0, S), a = r(0, 6.3), l = r(20, 60);
    wrap(() => { g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = r(3, 7); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.5) * l * 0.6, y + Math.sin(a + 0.5) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); });
  }
  // height -> normal (sobel, wrapping)
  const src = g.getImageData(0, 0, S, S).data, out = g.createImageData(S, S), o = out.data;
  const H = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const k = 3.2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) * k;
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) * k;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    o[i] = (-dx / l * 0.5 + 0.5) * 255; o[i + 1] = (dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  return t;
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// v4 "less bright": pale neon limes become richer, slightly deeper greens; every other colour is
// toned down a touch so nothing glares. Applied to all Blender material colours at load time.
const _hsl = {};
function deepen(c) {
  c.getHSL(_hsl);
  const green = smooth(0.13, 0.19, _hsl.h) * (1 - smooth(0.4, 0.47, _hsl.h));
  const l = _hsl.l * (1 - 0.2 * green) * 0.95 - 0.02 * green * smooth(0.5, 0.7, _hsl.l);
  const s = Math.min(1, _hsl.s * (1 + 0.06 * green));
  return c.setHSL(_hsl.h + 0.012 * green, s, l);
}

// v5: the grass, lawn, ground slab and hedges lean a little toward teal (just a bit; same darkness)
function teal(c, amt = 1) {
  c.getHSL(_hsl);
  const g = smooth(0.15, 0.2, _hsl.h) * (1 - smooth(0.42, 0.48, _hsl.h));
  return c.setHSL(_hsl.h + 0.042 * amt * g, _hsl.s * (1 - 0.05 * amt * g), _hsl.l * (1 - 0.015 * amt * g));
}

// ---------------------------------------------------------------- prop extraction from the GLB
// Merge all pieces of a prop into one geometry; material colours become vertex colours,
// with a soft fake ambient occlusion toward the ground. Pieces with the 'glow' material go apart.
function extractProp(gltf, name, { ao = true, tl = false } = {}) {
  const node = gltf.scene.getObjectByName(name);
  if (!node) throw new Error('world: missing prop ' + name);
  gltf.scene.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  const body = [], glow = [];
  node.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    const col = o.material.name.startsWith('glow') ? o.material.color : deepen(o.material.color.clone()), p = g.attributes.position, c = new Float32Array(p.count * 3);
    if (tl && !o.material.name.startsWith('glow')) teal(col);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), k = ao ? 0.55 + 0.45 * smooth(-0.02, 0.3, y) : 1;
      c[i * 3] = col.r * k; c[i * 3 + 1] = col.g * k; c[i * 3 + 2] = col.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    (o.material.name.startsWith('glow') ? glow : body).push(slim(g));
  });
  return { body: body.length ? mergeGeometries(body) : null, glow: glow.length ? mergeGeometries(glow) : null };
}
// v5 hoard props: pieces with a 'gold*' material go to `gold` (glossy gold), 'jewel*' to `jewel`, the rest is clay
function extractSplit(gltf, name) {
  const node = gltf.scene.getObjectByName(name);
  if (!node) throw new Error('world: missing prop ' + name);
  gltf.scene.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  const out = { body: [], gold: [], jewel: [] };
  node.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    const mn = o.material.name, kind = mn.startsWith('gold') ? 'gold' : mn.startsWith('jewel') ? 'jewel' : 'body';
    const col = kind === 'body' ? deepen(o.material.color.clone()) : o.material.color.clone(), p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    out[kind].push(slim(g));
  });
  for (const k in out) out[k] = out[k].length ? mergeGeometries(out[k]) : null;
  return out;
}
function placed(geo, x, z, { ry = 0, s = 1, sy = 1, tilt = 0, y = 0, tint = null } = {}) {
  const g = geo.clone();
  const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt * (R() - 0.5), ry, tilt * (R() - 0.5))), new THREE.Vector3(s, s * sy, s));
  g.applyMatrix4(mtx);
  if (tint) {
    const c = g.attributes.color;
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint[0], c.getY(i) * tint[1], c.getZ(i) * tint[2]);
  }
  return g;
}

// ---------------------------------------------------------------- v4 moods: frost on upward faces, storm desaturation
const MOOD_U = { uFrost: { value: 0 }, uDesat: { value: 0 } };
function moodHook(sh) {
  sh.uniforms.uFrost = MOOD_U.uFrost; sh.uniforms.uDesat = MOOD_U.uDesat;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFrost, uDesat;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uFrost + uDesat > 0.001) {
  float upF = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  float fr = uFrost * smoothstep(0.1, 0.8, upF);
  float lumF = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.91, 1.0) * (0.8 + 0.4 * lumF), fr * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), uDesat);
}`);
}

// ---------------------------------------------------------------- vegetation shader (wind + stomp squash)
const V = {
  uTime: { value: 0 },
  uImp: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 1, -100)) },
  uPow: { value: [0, 0, 0, 0] },
  uWind: { value: 1 },
  uCrk: { value: null },                                   // 16x12 crack severity grid (ground.js cells)
  uVoid: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) },   // holes/craters: no grass
};
function vegMaterial(normalMap, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, normalMap, normalScale: new THREE.Vector2(0.35, 0.35), ...opts });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, V);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform vec4 uImp[4]; uniform float uPow[4]; uniform float uWind;
uniform sampler2D uCrk; uniform vec4 uVoid[8]; varying float vCrk;`)
      .replace('#include <project_vertex>', `
vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
float crk = texture2D(uCrk, vec2((ip.x + 8.0) / 16.0, (ip.z + 6.0) / 12.0)).r;
float vo = 0.0;
for (int i = 0; i < 8; i++) {
  vec4 Vd = uVoid[i]; if (Vd.z <= 0.0) continue;
  vo = max(vo, 1.0 - smoothstep(Vd.z * 0.8, Vd.z * 1.15, length(ip.xz - Vd.xy)));
}
vCrk = crk;
transformed *= 1.0 - vo;
transformed.y *= 1.0 - 0.6 * crk;
float hN = clamp(transformed.y / 0.24, 0.0, 1.4);
float sq = 0.0; vec2 push = vec2(0.0);
for (int i = 0; i < 4; i++) {
  vec4 I = uImp[i]; float age = uTime - I.w;
  if (age < 0.0 || age > 1.6) continue;
  vec2 dv = ip.xz - I.xy; float d = length(dv); float Rr = I.z * 1.6;
  float k = uPow[i] * (1.0 - smoothstep(Rr * 0.45, Rr, d));
  float spring = age < 0.07 ? 1.0 : exp(-(age - 0.07) * 5.0) * cos((age - 0.07) * 15.0);
  sq += k * spring;
  float ring = age * 6.5 + Rr * 0.5;
  float band = exp(-pow((d - ring) / 0.55, 2.0)) * exp(-age * 2.6) * uPow[i];
  push += (d > 0.001 ? dv / d : vec2(0.0)) * band * 0.16;
  sq += band * 0.35;
}
sq = clamp(sq, -0.4, 1.0);
transformed.y *= 1.0 - 0.86 * sq;
transformed.xz *= 1.0 + 0.55 * max(sq, 0.0);
vec4 wp = instanceMatrix * vec4(transformed, 1.0);
float w = sin(uTime * 1.6 + ip.x * 0.55 + ip.z * 0.35) * 0.6 + sin(uTime * 2.7 + ip.x * 1.3 - ip.z * 0.8) * 0.3;
float gust = 0.6 + 0.4 * sin(uTime * 0.45 + ip.x * 0.12);
wp.x += (w * gust * 0.045 * uWind + push.x) * hN * hN;
wp.z += (w * gust * 0.02 * uWind + push.y) * hN * hN;
vec4 mvPosition = modelViewMatrix * wp;
gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vCrk;`).replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 0.95, 0.45), vCrk * 0.75);`);
    moodHook(sh);
  };
  m.customProgramCacheKey = () => 'bonestomp-veg';
  return m;
}

// ---------------------------------------------------------------- graves layout
// mound positions (where enemies climb out); the stone stands 0.42 behind (smaller z)
const GRAVE_XZ = [[-5.2, -4.75], [-1.4, -4.95], [2.6, -4.65], [5.9, -4.45], [-3.4, -3.35], [0.7, -3.2], [4.3, -2.95], [-6.1, -2.3],
  [-1.6, -1.85], [2.3, -1.5], [6.2, -0.95], [-4.4, -0.55], [0.1, -0.2], [3.9, 0.45]];
const STONE_BACK = 0.46, STONE_S = 1.15;
function orderGraves(list) {
  // farthest-point ordering, biased toward the back: any prefix is spread out, later ones nearer the line
  const left = list.slice(), out = [];
  const first = left.reduce((b, p) => (Math.abs(p[0]) + (p[1] + 5) * 3 < Math.abs(b[0]) + (b[1] + 5) * 3 ? p : b));
  out.push(first); left.splice(left.indexOf(first), 1);
  while (left.length) {
    let best = null, bs = -1e9;
    for (const p of left) {
      const dmin = Math.min(...out.map(q => Math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.15)));
      const s = dmin - 0.8 * (p[1] + 5);
      if (s > bs) { bs = s; best = p; }
    }
    out.push(best); left.splice(left.indexOf(best), 1);
  }
  return out;
}

// ---------------------------------------------------------------- public entry
export async function buildWorld(scene, renderer, onProgress) {
  R = mulberry32(1234);                                    // same layout every time
  const prog = f => onProgress?.(f);
  prog(0.02);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.94;                    // v4: a touch less exposure (was 1.0)

  const root = new THREE.Group(); root.name = 'world';
  scene.add(root);

  // ---- lights and environment
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;
  // v4: softer sun, less ambient fill (deeper soft shadows), calmer environment reflections
  const DAY = { sun: new THREE.Color(0xffeacc), sunI: 2.55, sky: new THREE.Color(0xd2e6f5), gnd: new THREE.Color(0x5f8f3f), hemiI: 0.72, env: 0.3,
    fill: new THREE.Color(0xb4cdf5), fillI: 0.38, rim: new THREE.Color(0xffefc4), rimI: 0.55 };
  const NIGHT = { sun: new THREE.Color(0x8590ff), sunI: 0.95, sky: new THREE.Color(0x6c62cc), gnd: new THREE.Color(0x262a60), hemiI: 1.0, env: 0.12,
    fill: new THREE.Color(0x6c62cc), fillI: 0.3, rim: new THREE.Color(0xa4b4ff), rimI: 0.9 };
  const sun = new THREE.DirectionalLight(DAY.sun, DAY.sunI);
  sun.position.set(-6, 15, 8);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 10, bottom: -10, near: 2, far: 45 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
  const hemi = new THREE.HemisphereLight(DAY.sky, DAY.gnd, DAY.hemiI);
  // cool fill from the right and a soft warm rim from behind (no shadows: cheap)
  const fill = new THREE.DirectionalLight(DAY.fill, DAY.fillI); fill.position.set(10, 6, 6);
  const rim = new THREE.DirectionalLight(DAY.rim, DAY.rimI); rim.position.set(2, 7, -12);
  scene.add(sun, sun.target, hemi, fill, rim);
  scene.environmentIntensity = DAY.env;
  prog(0.08);

  // ---- materials
  const fp = clayNormalMap();
  const clay = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, normalMap: fp, normalScale: new THREE.Vector2(0.5, 0.5) });
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, normalMap: fp, normalScale: new THREE.Vector2(0.55, 0.55) });
  const veg = vegMaterial(fp);
  clay.onBeforeCompile = moodHook; clay.customProgramCacheKey = () => 'bonestomp-clay';
  ground.onBeforeCompile = moodHook; ground.customProgramCacheKey = () => 'bonestomp-ground';
  // glow parts that keep their Blender colour: emissive = vertex colour (candle flames, skull eyes, meteor seams)
  const vcGlow = () => {                                  // (material.clone() does not keep onBeforeCompile: make new ones)
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.4 });
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;'); };
    m.customProgramCacheKey = () => 'bonestomp-vcglow';
    return m;
  };
  const vcGlowMat = vcGlow();
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffb340, emissiveIntensity: 0.12, roughness: 0.3 });
  prog(0.12);

  // ---- load the Blender models
  const G = {};
  const [slabGL, P, EV, HG] = await Promise.all([
    loadGLB(import('../assets/blender/world_slab.glb.js')).then(g => { prog(0.3); return g; }),
    loadGLB(import('../assets/blender/world_props.glb.js')).then(g => { prog(0.5); return g; }),
    loadGLB(import('../assets/blender/world_events.glb.js')).then(g => { prog(0.6); return g; }),
    loadGLB(import('../assets/blender/world_hoard.glb.js')),
  ]);
  for (const n of ['chest_base', 'chest_lid', 'volcano', 'geyser_base', 'bone_hand', 'pit_rim', 'shard', 'gnome_body', 'gnome_mallet',
    'picket', 'sprinkler', 'balloon', 'islet_a', 'islet_b']) G[n] = extractProp(EV, n);
  G.hedge = extractProp(EV, 'hedge', { tl: true });
  for (const n of ['hoard_chest', 'hoard_lid', 'hoard_crown', 'hoard_goblet', 'hoard_bar']) G[n] = extractSplit(HG, n);
  for (const n of ['cloud_a', 'cloud_b', 'cloud_c', 'meteor', 'parachute', 'shrine_skull']) G[n] = extractProp(EV, n, { ao: false });
  for (const n of ['giftbox', 'shrine']) G[n] = extractProp(EV, n);
  for (const n of ['tomb_round', 'tomb_cross', 'tomb_obelisk', 'tomb_cracked', 'tomb_heart', 'mound', 'tree_lolly', 'tree_cloud', 'tree_cone',
    'bush_a', 'bush_b', 'fence', 'mushrooms', 'lantern', 'scarecrow']) G[n] = extractProp(P, n);
  for (const n of ['border_pebble', 'pebble', 'tuft_a', 'tuft_b', 'tuft_c', 'flower_daisy', 'flower_tulip', 'flower_sun']) G[n] = extractProp(P, n, { ao: false });
  prog(0.7);

  // ---- slab: Blender sides + a flat clay top made here
  const statics = [];
  {
    const parts = [];
    slabGL.scene.updateMatrixWorld(true);
    slabGL.scene.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld), col = teal(deepen(o.material.color.clone())).multiplyScalar(0.9), p = g.attributes.position;
      const c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const n = 0.92 + 0.16 * vnoise(p.getX(i) * 1.7 + p.getZ(i) * 1.3, p.getY(i) * 3);
        c[i * 3] = col.r * n; c[i * 3 + 1] = col.g * n; c[i * 3 + 2] = col.b * n;
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      parts.push(boxUV(slim(g), 1.4));
    });
    statics.push(...parts);

    const top = new THREE.PlaneGeometry(2 * HX, 2 * HZ, 112, 84);
    top.rotateX(-Math.PI / 2);
    const p = top.attributes.position, hx = HX - LIP + 0.03, hz = HZ - LIP + 0.03, r = RC - LIP + 0.03;
    const c = new Float32Array(p.count * 3);
    // v4: richer, slightly deeper greens; the play area is a calm mown lawn with soft stripes
    const base = teal(new THREE.Color(0x6aae3e)), light = teal(new THREE.Color(0x7dbf4a)), dark = teal(new THREE.Color(0x559633)), tmp = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), z = p.getZ(i);
      x = Math.max(-hx, Math.min(hx, x)); z = Math.max(-hz, Math.min(hz, z));
      const cx = Math.abs(x) - (hx - r), cz = Math.abs(z) - (hz - r);
      if (cx > 0 && cz > 0) { const l = Math.hypot(cx, cz); if (l > r) { x = Math.sign(x) * (hx - r + cx / l * r); z = Math.sign(z) * (hz - r + cz / l * r); } }
      const edge = !inRoundRect(x, z, hx - 0.05, hz - 0.05, r);
      p.setXYZ(i, x, edge ? -0.004 : 0.0, z);
      const n = fbm(x * 0.35 + 3, z * 0.35 + 7), n2 = vnoise(x * 1.6, z * 1.6);
      const lawn = (1 - smooth(5.6, 6.6, Math.abs(x))) * (1 - smooth(-4.6, -5.4, z)) * (1 - smooth(4.6, 5.1, z));
      tmp.copy(base).lerp(light, smooth(0.5, 0.75, n) * (0.85 - 0.45 * lawn)).lerp(dark, smooth(0.45, 0.2, n) * (0.7 - 0.35 * lawn));
      const stripe = smooth(-0.25, 0.25, Math.sin((x + 0.5) * Math.PI / 1.1));   // mower stripes along z
      tmp.multiplyScalar((0.96 + 0.08 * n2) * (1 + lawn * (0.045 * stripe - 0.02)));
      c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
    }
    top.setAttribute('color', new THREE.BufferAttribute(c, 3));
    top.computeVertexNormals();
    boxUV(top, 2.2);
    const topMesh = new THREE.Mesh(top, ground);
    topMesh.receiveShadow = true;
    root.add(topMesh);
  }

  // ---- static props (all merged into one draw call)
  const blockers = [];                     // circles where no grass grows: [x, z, r]
  const swayParts = [];
  const put = (name, x, z, o = {}, rBlock = 0, into = statics) => {
    into.push(boxUV(placed(G[name].body, x, z, o), 0.9));
    if (rBlock) blockers.push([x, z, rBlock * (o.s || 1)]);
  };
  // fence: back row and both sides
  for (let k = 0; k < 7; k++) put('fence', -6 + 2 * k + rnd(-0.03, 0.03), -5.74 + rnd(-0.04, 0.04), { ry: rnd(-0.04, 0.04), tilt: 0.06, sy: rnd(0.92, 1.06) }, 0);
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) put('fence', sx * 7.74, -4.55 + 2 * k, { ry: sx * Math.PI / 2 + rnd(-0.04, 0.04), tilt: 0.06, sy: rnd(0.92, 1.06) }, 0);
  for (let x = -7; x <= 7; x += 1) blockers.push([x, -5.72, 0.25]);
  for (const sx of [-1, 1]) for (let z = -5.5; z <= 2.5; z += 1) blockers.push([sx * 7.74, z, 0.25]);
  // trees: back and side edges only
  const trees = [['tree_lolly', -7.1, -5.25, 1.05], ['tree_cone', -4.3, -5.55, 0.82], ['tree_cloud', -0.7, -5.7, 0.8], ['tree_lolly', 2.6, -5.75, 0.82],
    ['tree_cone', 5.15, -5.6, 0.95], ['tree_cloud', 7.15, -5.0, 0.95], ['tree_cloud', -7.45, -1.2, 0.78], ['tree_lolly', 7.45, 1.0, 0.72], ['tree_cone', -7.4, 2.2, 0.7]];
  for (const [n, x, z, s] of trees) put(n, x, z, { s, ry: rnd(-0.6, 0.6), tilt: 0.05, tint: [rnd(0.94, 1.05), rnd(0.96, 1.04), rnd(0.92, 1.02)] }, 0.45, swayParts);
  const bushes = [['bush_a', -5.7, -5.5, 1], ['bush_b', -2.6, -5.65, 1.1], ['bush_a', 1.0, -5.65, 0.9], ['bush_b', 3.9, -5.55, 1], ['bush_a', 6.3, -5.55, 0.85],
    ['bush_b', -7.55, -3.3, 1], ['bush_a', 7.55, -2.6, 0.9], ['bush_b', 7.5, -0.6, 0.8], ['bush_a', -7.55, 0.6, 0.85], ['bush_b', 7.55, 2.6, 0.9], ['bush_a', -7.55, 3.25, 0.7],
    // v5 front strip: a few small bushes toward the front corners (low, so they never hide anything)
    ['bush_b', -6.75, 5.2, 0.62], ['bush_a', -4.2, 5.62, 0.5], ['bush_a', 4.35, 5.6, 0.52], ['bush_b', 6.8, 4.75, 0.6], ['bush_a', 7.35, 5.45, 0.45]];
  for (const [n, x, z, s] of bushes) put(n, x, z, { s, ry: rnd(-3, 3), tilt: 0.05 }, 0.5, swayParts);
  for (const [x, z, s] of [[-7.3, -0.15, 1], [6.9, -4.7, 0.9], [-3.3, -5.35, 0.8], [7.4, 1.85, 0.85], [-6.6, -4.4, 0.7], [1.8, -5.4, 0.75], [-5.4, 5.65, 0.6], [5.55, 5.25, 0.65]]) put('mushrooms', x, z, { s, ry: rnd(-3, 3) }, 0.25);
  const lanterns = [[-7.15, 3.05], [6.6, -5.25]];
  const glowGeos = [];
  for (const [x, z] of lanterns) {
    put('lantern', x, z, { ry: rnd(-0.3, 0.3) }, 0.2);
    glowGeos.push(placed(G.lantern.glow, x, z, {}));
  }
  // v5 front strip: a little path of flat stepping stones from the front edge up to the treasure hoard
  const pathStones = [[0.06, 5.06, 2.2, 0.3], [-0.1, 5.4, 2.05, -0.4], [0.08, 5.74, 1.85, 0.9]];
  for (const [x, z, s, ry] of pathStones) put('pebble', x, z, { s, sy: 0.32, ry, y: -0.012, tint: [0.5, 0.48, 0.56] }, 0.24);
  blockers.push([HOARD.x, HOARD.z, HOARD.r + 0.08]);
  blockers.push([-1.78, 5.56, 0.22], [1.8, 5.58, 0.22]);                       // path lanterns (placed further down)
  const scareGeo = boxUV(placed(G.scarecrow.body, 0, 0, { ry: 0, s: 1 }), 0.9);   // shown by setUpgrades({scare})
  {
    const merged = mergeGeometries(statics);
    const mesh = new THREE.Mesh(merged, clay);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    // trees and bushes sway gently (vertex shader on world-space positions)
    const swayMat = clay.clone();
    swayMat.onBeforeCompile = sh => {
      sh.uniforms.uTime = V.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
float swk = smoothstep(0.25, 2.6, position.y); swk *= swk;
float swo = sin(uTime * 1.3 + position.x * 0.6 + position.z * 0.4) * 0.06 + sin(uTime * 2.2 + position.x * 1.7 + position.y * 2.0) * 0.012;
transformed.x += swo * swk; transformed.z += swo * swk * 0.35;`);
      moodHook(sh);
    };
    swayMat.customProgramCacheKey = () => 'bonestomp-sway';
    const sway = new THREE.Mesh(mergeGeometries(swayParts), swayMat);
    sway.castShadow = sway.receiveShadow = true;
    root.add(sway);
  }
  const glowMesh = new THREE.Mesh(mergeGeometries(glowGeos), glowMat);
  root.add(glowMesh);
  prog(0.78);

  // ---- lantern night glow: warm point lights + additive halo sprites
  const gtex = glowTexture();
  const lampLights = [], halos = [];
  for (const [x, z] of lanterns) {
    const l = new THREE.PointLight(0xffb45a, 0, 5.5, 1.6);
    l.position.set(x, 1.08, z);
    root.add(l); lampLights.push(l);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffc46a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    s.position.set(x, 1.05, z); s.scale.setScalar(2.2);
    root.add(s); halos.push(s);
  }

  // ---- graves
  const stoneKinds = [['tomb_round', 0.42], ['tomb_cross', 0.36], ['tomb_obelisk', 0.3], ['tomb_cracked', 0.42], ['tomb_heart', 0.5]];
  const stoneGeo = stoneKinds.map(([n]) => boxUV(G[n].body.clone(), 0.9));
  const moundGeo = boxUV(G.mound.body.clone(), 0.9);
  const ordered = orderGraves(GRAVE_XZ);
  const graves = ordered.map(([x, z], i) => {
    const kind = [0, 1, 3, 2, 4, 0, 1, 4, 3, 0, 2, 1, 4, 3][i];
    const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.visible = false;
    const pivot = new THREE.Group(); pivot.position.set(rnd(-0.05, 0.05), 0, -STONE_BACK);
    pivot.rotation.set(rnd(-0.06, 0.03), rnd(-0.3, 0.3), rnd(-0.07, 0.07));
    const stone = new THREE.Mesh(stoneGeo[kind], clay);
    stone.scale.setScalar(STONE_S);
    stone.castShadow = stone.receiveShadow = true;
    pivot.add(stone);
    const mound = new THREE.Mesh(moundGeo, clay);
    mound.rotation.y = rnd(-0.25, 0.25); mound.scale.set(rnd(0.9, 1.05), 1, rnd(0.9, 1.05));
    mound.castShadow = mound.receiveShadow = true;
    grp.add(pivot, mound);
    root.add(grp);
    blockers.push([x, z, 0.5], [x + pivot.position.x, z - STONE_BACK, 0.48]);
    return { x, z, mesh: grp, stone: { x: x + pivot.position.x, z: z - STONE_BACK, r: stoneKinds[kind][1] * STONE_S }, _pivot: pivot, _mound: mound, _moundS: mound.scale.clone(), _pop: -1, _shake: -1, _shakeK: 1 };
  });
  prog(0.84);

  // ---- grass tufts, flowers, pebbles (instanced)
  const free = (x, z, pad = 0) => {
    if (!inRoundRect(x, z, HX - 0.32, HZ - 0.32, RC - 0.3)) return false;
    for (const [bx, bz, br] of blockers) { const dx = x - bx, dz = z - bz; if (dx * dx + dz * dz < (br + pad) * (br + pad)) return false; }
    return true;
  };
  // v4 "clean": the play field (where enemies walk) is a calm mown lawn; flowers, pebbles and tall tufts stay at the borders
  // v5: the lawn reaches down to the hoard (enemies walk there now); the front strip beyond it is the lush border
  const inPlay = (x, z, pad = 0) => Math.abs(x) < 6.3 + pad && z > -4.6 - pad && (z < 4.7 + pad || Math.hypot(x - HOARD.x, z - HOARD.z) < 2.5 + pad);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), col = new THREE.Color();
  const tintGrass = g => {                // darker base, lighter rounded tips
    const p = g.attributes.position, c = g.attributes.color;
    for (let i = 0; i < p.count; i++) { const k = 0.68 + 0.5 * smooth(0, 0.24, p.getY(i)); c.setXYZ(i, k, k, k); }
    return boxUV(g, 0.35);
  };
  const GRASS = ['#6aae3d', '#78bb45', '#82c24b', '#8fcb54', '#5fa337', '#73b742'].map(h => teal(new THREE.Color(h)));   // v4: deeper, v5: a bit teal
  const nTufts = PHONE ? 2000 : 3000;
  const spots = [];
  for (let tries = 0; spots.length < nTufts && tries < nTufts * 6; tries++) {
    const x = rnd(-HX, HX), z = rnd(-HZ, HZ);
    const edge = Math.max(smooth(5.2, 7.2, Math.abs(x)), smooth(-3.6, -5.4, z), smooth(4.7, 5.3, z));
    let dens = (0.12 + 0.88 * smooth(0.38, 0.66, fbm(x * 0.5 + 11, z * 0.5 + 2))) * (0.55 + 0.45 * edge) + 0.35 * edge;
    if (inPlay(x, z)) dens *= 0.075;
    if (R() > dens || !free(x, z)) continue;
    spots.push([x, z]);
  }
  const tuftKinds = ['tuft_a', 'tuft_b', 'tuft_c'].map(n => tintGrass(G[n].body.clone()));
  const buckets = [[], [], []];
  for (const s of spots) buckets[R() < 0.45 ? 0 : R() < 0.6 || inPlay(s[0], s[1]) ? 1 : 2].push(s);
  const vegMeshes = [];
  buckets.forEach((list, k) => {
    const im = new THREE.InstancedMesh(tuftKinds[k], veg, list.length);
    list.forEach(([x, z], i) => {
      const s = rnd(1.05, 1.65) * (k === 2 ? 1.25 : 1);
      q.setFromEuler(e.set(rnd(-0.12, 0.12), rnd(0, 6.28), rnd(-0.12, 0.12)));
      // short, mown grass where enemies walk so even small ones stay visible; lush at the edges
      const play = inPlay(x, z) ? 0.42 : 1;
      m4.compose(pv.set(x, 0, z), q, sv.set(s * (play < 1 ? 0.8 : 1), s * rnd(0.85, 1.2) * play, s * (play < 1 ? 0.8 : 1)));
      im.setMatrixAt(i, m4);
      const n = fbm(x * 0.35 + 3, z * 0.35 + 7);
      im.setColorAt(i, col.copy(pick(GRASS)).lerp(GRASS[3], smooth(0.55, 0.8, n) * 0.5).multiplyScalar(play < 1 ? rnd(1.0, 1.05) : rnd(0.94, 1.06)));
    });
    im.receiveShadow = true;
    im.frustumCulled = false;
    root.add(im); vegMeshes.push(im);
  });
  // flowers: little clumps
  const flowerKinds = ['flower_daisy', 'flower_tulip', 'flower_sun'].map(n => boxUV(G[n].body.clone(), 0.35));
  const fl = [[], [], []];
  for (let c = 0; c < 34; c++) {
    let cx, cz, t = 0;
    do { cx = rnd(-7.6, 7.6); cz = R() < 0.5 ? rnd(-5.6, 3.3) : (R() < 0.5 ? rnd(-5.6, -4.2) : rnd(-5.6, 3.3)); t++; } while ((!free(cx, cz, 0.05) || inPlay(cx, cz, 0.2)) && t < 40);
    if (inPlay(cx, cz, 0.2)) continue;
    const k = c % 3, n = 3 + (R() * 5 | 0);
    for (let i = 0; i < n; i++) { const x = cx + rnd(-0.35, 0.35), z = cz + rnd(-0.3, 0.3); if (free(x, z) && !inPlay(x, z)) fl[k].push([x, z]); }
  }
  // v5 front strip: a border of flower clumps along the front edge (the path in the middle stays free)
  for (const [x, z] of [[-7.4, 4.0], [-6.0, 5.72], [-4.9, 5.55], [-3.2, 5.78], [-2.1, 5.6], [-0.95, 5.8], [1.0, 5.78], [2.05, 5.58], [3.15, 5.8], [5.0, 5.7], [6.1, 5.78], [7.3, 3.9], [7.05, 4.25]])
    for (let i = 0; i < 5; i++) { const fx = x + rnd(-0.35, 0.35), fz = Math.min(5.85, z + rnd(-0.18, 0.15)); if (free(fx, fz)) fl[(((i + (x * 3 | 0)) % 3) + 3) % 3].push([fx, fz]); }
  fl.forEach((list, k) => {
    const im = new THREE.InstancedMesh(flowerKinds[k], veg, list.length);
    list.forEach(([x, z], i) => {
      const s = rnd(0.9, 1.4);
      q.setFromEuler(e.set(rnd(-0.15, 0.15), rnd(0, 6.28), rnd(-0.15, 0.15)));
      m4.compose(pv.set(x, 0, z), q, sv.set(s, s, s)); im.setMatrixAt(i, m4);
      im.setColorAt(i, col.setScalar(rnd(0.95, 1.08)));
    });
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    root.add(im); vegMeshes.push(im);
  });
  // meadow pebbles
  {
    const geo = boxUV(G.pebble.body.clone(), 0.3), list = [];
    for (let i = 0; i < 400 && list.length < 70; i++) { const x = rnd(-7.6, 7.6), z = rnd(-5.6, 5.8); if (free(x, z, 0.05) && !inPlay(x, z, 0.1)) list.push([x, z]); }
    const im = new THREE.InstancedMesh(geo, clay, list.length);
    const tints = ['#d9d3e8', '#efe6d4', '#c9c4dd', '#f6f1e6', '#e2cdb8'].map(h => new THREE.Color(h));
    list.forEach(([x, z], i) => {
      const s = rnd(0.6, 1.5);
      q.setFromEuler(e.set(0, rnd(0, 6.28), 0)); m4.compose(pv.set(x, 0, z), q, sv.set(s, s * rnd(0.7, 1.1), s)); im.setMatrixAt(i, m4);
      im.setColorAt(i, col.copy(pick(tints)));
    });
    im.castShadow = im.receiveShadow = true;
    root.add(im);
  }
  prog(0.92);

  // ---- flying dirt clods (grave pops, shakes)
  const CL = 48;
  const clods = new THREE.InstancedMesh(boxUV(G.pebble.body.clone(), 0.3), clay, CL);
  const clodState = Array.from({ length: CL }, () => ({ t: 9, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, r: 0 }));
  let clodNext = 0;
  const dirtCols = ['#b97447', '#cf8f5c', '#a8653b', '#8ed14f'].map(h => teal(new THREE.Color(h)));
  for (let i = 0; i < CL; i++) { m4.makeScale(0, 0, 0); clods.setMatrixAt(i, m4); clods.setColorAt(i, dirtCols[i % 4]); }
  clods.castShadow = true; clods.frustumCulled = false;
  root.add(clods);
  const burst = (x, z, n, power = 1) => {
    for (let k = 0; k < n; k++) {
      const c = clodState[clodNext]; clodNext = (clodNext + 1) % CL;
      const a = rnd(0, 6.28), sp = rnd(0.6, 1.8) * power;
      Object.assign(c, { t: 0, x: x + Math.cos(a) * 0.15, y: 0.05, z: z + Math.sin(a) * 0.12, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp * 0.8, vy: rnd(2.2, 3.6) * power, s: rnd(0.5, 1.1), r: rnd(0, 6) });
    }
  };

  // ---- fireflies (night only)
  const FF = PHONE ? 36 : 60;
  const ffGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(FF * 3), seed = new Float32Array(FF * 3);
    for (let i = 0; i < FF; i++) {
      pos.set([rnd(-7.5, 7.5), rnd(0.2, 1.4), rnd(-5.8, 5.5)], i * 3);
      seed.set([R(), R(), R()], i * 3);
    }
    ffGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    ffGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
  }
  const ffU = { uTime: V.uTime, uNight: { value: 0 }, uScale: { value: 800 }, uCol: { value: new THREE.Color(1.0, 0.92, 0.45) } };
  const ffMat = new THREE.ShaderMaterial({
    uniforms: ffU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 seed; uniform float uTime, uNight, uScale; varying float vA;
void main() {
  vec3 p = position;
  p.x += sin(uTime * (0.3 + seed.x * 0.4) + seed.y * 6.28) * 0.6;
  p.y += sin(uTime * (0.5 + seed.y * 0.5) + seed.z * 6.28) * 0.25;
  p.z += cos(uTime * (0.25 + seed.z * 0.4) + seed.x * 6.28) * 0.6;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (0.34 + 0.16 * seed.x) * uScale / -mv.z;
  vA = uNight * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.5 + seed.z * 2.0) + seed.x * 30.0), 2.0));
}`,
    fragmentShader: `varying float vA; uniform vec3 uCol;
void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a = a * a; gl_FragColor = vec4(uCol * a * vA * 1.6, a * vA); }`,
  });
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false; fireflies.visible = false;
  root.add(fireflies);

  // ================================================================ v3: ground damage, events, upgrades, decor
  const R2 = mulberry32(4242), r2 = (a, b) => a + R2() * (b - a);
  const easeBack = t => { t = clamp01(t) - 1; return 1 + 2.7 * t * t * t + 1.7 * t * t; };
  const ptScale = { value: 800 };
  const disposeTree = o => o.traverse(m => { if (m.isMesh || m.isSprite) { if (m.userData.ownGeo) m.geometry.dispose(); if (m.userData.ownMat) m.material.dispose(); } });
  const ev = G2 => boxUV(G2.body.clone(), 0.9);

  // ---- canvas helpers
  const canvasTex = (w, h, draw, srgb = true) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4;
    return t;
  };
  // crack polylines: random walk branches from the centre
  function crackLines(rr, sev, cx, cy, rad) {
    const out = [];
    const walk = (x, y, a, len, w, depth) => {
      const pts = [[x, y, w]], step = 13, base = a;
      for (let l = 0; l < len; l += step) {
        a = base + (rr() - 0.5) * 1.3;                       // jagged zig-zag around the main direction
        x += Math.cos(a) * step; y += Math.sin(a) * step;
        const dc = Math.hypot(x - cx, y - cy);
        if (dc > rad) break;
        const ww = w * (1 - l / len * 0.7);
        pts.push([x, y, ww]);
        if (depth < 1 + (sev > 0) && rr() < (sev === 0 ? 0.06 : 0.12)) walk(x, y, base + (rr() < 0.5 ? -1 : 1) * (0.7 + rr() * 0.6), (len - l) * (0.3 + rr() * 0.3), ww * 0.65, depth + 1);
      }
      out.push(pts);
    };
    const nb = [3, 5, 6][sev], len = [0.6, 0.88, 0.98][sev] * rad, w = [8, 14, 22][sev];
    const a0 = rr() * 6.28;
    for (let i = 0; i < nb; i++) walk(cx + (rr() - 0.5) * 6, cy + (rr() - 0.5) * 6, a0 + i / nb * 6.28 + (rr() - 0.5) * 0.8, len * (0.6 + rr() * 0.4), w, 0);
    return out;
  }
  function strokeLines(g, lines, col, wk, wadd, ox = 0, oy = 0) {
    g.strokeStyle = col; g.lineCap = g.lineJoin = 'round';
    for (const pts of lines) for (let i = 1; i < pts.length; i++) {
      g.lineWidth = pts[i][2] * wk + wadd;
      g.beginPath(); g.moveTo(pts[i - 1][0] + ox, pts[i - 1][1] + oy); g.lineTo(pts[i][0] + ox, pts[i][1] + oy); g.stroke();
    }
  }
  // crack atlas: 4 variants (columns) x 3 severities (rows), plus a matching emissive atlas
  const CS = 256, crackLinesAll = [];
  const rrC = mulberry32(31);
  for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) crackLinesAll.push(crackLines(rrC, row, col * CS + CS / 2, row * CS + CS / 2, CS * 0.47));
  const crackTex = canvasTex(CS * 4, CS * 3, g => {
    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
      const cx = col * CS + CS / 2, cy = row * CS + CS / 2, L = crackLinesAll[row * 4 + col];
      {                                                  // dry, stressed clay stain
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, CS * 0.48);
        const a = [0.18, 0.4, 0.62][row];
        gr.addColorStop(0, `rgba(222,178,112,${a})`); gr.addColorStop(0.55, `rgba(222,186,120,${a * 0.6})`); gr.addColorStop(1, 'rgba(222,186,120,0)');
        g.fillStyle = gr; g.fillRect(cx - CS / 2, cy - CS / 2, CS, CS);
      }
      strokeLines(g, L, 'rgba(240,252,200,0.95)', 1, 9, -3, -3);       // raised light lip
      strokeLines(g, L, '#8a5230', 1, 4, 2, 3);                          // shaded wall
      strokeLines(g, L, '#55301c', 1, 0);                                // crack
      strokeLines(g, L, '#2a120a', 0.45, 0, 1, 1);                       // deep core
      if (row === 2) {
        g.fillStyle = '#2a120a'; g.beginPath();
        for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28, r = 20 + rrC() * 10; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        g.fill();
      }
    }
  });
  const crackGlowTex = canvasTex(CS * 4, CS * 3, g => {
    g.fillStyle = '#000'; g.fillRect(0, 0, CS * 4, CS * 3);
    for (let col = 0; col < 4; col++) {
      const L = crackLinesAll[8 + col];
      g.shadowColor = '#ff6a10'; g.shadowBlur = 8;
      strokeLines(g, L, '#ff7a20', 0.3, 0, 1, 1);
      g.shadowBlur = 0;
      strokeLines(g, L, '#ffc060', 0.1, 0, 1, 1);
      const cx = col * CS + CS / 2, cy = 2 * CS + CS / 2, gr = g.createRadialGradient(cx, cy, 0, cx, cy, 30);
      gr.addColorStop(0, '#ffb347'); gr.addColorStop(1, 'rgba(255,100,20,0)'); g.fillStyle = gr; g.fillRect(cx - 24, cy - 24, 48, 48);
    }
  });
  // sinkhole / pit: dark hole with the far wall visible (top of the texture = far side, -z)
  const holeTex = canvasTex(256, 256, g => {
    const rr = mulberry32(5), c = 128;
    const blob = (r, jit, n = 24) => { g.beginPath(); for (let k = 0; k <= n; k++) { const a = k / n * 6.283, q = r * (1 + (vnoise(k % n * 0.9, r) - 0.5) * jit); g.lineTo(c + Math.cos(a) * q, c + Math.sin(a) * q); } g.closePath(); };
    blob(122, 0.12); g.fillStyle = '#a5643a'; g.fill();
    blob(104, 0.1); g.fillStyle = '#6e3b22'; g.fill();
    g.save(); blob(100, 0.1); g.clip();
    const gr = g.createLinearGradient(0, 20, 0, 230);                 // far wall lit, near wall in shadow
    gr.addColorStop(0, '#8d5432'); gr.addColorStop(0.35, '#4a2618'); gr.addColorStop(1, '#1a0d10');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const gr2 = g.createRadialGradient(c, c + 22, 0, c, c + 22, 78);
    gr2.addColorStop(0, 'rgba(8,4,10,1)'); gr2.addColorStop(0.7, 'rgba(14,7,12,0.9)'); gr2.addColorStop(1, 'rgba(14,7,12,0)');
    g.fillStyle = gr2; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,200,140,0.25)'; g.lineWidth = 3;                // strata lines on the far wall
    for (const y of [46, 62]) { g.beginPath(); g.ellipse(c, y + 52, 92, 50, 0, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    g.restore();
    for (let i = 0; i < 26; i++) { const a = rr() * 6.28, r = 104 + rr() * 18; g.fillStyle = rr() < 0.5 ? '#c98a55' : '#8a5232'; g.beginPath(); g.arc(c + Math.cos(a) * r, c + Math.sin(a) * r, 3 + rr() * 5, 0, 7); g.fill(); }
  });
  // crater: shallow dent with a lit near wall, shaded far wall, ejecta splats and radial cracks
  const craterTex = canvasTex(256, 256, g => {
    const rr = mulberry32(8), c = 128;
    for (let i = 0; i < 34; i++) {
      const a = rr() * 6.28, r = 70 + rr() * 50, s = 4 + rr() * 9;
      g.fillStyle = rr() < 0.5 ? 'rgba(201,138,85,0.9)' : 'rgba(150,90,52,0.9)';
      g.beginPath(); g.ellipse(c + Math.cos(a) * r, c + Math.sin(a) * r, s * 1.6, s, a, 0, 7); g.fill();
    }
    const gr = g.createRadialGradient(c, c, 0, c, c, 96);
    gr.addColorStop(0, '#6b3820'); gr.addColorStop(0.55, '#8c5030'); gr.addColorStop(0.85, '#b97447'); gr.addColorStop(1, 'rgba(185,116,71,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, 96, 0, 7); g.fill();
    const sh = g.createLinearGradient(0, 40, 0, 220);
    sh.addColorStop(0, 'rgba(40,16,8,0.45)'); sh.addColorStop(0.5, 'rgba(40,16,8,0)'); sh.addColorStop(0.75, 'rgba(255,210,160,0)'); sh.addColorStop(1, 'rgba(255,210,160,0.35)');
    g.save(); g.beginPath(); g.arc(c, c, 80, 0, 7); g.clip(); g.fillStyle = sh; g.fillRect(0, 0, 256, 256); g.restore();
    const L = crackLines(rr, 1, c, c, 124);
    strokeLines(g, L, '#e9b67c', 0.7, 3, -1, -1); strokeLines(g, L, '#4a2414', 0.7, 0);
  });
  // soft round blob for contact shadows
  const blobTex = canvasTex(64, 64, g => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const decalProps = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  const flatQuad = s => new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2);

  // ---- materials
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x74dcff, emissive: 0x2a9ee0, emissiveIntensity: 0.35, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.9, normalMap: fp, normalScale: new THREE.Vector2(0.25, 0.25) });
  const lavaMat = new THREE.MeshStandardMaterial({ color: 0x7a2200, emissive: 0xff6a08, emissiveIntensity: 1.25, roughness: 0.35, normalMap: fp, normalScale: new THREE.Vector2(0.3, 0.3) });
  const goldMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, emissive: 0xffa21a, emissiveIntensity: 0.15, roughness: 0.3, metalness: 0.35 });
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd04a, emissive: 0xff9a10, emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.5 });

  // ---- contact shadows (soft AO blobs under props, graves)
  const aoList = [];
  for (const [, x, z, s] of trees) aoList.push([x, z, 1.9 * s]);
  for (const [, x, z, s] of bushes) aoList.push([x, z, 1.25 * s]);
  for (const [x, z] of lanterns) aoList.push([x, z, 0.5]);
  const aoHoard = aoList.push([HOARD.x, HOARD.z - 0.08, 2.05]) - 1;                               // v5: soft contact shadow under the hoard
  const aoBase = aoList.length;
  for (const g of graves) aoList.push([g.stone.x, g.stone.z + 0.05, 1.25]);
  const aoMesh = new THREE.InstancedMesh(flatQuad(1), new THREE.MeshBasicMaterial({ color: 0x15401a, alphaMap: blobTex, opacity: 0.5, ...decalProps }), aoList.length);
  aoList.forEach(([x, z, s], i) => { m4.compose(pv.set(x, 0.004, z), q.identity(), sv.set(s, 1, s * 0.85)); aoMesh.setMatrixAt(i, m4); });
  aoMesh.renderOrder = -1; aoMesh.frustumCulled = false;
  root.add(aoMesh);
  const setGraveAO = (i, k) => { const [x, z, s] = aoList[aoBase + i]; m4.compose(pv.set(x, 0.004, z), q.identity(), sv.set(s * k + 1e-4, 1, s * k * 0.85 + 1e-4)); aoMesh.setMatrixAt(aoBase + i, m4); aoMesh.instanceMatrix.needsUpdate = true; };
  graves.forEach((g, i) => setGraveAO(i, 0));

  // ---- particle points: puffy dust (normal blend) and sparks/embers (additive)
  function makePoints(n, additive) {
    const geo = new THREE.BufferGeometry();
    const A = { position: new Float32Array(n * 3), aCol: new Float32Array(n * 3), aSize: new Float32Array(n), aAlpha: new Float32Array(n) };
    for (const [k, v] of Object.entries(A)) geo.setAttribute(k, new THREE.BufferAttribute(v, k === 'position' || k === 'aCol' ? 3 : 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: ptScale }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 aCol; attribute float aSize, aAlpha; uniform float uScale; varying vec3 vC; varying float vA;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / -mv.z; vC = aCol; vA = aAlpha; }`,
      fragmentShader: additive ? `varying vec3 vC; varying float vA;
void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a *= a; gl_FragColor = vec4(vC * a * vA * 2.0, a * vA);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` : `varying vec3 vC; varying float vA;
void main() { vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
  vec3 n = normalize(vec3(c.x, -c.y, sqrt(max(0.0, 0.25 - d * d)))); float lit = 0.82 + 0.3 * max(0.0, dot(n, normalize(vec3(-0.45, 0.65, 0.6))));
  gl_FragColor = vec4(vC * lit, vA * smoothstep(0.5, 0.42, d));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = additive ? 3 : 2;
    root.add(pts);
    const st = Array.from({ length: n }, () => ({ t: 1, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 0, s1: 0, g: 0, drag: 0, a: 1 }));
    for (let i = 0; i < n; i++) A.position[i * 3 + 1] = -50;
    pts.visible = false;
    let next = 0, live = 0;
    const tmpC = new THREE.Color();
    return {
      pts,
      emit(o) {
        const i = next; next = (next + 1) % n; const p = st[i];
        Object.assign(p, { t: 0, life: 1, vx: 0, vy: 0, vz: 0, g: 0, drag: 1.5, s0: 0.2, s1: 0.4, a: 1 }, o);
        tmpC.set(o.col ?? 0xffffff); A.aCol.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
        live = 2; pts.visible = true;
      },
      update(dt) {
        if (!live) { pts.visible = false; return; }
        let any = false;
        for (let i = 0; i < n; i++) {
          const p = st[i];
          if (p.t >= p.life) { if (A.aAlpha[i] !== 0) { A.aAlpha[i] = 0; any = true; } continue; }
          any = true; p.t += dt;
          const f = Math.exp(-p.drag * dt);
          p.vx *= f; p.vz *= f; p.vy = p.vy * f - p.g * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          const u = clamp01(p.t / p.life);
          A.position.set([p.x, p.y, p.z], i * 3);
          A.aSize[i] = p.s0 + (p.s1 - p.s0) * Math.sqrt(u);
          A.aAlpha[i] = p.a * Math.min(1, p.t * 12) * (1 - u * u);
        }
        if (!any) live--;
        for (const k in A) geo.attributes[k].needsUpdate = true;
      },
    };
  }
  const dust = makePoints(PHONE ? 110 : 160, false), sparks = makePoints(PHONE ? 90 : 140, true);
  const DUSTC = [0xe8c79a, 0xd9ab78, 0xf3dcb8];
  const puffRing = (x, z, r, n = 10, col = null, y = 0.08) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283 + r2(-0.2, 0.2), sp = r2(1.2, 2.4) * Math.max(0.6, r);
      dust.emit({ x: x + Math.cos(a) * r * 0.6, y: y + r2(0, 0.1), z: z + Math.sin(a) * r * 0.6, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: r2(0.4, 1.4), drag: 3.5, g: -0.4,
        life: r2(0.6, 1.0), s0: r2(0.16, 0.26), s1: r2(0.35, 0.55), col: col ?? DUSTC[i % 3], a: 0.8 });
    }
  };

  // ---- instanced flying bits with simple physics: water drops, lava blobs, coins
  function makeBits(geo, mat, n, { shadow = false } = {}) {
    const im = new THREE.InstancedMesh(geo, mat, n);
    const st = Array.from({ length: n }, () => ({ t: 9, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, r: 0, spin: 0, land: 0, flat: 0 }));
    for (let i = 0; i < n; i++) { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); }
    im.frustumCulled = false; im.castShadow = shadow; im.visible = false;
    root.add(im);
    let next = 0, live = false;
    return {
      im,
      emit(o) { const c = st[next]; next = (next + 1) % n; Object.assign(c, { t: 0, life: 1.2, s: 1, r: r2(0, 6), spin: r2(-8, 8), land: 0, flat: 0.35, g: 11 }, o); live = true; im.visible = true; },
      update(dt) {
        if (!live) return;
        let any = false;
        for (let i = 0; i < n; i++) {
          const c = st[i];
          if (c.t > c.life) { if (c.t < 90) { c.t = 99; m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); any = true; } continue; }
          any = true; c.t += dt; c.vy -= c.g * dt;
          c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
          if (c.y < 0.02) { c.y = 0.02; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; c.land = Math.max(c.land, 0.001); c.spin *= 0.5; }
          if (c.land > 0) c.land += dt;
          const u = c.t / c.life, k = c.s * (u < 0.8 ? 1 : Math.max(0, 1 - (u - 0.8) / 0.2));
          const sq = c.land > 0 ? 1 - (1 - c.flat) * Math.min(1, c.land * 8) : 1 + Math.min(0.5, Math.abs(c.vy) * 0.05);
          q.setFromEuler(e.set(c.r + c.t * c.spin, c.r, c.t * c.spin * 0.6));
          m4.compose(pv.set(c.x, c.y, c.z), q, sv.set(k / Math.sqrt(sq), k * sq, k / Math.sqrt(sq)));
          if (c.land > 0) { q.identity(); m4.compose(pv, q, sv); }
          im.setMatrixAt(i, m4);
        }
        im.instanceMatrix.needsUpdate = true;
        live = any; im.visible = any;
      },
    };
  }
  const blobGeo = (r, d = 1) => { const g = new THREE.IcosahedronGeometry(r, d); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (hash2(p.getX(i) * 9, p.getY(i) * 7 + p.getZ(i) * 5) - 0.5) * 0.18; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return boxUV(g, 0.5); };
  const drops = makeBits(blobGeo(0.07), waterMat, PHONE ? 110 : 160);
  const lavaBits = makeBits(blobGeo(0.1), lavaMat, 60, { shadow: true });
  const coins = makeBits(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 14), coinMat, 30, { shadow: true });

  // ---- cracks: decal pool on the 16 x 12 grid + raised clay shards
  const crkData = new Uint8Array(16 * 12);
  const crkTexData = new THREE.DataTexture(crkData, 16, 12, THREE.RedFormat, THREE.UnsignedByteType);
  crkTexData.magFilter = crkTexData.minFilter = THREE.LinearFilter; crkTexData.needsUpdate = true;
  V.uCrk.value = crkTexData;
  const NCELL = 16 * 12;
  const crackGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const aCrack = new THREE.InstancedBufferAttribute(new Float32Array(NCELL * 4), 4).setUsage(THREE.DynamicDrawUsage);
  crackGeo.setAttribute('aCrack', aCrack);
  const crackMat = new THREE.MeshStandardMaterial({ map: crackTex, emissiveMap: crackGlowTex, emissive: 0xff7a20, emissiveIntensity: 2.2, roughness: 0.85, ...decalProps });
  crackMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCrack; varying vec2 vCrk;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * vec2(0.25, 1.0 / 3.0) + aCrack.xy; vEmissiveMapUv = vMapUv; vCrk = aCrack.zw;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCrk;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vCrk.x;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vCrk.y;');
  };
  crackMat.customProgramCacheKey = () => 'bonestomp-crack';
  const crackMesh = new THREE.InstancedMesh(crackGeo, crackMat, NCELL);
  for (let i = 0; i < NCELL; i++) { m4.makeScale(0, 0, 0); crackMesh.setMatrixAt(i, m4); }
  crackMesh.receiveShadow = true; crackMesh.frustumCulled = false; crackMesh.renderOrder = 0;
  root.add(crackMesh);
  const NSH = 4 * 48;
  const shardMesh = new THREE.InstancedMesh(ev(G.shard), clay, NSH);
  for (let i = 0; i < NSH; i++) { m4.makeScale(0, 0, 0); shardMesh.setMatrixAt(i, m4); }
  shardMesh.castShadow = shardMesh.receiveShadow = true; shardMesh.frustumCulled = false;
  root.add(shardMesh);
  let shardNext = 0;
  const cells = new Map();          // cell index -> state
  const cellIdx = (x, z) => Math.max(0, Math.min(15, Math.floor(x + 8))) + 16 * Math.max(0, Math.min(11, Math.floor(z + 6)));
  function crack(x, z, k) {
    k = clamp01(k || 0);
    const i = cellIdx(x, z);
    let c = cells.get(i);
    if (!c) {
      if (k <= 0) return;
      const rs = mulberry32(i * 977 + 13);
      c = { i, x: (i % 16) - 7.5, z: Math.floor(i / 16) - 5.5, k: 0, cur: 0, pop: 1, var: rs() * 4 | 0, rot: rs() * 6.283, ox: (rs() - 0.5) * 0.2, oz: (rs() - 0.5) * 0.2, shards: [], rs };
      cells.set(i, c);
    }
    const before = c.k;
    c.k = k;
    if (k > before + 0.05) { c.pop = 0; puffRing(c.x + c.ox, c.z + c.oz, 0.35, 4 + (k * 6 | 0)); }
    // shards: up to 4 per cell from severity 0.5
    const want = k < 0.5 ? 0 : Math.min(3, 1 + Math.floor((k - 0.5) * 5));
    while (c.shards.length < want) {
      const rs = c.rs, a = rs() * 6.283, d = 0.12 + rs() * 0.3;
      c.shards.push({ idx: shardNext, x: c.x + c.ox + Math.cos(a) * d, z: c.z + c.oz + Math.sin(a) * d, ry: rs() * 6.28, tilt: 0.5 + rs() * 0.45, ta: a, s: 0.75 + rs() * 0.45, t: 0, cur: 0, target: 1 });
      shardNext = (shardNext + 1) % NSH;
    }
    for (let j = 0; j < c.shards.length; j++) c.shards[j].target = j < want ? 1 : 0;
    crkData[i] = Math.round(k * 255); crkTexData.needsUpdate = true;
  }
  function resetGround() {
    for (const c of cells.values()) crack(c.x, c.z, 0);
    for (const cr of craters) cr.age = Math.max(cr.age, CRATER_LIFE - 1.5);
  }
  function updateCracks(dt) {
    let dirtyC = false, dirtyS = false;
    for (const c of cells.values()) {
      c.cur += (c.k - c.cur) * Math.min(1, dt * 10);
      c.pop = Math.min(1, c.pop + dt * 3.2);
      const row = c.k < 0.45 ? 0 : c.k < 0.85 ? 1 : 2;
      const vis = c.k > 0 ? Math.min(1, c.cur * 4) : c.cur * 3;
      const size = [1.05, 1.3, 1.5][row] * (1 + 0.25 * Math.sin(c.pop * Math.PI) * (1 - c.pop));
      const glow = row === 2 ? smooth(0.85, 1, c.k) * (0.6 + 0.4 * Math.sin(T * 3 + c.i)) * (0.12 + 0.9 * night) : 0;
      aCrack.setXYZW(c.i, c.var * 0.25, (2 - row) / 3, vis, glow);
      q.setFromAxisAngle(pv.set(0, 1, 0), c.rot);
      m4.compose(pv.set(c.x + c.ox, 0.006 + c.i * 0.00002, c.z + c.oz), q, sv.set(size, 1, size));
      crackMesh.setMatrixAt(c.i, m4);
      dirtyC = true;
      for (const s of c.shards) {
        s.t += dt;
        const goal = s.target;
        s.v = (s.v || 0) + ((goal - s.cur) * 170 - (s.v || 0) * 11) * dt; s.cur += s.v * dt;
        const k = Math.max(0, s.cur) * s.s;
        q.setFromEuler(e.set(Math.sin(s.ta) * s.tilt, s.ry, -Math.cos(s.ta) * s.tilt));
        m4.compose(pv.set(s.x, -0.01 + 0.04 * Math.max(0, s.cur), s.z), q, sv.set(k * 1.15, k * 0.7, k * 1.15));
        shardMesh.setMatrixAt(s.idx, m4);
        dirtyS = true;
      }
      if (c.k <= 0 && c.cur < 0.01 && c.shards.every(s => Math.abs(s.cur) < 0.01)) {
        m4.makeScale(0, 0, 0); crackMesh.setMatrixAt(c.i, m4);
        for (const s of c.shards) shardMesh.setMatrixAt(s.idx, m4);
        cells.delete(c.i);
      }
    }
    crackMesh.visible = shardMesh.visible = cells.size > 0;
    if (dirtyC) { crackMesh.instanceMatrix.needsUpdate = true; aCrack.needsUpdate = true; }
    if (dirtyS) shardMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- grass voids (holes, craters, pits)
  const voids = new Set();
  const updateVoids = () => {
    let j = 0;
    for (const v of voids) { if (j >= 8) break; V.uVoid.value[j++].set(v.x, v.z, v.r, 0); }
    for (; j < 8; j++) V.uVoid.value[j].set(0, 0, 0, 0);
  };
  const rimGeo = ev(G.pit_rim);

  // ---- craters
  const CRATER_LIFE = 25;
  const craters = [];
  const craterMat = new THREE.MeshStandardMaterial({ map: craterTex, roughness: 0.85, ...decalProps });
  function crater(x, z, r = 0.8) {
    if (craters.length >= 6) killCrater(craters[0]);
    const grp = new THREE.Group(); grp.position.set(x, 0, z);
    const mat = craterMat.clone();
    const decal = new THREE.Mesh(flatQuad(2.6 * r), mat); decal.position.y = 0.012; decal.rotation.y = r2(0, 6.28); decal.receiveShadow = true; decal.renderOrder = 1;
    decal.userData.ownMat = decal.userData.ownGeo = true;
    const rim = new THREE.Mesh(rimGeo, clay); rim.rotation.y = r2(0, 6.28); rim.castShadow = rim.receiveShadow = true;
    grp.add(decal, rim); root.add(grp);
    const cr = { grp, decal, rim, r, age: 0, v: { x, z, r: r * 0.95 } };
    craters.push(cr); voids.add(cr.v); updateVoids();
    burst(x, z, 16, 1.35);
    puffRing(x, z, r, 14);
    for (let i = 0; i < 8; i++) dust.emit({ x: x + r2(-0.3, 0.3), y: 0.2, z: z + r2(-0.3, 0.3), vy: r2(2, 3.5), vx: r2(-0.6, 0.6), vz: r2(-0.6, 0.6), drag: 2.5, g: 1, life: r2(0.8, 1.2), s0: 0.3, s1: 0.7, col: DUSTC[i % 3] });
    impact(x, z, r * 1.2, 1.4);
    return cr;
  }
  function killCrater(cr) {
    root.remove(cr.grp); disposeTree(cr.grp); voids.delete(cr.v); updateVoids();
    craters.splice(craters.indexOf(cr), 1);
  }
  function updateCraters(dt) {
    for (const cr of craters.slice()) {
      cr.age += dt;
      const a = cr.age, pop = easeBack(a / 0.35), fade = 1 - smooth(CRATER_LIFE - 2.5, CRATER_LIFE, a);
      const s = cr.r * (0.95 + 0.05 * pop);
      cr.rim.scale.set(s * pop * (0.6 + 0.4 * fade), cr.r * (0.6 + 0.9 * pop) * fade, s * pop * (0.6 + 0.4 * fade));
      cr.rim.position.y = -0.12 * (1 - fade);
      cr.decal.scale.setScalar(0.5 + 0.5 * smooth(0, 0.15, a));
      cr.decal.material.opacity = fade;
      cr.v.r = cr.r * 0.95 * fade;
      if (a >= CRATER_LIFE) killCrater(cr); else if (fade < 1) updateVoids();
    }
  }

  // ---- sinkholes
  const holes = new Set();
  const holeMat = new THREE.MeshStandardMaterial({ map: holeTex, roughness: 0.9, ...decalProps });
  function hole(x, z, r = 1) {
    const grp = new THREE.Group(); grp.position.set(x, 0, z);
    const decal = new THREE.Mesh(flatQuad(2.25), holeMat); decal.position.y = 0.014; decal.renderOrder = 1;
    const rim = new THREE.Mesh(rimGeo, clay); rim.rotation.y = r2(0, 6.28); rim.castShadow = rim.receiveShadow = true;
    grp.add(decal, rim); grp.scale.setScalar(0.001); root.add(grp);
    const h = { grp, rim, r, x, z, k: 0, cur: 0, vel: 0, removing: false, v: { x, z, r: 0 }, swirl: 0 };
    holes.add(h); voids.add(h.v);
    const api = {
      setOpen(k) { const nk = clamp01(k); if (nk > 0 && !h.burst) { h.burst = true; puffRing(x, z, r * 0.8, 12); burst(x, z, 10, 1.1); } h.k = nk; },
      remove() { h.k = 0; h.removing = true; },
      get open() { return h.cur; },
    };
    h.api = api;
    return api;
  }
  function updateHoles(dt) {
    for (const h of holes) {
      h.vel += ((h.k - h.cur) * 140 - h.vel * 12) * dt; h.cur += h.vel * dt;
      const k = Math.max(0, h.cur);
      h.grp.scale.set(h.r * k + 0.001, 1, h.r * k + 0.001);
      h.rim.scale.set(1, 0.4 + 0.8 * Math.min(1.2, k), 1);
      h.rim.rotation.y += dt * 0.15;
      h.v.r = h.r * k * 0.95;
      h.swirl += dt * (4 + 6 * k);
      while (k > 0.2 && h.swirl > 1) {                      // swirling dust spiralling into the hole
        h.swirl -= 1;
        const a = r2(0, 6.28), rr = h.r * k * r2(0.8, 1.15), tang = 2.2;
        dust.emit({ x: h.x + Math.cos(a) * rr, y: r2(0.05, 0.25), z: h.z + Math.sin(a) * rr, vx: -Math.sin(a) * tang - Math.cos(a) * 0.6, vz: Math.cos(a) * tang - Math.sin(a) * 0.6, vy: r2(0.1, 0.5),
          drag: 1.2, g: 0.3, life: r2(0.5, 0.8), s0: r2(0.1, 0.16), s1: r2(0.2, 0.32), col: DUSTC[(Math.random() * 3) | 0], a: 0.7 });
      }
      if (h.removing && h.cur < 0.02 && Math.abs(h.vel) < 0.1) { root.remove(h.grp); h.grp.children[0].geometry.dispose(); holes.delete(h); voids.delete(h.v); }
    }
    if (holes.size) updateVoids();
  }

  // ---- event props
  const PG = {
    chestBase: ev(G.chest_base), chestGold: G.chest_base.glow, chestLid: ev(G.chest_lid).translate(0, -0.36, 0.21),
    volcano: ev(G.volcano), volcanoGlow: G.volcano.glow, geyser: ev(G.geyser_base), hand: ev(G.bone_hand),
    gnome: ev(G.gnome_body), mallet: ev(G.gnome_mallet),
    meteor: boxUV(G.meteor.body.clone(), 0.5), meteorGlow: G.meteor.glow, gift: ev(G.giftbox), chute: ev(G.parachute),
    shrine: ev(G.shrine), shrineFlames: G.shrine.glow, skull: boxUV(G.shrine_skull.body.clone(), 0.5), skullEyes: G.shrine_skull.glow,
  };
  const skullMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, emissive: 0xbfffe6, emissiveIntensity: 0.12 });
  const markMat = new THREE.MeshBasicMaterial({ color: 0x2a0d06, alphaMap: blobTex, opacity: 0, ...decalProps });
  const CONFETTI = [0xff5f8a, 0xffd23a, 0x5fc2ff, 0x8affb0, 0xc49bff, 0xffffff];
  // landing marker: a soft dark spot (+ pulsing warm ring for meteors) where something will fall
  const marker = (p, col, ring) => {
    const m = new THREE.Mesh(flatQuad(1), markMat.clone()); m.position.y = 0.008; m.renderOrder = 1; m.userData.ownMat = true;
    m.material.color.set(col);
    p.root.add(m);
    let r = null;
    if (ring) {
      r = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: ring, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      r.position.y = 0.012; r.userData.ownMat = r.userData.ownGeo = true; p.root.add(r);
    }
    return { m, r };
  };
  const halo = (col, s) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: col, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 })); sp.scale.setScalar(s); sp.userData.ownMat = true; return sp; };
  const mesh = (geo, mat, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m; };
  const props = new Set();
  const PROP_KINDS = {
    chest(p) {
      const base = mesh(PG.chestBase, clay), gm = goldMat.clone(), gold = mesh(PG.chestGold, gm, false);
      gold.userData.ownMat = true;
      const lidPivot = new THREE.Group(); lidPivot.position.set(0, 0.36, -0.21);
      lidPivot.add(mesh(PG.chestLid, clay));
      const h = halo(0xffd25a, 2.2); h.position.y = 0.6;
      p.body.add(base, gold, lidPivot, h);
      p.body.scale.setScalar(1.15);
      p.tick = (dt, t, pt) => {
        if (pt < 0) {                                        // idle: hop and wiggle to beg for a stomp
          const ph = t % 1.6, hop = ph < 0.3 ? Math.sin(ph / 0.3 * Math.PI) : 0;
          p.body.position.y = hop * 0.12; p.body.rotation.z = Math.sin(t * 9) * 0.05 * hop;
          lidPivot.rotation.x = -hop * 0.12;
          gm.emissiveIntensity = 0.15 + hop * 0.6;
          return;
        }
        p.body.position.y = 0;
        const wig = pt < 0.25 ? Math.sin(pt * 60) * 0.08 * (pt / 0.25) : 0;
        p.body.rotation.z = wig;
        const o = pt < 0.25 ? 0 : easeBack((pt - 0.25) / 0.35);
        lidPivot.rotation.x = -1.95 * o;
        const sq = pt > 0.25 && pt < 0.6 ? Math.sin((pt - 0.25) / 0.35 * Math.PI) * 0.12 : 0;
        p.body.scale.set(1.15 * (1 + sq * 0.6), 1.15 * (1 - sq), 1.15 * (1 + sq * 0.6));
        gm.emissiveIntensity = 0.15 + 3.2 * smooth(0.25, 0.5, pt) * (0.85 + 0.15 * Math.sin(t * 6));
        h.material.opacity = 0.85 * smooth(0.25, 0.5, pt) * (0.85 + 0.15 * Math.sin(t * 5));
        if (pt > 0.25 && !p.burst) {
          p.burst = true;
          const wp = p.root.position;
          for (let i = 0; i < 26; i++) { const a = r2(0, 6.28), sp = r2(0.6, 2.2); coins.emit({ x: wp.x + r2(-0.15, 0.15), y: 0.55, z: wp.z + r2(-0.1, 0.1), vx: Math.cos(a) * sp, vz: Math.sin(a) * sp * 0.8 + 0.4, vy: r2(4, 6.5), life: r2(1.4, 2), spin: r2(-14, 14), flat: 1 }); }
          for (let i = 0; i < 30; i++) sparks.emit({ x: wp.x + r2(-0.3, 0.3), y: r2(0.4, 0.8), z: wp.z + r2(-0.2, 0.2), vx: r2(-1.5, 1.5), vy: r2(1.5, 4), vz: r2(-1.5, 1.5), g: 2, drag: 1.5, life: r2(0.6, 1.3), s0: r2(0.12, 0.22), s1: 0.02, col: i % 3 ? 0xffd35a : 0xfff4c0 });
        }
        if (pt > 0.5 && Math.random() < dt * 14) { const wp = p.root.position; sparks.emit({ x: wp.x + r2(-0.3, 0.3), y: r2(0.45, 0.7), z: wp.z + r2(-0.15, 0.15), vy: r2(0.6, 1.5), drag: 1, life: r2(0.6, 1.1), s0: r2(0.1, 0.18), s1: 0.01, col: 0xffe07a }); }
      };
    },
    geyser(p) {
      p.body.add(mesh(PG.geyser, clay));
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24).rotateX(-Math.PI / 2), waterMat); pool.position.y = 0.025; pool.userData.ownGeo = true;
      const N = 14, col = new THREE.InstancedMesh(blobGeo(1, 2), waterMat, N); col.userData.ownGeo = true;
      col.castShadow = true; col.frustumCulled = false;
      p.body.add(pool, col);
      let hgt = 0, hv = 0;
      p.tick = (dt, t, pt) => {
        const on = pt >= 0 && pt < 1.5;
        const goal = on ? 2.5 + 0.15 * Math.sin(t * 9) : 0.1 + 0.05 * Math.sin(t * 5);
        hv += ((goal - hgt) * (on ? 90 : 30) - hv * 9) * dt; hgt += hv * dt;
        const H = Math.max(0.02, hgt);
        for (let i = 0; i < N; i++) {
          const u = i / (N - 1), top = i >= N - 3;
          const y = top ? H : H * u * 0.92;
          let r = (0.3 - 0.1 * u) * Math.min(1, H / 0.8) + 0.06 * Math.sin(t * 17 + i * 1.7);
          let x = Math.sin(t * 7 + i) * 0.04 * u, z = Math.cos(t * 6 + i * 1.3) * 0.04 * u;
          if (top) { const a = (i - (N - 3)) / 3 * 6.283 + t * 3; x += Math.cos(a) * 0.22 * Math.min(1, H / 1.2); z += Math.sin(a) * 0.22 * Math.min(1, H / 1.2); r = 0.24 * Math.min(1, H / 1.2) + 0.04; }
          if (H < 0.3) { r = 0.07 + 0.04 * Math.sin(t * 8 + i * 2); const a = i * 2.4; x = Math.cos(a) * 0.22 * (i / N); z = Math.sin(a) * 0.22 * (i / N); }
          m4.compose(pv.set(x, Math.max(0.02, y), z), q.identity(), sv.set(r, r * (top ? 0.7 : 1.25), r));
          col.setMatrixAt(i, m4);
        }
        col.instanceMatrix.needsUpdate = true;
        if (on && hgt > 1) {
          const wp = p.root.position;
          for (let k = 0; k < 3; k++) { const a = r2(0, 6.28), sp = r2(0.8, 2.2); drops.emit({ x: wp.x + Math.cos(a) * 0.2, y: hgt, z: wp.z + Math.sin(a) * 0.2, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: r2(0.5, 2.5), life: r2(0.9, 1.3), s: r2(0.7, 1.4), flat: 0.25 }); }
          if (Math.random() < dt * 20) dust.emit({ x: wp.x + r2(-0.3, 0.3), y: 0.1, z: wp.z + r2(-0.3, 0.3), vy: r2(0.3, 1), vx: r2(-1, 1), vz: r2(-1, 1), drag: 3, life: 0.6, s0: 0.2, s1: 0.5, col: 0xeaf8ff, a: 0.8 });
        }
      };
      p.onPlay = () => { const wp = p.root.position; puffRing(wp.x, wp.z, 0.5, 10, 0xeaf8ff); impact(wp.x, wp.z, 0.8, 1); };
    },
    lava(p) {
      const lm = lavaMat.clone();
      p.body.add(mesh(PG.volcano, clay), mesh(PG.volcanoGlow, lm, false));
      const h = halo(0xff8a30, 2.4); h.position.y = 0.95; p.body.add(h);
      p.body.scale.setScalar(1.15);
      p.body.children[1].userData.ownMat = true;
      let burp = 0;
      p.tick = (dt, t, pt) => {
        const on = pt >= 0 && pt < 2;
        const wp = p.root.position;
        lm.emissiveIntensity = (on ? 2 : 1.1) + 0.3 * Math.sin(t * 4);
        h.material.opacity = (on ? 0.85 : 0.35) + 0.1 * Math.sin(t * 5);
        const pulse = on ? Math.abs(Math.sin(t * 14)) * 0.07 : 0.02 * Math.sin(t * 3);
        p.body.scale.set(1.15 * (1 - pulse * 0.5), 1.15 * (1 + pulse), 1.15 * (1 - pulse * 0.5));
        burp -= dt;
        if (on || burp < 0) {
          const n = on ? (Math.random() < dt * 28 ? 1 : 0) + (Math.random() < dt * 14 ? 1 : 0) : 1;
          for (let k = 0; k < n; k++) { const a = r2(0, 6.28), sp = on ? r2(0.4, 1.6) : r2(0.1, 0.4); lavaBits.emit({ x: wp.x + Math.cos(a) * 0.1, y: 1.0, z: wp.z + Math.sin(a) * 0.1, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: on ? r2(4.5, 6.5) : r2(1.6, 2.4), life: r2(1.3, 1.8), s: on ? r2(0.8, 1.6) : 0.7, flat: 0.3 }); }
          if (on && Math.random() < dt * 18) sparks.emit({ x: wp.x + r2(-0.15, 0.15), y: 1, z: wp.z + r2(-0.15, 0.15), vx: r2(-1, 1), vy: r2(2, 4), vz: r2(-1, 1), g: 1.5, drag: 1, life: r2(0.6, 1), s0: 0.14, s1: 0.02, col: 0xffa040 });
          if (on && Math.random() < dt * 10) dust.emit({ x: wp.x, y: 1.1, z: wp.z, vx: r2(-0.3, 0.3), vy: r2(1, 1.8), vz: r2(-0.3, 0.3), drag: 1.5, g: -0.3, life: r2(1, 1.6), s0: 0.25, s1: 0.65, col: 0xd6cde2, a: 0.6 });
          burp = r2(0.9, 1.8);
        }
      };
      p.onPlay = () => { const wp = p.root.position; puffRing(wp.x, wp.z, 0.7, 12, 0xb0a4bc); impact(wp.x, wp.z, 0.9, 1.2); };
    },
    bonepit(p) {
      const decal = new THREE.Mesh(flatQuad(1.9), holeMat); decal.position.y = 0.014; decal.renderOrder = 1; decal.userData.ownGeo = true;
      const rim = mesh(rimGeo, clay); rim.scale.set(0.82, 0.8, 0.82);
      const N = 5, hands = new THREE.InstancedMesh(PG.hand, clay, N); hands.castShadow = true; hands.frustumCulled = false;
      const hs = Array.from({ length: N }, (_, i) => ({ a: i / N * 6.283 + r2(-0.3, 0.3), d: i === 0 ? 0 : r2(0.32, 0.5), ph: r2(0, 6), s: r2(1.3, 1.7), delay: i * 0.12 }));
      p.body.add(decal, rim, hands);
      p.v = { x: p.root.position.x, z: p.root.position.z, r: 0.75 }; voids.add(p.v); updateVoids();
      p.noPop = true;
      p.tick = (dt, t, pt) => {
        const age = p.age;
        const gk = pt >= 0 ? Math.sin(Math.min(1, pt / 0.5) * Math.PI) : 0;
        hs.forEach((h, i) => {
          const rise = easeBack((age - 0.15 - h.delay) / 0.45);
          const y = -0.75 + 0.75 * rise + gk * 0.18 - (p.removing ? smooth(0, 0.3, p.removing) * 0.8 : 0);
          const lean = 0.25 + 0.15 * Math.sin(t * 3 + h.ph) - gk * 0.6;
          q.setFromEuler(e.set(lean * Math.cos(h.a + Math.PI), h.a * 0.3 + Math.sin(t * 2 + h.ph) * 0.3, -lean * Math.sin(h.a + Math.PI) + Math.sin(t * 5 + h.ph) * 0.12));
          m4.compose(pv.set(Math.cos(h.a) * h.d, y, Math.sin(h.a) * h.d), q, sv.set(h.s, h.s * (1 - gk * 0.15), h.s));
          hands.setMatrixAt(i, m4);
        });
        hands.instanceMatrix.needsUpdate = true;
        const open = easeBack(age / 0.35) * (p.removing ? 1 - smooth(0, 0.35, p.removing) : 1);
        decal.scale.setScalar(Math.max(0.001, open)); rim.scale.set(0.82 * open + 0.001, 0.8 * open + 0.001, 0.82 * open + 0.001);
        p.v.r = 0.75 * open;
        if (Math.random() < dt * 6) { const wp = p.root.position; dust.emit({ x: wp.x + r2(-0.4, 0.4), y: 0.05, z: wp.z + r2(-0.4, 0.4), vy: r2(0.3, 0.8), drag: 1, life: 1.1, s0: 0.15, s1: 0.45, col: 0xb8a6d8, a: 0.6 }); }
      };
      p.onRemove = () => { voids.delete(p.v); updateVoids(); };
    },
    gnome(p) {
      p.body.add(mesh(PG.gnome, clay));
      const piv = new THREE.Group(); piv.position.set(0.17, 0.27, 0.06);
      piv.add(mesh(PG.mallet, clay));
      p.body.add(piv);
      p.body.scale.setScalar(1.35);
      p.tick = (dt, t, pt) => {
        let a;
        if (pt < 0 || pt > 0.85) a = -0.5 + 0.06 * Math.sin(t * 2.2);
        else if (pt < 0.16) a = -0.5 - 0.9 * smooth(0, 0.16, pt);              // wind up
        else if (pt < 0.24) a = -1.4 + 3.2 * smooth(0.16, 0.24, pt);           // SLAM
        else if (pt < 0.42) a = 1.8 - 0.1 * Math.sin((pt - 0.24) * 40) * Math.exp(-(pt - 0.24) * 10);
        else a = 1.8 - 2.3 * smooth(0.42, 0.85, pt);
        piv.rotation.x = a;
        const sq = pt >= 0.2 && pt < 0.6 ? Math.exp(-(pt - 0.2) * 9) * Math.sin((pt - 0.2) * 30) * 0.18 : 0;
        const br = 0.015 * Math.sin(t * 2.5);
        p.body.scale.set(1.35 * (1 - sq * 0.5 - br * 0.5), 1.35 * (1 + sq + br), 1.35 * (1 - sq * 0.5 - br * 0.5));
        if (pt >= 0.24 && !p.hit) {
          p.hit = true;
          const hp = piv.localToWorld(pv.set(0, 0.34, 0)).clone();
          puffRing(hp.x, hp.z, 0.35, 8);
          burst(hp.x, hp.z, 4, 0.6);
          impact(hp.x, hp.z, 0.45, 0.6);
          for (let i = 0; i < 6; i++) sparks.emit({ x: hp.x, y: 0.15, z: hp.z, vx: r2(-2, 2), vy: r2(1, 2.5), vz: r2(-2, 2), g: 4, drag: 2, life: 0.4, s0: 0.14, s1: 0.02, col: 0xfff2a0 });
        }
        if (pt < 0) p.hit = false;
      };
      p.onPlay = () => { p.hit = false; };
    },
  };
  // ---- v4 event props: meteor, giftbox, shrine
  Object.assign(PROP_KINDS, {
    // Spawning shows only a pulsing landing spot; play() drops a burning clay rock from the sky (~0.8 s), it smashes
    // a small crater and keeps smouldering; remove() cools it down and sinks it. opts.onLand(x, z) fires on impact.
    meteor(p) {
      p.noPop = true; p.playLen = 1e9; p.removeLen = 0.9; p.playDelay = 0;
      p.root.rotation.y = 0;                                  // always falls in from the back left
      const wp = p.root.position, R0 = 0.36 * p.s;
      const gm = vcGlow(); gm.emissiveIntensity = 1.2; gm.color.setRGB(0.35, 0.35, 0.35);
      const rock = new THREE.Group();
      const rm = mesh(PG.meteor, clay), gl = mesh(PG.meteorGlow, gm, false); gl.userData.ownMat = true;
      rock.add(rm, gl); rock.scale.setScalar(1.25); rock.visible = false;
      const h = halo(0xff7a2a, 2.6);
      p.body.add(rock, h);
      const mk = marker(p, 0x2a0d06, 0xff7a2a);
      const cm = craterMat.clone();
      const decal = new THREE.Mesh(flatQuad(2.1), cm); decal.position.y = 0.012; decal.rotation.y = r2(0, 6.28); decal.renderOrder = 1; decal.visible = false;
      decal.userData.ownMat = decal.userData.ownGeo = true;
      const rim = mesh(rimGeo, clay); rim.visible = false; rim.rotation.y = r2(0, 6.28);
      p.root.add(decal, rim);
      p.v = { x: wp.x, z: wp.z, r: 0 };
      const from = new THREE.Vector3(-2.6, 9.5, -4.2), spin = new THREE.Vector3(r2(5, 9), r2(-4, 4), r2(4, 8));
      let landed = false, landT = 0, smoke = 0;
      p.api_extra = { get landed() { return landed; } };
      p.tick = (dt, t, pt) => {
        const rem = p.removing ? smooth(0, p.removeLen, p.removing) : 0;
        if (!landed) {
          const pre = 0.35 + 0.25 * Math.sin(t * 9);
          if (pt < 0) {                                       // waiting: faint warning spot
            mk.m.material.opacity = 0.18 * smooth(0, 0.3, p.age); mk.m.scale.setScalar(0.9);
            mk.r.material.opacity = 0.25 * pre * smooth(0, 0.3, p.age); mk.r.scale.setScalar(1 + 0.08 * Math.sin(t * 9));
            return;
          }
          const u = Math.min(1, pt / 0.8), uu = u * u;
          rock.visible = true;
          rock.position.set(from.x * (1 - uu), R0 * 0.55 + from.y * (1 - uu), from.z * (1 - uu));
          rock.rotation.set(spin.x * pt, spin.y * pt, spin.z * pt);
          rock.scale.set(1.25, 1.25 * (1 + 0.25 * u), 1.25);
          h.position.copy(rock.position); h.material.opacity = 0.95; h.scale.setScalar(2.6 + Math.sin(t * 30) * 0.2);
          mk.m.material.opacity = 0.2 + 0.55 * uu; mk.m.scale.setScalar(0.6 + 0.9 * uu);
          mk.r.material.opacity = 0.35 + 0.5 * u; mk.r.scale.setScalar(1.2 - 0.3 * u + 0.08 * Math.sin(t * 20));
          // fire + smoke trail
          const n = 3 + (Math.random() < 0.5 ? 1 : 0);
          for (let i = 0; i < n; i++) {
            const k = Math.random() * 0.12, px = wp.x + rock.position.x + from.x * k * 0.1, py = rock.position.y + from.y * k * 0.1, pz = wp.z + rock.position.z + from.z * k * 0.1;
            sparks.emit({ x: px + r2(-0.12, 0.12), y: py + r2(-0.1, 0.1), z: pz + r2(-0.12, 0.12), vx: r2(-0.4, 0.4), vy: r2(0, 0.8), vz: r2(-0.4, 0.4), drag: 3, life: r2(0.25, 0.5), s0: r2(0.3, 0.45), s1: 0.05, col: i % 2 ? 0xffb030 : 0xff5418 });
          }
          if (Math.random() < 0.8) dust.emit({ x: wp.x + rock.position.x + r2(-0.1, 0.1), y: rock.position.y + 0.1, z: wp.z + rock.position.z, vx: r2(-0.2, 0.2), vy: r2(0.2, 0.6), vz: r2(-0.2, 0.2), drag: 1.5, g: -0.3, life: r2(0.7, 1.1), s0: 0.18, s1: r2(0.5, 0.7), col: 0x5a5060, a: 0.7 });
          if (u >= 1) {                                       // KRAKOOM
            landed = true; landT = 0;
            mk.m.visible = false; mk.r.visible = false;
            decal.visible = rim.visible = true;
            voids.add(p.v);
            impact(wp.x, wp.z, 1.0, 1.6);
            burst(wp.x, wp.z, 18, 1.5);
            puffRing(wp.x, wp.z, 0.9, 16);
            puffRing(wp.x, wp.z, 0.5, 8, 0x6a6070, 0.25);
            for (let i = 0; i < 34; i++) { const a = r2(0, 6.28), sp = r2(1.5, 5); sparks.emit({ x: wp.x, y: 0.3, z: wp.z, vx: Math.cos(a) * sp, vy: r2(1.5, 5), vz: Math.sin(a) * sp, g: 6, drag: 1.5, life: r2(0.4, 0.9), s0: r2(0.18, 0.3), s1: 0.02, col: i % 3 ? 0xff8a2a : 0xffe08a }); }
            for (let i = 0; i < 7; i++) { const a = r2(0, 6.28), sp = r2(0.8, 2); lavaBits.emit({ x: wp.x, y: 0.3, z: wp.z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: r2(3, 5), life: r2(1.2, 1.7), s: r2(0.6, 1.1), flat: 0.3 }); }
            p.opts.onLand?.(wp.x, wp.z);
          }
          return;
        }
        landT += dt;
        // squash on impact, then sit half-buried in the crater
        const sq = Math.exp(-landT * 7) * Math.cos(landT * 22) * 0.3;
        rock.position.set(0, R0 * 0.45 - 0.45 * R0 * rem, 0);
        rock.scale.set(1.25 * (1 + sq * 0.5), 1.25 * (1 - sq), 1.25 * (1 + sq * 0.5));
        const pop = easeBack(landT / 0.3);
        decal.scale.setScalar(0.4 + 0.6 * smooth(0, 0.12, landT));
        rim.scale.set(0.55 * pop * (1 - 0.4 * rem) + 1e-3, 0.5 * pop * (1 - rem) + 1e-3, 0.55 * pop * (1 - 0.4 * rem) + 1e-3);
        cm.opacity = 1 - rem;
        p.v.r = 0.62 * (1 - rem); updateVoids();
        const heat = Math.max(0, (1 - smooth(0, 6, landT) * 0.45) * (1 - rem));
        gm.emissiveIntensity = (0.75 + 0.25 * Math.sin(t * 3.3) + 0.1 * Math.sin(t * 11) + 0.6 * night) * heat + 0.05;
        h.position.copy(rock.position); h.scale.setScalar(1.8 + 0.2 * Math.sin(t * 3)); h.material.opacity = (0.45 + 0.1 * Math.sin(t * 4)) * heat;
        smoke -= dt;
        if (smoke < 0 && rem < 0.5) {
          smoke = r2(0.1, 0.2);
          dust.emit({ x: wp.x + r2(-0.15, 0.15), y: R0 * 0.8, z: wp.z + r2(-0.15, 0.15), vx: r2(-0.15, 0.15) + 0.15, vy: r2(0.5, 0.9), vz: r2(-0.15, 0.15), drag: 0.8, g: -0.2, life: r2(1.3, 1.9), s0: 0.14, s1: r2(0.45, 0.6), col: 0x7a7080, a: 0.45 });
          if (Math.random() < 0.4) sparks.emit({ x: wp.x + r2(-0.2, 0.2), y: R0 * 0.7, z: wp.z + r2(-0.2, 0.2), vy: r2(0.6, 1.4), vx: r2(-0.3, 0.3), vz: r2(-0.3, 0.3), drag: 1, life: r2(0.5, 0.9), s0: 0.1, s1: 0.01, col: 0xff8a30 });
        }
      };
      p.onRemove = () => { voids.delete(p.v); updateVoids(); };
    },
    // A bright wrapped present: play() drops it from the sky under a little parachute; it lands with a squishy bounce,
    // the chute flops away, then it hops now and then to beg for a stomp. remove() pops it in a burst of confetti.
    giftbox(p) {
      p.noPop = true; p.playLen = 1e9; p.removeLen = 0.32; p.playDelay = 0;
      const wp = p.root.position;
      const box = mesh(PG.gift, clay), chute = new THREE.Group(), cm = mesh(PG.chute, clay);
      chute.add(cm); chute.position.y = 0.6;
      const drop = new THREE.Group(); drop.add(box, chute); drop.visible = false;
      p.body.add(drop);
      p.body.scale.setScalar(1.1);
      p.root.rotation.y = p.opts.ry ?? r2(-0.5, 0.5);
      const mk = marker(p, 0x1d3a10, null);
      let landed = false, landT = 0, chuteOff = 0, cdx = r2(-1, 1);
      p.api_extra = { get landed() { return landed; } };
      p.tick = (dt, t, pt) => {
        if (p.removing) {                                     // pop!
          const r = p.removing, k = r < 0.1 ? 1 + 0.3 * smooth(0, 0.1, r) : 1.3 * (1 - smooth(0.1, 0.3, r));
          p.body.scale.set(1.1 * k, 1.1 * k * (r < 0.1 ? 0.9 : 1.1), 1.1 * k);
          mk.m.material.opacity *= 0.8;
          return;
        }
        if (pt < 0 && !landed) { mk.m.material.opacity = 0.1 * smooth(0, 0.3, p.age); mk.m.scale.setScalar(0.7); return; }
        if (!landed) {
          drop.visible = true;
          let y;
          if (pt < 0.3) y = 7.5 - 20 * pt * pt;               // free fall, then the chute pops open
          else y = 5.7 * (1 - smooth(0, 1, (pt - 0.3) / 1.2) * 0.35 - (pt - 0.3) / 1.2 * 0.65);
          y = Math.max(0, y);
          const open = easeBack((pt - 0.22) / 0.35);
          chute.scale.set(Math.max(0.05, open), Math.max(0.05, open) * (1 + 0.08 * Math.sin(t * 6)), Math.max(0.05, open));
          drop.position.y = y;
          drop.rotation.z = Math.sin(t * 2.6) * 0.16 * Math.min(1, y / 2); drop.rotation.x = Math.sin(t * 2.1 + 1) * 0.1 * Math.min(1, y / 2);
          mk.m.material.opacity = 0.12 + 0.4 * (1 - y / 7.5); mk.m.scale.setScalar(0.6 + 0.4 * (1 - y / 7.5));
          if (y <= 0) {
            landed = true; landT = 0;
            impact(wp.x, wp.z, 0.6, 0.8);
            puffRing(wp.x, wp.z, 0.45, 10);
            for (let i = 0; i < 18; i++) sparks.emit({ x: wp.x + r2(-0.3, 0.3), y: r2(0.2, 0.6), z: wp.z + r2(-0.3, 0.3), vx: r2(-1.5, 1.5), vy: r2(1, 3), vz: r2(-1.5, 1.5), g: 3, drag: 1.5, life: r2(0.5, 1), s0: r2(0.12, 0.2), s1: 0.02, col: CONFETTI[i % 6] });
            p.opts.onLand?.(wp.x, wp.z);
          }
          return;
        }
        landT += dt;
        drop.rotation.x *= 0.85; drop.rotation.z *= 0.85; drop.position.y = 0;
        // the chute flops over to one side and shrinks away
        chuteOff = Math.min(1, chuteOff + dt * 1.6);
        chute.rotation.z = cdx * 1.3 * smooth(0, 0.6, chuteOff); chute.position.set(cdx * 0.5 * chuteOff, 0.6 - 0.45 * chuteOff, 0);
        chute.scale.setScalar(Math.max(0.001, 1 - smooth(0.4, 1, chuteOff)));
        chute.visible = chuteOff < 1;
        mk.m.material.opacity = 0.32;
        const sq = Math.exp(-landT * 6) * Math.sin(landT * 24) * 0.28;
        const ph = (landT + 0.6) % 1.8, hop = landT > 1 && ph < 0.3 ? Math.sin(ph / 0.3 * Math.PI) : 0;
        box.position.y = hop * 0.14; box.rotation.z = Math.sin(t * 10) * 0.06 * hop;
        box.scale.set(1 + sq * 0.6 - hop * 0.05, 1 - sq + hop * 0.1, 1 + sq * 0.6 - hop * 0.05);
        if (Math.random() < dt * 3) sparks.emit({ x: wp.x + r2(-0.35, 0.35), y: r2(0.3, 0.8), z: wp.z + r2(-0.3, 0.3), vy: r2(0.3, 0.8), drag: 1, life: r2(0.5, 0.9), s0: r2(0.1, 0.16), s1: 0.01, col: 0xfff0a0 });
      };
      p.onRemoveStart = () => {
        const y = landed ? 0.35 : drop.position.y + 0.3;
        for (let i = 0; i < 36; i++) { const a = r2(0, 6.28), sp = r2(1, 3.5); sparks.emit({ x: wp.x, y, z: wp.z, vx: Math.cos(a) * sp, vy: r2(2, 5), vz: Math.sin(a) * sp, g: 5, drag: 1.2, life: r2(0.6, 1.2), s0: r2(0.14, 0.24), s1: 0.03, col: CONFETTI[i % 6] }); }
        puffRing(wp.x, wp.z, 0.5, 10, 0xfff4e0, y * 0.5);
      };
    },
    // A little bone shrine with candles and a floating, softly glowing skull. play(): it flashes and sprays sparkles.
    shrine(p) {
      const sm = skullMat.clone(), fm = vcGlow(), em = vcGlow();
      em.color.setRGB(0.3, 0.3, 0.3); fm.color.setRGB(0.6, 0.6, 0.6);
      const base = mesh(PG.shrine, clay), flames = mesh(PG.shrineFlames, fm, false);
      const skull = new THREE.Group(), sk = mesh(PG.skull, sm), eyes = mesh(PG.skullEyes, em, false);
      for (const o of [flames, sk, eyes]) o.userData.ownMat = true;
      skull.add(sk, eyes); skull.position.set(0, 0.6, -0.02); skull.scale.setScalar(1.75);
      const hs = halo(0x9affd8, 1.5), hf = halo(0xffb84a, 1.6);
      hs.position.set(0, 0.8, 0); hf.position.set(0, 0.62, -0.05);
      p.body.add(base, flames, skull, hs, hf);
      p.body.scale.setScalar(1.15);
      p.root.rotation.y = p.opts.ry ?? r2(-0.35, 0.35);
      const wp = p.root.position;
      p.tick = (dt, t, pt) => {
        const fl = pt >= 0 ? Math.exp(-pt * 3) : 0, kick = pt >= 0 && pt < 0.5 ? Math.sin(pt / 0.5 * Math.PI) : 0;
        skull.position.y = 0.6 + 0.035 * Math.sin(t * 2.2) + 0.25 * kick;
        skull.rotation.set(0.1 * Math.sin(t * 1.3), 0.35 * Math.sin(t * 0.9) + (pt >= 0 ? pt * 12 * fl : 0), 0.06 * Math.sin(t * 1.7));
        const flick = 1 + 0.12 * Math.sin(t * 17) + 0.08 * Math.sin(t * 29);
        fm.emissiveIntensity = (0.8 + 0.8 * night) * flick + 1.5 * fl;
        em.emissiveIntensity = 0.75 + 0.2 * Math.sin(t * 2.5) + 0.5 * night + 2 * fl;
        sm.emissiveIntensity = 0.1 + 0.08 * Math.sin(t * 2.5) + 1.4 * fl;
        hs.position.y = skull.position.y + 0.15;
        hs.material.opacity = 0.35 + 0.1 * Math.sin(t * 2.5) + 0.6 * fl; hs.scale.setScalar(1.5 + 1.8 * fl);
        hf.material.opacity = (0.25 + 0.35 * night) * flick;
        const sq = pt >= 0 && pt < 0.6 ? Math.exp(-pt * 7) * Math.sin(pt * 26) * 0.16 : 0;
        p.body.scale.set(1.15 * (1 - sq * 0.5), 1.15 * (1 + sq), 1.15 * (1 - sq * 0.5));
        if (pt >= 0 && pt < 0.9 && Math.random() < dt * 40) {
          const a = t * 9 + r2(0, 0.6), r = 0.25 + pt * 0.5;
          sparks.emit({ x: wp.x + Math.cos(a) * r, y: 0.3 + pt * 0.9 + r2(0, 0.3), z: wp.z + Math.sin(a) * r, vx: Math.cos(a) * 0.6, vy: r2(1, 2.2), vz: Math.sin(a) * 0.6, drag: 1.5, g: -0.3, life: r2(0.6, 1.1), s0: r2(0.14, 0.24), s1: 0.02, col: Math.random() < 0.6 ? 0x9affd8 : 0xffe08a });
        }
        if (pt < 0 && Math.random() < dt * 1.5) sparks.emit({ x: wp.x + r2(-0.1, 0.1), y: skull.position.y * 1.15 + 0.2, z: wp.z + r2(-0.1, 0.1), vy: r2(0.2, 0.5), drag: 1, life: 1, s0: 0.1, s1: 0.01, col: 0x9affd8 });
      };
      p.onPlay = () => {
        puffRing(wp.x, wp.z, 0.55, 12, 0xe8fff4);
        for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283; sparks.emit({ x: wp.x, y: 0.9, z: wp.z, vx: Math.cos(a) * 2.5, vy: r2(0.5, 1.5), vz: Math.sin(a) * 2.5, drag: 2, life: r2(0.5, 0.8), s0: 0.2, s1: 0.02, col: i % 2 ? 0x9affd8 : 0xfff2c0 }); }
        impact(wp.x, wp.z, 0.6, 0.6);
      };
    },
  });

  function spawnProp(kind, x, z, opts = {}) {
    const make = PROP_KINDS[kind];
    if (!make) throw new Error('world.spawnProp: unknown kind ' + kind);
    const rootP = new THREE.Group(); rootP.position.set(x, 0, z);
    rootP.rotation.y = opts.ry ?? (kind === 'gnome' ? (x > 0 ? -1.75 : 1.75) : kind === 'chest' ? r2(-0.3, 0.3) : r2(0, 6.28));
    const pop = new THREE.Group(), body = new THREE.Group();
    pop.add(body); rootP.add(pop); root.add(rootP);
    const p = { kind, root: rootP, pop, body, age: 0, pt: -1, removing: 0, tick: null, s: opts.scale ?? 1, opts,
      playLen: { lava: 2.4, geyser: 2.2, chest: 1e9 }[kind] ?? 1.2, removeLen: 0.36, playDelay: null };
    make(p);
    props.add(p);
    if (!p.noPop) { burst(x, z, 10, 1.1); puffRing(x, z, 0.5, 10); }
    p.api = {
      root: rootP,
      play() { if (p.removing) return; p.pend = Math.max(1e-4, (p.playDelay ?? (p.noPop ? 0.3 : 0.42)) - p.age); },   // waits for the pop-in
      remove() { if (!p.removing) { p.removing = 1e-4; p.onRemoveStart?.(); } },
      get playing() { return p.pt >= 0 || p.pend > 0; },
    };
    if (p.api_extra) Object.defineProperties(p.api, Object.getOwnPropertyDescriptors(p.api_extra));
    return p.api;
  }
  function updateProps(dt) {
    for (const p of props) {
      p.age += dt;
      if (p.pend > 0 && (p.pend -= dt) <= 0) { p.pend = 0; p.pt = 0; p.onPlay?.(); }
      if (p.pt >= 0) { p.pt += dt; if (p.pt > p.playLen) p.pt = -1; }
      p.tick?.(dt, T, p.pt);
      let s = p.s;
      if (!p.noPop) {                                         // pop out of the ground with squash and stretch
        const a = p.age, rise = easeBack(a / 0.4);
        const w = a < 0.4 ? 0 : Math.exp(-(a - 0.4) * 6) * Math.sin((a - 0.4) * 20) * 0.18;
        p.pop.position.y = -0.6 * (1 - Math.min(1, rise));
        p.pop.scale.set(s * (1 - w * 0.5) * Math.min(1, 0.4 + rise), s * (1 + w) * Math.max(0.01, rise), s * (1 - w * 0.5) * Math.min(1, 0.4 + rise));
      }
      if (p.removing) {
        p.removing += dt;
        const r = p.removing, k = r < 0.08 ? 1 + r / 0.08 * 0.15 : 1.15 * Math.max(0, 1 - (r - 0.08) / 0.27);
        if (!p.noPop) p.pop.scale.set(s * k, s * k * (r < 0.08 ? 1.1 : 0.8), s * k);
        if (r > p.removeLen) { p.onRemove?.(); root.remove(p.root); disposeTree(p.root); props.delete(p); }
      }
    }
  }

  // ================================================================ v5: the treasure hoard
  // An open clay chest overflowing with gold: a coin heap (one mesh with a painted coin colour + normal map), a coin dome
  // inside the chest, ~240 loose instanced coins, coin stacks, three gems, a crown, a goblet and gold bars.
  // setAmount(k) sinks the heap and pops coins and items away from the top down (at 0 the chest stands empty);
  // take() jiggles the pile and flips a coin out; give() makes the whole hoard hop happily with a sparkle burst.
  const hoard = (() => {
    const CZ = -0.16, CH = 0.42, FLOOR = 0.13, LID_OPEN = -1.95;   // chest centre z (local), rim height, inner floor, lid angle
    const grp = new THREE.Group(); grp.name = 'hoard'; grp.position.set(HOARD.x, 0, HOARD.z); root.add(grp);
    const bob = new THREE.Group(); grp.add(bob);                     // squash / hop pivot at the base
    const RH = mulberry32(606), rh = (a, b) => a + RH() * (b - a);
    // ---- textures: overlapping coins painted as a height field -> colour (dark gaps, bright rims) + normal map
    const coinTex = (() => {
      const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
      const g = c.getContext('2d'); g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, S, S);
      const wrap = draw => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); draw(); g.restore(); } };
      for (let i = 0; i < 78; i++) {
        const x = rh(0, S), y = rh(0, S), rad = rh(15, 20), sx = rh(0.6, 1), rot = rh(0, 6.28), v = rh(125, 175) | 0;
        wrap(() => {
          g.save(); g.translate(x, y); g.rotate(rot); g.scale(1, sx);
          g.fillStyle = 'rgba(0,0,0,0.6)'; g.beginPath(); g.arc(1.5, 2.5, rad + 3.5, 0, 7); g.fill();
          const gr = g.createLinearGradient(-rad, -rad, rad, rad);
          gr.addColorStop(0, `rgb(${v + 45},${v + 45},${v + 45})`); gr.addColorStop(1, `rgb(${v - 35},${v - 35},${v - 35})`);
          g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rad, 0, 7); g.fill();
          g.strokeStyle = `rgb(${Math.min(255, v + 85)},${Math.min(255, v + 85)},${Math.min(255, v + 85)})`; g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, rad - 1.6, 0, 7); g.stroke();
          g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, rad * 0.66, 0, 7); g.stroke();
          g.restore();
        });
      }
      const src = g.getImageData(0, 0, S, S).data;
      const mk = () => { const cc = document.createElement('canvas'); cc.width = cc.height = S; const cg = cc.getContext('2d'); return [cc, cg, cg.createImageData(S, S)]; };
      const [mc, mg, md] = mk(), [nc, ng, nd] = mk();
      const Hh = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const i = (y * S + x) * 4, h = Hh(x, y);
        md.data[i] = md.data[i + 1] = md.data[i + 2] = Math.min(255, (0.26 + 0.9 * h) * 255); md.data[i + 3] = 255;
        const dx = (Hh(x + 1, y) - Hh(x - 1, y)) * 2.2, dy = (Hh(x, y + 1) - Hh(x, y - 1)) * 2.2, l = Math.hypot(dx, dy, 1);
        nd.data[i] = (-dx / l * 0.5 + 0.5) * 255; nd.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; nd.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; nd.data[i + 3] = 255;
      }
      mg.putImageData(md, 0, 0); ng.putImageData(nd, 0, 0);
      const map = new THREE.CanvasTexture(mc), nrm = new THREE.CanvasTexture(nc);
      map.colorSpace = THREE.SRGBColorSpace; nrm.colorSpace = THREE.NoColorSpace;
      for (const t of [map, nrm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
      return { map, nrm };
    })();
    // ---- materials: glossy toy gold (own env map so it can shine more than the matte clay world)
    const goldP = { metalness: 0.75, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.15, envMap: envTex, envMapIntensity: 1, emissive: 0xff8a00, emissiveIntensity: 0.04 };
    const goldM = new THREE.MeshPhysicalMaterial({ color: 0xe9a40e, ...goldP });
    const pileM = new THREE.MeshPhysicalMaterial({ color: 0xe39c0c, map: coinTex.map, normalMap: coinTex.nrm, normalScale: new THREE.Vector2(1.1, -1.1), ...goldP, roughness: 0.5, clearcoat: 0.15 });
    const coinM = new THREE.MeshPhysicalMaterial({ color: 0xdcdcdc, ...goldP, metalness: 0.55, roughness: 0.45, clearcoat: 0.15 });
    const jewelM = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.1, clearcoat: 1, envMap: envTex, envMapIntensity: 1.6 });
    const golds = [goldM, pileM, coinM];
    const msh = (geo, mat) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = true; return o; };
    const propGroup = P => { const g = new THREE.Group(); if (P.body) g.add(msh(boxUV(P.body.clone(), 0.5), clay)); if (P.gold) g.add(msh(P.gold, goldM)); if (P.jewel) g.add(msh(P.jewel, jewelM)); return g; };
    // ---- the chest with its open lid (hinge on the back top edge)
    const chest = propGroup(G.hoard_chest); chest.position.z = CZ; bob.add(chest);
    const lid = propGroup(G.hoard_lid); lid.position.set(0, CH, -0.28); lid.rotation.x = LID_OPEN; chest.add(lid);
    // ---- the coin heap around the chest (a height field) and the coin dome inside it
    const blobH = (x, z, cx, cz, rx, rz, h) => { const d = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2; return d < 1 ? h * Math.pow(1 - d, 0.7) : 0; };
    const inChest = (x, z, pad = 0) => Math.abs(x) < 0.43 + pad && z > CZ - 0.255 - pad && z < CZ + 0.255 + pad;
    const heapH = (x, z) => {
      let h = Math.max(blobH(x, z, 0, 0.3, 0.76, 0.55, 0.27), blobH(x, z, -0.6, -0.3, 0.33, 0.34, 0.16), blobH(x, z, 0.6, -0.08, 0.35, 0.38, 0.21), blobH(x, z, 0.18, -0.62, 0.3, 0.2, 0.07));
      if (h > 0) h += 0.022 * (vnoise(x * 11 + 3, z * 11) - 0.5) * smooth(0, 0.06, h);
      return inChest(x, z) ? Math.min(h, 0.1) : h;
    };
    const domeH = (x, z) => 0.3 + 0.18 * Math.max(0, 1 - (x / 0.44) ** 2) * Math.max(0, 1 - ((z - CZ) / 0.27) ** 2) + 0.02 * (vnoise(x * 12, z * 12 + 5) - 0.5);
    const heapGeo = (() => {
      const NR = 28, NA = 76, pos = [0, heapH(0, 0), 0], idx = [];
      for (let i = 1; i <= NR; i++) for (let j = 0; j < NA; j++) {
        const r = 0.95 * i / NR, a = j / NA * 6.2832, x = Math.cos(a) * r, z = Math.sin(a) * r, h = heapH(x, z);
        pos.push(x, h > 0.002 ? h : -0.03, z);
      }
      for (let j = 0; j < NA; j++) idx.push(0, 1 + (j + 1) % NA, 1 + j);
      for (let i = 1; i < NR; i++) for (let j = 0; j < NA; j++) {
        const a = 1 + (i - 1) * NA + j, b = 1 + (i - 1) * NA + (j + 1) % NA;
        idx.push(a, b, a + NA, b, b + NA, a + NA);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const uv = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / 0.5, pos[i + 2] / 0.5);
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return g;
    })();
    const heap = msh(heapGeo, pileM); bob.add(heap);
    const domeGeo = new THREE.PlaneGeometry(0.84, 0.5, 20, 12).rotateX(-Math.PI / 2).translate(0, 0, CZ);
    { const p = domeGeo.attributes.position, uv = domeGeo.attributes.uv; for (let i = 0; i < p.count; i++) { p.setY(i, domeH(p.getX(i), p.getZ(i))); uv.setXY(i, p.getX(i) / 0.5 + 0.3, p.getZ(i) / 0.5); } domeGeo.computeVertexNormals(); }
    const dome = msh(domeGeo, pileM); dome.position.y = FLOOR; bob.add(dome);
    // ---- loose coins: on the heap ('g'), on the dome ('d'), lying flat on the grass ('f') and in little stacks ('s')
    const coinL = [];
    const near = (x, z, d) => coinL.some(c => (c.s === 'g' || c.s === 'd' || c.s === 'f') && (c.x - x) ** 2 + (c.z - z) ** 2 < d * d);
    const nrmAt = (fn, x, z) => { const e = 0.03; return new THREE.Vector3(-(fn(x + e, z) - fn(x - e, z)) / (2 * e), 1, -(fn(x, z + e) - fn(x, z - e)) / (2 * e)).normalize(); };
    const UP = new THREE.Vector3(0, 1, 0), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    const coinQ = (n, tilt) => qa.setFromUnitVectors(UP, n).multiply(qb.setFromEuler(e.set(rh(-tilt, tilt), rh(0, 6.28), rh(-tilt, tilt)))).clone();
    for (let t = 0, n = 0; t < 4000 && n < 115; t++) {
      const a = rh(0, 6.2832), r = Math.sqrt(RH()) * 0.92, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (inChest(x, z, 0.06)) continue;
      const h = heapH(x, z);
      if (h < 0.03 || near(x, z, 0.09)) continue;
      const hn = h / 0.42;
      coinL.push({ s: 'g', x, z, q: coinQ(nrmAt(heapH, x, z), 0.45), th: 0.04 + 0.9 * clamp01(0.65 * hn + 0.35 * RH()) }); n++;
    }
    for (let t = 0, n = 0; t < 3000 && n < 44; t++) {
      const x = rh(-0.37, 0.37), z = CZ + rh(-0.2, 0.2);
      if (near(x, z, 0.08)) continue;
      coinL.push({ s: 'd', x, z, q: coinQ(nrmAt(domeH, x, z), 0.5), th: 0.3 + 0.66 * clamp01(0.5 * (domeH(x, z) - 0.3) / 0.18 + 0.5 * RH()) }); n++;
    }
    for (let i = 0; i < 9; i++) {                    // a little cascade of coins spilling over the front rim
      const u = i / 8, x = 0.2 + 0.12 * Math.sin(i * 2.3) + 0.05 * u, y = 0.44 - u * 0.2;
      coinL.push({ s: 'w', x, z: CZ + 0.3 + 0.02 * u, y, q: coinQ(new THREE.Vector3(0, 0.6, 1).normalize(), 0.5), th: 0.72 + 0.25 * (1 - u) });
    }
    for (let t = 0, n = 0; t < 2000 && n < 16; t++) {
      const a = rh(0, 6.2832), r = rh(0.55, 0.97), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (heapH(x, z) > 0.004 || inChest(x, z, 0.1) || z < CZ - 0.5 || near(x, z, 0.12)) continue;
      coinL.push({ s: 'f', x, z, y: 0.011, q: coinQ(UP, 0.08), th: 0.02 + 0.22 * RH() }); n++;
    }
    [[0.8, 0.42, 6], [-0.84, 0.3, 4], [-0.26, 0.86, 3]].forEach(([x, z, n], k) => {
      for (let i = 0; i < n; i++) coinL.push({ s: 's', x: x + rh(-0.008, 0.008), z: z + rh(-0.008, 0.008), y: 0.011 + i * 0.021, q: coinQ(UP, 0.05), th: 0.06 + (0.12 + 0.22 * k) * 0 + 0.55 * (i + 1) / n * (1 - 0.25 * k) });
    });
    const coinGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.02, 18);
    const coinIM = new THREE.InstancedMesh(coinGeo, coinM, coinL.length);
    coinIM.castShadow = coinIM.receiveShadow = true; coinIM.frustumCulled = false;
    const coinCols = ['#ffcc1a', '#ffc010', '#ffd630', '#f8b80c', '#ffdb44'].map(h => new THREE.Color(h));
    coinL.forEach((c, i) => { coinIM.setColorAt(i, coinCols[(RH() * coinCols.length) | 0]); c.vis = 1; c.px = c.x; c.py = 0; c.pz = c.z; });
    bob.add(coinIM);
    // ---- gems, crown, goblet, gold bars
    const gemGeo = (() => {
      const a = new THREE.CylinderGeometry(0.48, 1, 0.42, 8, 1).translate(0, 0.21, 0).toNonIndexed();
      const b = new THREE.ConeGeometry(1, 0.85, 8, 1).rotateX(Math.PI).translate(0, -0.425, 0).toNonIndexed();
      const g = mergeGeometries([a, b]); g.computeVertexNormals(); return g;
    })();
    const gemMat = col => new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.12, metalness: 0.15, clearcoat: 1, flatShading: true, envMap: envTex, envMapIntensity: 1.5, emissive: col, emissiveIntensity: 0.06 });
    const gemMats = [];
    const items = [];
    const addItem = (o, x, z, s, th, surf, yo, rot, col) => { o.scale.setScalar(s); o.rotation.copy(rot); bob.add(o); items.push({ o, x, z, s, th, surf, yo, col, vis: 1, t: 1 }); };
    const gem = (col, x, z, th, surf, rot) => { const m = gemMat(col); gemMats.push(m); const o = new THREE.Group(); o.add(msh(gemGeo, m)); addItem(o, x, z, 0.115, th, surf, 0.035, rot, col); };
    gem(0x1238e8, 0.6, -0.04, 0.84, 'g', new THREE.Euler(0.4, 0.4, -0.3));       // sapphire (goes first)
    gem(0x05a84c, 0.2, CZ + 0.05, 0.62, 'd', new THREE.Euler(0.45, -0.3, 0.2));     // emerald
    gem(0xc8001e, -0.27, 0.42, 0.42, 'g', new THREE.Euler(0.5, 0.2, 0.15));        // ruby
    addItem(propGroup(G.hoard_crown), -0.16, CZ + 0.03, 1.15, 0.24, 'd', -0.012, new THREE.Euler(0.3, 0.5, -0.22), 0xffd35a);
    addItem(propGroup(G.hoard_goblet), -0.6, 0.5, 1.1, 0.12, 'g', -0.01, new THREE.Euler(0.06, 0.5, 0.1), 0xffd35a);
    const bars = new THREE.Group();                  // three gold bars in a little pyramid (one merged mesh)
    bars.add(msh(mergeGeometries([[0, 0, -0.055, 0], [0, 0, 0.055, 0], [0, 0.068, 0, 0.12]].map(([x, y, z, ry]) => G.hoard_bar.gold.clone().rotateY(ry).translate(x, y, z))), goldM));
    addItem(bars, -0.7, 0.02, 1.15, 0.3, 'g', -0.01, new THREE.Euler(0, 0.55, 0.06), 0xffd35a);
    // ---- glints: twinkling star sprites, a warm halo and a gentle golden light (night)
    const starTex = canvasTex(64, 64, g => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.15, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      g.fillStyle = '#fff'; g.beginPath();
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2, b = a + Math.PI / 4; g.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31); g.quadraticCurveTo(32 + Math.cos(b) * 4, 32 + Math.sin(b) * 4, 32 + Math.cos(a + Math.PI / 2) * 31, 32 + Math.sin(a + Math.PI / 2) * 31); }
      g.fill();
    });
    const stars = Array.from({ length: PHONE ? 6 : 8 }, (_, i) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: 0xfff0b0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
      sp.scale.setScalar(0.001); sp.renderOrder = 5; bob.add(sp);
      return { sp, t: -i * 0.3 - rh(0, 0.3), life: 0.8, s: 0.2, spin: 1 };
    });
    const haloH = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffc35a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    haloH.position.set(0, 0.45, 0.05); haloH.scale.set(3.2, 2.4, 1); grp.add(haloH);
    const lightH = new THREE.PointLight(0xffb850, 0, 3.6, 1.6); lightH.position.set(0, 1.05, 0.4); grp.add(lightH);
    // ---- state
    let K = 1, Kt = 1, dirty = true, sq = 0, sqv = 0, hopT = 9, lidA = 0, lidV = 0, flash = 0;
    const kgOf = k => Math.pow(k, 0.75);
    const surfY = (it, kg, kd) => it.surf === 'd' ? FLOOR + domeH(it.x, it.z) * kd : heapH(it.x, it.z) * kg;
    const topLocal = out => {
      const kg = kgOf(K), yd = FLOOR + (K > 0.01 ? domeH(0, CZ) * K : 0.005), yh = heapH(0, 0.3) * kg;
      return yh > yd ? out.set(0, yh + 0.02, 0.3 * (0.5 + 0.5 * kg)) : out.set(0, yd + 0.02, CZ);
    };
    const pickGlint = st => {                        // a random visible coin or item for a star to sit on
      for (let k = 0; k < 8; k++) {
        if (RH() < 0.25 && items.length) { const it = items[(RH() * items.length) | 0]; if (it.vis) { st.sp.position.set(it.o.position.x, it.o.position.y + 0.06, it.o.position.z + 0.04); return true; } continue; }
        const c = coinL[(RH() * coinL.length) | 0];
        if (c.vis > 0.5) { st.sp.position.set(c.px, c.py + 0.035, c.pz + 0.035); return true; }
      }
      return false;
    };
    const burstAt = (x, y, z, n, cols, sp = 1.4) => {
      for (let i = 0; i < n; i++) sparks.emit({ x: x + r2(-0.08, 0.08), y, z: z + r2(-0.08, 0.08), vx: r2(-sp, sp), vy: r2(1.2, 3.2), vz: r2(-sp, sp), g: 3.5, drag: 1.8, life: r2(0.45, 0.85), s0: r2(0.12, 0.2), s1: 0.02, col: cols[i % cols.length] });
    };
    const GOLDSP = [0xffd35a, 0xfff4c0, 0xffb830];
    function layout() {
      const kg = kgOf(K), kd = K, sxz = 0.5 + 0.5 * kg;            // the heap sinks and pulls in toward the chest
      heap.visible = kg > 0.01; heap.scale.set(sxz, Math.max(0.01, kg), sxz);
      { const [ax, az, as] = aoList[aoHoard], k = as * (0.6 + 0.4 * kg); m4.compose(pv.set(ax, 0.004, az), q.identity(), sv.set(k, 1, k * 0.85)); aoMesh.setMatrixAt(aoHoard, m4); aoMesh.instanceMatrix.needsUpdate = true; }
      dome.visible = kd > 0.01; dome.scale.y = Math.max(0.01, kd);
      coinL.forEach((c, i) => {
        const v = clamp01((K - c.th) / 0.06);
        c.vis = v;
        c.px = c.s === 'g' ? c.x * sxz : c.x; c.pz = c.s === 'g' ? c.z * sxz : c.z;
        c.py = c.s === 'g' ? heapH(c.x, c.z) * kg + 0.004 : c.s === 'd' ? FLOOR + domeH(c.x, c.z) * kd + 0.004 : c.s === 'w' ? Math.max(c.y, heapH(c.x, c.z) * kg) : c.y;
        const k = v <= 0 ? 0 : smooth(0, 1, v) * (1 + 0.25 * Math.sin(v * Math.PI));
        m4.compose(pv.set(c.px, c.py, c.pz), c.q, sv.set(k, k, k)); coinIM.setMatrixAt(i, m4);
      });
      coinIM.instanceMatrix.needsUpdate = true;
      for (const it of items) {
        const want = K > it.th ? 1 : 0;
        if (want !== it.vis) {
          it.vis = want; it.t = 0;
          const wp = it.o.position;
          burstAt(grp.position.x + wp.x, wp.y + 0.1, grp.position.z + wp.z, want ? 8 : 14, [it.col, 0xffffff, 0xfff0a0], want ? 0.8 : 1.3);
        }
        const f = it.surf === 'g' ? sxz : 1;
        it.o.position.set(it.x * f, surfY(it, kg, kd) + it.yo, it.z * f);
      }
    }
    function jiggle(k) { sqv += 3.2 * k; lidV += 2.2 * k; }
    function update(dt) {
      if (Math.abs(Kt - K) > 1e-4) { K += (Kt - K) * Math.min(1, dt * 5); if (Math.abs(Kt - K) < 0.003) K = Kt; dirty = true; }
      if (dirty) { layout(); dirty = false; }
      // squash spring, happy hop, lid flap
      if (hopT < 0.34) {
        hopT += dt;
        if (hopT >= 0.34) {                          // landing: squash, lid flap, a soft ring of puffs around the pile
          sqv += 5.5; lidV += 7;
          for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283 + r2(-0.2, 0.2); dust.emit({ x: grp.position.x + Math.cos(a) * 0.95, y: 0.06, z: grp.position.z + Math.sin(a) * 0.9, vx: Math.cos(a) * r2(1, 1.8), vz: Math.sin(a) * r2(1, 1.8), vy: r2(0.2, 0.7), drag: 3.5, g: -0.3, life: r2(0.5, 0.8), s0: 0.12, s1: r2(0.26, 0.36), col: 0xfff0c8, a: 0.7 }); }
        }
      }
      const hop = hopT < 0.34 ? Math.sin(Math.PI * hopT / 0.34) * 0.2 : 0;
      sqv += (-sq * 240 - sqv * 8.5) * dt; sq += sqv * dt;
      const s = Math.max(-0.3, Math.min(0.35, sq + 0.008 * Math.sin(T * 2.3)));
      bob.position.y = hop;
      bob.scale.set(1 + 0.55 * s, 1 - s, 1 + 0.55 * s);
      lidV += (-lidA * 170 - lidV * 9) * dt; lidA += lidV * dt;
      lid.rotation.x = LID_OPEN + Math.max(-0.25, Math.min(0.9, lidA)) + 0.025 * Math.sin(T * 1.7);
      // items pop in / out
      for (const it of items) {
        if (it.t > 0.6) continue;
        it.t += dt;
        const u = it.t, k = it.vis ? easeBack(u / 0.4) : (u < 0.08 ? 1 + u / 0.08 * 0.35 : Math.max(0, 1.35 * (1 - (u - 0.08) / 0.17)));
        it.o.scale.setScalar(it.s * Math.max(0.0001, k));
        it.o.visible = k > 0.001;
      }
      // glow: day = a faint warm sheen, night = a soft golden glow and light
      flash = Math.max(0, flash - dt * 1.6);
      const gk = glowK, envK = clamp01(lit.env / 0.3);
      for (const m of golds) { m.emissiveIntensity = 0.04 + 0.2 * gk + 0.6 * flash; m.envMapIntensity = 0.35 + 0.65 * envK; }
      for (const m of gemMats) { m.emissiveIntensity = 0.06 + 0.5 * gk + 0.6 * flash; m.envMapIntensity = 0.5 + 1.0 * envK; }
      const fill = 0.25 + 0.75 * kgOf(K);
      haloH.material.opacity = (0.04 + 0.32 * gk) * fill * (0.9 + 0.1 * Math.sin(T * 2.1)) + 0.35 * flash;
      lightH.intensity = (2.0 * gk * fill) * (0.92 + 0.08 * Math.sin(T * 2.7)) + 2.5 * flash;
      // twinkling stars
      for (const st of stars) {
        st.t += dt;
        if (st.t >= st.life) {
          if (K < 0.02 || !pickGlint(st)) { st.t = -0.5; st.sp.scale.setScalar(0.001); continue; }
          st.t = -rh(0.05, 1.1) * (1.4 - gk * 0.6); st.life = rh(0.55, 0.95); st.s = rh(0.16, 0.28); st.spin = rh(-1.5, 1.5);
        }
        if (st.t < 0) { st.sp.scale.setScalar(0.001); continue; }
        const u = st.t / st.life, k = Math.sin(Math.PI * u) ** 2 * st.s * (1 + 0.4 * flash);
        st.sp.scale.setScalar(k + 0.001); st.sp.material.rotation = st.spin * u + 0.3;
        st.sp.material.opacity = 0.75 + 0.25 * gk;
      }
    }
    const tv = new THREE.Vector3();
    return {
      x: HOARD.x, z: HOARD.z, r: HOARD.r, root: grp,
      // k 0..1: how full the hoard is (animated; coins and gems pop away from the top down, the chest stays)
      setAmount(k) { Kt = clamp01(+k || 0); },
      get amount() { return Kt; },
      // world position of the top of the pile (no effects)
      top() { grp.updateMatrixWorld(); return grp.localToWorld(topLocal(new THREE.Vector3())); },
      // an enemy grabs loot: the pile jiggles, a coin flips out with a sparkle burst; returns the top of the pile (world)
      take() {
        sqv += 4.5; lidV += 3.5;
        grp.updateMatrixWorld();
        const wp = grp.localToWorld(topLocal(new THREE.Vector3()));
        if (K > 0.01) {
          const a = r2(-2.2, 2.2), sp = r2(0.5, 1.0);
          coins.emit({ x: wp.x, y: wp.y + 0.04, z: wp.z, vx: Math.sin(a) * sp, vz: Math.abs(Math.cos(a)) * sp * 0.8 + 0.25, vy: r2(3.6, 4.6), life: r2(1.0, 1.3), spin: r2(-16, 16), flat: 1 });
          burstAt(wp.x, wp.y + 0.05, wp.z, 12, GOLDSP, 1.1);
          flash = Math.max(flash, 0.35);
        } else puffRing(wp.x, wp.z, 0.3, 5, 0xe8d6b0, wp.y);
        return wp;
      },
      // loot comes back: a happy hop, lid flap and a sparkle burst
      give() {
        hopT = 0; sqv -= 3.5; lidV -= 4; flash = 1;
        const wp = grp.localToWorld(topLocal(tv.set(0, 0, 0)));
        for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283; sparks.emit({ x: wp.x + Math.cos(a) * 0.3, y: wp.y + 0.1, z: wp.z + Math.sin(a) * 0.3, vx: Math.cos(a) * r2(1.4, 2.4), vy: r2(1.5, 3.5), vz: Math.sin(a) * r2(1.4, 2.4), g: 3, drag: 1.6, life: r2(0.6, 1.1), s0: r2(0.15, 0.26), s1: 0.02, col: [0xffd35a, 0xffffff, 0xfff0a0, 0xffb0d0][i % 4] }); }
        for (const st of stars) st.t = st.life;            // every star re-twinkles right away
      },
      jiggle, update,
    };
  })();

  // ---- garden upgrades (v5: they guard the treasure hoard)
  // Fence pickets on an arc of radius 2.1 and the thorn hedge on an arc of 1.6 around HOARD, over the back and both sides
  // (angle a = 0 is straight behind the hoard, -z; +-2.57 rad reaches round to the front, which stays open as a gate).
  const FENCE_R = 2.1, HEDGE_R = 1.6, ARC = 2.57, NSLOT = 13;
  const fenceOrder = [6, 4, 8, 2, 10, 5, 7, 3, 9, 0, 1, 11, 12];   // back first, then the sides, the gate posts last
  const mkSlots = (geo, rad, jitter) => {
    const im = new THREE.InstancedMesh(geo, clay, NSLOT);
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
    const step = 2 * ARC * rad / (NSLOT - 1);
    const sl = [...Array(NSLOT).keys()].map(i => {
      const a = -ARC + 2 * ARC * i / (NSLOT - 1), rr = rad + r2(-jitter, jitter);
      return { x: HOARD.x + Math.sin(a) * rr, z: HOARD.z - Math.cos(a) * rr, ry: Math.PI - a + r2(-0.04, 0.04), sx: step * 1.06, target: 0, s: 1, k: 0, t: 0 };   // +z of the model faces outward
    });
    sl.forEach((s, i) => { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); });
    root.add(im);
    return { im, sl };
  };
  const fence = mkSlots(ev(G.picket), FENCE_R, 0.02), hedge = mkSlots(ev(G.hedge), HEDGE_R, 0.03);
  const single = (geo, x, z, ry, s) => { const m = mesh(geo, clay); m.position.set(x, 0, z); m.rotation.y = ry; m.scale.setScalar(0.001); m.visible = false; root.add(m); return { m, s, target: 0, k: 0, t: 0 }; };
  const SCARE = [HOARD.x - 1.3, HOARD.z + 0.02], GNOME = [HOARD.x + 1.28, HOARD.z + 0.08], SPRINK = [HOARD.x, HOARD.z + 1.22];
  const scareU = single(scareGeo, SCARE[0], SCARE[1], 0.45, 0.95);
  const sprinkU = single(ev(G.sprinkler), SPRINK[0], SPRINK[1], 0, 1.35);
  let gnomeH = null, sprayT = -1;
  const upg = { fence: 0, scare: false, thorns: 0, sprinkler: false, gnome: false };
  function setUpgrades(o = {}) {
    Object.assign(upg, o);
    const fr = Math.max(0, Math.min(3, upg.fence | 0)), nf = [0, 5, 9, 13][fr];
    fenceOrder.forEach((si, j) => { const s = fence.sl[si]; const tg = j < nf ? 1 : 0; if (tg && !s.target) s.t = -j * 0.06; s.target = tg; });
    const tr = Math.max(0, Math.min(2, upg.thorns | 0));
    hedge.sl.forEach((s, i) => { const tg = tr >= 2 || (tr === 1 && i % 2 === 0) ? 1 : 0; if (tg && !s.target) s.t = -Math.abs(i - 6) * 0.05; s.target = tg; s.s = tr >= 2 ? 1.15 : 1; });
    scareU.target = upg.scare ? 1 : 0; sprinkU.target = upg.sprinkler ? 1 : 0;
    if (upg.gnome && !gnomeH) gnomeH = spawnProp('gnome', GNOME[0], GNOME[1], { ry: 2.3 });      // beside the hoard, facing out to the back right
    if (!upg.gnome && gnomeH) { gnomeH.remove(); gnomeH = null; }
  }
  const popK = (it, dt) => {                       // 0 -> 1 with overshoot (time based), back to 0 quickly
    if (it.target) { it.t += dt; it.k = it.t < 0 ? 0 : easeBack(it.t / 0.45); } else { it.t = 0; it.k = Math.max(0, it.k - dt * 4); }
    return it.k;
  };
  function updateUpgrades(dt) {
    for (const set of [fence, hedge]) {
      let dirty = false;
      set.sl.forEach((s, i) => {
        if (!s.target && s.k === 0) return;
        const k = popK(s, dt) * s.s, w = s.target && s.t > 0.45 ? 0 : 0;
        const wob = set === hedge ? 1 + 0.03 * Math.sin(T * 2 + i) : 1;
        q.setFromEuler(e.set(0, s.ry, 0));
        m4.compose(pv.set(s.x, 0, s.z), q, sv.set(k * s.sx, k * wob + w, k)); set.im.setMatrixAt(i, m4); dirty = true;
      });
      if (dirty) set.im.instanceMatrix.needsUpdate = true;
      set.im.visible = dirty;
    }
    for (const it of [scareU, sprinkU]) {
      const k = popK(it, dt) * it.s;
      it.m.visible = k > 0.001; it.m.scale.set(k, k, k);
    }
    if (sprinkU.k > 0.5) {
      if (sprayT >= 0) {
        sprayT += dt;
        sprinkU.m.rotation.y += dt * 25;
        // a spinning fountain: drops fly out from the sprinkler and rain down on a ring around the hoard
        const n = Math.random() < 0.5 ? 4 : 3, spin = sprinkU.m.rotation.y;
        for (let i = 0; i < n; i++) {
          const a = spin * 0.37 + i / n * 6.283 + r2(-0.4, 0.4), rad = r2(1.35, 2.9), tt = r2(0.55, 0.9);
          const tx = HOARD.x + Math.sin(a) * rad, tz = HOARD.z - Math.cos(a) * rad, y0 = 0.42;
          drops.emit({ x: SPRINK[0], y: y0, z: SPRINK[1], vx: (tx - SPRINK[0]) / tt, vz: (tz - SPRINK[1]) / tt, vy: (0.02 - y0 + 5.5 * tt * tt) / tt, g: 11, life: tt + 0.3, s: r2(0.6, 1.2), flat: 0.2, spin: 0 });
        }
        if (Math.random() < dt * 14) { const a = r2(0, 6.283), rad = r2(1.4, 2.6); sparks.emit({ x: HOARD.x + Math.sin(a) * rad, y: 0.25, z: HOARD.z - Math.cos(a) * rad, vy: 0.5, drag: 1, life: 0.6, s0: 0.25, s1: 0.05, col: 0xbfefff }); }
        if (sprayT > 1.1) sprayT = -1;
      } else sprinkU.m.rotation.y += dt * 0.5;
    }
  }
  // splash impacts on a ring around the hoard (back, both back corners, front)
  function sprinklerBurst() { if (!upg.sprinkler) return; sprayT = 0; for (const a of [0, -1.6, 1.6, Math.PI]) impact(HOARD.x + Math.sin(a) * 1.9, HOARD.z - Math.cos(a) * 1.9, 1.1, 0.5); }

  // ---- extra lanterns (no point lights: emissive + halo only)
  const extraLanterns = [[7.35, 3.25], [-7.4, -4.3], [-1.78, 5.56], [1.8, 5.58]];      // v5: two lanterns light the way to the hoard
  {
    const parts = [], glows = [];
    for (const [x, z] of extraLanterns) { parts.push(boxUV(placed(G.lantern.body, x, z, { s: 0.85 }), 0.9)); glows.push(placed(G.lantern.glow, x, z, { s: 0.85 })); }
    const lm = new THREE.Mesh(mergeGeometries(parts), clay); lm.castShadow = lm.receiveShadow = true; root.add(lm);
    root.add(new THREE.Mesh(mergeGeometries(glows), glowMat));
    for (const [x, z] of extraLanterns) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffc46a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
      s.position.set(x, 0.9, z); s.scale.setScalar(1.7); root.add(s); halos.push(s);
    }
  }

  // ---- sky decor: clay clouds, floating islets, a hot-air balloon
  const skyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, normalMap: fp, normalScale: new THREE.Vector2(0.3, 0.3), emissive: 0xdde6f5, emissiveIntensity: 0.04 });
  const cloudDefs = [['cloud_a', -11.5, -1.5, -7, 1.5], ['cloud_b', 10.5, -1.0, -8.5, 1.4], ['cloud_c', 12.2, -2.2, -2.5, 1.3], ['cloud_a', -11.2, -3.0, 4, 1.2],
    ['cloud_b', 4.5, -2.5, -13, 1.8], ['cloud_c', -4, -1.6, -13.5, 1.6], ['cloud_b', 7.8, -3.1, 7, 1.4], ['cloud_c', -8, -2.7, 6.5, 1.3], ['cloud_a', -4.6, -6.6, 7.6, 1.5]];
  const cloudKinds = ['cloud_a', 'cloud_b', 'cloud_c'];
  const cloudIM = cloudKinds.map(k => { const im = new THREE.InstancedMesh(boxUV(G[k].body.clone(), 1.6), skyMat, cloudDefs.filter(d => d[0] === k).length); im.frustumCulled = false; root.add(im); return im; });
  for (const im of cloudIM) for (let i = 0; i < im.count; i++) im.setColorAt(i, col.setRGB(0.8, 0.82, 0.86));   // v4: soft, not glaring white
  const cloudSt = cloudDefs.map(([k, x, y, z, s]) => ({ im: cloudIM[cloudKinds.indexOf(k)], i: 0, x, y, z, s, ph: r2(0, 6.28), sp: r2(0.04, 0.08), ry: r2(-0.4, 0.4) }));
  { const cnt = [0, 0, 0]; for (const c of cloudSt) c.i = cnt[cloudIM.indexOf(c.im)]++; }
  const islets = [['islet_a', 11.2, -1.8, 1.2, 0.9], ['islet_b', -11.0, -2.4, -2.8, 0.9]].map(([k, x, y, z, s]) => {
    const m = new THREE.Mesh(boxUV(G[k].body.clone(), 0.9), clay); m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = r2(0, 6.28);
    root.add(m); return { m, y, ph: r2(0, 6.28) };
  });
  const balloon = new THREE.Mesh(boxUV(G.balloon.body.clone(), 0.9), clay); balloon.scale.setScalar(1.0); root.add(balloon);
  function updateSky(dt) {
    for (const c of cloudSt) {
      const x = c.x + Math.sin(T * c.sp + c.ph) * 1.2, y = c.y + Math.sin(T * 0.35 + c.ph) * 0.12;
      q.setFromEuler(e.set(0, c.ry + Math.sin(T * 0.05 + c.ph) * 0.1, 0));
      m4.compose(pv.set(x, y, c.z), q, sv.set(c.s, c.s * (1 + 0.02 * Math.sin(T * 0.8 + c.ph)), c.s)); c.im.setMatrixAt(c.i, m4);
    }
    for (const im of cloudIM) im.instanceMatrix.needsUpdate = true;
    for (const is of islets) { is.m.position.y = is.y + Math.sin(T * 0.6 + is.ph) * 0.15; is.m.rotation.y += dt * 0.03; }
    balloon.position.set(-6.2 + Math.sin(T * 0.03) * 1.8, -0.9 + Math.sin(T * 0.5) * 0.25, -12);
    balloon.rotation.set(Math.sin(T * 0.7) * 0.04, T * 0.1, Math.sin(T * 0.6) * 0.05);
  }

  // ================================================================ v6 graphics: floating-island underside, a spring
  // waterfall, falling leaves, dandelion fluff and mossy tombstones. All off the play field; ~5 extra draw calls.
  // "Fast" graphics (scene.userData.gfxFast, set by post.js) hides the fluff; phones get fewer leaves.
  const world6 = {};
  const R6 = mulberry32(606), r6 = (a, b) => a + R6() * (b - a);
  // ---- rocky underside: rings hanging from the slab's bottom rim, tapering to a front-biased tip
  const underside = (() => {
    const N = 132, K = 36, hx = HX - 0.3, hz = HZ - 0.3, rc = RC - 0.28;
    const per = t => {                                     // point on the rounded rect perimeter, t in [0,1)
      const a = 2 * (hx - rc), b = 2 * (hz - rc), qq = rc * Math.PI / 2, L = 2 * a + 2 * b + 4 * qq;
      let s = (t % 1) * L;
      const segs = [['l', -hx + rc, hz, 1, 0, a], ['c', hx - rc, hz - rc, Math.PI / 2, qq], ['l', hx, hz - rc, 0, -1, b], ['c', hx - rc, -hz + rc, 0, qq],
        ['l', hx - rc, -hz, -1, 0, a], ['c', -hx + rc, -hz + rc, -Math.PI / 2, qq], ['l', -hx, -hz + rc, 0, 1, b], ['c', -hx + rc, hz - rc, Math.PI, qq]];
      for (const sg of segs) {
        if (sg[0] === 'l') { if (s <= sg[5]) return [sg[1] + sg[3] * s, sg[2] + sg[4] * s]; s -= sg[5]; } else {
          if (s <= sg[4]) { const an = sg[3] - s / rc; return [sg[1] + Math.cos(an) * rc, sg[2] + Math.sin(an) * rc]; } s -= sg[4];
        }
      }
      return [-hx + rc, hz];
    };
    const TIP = [1.4, 3.4], H = 6.0, pos = [], colA = [];
    const soil = teal(deepen(new THREE.Color('#cf7748'))).multiplyScalar(0.86), soilD = soil.clone().multiplyScalar(0.7);
    const rockA = deepen(new THREE.Color('#b08a74')), rockB = deepen(new THREE.Color('#9d8fb0')), rockC = deepen(new THREE.Color('#7e6a62')), tc = new THREE.Color();
    for (let k = 0; k <= K; k++) {
      const s = k / K, rho = Math.pow(Math.cos(s * Math.PI / 2), 0.62), y0 = -2.02 - H * Math.pow(s, 1.08);
      for (let i = 0; i < N; i++) {
        const [px, pz] = per(i / N);
        // ledges: the radius steps in a little every ~0.55 units of height (stacked rock slabs)
        const n = fbm(px * 0.45 + y0 * 0.35 + 3.1, pz * 0.45 - y0 * 0.4 + 9.7);
        const fr = ((-y0 * 1.5 + n * 0.8) % 1 + 1) % 1, led = 1 - 0.06 * smooth(0, 1, fr) * smooth(0.03, 0.12, s);
        // vertical ridges (periodic noise around the ring) and a jagged hanging bottom (some columns drop lower)
        const ca = Math.cos(i / N * Math.PI * 2), sa = Math.sin(i / N * Math.PI * 2);
        const rid = vnoise(ca * 7.3 + 20, sa * 7.3 + s * 1.2) * 0.65 + vnoise(ca * 15 + 40, sa * 15 + s * 2.5) * 0.35, hang = vnoise(ca * 2.4 + 60, sa * 2.4 + 7);
        const r = rho * led * (1 + (n - 0.5) * 0.24 * Math.sin(Math.PI * Math.min(1, s * 1.6))) * (1 + 0.13 * (rid - 0.5) * smooth(0.05, 0.25, s));
        const x = TIP[0] + (px - TIP[0]) * r, z = TIP[1] + (pz - TIP[1]) * r;
        const y = y0 + (n - 0.5) * 0.35 * Math.min(1, s * 4) * (1 - s) - smooth(0.35, 0.95, hang) * 1.9 * s * s * (1 - s * 0.6);
        pos.push(x, y, z);
        // colour: soil band at the top (matches the slab), then rock (warm taupe / mauve patches), darker toward the tip
        const n2 = vnoise(x * 0.9 + y * 0.5, z * 0.9 - y * 0.7), soilK = 1 - smooth(0.06, 0.16, s + (n2 - 0.5) * 0.08);
        tc.copy(rockA).lerp(rockB, smooth(0.42, 0.62, n2)).lerp(rockC, smooth(0.62, 0.3, n) * 0.6);
        tc.lerp(soilK > 0.5 ? soil : soilD, soilK);
        tc.multiplyScalar((0.78 + 0.32 * n) * (1 - 0.35 * smooth(0.55, 1, s)) * (1.08 - 0.2 * fr) * (0.8 + 0.36 * rid * smooth(0.05, 0.2, s) + 0.2 * (1 - smooth(0.05, 0.2, s))));
        colA.push(tc.r, tc.g, tc.b);
      }
    }
    pos.push(TIP[0], -2.02 - H - 0.25, TIP[1]); colA.push(rockC.r * 0.55, rockC.g * 0.55, rockC.b * 0.55);
    const idx = [];
    for (let k = 0; k < K; k++) for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, a = k * N + i, b = k * N + j, c = (k + 1) * N + j, d = (k + 1) * N + i;
      idx.push(a, d, b, b, d, c);
    }
    const tip = (K + 1) * N;
    for (let i = 0; i < N; i++) idx.push(K * N + i, tip, K * N + (i + 1) % N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return { geo: boxUV(g, 1.4), per, ringPoint: (s, t) => {
      const kk = Math.round(s * K), ii = Math.round(t * N) % N, p = g.attributes.position, nrm = g.attributes.normal, vi = kk * N + ii;
      return { p: new THREE.Vector3(p.getX(vi), p.getY(vi), p.getZ(vi)), n: new THREE.Vector3(nrm.getX(vi), nrm.getY(vi), nrm.getZ(vi)) };
    } };
  })();
  // tapered clay tube along a curve (roots)
  const taperTube = (pts, r0, colr, seg = 12, rad = 6) => {
    const cv = new THREE.CatmullRomCurve3(pts), fr = cv.computeFrenetFrames(seg, false), P = [], Cc = [], I = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, c = cv.getPointAt(t), r = r0 * Math.pow(1 - t, 0.75) + 0.006;
      for (let j = 0; j < rad; j++) {
        const a = j / rad * Math.PI * 2, nx = fr.normals[i], bx = fr.binormals[i];
        P.push(c.x + (nx.x * Math.cos(a) + bx.x * Math.sin(a)) * r, c.y + (nx.y * Math.cos(a) + bx.y * Math.sin(a)) * r, c.z + (nx.z * Math.cos(a) + bx.z * Math.sin(a)) * r);
        const k = 0.8 + 0.25 * t; Cc.push(colr.r * k, colr.g * k, colr.b * k);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) { const a = i * rad + j, b = i * rad + (j + 1) % rad, c = (i + 1) * rad + (j + 1) % rad, d = (i + 1) * rad + j; I.push(a, b, d, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.setIndex(I); g.computeVertexNormals();
    return boxUV(g, 0.6);
  };
  // perimeter params the camera sees: the front edge is t in [0, 0.274], the right side ~[0.29, 0.49], the left ~[0.79, 0.99]
  const visT = () => { const u = R6(); return u < 0.6 ? r6(0.0, 0.28) : u < 0.8 ? r6(0.29, 0.45) : r6(0.83, 0.995); };
  {
    const parts = [underside.geo];
    const rootCol = deepen(new THREE.Color('#8f5a3a')), rootCol2 = deepen(new THREE.Color('#a8744a'));
    // roots dangle from the soil band, mostly on the sides the camera sees (front and the two sides)
    for (let i = 0; i < 26; i++) {
      const { p, n } = underside.ringPoint(r6(0.03, 0.14), visT());
      const L = r6(0.5, 1.7), pts = [p.clone().addScaledVector(n, -0.08)];
      let c = p.clone();
      for (let k = 1; k <= 4; k++) { c = c.clone().add(new THREE.Vector3(n.x * 0.12 + r6(-0.12, 0.12), -L / 4, n.z * 0.12 + r6(-0.12, 0.12))); pts.push(c); }
      parts.push(taperTube(pts, r6(0.035, 0.07), R6() < 0.5 ? rootCol : rootCol2));
      if (R6() < 0.5) {                                              // a side rootlet
        const b0 = pts[2].clone(), b1 = b0.clone().add(new THREE.Vector3(r6(-0.3, 0.3), -r6(0.2, 0.5), r6(-0.1, 0.25)));
        parts.push(taperTube([b0, b0.clone().lerp(b1, 0.5).add(new THREE.Vector3(0, 0.05, 0)), b1], 0.022, rootCol, 6, 5));
      }
    }
    // stones embedded in the rock
    for (let i = 0; i < 12; i++) {
      const { p, n } = underside.ringPoint(r6(0.2, 0.7), visT());
      const s = r6(1.6, 3.2);
      parts.push(boxUV(placed(G.pebble.body, p.x + n.x * 0.04, p.z + n.z * 0.04, { y: p.y, s, sy: r6(0.7, 1.1), ry: r6(0, 6), tilt: 1.2, tint: pick([[0.3, 0.26, 0.34], [0.36, 0.29, 0.25], [0.26, 0.23, 0.3]]) }), 0.3));
    }
    // the spring: a dark hole in the soil on the front face, framed by stones
    const SX = -5.05, SY = -0.62, SZ = HZ - 0.02;
    {
      const hole = new THREE.CircleGeometry(0.2, 14); hole.scale(1.25, 1, 1);
      const c = new Float32Array(hole.attributes.position.count * 3).fill(0.06); hole.setAttribute('color', new THREE.BufferAttribute(c, 3));
      hole.translate(SX, SY, SZ + 0.035); parts.push(boxUV(slim(hole), 1));
      for (let k = 0; k < 7; k++) {
        const a = Math.PI * (0.05 + 0.9 * k / 6) + (k > 5 ? 0.3 : 0), rr = 0.3;
        parts.push(boxUV(placed(G.pebble.body, SX + Math.cos(a) * rr * 1.2, SZ + 0.04, { y: SY + Math.sin(a) * rr - 0.04, s: r6(0.9, 1.3), sy: 0.8, ry: r6(0, 6), tint: [0.3, 0.27, 0.34] }), 0.3));
      }
      parts.push(boxUV(placed(G.pebble.body, SX, SZ + 0.1, { y: SY - 0.26, s: 1.9, sy: 0.55, ry: 0.4, tint: [0.34, 0.31, 0.38] }), 0.3));   // lip stone
    }
    const m = new THREE.Mesh(mergeGeometries(parts), ground);
    m.castShadow = false; m.receiveShadow = false;
    root.add(m);
    world6.undersideMesh = m;
    world6.spring = [SX, SY, SZ];
  }
  // ---- little rocks floating under the island (bob gently)
  const floaters = (() => {
    const defs = [[7.4, -3.2, 6.6, 0.42], [-7.9, -2.6, 6.2, 0.34], [3.9, -4.6, 5.9, 0.28], [9.9, -2.0, 1.4, 0.38]];
    const g = boxUV(G.islet_a.body.clone(), 0.9 * 0.4);      // tiny grassy islets drifting near the island
    const im = new THREE.InstancedMesh(g, clay, defs.length); im.frustumCulled = false;
    const st = defs.map(([x, y, z, s], i) => { im.setColorAt(i, col.setScalar(r6(0.92, 1.04))); return { x, y, z, s, ph: r6(0, 6.28), rx: r6(-0.12, 0.12), ry: r6(0, 6), rz: r6(-0.12, 0.12) }; });
    root.add(im);
    return { im, st };
  })();
  // ---- the waterfall: a ribbon arcing out of the spring and falling away into mist below the island
  const fallU = { uTime: V.uTime, uNight: { value: 0 } };
  const fall = (() => {
    const [SX, SY, SZ] = world6.spring, SEG = 40, P = [], UV = [], I = [];
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG, tt = t * 1.4;
      const z = SZ + 0.05 + 0.75 * (1 - Math.exp(-tt * 3.2)), y = SY - 0.06 - 9.5 * tt * tt * 0.55 - tt * 0.6, w = 0.2 + 0.32 * Math.pow(t, 0.7);
      for (const sx of [-1, 1]) { P.push(SX + sx * w + Math.sin(t * 9) * 0.03, y, z + sx * 0.01); UV.push(sx * 0.5 + 0.5, t); }
    }
    for (let i = 0; i < SEG; i++) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ uniforms: fallU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uNight; varying vec2 vUv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float x = vUv.x, t = vUv.y;
  float streak = n(vec2(x * 9.0, t * 6.0 - uTime * 2.6)) * 0.6 + n(vec2(x * 23.0, t * 14.0 - uTime * 4.2)) * 0.4;
  float edge = smoothstep(0.0, 0.16, x) * smoothstep(1.0, 0.84, x);
  float foam = smoothstep(0.62, 0.85, streak) + smoothstep(0.1, 0.0, t) * 0.8 + (1.0 - edge) * 0.25;
  vec3 deep = mix(vec3(0.33, 0.72, 0.86), vec3(0.18, 0.3, 0.6), uNight), lite = mix(vec3(0.86, 0.97, 1.0), vec3(0.55, 0.65, 0.95), uNight);
  vec3 col = mix(deep, lite, clamp(foam + streak * 0.25, 0.0, 1.0));
  float fade = 1.0 - smoothstep(0.42, 0.9, t);
  float mist = smoothstep(0.35, 0.75, t) * (1.0 - smoothstep(0.75, 1.0, t)) * n(vec2(x * 5.0, t * 4.0 - uTime * 0.8));
  float a = edge * (0.72 + 0.28 * foam) * fade + mist * 0.35 * smoothstep(0.0, 0.3, x) * smoothstep(1.0, 0.7, x);
  col = mix(col, lite, mist);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <colorspace_fragment>
}` });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 2; mesh.frustumCulled = false;
    root.add(mesh); return mesh;
  })();
  // ---- falling leaves: now and then a leaf lets go of a tree, flutters down, lies a moment and shrinks away
  const leafGeo = (() => {
    const g = new THREE.BufferGeometry(), P = [0, 0, -0.09, 0.045, 0.008, -0.02, 0, 0.012, 0.07, -0.045, 0.008, -0.02];
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 3)); g.computeVertexNormals();
    return g;
  })();
  const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  const NL = PHONE ? 8 : 16;
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, NL);
  leaves.frustumCulled = false; leaves.castShadow = true;
  const leafCols = ['#6fae3a', '#86c04a', '#5d9c35', '#a9c64a', '#e0b23c', '#d97a34'].map(h => teal(new THREE.Color(h), 0.6));
  const leafSt = Array.from({ length: NL }, (_, i) => ({ t: -r6(0, 8), x: 0, y: 0, z: 0, vy: 0, ph: 0, sp: 0, life: 0, rx: 0, rz: 0 }));
  for (let i = 0; i < NL; i++) { leaves.setColorAt(i, leafCols[i % leafCols.length]); m4.makeScale(0, 0, 0); leaves.setMatrixAt(i, m4); }
  root.add(leaves);
  const leafTrees = trees.map(([, x, z, s]) => [x, z, s]);
  function updateLeaves(dt, wind) {
    for (let i = 0; i < NL; i++) {
      const L = leafSt[i];
      L.t += dt;
      if (L.t < 0) { m4.makeScale(0, 0, 0); leaves.setMatrixAt(i, m4); continue; }
      if (L.life === 0) {                                   // spawn under a random canopy
        const [tx, tz, ts] = pick(leafTrees);
        Object.assign(L, { x: tx + r6(-0.6, 0.6) * ts, y: r6(1.4, 2.1) * ts, z: tz + r6(-0.4, 0.5) * ts, ph: r6(0, 6.28), sp: r6(0.26, 0.4), life: 1, rx: r6(0, 6), rz: r6(0, 6) });
      }
      let s = 1.25;
      if (L.y > 0.02) {
        L.y -= L.sp * dt;
        L.x += (Math.sin(T * 2.1 + L.ph) * 0.5 + 0.25 * wind) * dt; L.z += Math.cos(T * 1.7 + L.ph) * 0.25 * dt;
        L.rx += dt * 2.2; L.rz += dt * 1.6;
        q.setFromEuler(e.set(Math.sin(L.rx) * 0.9, L.ph + T * 0.8, Math.sin(L.rz) * 0.7));
        L.land = 0;
      } else {
        L.y = 0.02; L.land = (L.land || 0) + dt;
        q.setFromEuler(e.set(0, L.ph, 0));
        s *= 1 - smooth(1.6, 2.4, L.land);
        if (L.land > 2.4 || !inRoundRect(L.x, L.z, HX, HZ, RC)) { L.life = 0; L.t = -r6(1.5, 5); }
      }
      m4.compose(pv.set(L.x, L.y, L.z), q, sv.set(s, s, s)); leaves.setMatrixAt(i, m4);
    }
    leaves.instanceMatrix.needsUpdate = true;
  }
  // ---- dandelion fluff and pollen drifting on the breeze (day only; hidden in fast mode)
  const NF = PHONE ? 22 : 44;
  const fluffU = { uTime: V.uTime, uDay: { value: 1 }, uScale: ptScale, uWind: V.uWind };
  const fluff = (() => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(NF * 3), sd = new Float32Array(NF * 2);
    for (let i = 0; i < NF; i++) { pos.set([r6(-10, 10), r6(0.4, 2.6), r6(-6.5, 5.5)], i * 3); sd.set([R6(), R6()], i * 2); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 2));
    const m = new THREE.ShaderMaterial({ uniforms: fluffU, transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 seed; uniform float uTime, uDay, uScale, uWind; varying float vA; varying float vR;
void main() {
  vec3 p = position;
  p.x = mod(p.x + uTime * (0.22 + 0.18 * seed.x) * (0.6 + 0.4 * uWind) + 10.0, 20.0) - 10.0;
  p.y += sin(uTime * (0.6 + seed.y * 0.5) + seed.x * 30.0) * 0.25;
  p.z += sin(uTime * (0.4 + seed.x * 0.4) + seed.y * 20.0) * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (0.07 + 0.06 * seed.y) * uScale / -mv.z;
  vA = uDay * smoothstep(10.0, 8.0, abs(p.x)) * (0.55 + 0.45 * sin(uTime * 0.7 + seed.y * 12.0));
  vR = uTime * (0.3 + seed.x) + seed.y * 6.28;
}`,
      fragmentShader: `varying float vA; varying float vR;
void main() {
  vec2 c = gl_PointCoord - 0.5; float d = length(c);
  float ang = atan(c.y, c.x) + vR;
  float fib = smoothstep(0.5, 0.15, d) * (0.35 + 0.65 * pow(abs(cos(ang * 4.0)), 6.0));
  float core = smoothstep(0.14, 0.04, d);
  float a = max(fib * 0.7, core) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(1.0, 0.99, 0.94), a);
}` });
    const pt = new THREE.Points(g, m); pt.frustumCulled = false; pt.renderOrder = 3;
    root.add(pt); return pt;
  })();
  // ---- moss creeping over the tombstones: green on the tops and around the foot, by noise
  {
    const moss = teal(new THREE.Color('#5f9a36')), moss2 = teal(new THREE.Color('#87b04a')), tcol = new THREE.Color();
    for (const g of stoneGeo) {
      const p = g.attributes.position, nrm = g.attributes.normal, c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), up = nrm.getY(i);
        const n = vnoise(x * 7 + 3, z * 7 + y * 5), n2 = vnoise(x * 13 + y * 9, z * 11 - y * 4);
        const top = smooth(0.05, 0.6, up) * smooth(0.36, 0.56, n);
        const foot = (1 - smooth(0.1, 0.4 + 0.15 * n2, y)) * smooth(0.3, 0.5, n2);
        const k = Math.min(1, top * 0.9 + foot * 0.85);
        if (k <= 0.01) continue;
        tcol.setRGB(c.getX(i), c.getY(i), c.getZ(i)).lerp(n2 > 0.5 ? moss2 : moss, k);
        c.setXYZ(i, tcol.r, tcol.g, tcol.b);
      }
      c.needsUpdate = true;
    }
  }
  function update6(dt) {
    const fast = !!scene.userData.gfxFast;
    floaters.st.forEach((f, i) => {
      q.setFromEuler(e.set(f.rx, f.ry + T * 0.05, f.rz)); m4.compose(pv.set(f.x, f.y + Math.sin(T * 0.5 + f.ph) * 0.18, f.z), q, sv.set(f.s, f.s, f.s)); floaters.im.setMatrixAt(i, m4);
    });
    floaters.im.instanceMatrix.needsUpdate = true;
    fluff.visible = !fast && fluffU.uDay.value > 0.02;
    updateLeaves(dt, V.uWind.value);
  }

  // ---- butterflies and bees (instanced, wing flap in the vertex shader)
  function critterGeo(bee) {
    const P = [], C = [], Wg = [];
    const tri = (a, b, c, ca, cb, cc, w) => { P.push(...a, ...b, ...c); C.push(...ca, ...cb, ...cc); Wg.push(w, w, w); };
    const ell = (cx, cy, cz, rx, rz, c0, c1, w, N = 10) => { for (let i = 0; i < N; i++) { const a0 = i / N * 6.283, a1 = (i + 1) / N * 6.283; tri([cx, cy, cz], [cx + rx * Math.cos(a1), cy, cz + rz * Math.sin(a1)], [cx + rx * Math.cos(a0), cy, cz + rz * Math.sin(a0)], c0, c1, c1, w); } };
    if (!bee) {
      const W1 = [1, 1, 1], W2 = [0.72, 0.72, 0.72];
      for (const sx of [-1, 1]) { ell(sx * 0.1, 0, -0.04, 0.095, 0.075, W1, W2, 1); ell(sx * 0.075, 0, 0.055, 0.065, 0.055, W1, W2, 1); ell(sx * 0.12, 0.001, -0.05, 0.025, 0.02, [1.6, 1.6, 1.6], [1.6, 1.6, 1.6], 1, 6); }
      const D = [0.12, 0.08, 0.1];
      ell(0, 0.012, 0, 0.018, 0.11, D, D, 0, 8);
    } else {
      const Wc = [1.4, 1.45, 1.5];
      for (const sx of [-1, 1]) ell(sx * 0.06, 0.05, -0.01, 0.055, 0.035, Wc, Wc, 1);
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aWing', new THREE.Float32BufferAttribute(Wg, 1));
    if (bee) {                                                  // striped clay body
      const b = new THREE.SphereGeometry(1, 10, 8).toNonIndexed(); b.scale(0.045, 0.042, 0.075);
      const p = b.attributes.position, c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const z = p.getZ(i), dark = z < -0.05 || (Math.floor((z + 0.075) / 0.028) % 2 === 1); c.set(dark ? [0.08, 0.06, 0.06] : [1.0, 0.75, 0.05], i * 3); }
      b.setAttribute('color', new THREE.BufferAttribute(c, 3)); b.setAttribute('aWing', new THREE.BufferAttribute(new Float32Array(p.count), 1)); b.deleteAttribute('uv'); b.deleteAttribute('normal');
      g = mergeGeometries([g, b]);
    }
    g.computeVertexNormals();
    return g;
  }
  const critterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  critterMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = V.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aWing; attribute vec2 aPh;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aWing > 0.5) { float fa = -0.35 + 1.25 * (0.5 + 0.5 * sin(uTime * aPh.x + aPh.y)); float ax = abs(transformed.x); transformed.y += ax * sin(fa); transformed.x *= cos(fa); }`);
  };
  critterMat.customProgramCacheKey = () => 'bonestomp-critter';
  const mkCritters = (bee, n, cols) => {
    const g = critterGeo(bee), ph = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { ph[i * 2] = bee ? r2(45, 60) : r2(9, 13); ph[i * 2 + 1] = r2(0, 6.28); }
    g.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 2));
    const im = new THREE.InstancedMesh(g, critterMat, n); im.frustumCulled = false; im.castShadow = !bee;
    for (let i = 0; i < n; i++) im.setColorAt(i, col.set(cols[i % cols.length]));
    root.add(im);
    const st = Array.from({ length: n }, () => ({ hx: r2(-6.5, 6.5), hz: bee ? r2(3.9, 5.8) : r2(-4.8, 5.2), a: r2(0.2, 0.45), b: r2(0.25, 0.5), p: r2(0, 6.28), p2: r2(0, 6.28), rx: bee ? r2(0.4, 1.0) : r2(1.2, 2.6), rz: bee ? r2(0.2, 0.5) : r2(0.8, 1.8), y: bee ? r2(0.35, 0.6) : r2(0.5, 1.2), lx: 0, lz: 0 }));
    return { im, st, bee };
  };
  const butterflies = mkCritters(false, PHONE ? 5 : 7, ['#ff8fc8', '#ffe14a', '#7fd0ff', '#c49bff', '#ffa04a', '#ffffff']);
  const bees = mkCritters(true, PHONE ? 4 : 6, ['#ffffff']);
  let critterK = 1;
  function updateCritters() {
    for (const C of [butterflies, bees]) {
      C.st.forEach((s, i) => {
        const sp = C.bee ? 2.2 : 1, tt = T * sp;
        const x = s.hx + Math.sin(tt * s.a + s.p) * s.rx + (C.bee ? Math.sin(tt * 3.1 + s.p2) * 0.15 : Math.sin(tt * 1.3 + s.p2) * 0.3);
        const z = s.hz + Math.sin(tt * s.b + s.p2) * s.rz + (C.bee ? Math.cos(tt * 2.7 + s.p) * 0.12 : 0);
        const y = s.y + Math.sin(tt * 1.7 + s.p) * (C.bee ? 0.08 : 0.25) + (C.bee ? 0 : Math.abs(Math.sin(T * 5 + s.p)) * 0.06);
        const dx = x - s.lx, dz = z - s.lz; s.lx = x; s.lz = z;
        const yaw = Math.atan2(dx, dz);
        q.setFromEuler(e.set(C.bee ? 0.15 : -0.25, isFinite(yaw) ? yaw : 0, 0));
        const k = critterK * (C.bee ? 1.25 : 1.3) + 1e-4;
        m4.compose(pv.set(x, y, z), q, sv.set(k, k, k)); C.im.setMatrixAt(i, m4);
      });
      C.im.instanceMatrix.needsUpdate = true;
      C.im.visible = critterK > 0.01;
    }
  }

  // ---- shader warm-up: everything that starts hidden is drawn for the first two frames (no hitch later)
  const warmGroup = new THREE.Group(); warmGroup.position.y = -3; warmGroup.scale.setScalar(0.01);
  for (const m of [goldMat, holeMat, craterMat, lavaMat, waterMat, coinMat, vcGlowMat, skullMat, markMat]) warmGroup.add(new THREE.Mesh(PG.hand, m));
  root.add(warmGroup);
  const warmList = [dust.pts, sparks.pts, drops.im, lavaBits.im, coins.im, crackMesh, shardMesh, fence.im, hedge.im, scareU.m, sprinkU.m];
  let warm = 2;

  // ---- runtime state
  let T = 0, nShown = 0, night = 0, impIdx = 0, glowK = 0;
  const dbs = new THREE.Vector2();
  // ---- lighting state: day/night blend, then global moods (setMood) blended on top
  // Every key is lerped; colours are THREE.Color. fogD 0..1 = fog amount, tint = multiply colour over the sky backdrop.
  const C = h => new THREE.Color(h);
  Object.assign(DAY, { fog: C(0xbcd4e6), fogD: 0, tint: C(0xffffff), desat: 0, frost: 0, wind: 1, glow: 0 });
  Object.assign(NIGHT, { fog: C(0x2a2c5c), fogD: 0, tint: C(0xffffff), desat: 0, frost: 0, wind: 1, glow: 1 });
  const blood = { sun: C(0xff3c64), sunI: 1.0, sky: C(0xb02a82), gnd: C(0x2c0824), hemiI: 0.95, env: 0.07, fill: C(0xd0309a), fillI: 0.4, rim: C(0xff6a48), rimI: 1.2,
    fog: C(0x4a0c34), fogD: 0.75, tint: C(0xff4a6a).multiplyScalar(0.75), desat: 0.55, frost: 0, wind: 1.3, glow: 1 };
  const MOODS = {
    bloodmoon: { day: blood, night: blood },
    frost: {
      day: { sun: C(0xeef6ff), sunI: 2.3, sky: C(0xe2f0ff), gnd: C(0x9db8cc), hemiI: 0.85, env: 0.42, fill: C(0xc4dcff), fillI: 0.5, rim: C(0xe8f4ff), rimI: 0.7,
        fog: C(0xdcebfa), fogD: 0.35, tint: C(0xdcecff), desat: 0.18, frost: 1, wind: 0.4, glow: 0 },
      night: { sun: C(0xa4bcff), sunI: 1.1, sky: C(0x93a6e6), gnd: C(0x3a4a7c), hemiI: 1.05, env: 0.16, fill: C(0x90aaff), fillI: 0.35, rim: C(0xcadeff), rimI: 1.0,
        fog: C(0x46598c), fogD: 0.35, tint: C(0xc0d2ff), desat: 0.12, frost: 1, wind: 0.4, glow: 1 },
    },
    storm: {
      day: { sun: C(0xbcc6d6), sunI: 1.15, sky: C(0x95a3b8), gnd: C(0x3a4a46), hemiI: 0.9, env: 0.2, fill: C(0xa0b2cc), fillI: 0.35, rim: C(0xc4d0e0), rimI: 0.5,
        fog: C(0x6e7c8e), fogD: 0.6, tint: C(0x8f9aaa), desat: 0.38, frost: 0, wind: 2.8, glow: 0.4 },
      night: { sun: C(0x6a78b4), sunI: 0.65, sky: C(0x4c5890), gnd: C(0x1c2238), hemiI: 0.95, env: 0.08, fill: C(0x5a66a0), fillI: 0.3, rim: C(0x8a9ad0), rimI: 0.8,
        fog: C(0x262c46), fogD: 0.6, tint: C(0x6a7290), desat: 0.3, frost: 0, wind: 2.8, glow: 1 },
    },
  };
  const DUSK = { sun: C(0xffa46a), sky: C(0xf2a0b4), rim: C(0xff9058), fill: C(0xb08ae0) };
  const LK = Object.keys(DAY).filter(k => k in blood);
  const lit = {}; for (const k of LK) lit[k] = DAY[k] instanceof THREE.Color ? DAY[k].clone() : DAY[k];
  const lerpState = (out, a, b, t) => { for (const k of LK) { if (out[k] instanceof THREE.Color) out[k].copy(a[k]).lerp(b[k], t); else out[k] = a[k] + (b[k] - a[k]) * t; } return out; };
  const tgt = {}; for (const k of LK) tgt[k] = lit[k] instanceof THREE.Color ? lit[k].clone() : 0;
  const moodK = { bloodmoon: 0, frost: 0, storm: 0 };
  scene.fog = new THREE.FogExp2(0xbcd4e6, 0);                // always present (no shader recompiles), invisible unless a mood adds it
  // sky tint: a backdrop dome that multiplies the painted sky (blood-red moon night, grey storm, cold frost)
  const tintDome = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true }));
  tintDome.renderOrder = -100; tintDome.visible = false; tintDome.frustumCulled = false;
  root.add(tintDome);
  // rain (storm) and snow (frost): one point cloud, falling in the vertex shader
  const PN = PHONE ? 260 : 420;
  const precipU = { uTime: V.uTime, uRain: { value: 0 }, uSnow: { value: 0 }, uScale: ptScale };
  const precip = (() => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(PN * 3), sd = new Float32Array(PN);
    for (let i = 0; i < PN; i++) { pos.set([r2(-9, 9), r2(0, 9), r2(-7, 7.5)], i * 3); sd[i] = R2(); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
    const m = new THREE.ShaderMaterial({ uniforms: precipU, transparent: true, depthWrite: false,
      vertexShader: `attribute float seed; uniform float uTime, uRain, uSnow, uScale; varying float vA, vR;
void main() {
  float rain = uRain / max(0.001, uRain + uSnow); vR = rain;
  float sp = mix(0.7 + 0.5 * seed, 11.0 + 3.0 * seed, rain);
  vec3 p = position;
  p.y = mod(p.y - uTime * sp, 9.0);
  p.x += mix(sin(uTime * 0.8 + seed * 20.0) * 0.4, -p.y * 0.12, rain);
  p.z += mix(cos(uTime * 0.6 + seed * 13.0) * 0.3, 0.0, rain);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(0.09 + 0.06 * seed, 0.34, rain) * uScale / -mv.z;
  float show = step(seed, max(uRain, uSnow));
  vA = show * smoothstep(0.0, 0.6, p.y) * smoothstep(9.0, 7.5, p.y);
}`,
      fragmentShader: `varying float vA, vR;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float snow = smoothstep(0.5, 0.15, length(c));
  float rain = smoothstep(0.07, 0.0, abs(c.x + c.y * 0.1)) * smoothstep(0.5, 0.2, abs(c.y));
  float a = mix(snow, rain * 0.55, vR) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.78, 0.86, 1.0), vR), a);
}` });
    const pt = new THREE.Points(g, m); pt.frustumCulled = false; pt.visible = false; pt.renderOrder = 4;
    root.add(pt);
    return pt;
  })();
  const tmpCol = new THREE.Color();
  function applyLight() {
    lerpState(lit, DAY, NIGHT, night);
    for (const name in moodK) {
      const k = moodK[name]; if (k <= 0) continue;
      lerpState(tgt, MOODS[name].day, MOODS[name].night, night);
      lerpState(lit, lit, tgt, k);
    }
    const a = night;
    // v6: a warm sunset / sunrise tint while day turns to night (peaks halfway)
    const dusk = Math.pow(Math.sin(Math.PI * a), 1.5) * (1 - Math.max(moodK.storm, moodK.frost, moodK.bloodmoon));
    lit.sun.lerp(DUSK.sun, dusk * 0.55); lit.sky.lerp(DUSK.sky, dusk * 0.35); lit.rim.lerp(DUSK.rim, dusk * 0.6); lit.fill.lerp(DUSK.fill, dusk * 0.3);
    sun.color.copy(lit.sun); sun.intensity = lit.sunI;
    hemi.color.copy(lit.sky); hemi.groundColor.copy(lit.gnd); hemi.intensity = lit.hemiI;
    scene.environmentIntensity = lit.env;
    sun.position.set(-6 + 10 * a, 15, 8 - 2 * a);
    fill.intensity = lit.fillI; fill.color.copy(lit.fill);
    rim.intensity = lit.rimI; rim.color.copy(lit.rim);
    scene.fog.color.copy(lit.fog);
    scene.fog.density = 0.02 * lit.fogD;
    tintDome.material.color.copy(lit.tint); tintDome.visible = lit.tint.r + lit.tint.g + lit.tint.b < 2.995;
    MOOD_U.uFrost.value = lit.frost; MOOD_U.uDesat.value = lit.desat;
    V.uWind.value = lit.wind;
    precipU.uRain.value = moodK.storm; precipU.uSnow.value = moodK.frost * 0.75; precip.visible = moodK.storm + moodK.frost > 0.02;
    const g = Math.max(a, lit.glow * Math.max(moodK.bloodmoon, moodK.storm * 0.6));
    glowK = g;
    critterK = 1 - smooth(0.25, 0.7, Math.max(a, moodK.bloodmoon, moodK.storm));
    glowMat.emissiveIntensity = 0.12 + 2.6 * g;
    for (const l of lampLights) l.intensity = 7 * g;
    for (const h of halos) h.material.opacity = 0.9 * g;
    fluffU.uDay.value = critterK * (1 - moodK.storm);
    fallU.uNight.value = a;
    const ffA = Math.max(a, moodK.bloodmoon);
    ffU.uNight.value = ffA; fireflies.visible = ffA > 0.02;
    ffU.uCol.value.setRGB(1.0, 0.92, 0.45).lerp(tmpCol.setRGB(1.0, 0.28, 0.35), moodK.bloodmoon);
  }
  function setNight(a) { night = clamp01(a); applyLight(); }
  // Global event moods, blended smoothly on top of day/night: 'bloodmoon' (deep red-magenta night),
  // 'frost' (frosty blue-white grass, cold light, snow), 'storm' (dark, desaturated, bluish, rain, strong wind).
  // k 0..1; k = 0 restores normal. Moods can be combined, but one at a time looks best.
  function setMood(name, k = 1) {
    if (!(name in moodK)) { console.warn('world.setMood: unknown mood ' + name); return; }
    moodK[name] = clamp01(+k || 0);
    applyLight();
  }
  setNight(0);

  function setGraves(n) {
    n = Math.max(0, Math.min(graves.length, n | 0));
    graves.forEach((g, i) => {
      const show = i < n;
      if (show && !g.mesh.visible) { g.mesh.visible = true; g._pop = 0; g.mesh.position.y = -1.2; burst(g.x, g.z - 0.2, 8, 1); }
      if (!show) { g.mesh.visible = false; g._pop = -1; }
      setGraveAO(i, show ? 1 : 0);
    });
    nShown = n;
  }
  function shakeGrave(g, k = 1) {
    if (!g) return;
    g._shake = 0; g._shakeK = k;
    if (k >= 1) burst(g.x, g.z, 5, 0.8);
  }
  function impact(x, z, r = 0.6, power = 1) {
    const pw = Math.min(1.6, Math.max(0.35, power));
    V.uImp.value[impIdx].set(x, z, r, T); V.uPow.value[impIdx] = pw;
    impIdx = (impIdx + 1) % 4;
    { const d = Math.hypot(x - HOARD.x, z - HOARD.z); if (d < r + 2.2) hoard.jiggle(pw * 0.7 * (1 - d / (r + 2.2))); }   // v5: the coins rattle
    for (let i = 0; i < nShown; i++) {               // nearby tombstones wobble a little
      const g = graves[i], d = Math.hypot(g.stone.x - x, g.stone.z - z);
      if (d < r * 2.6 + 0.5 && g._pop < 0) shakeGrave(g, 0.45 * pw * (1 - d / (r * 2.6 + 0.5)));
    }
  }
  function graveAt(x, z, r = 0) {
    for (let i = 0; i < nShown; i++) {
      const s = graves[i].stone, dx = x - s.x, dz = z - s.z, rr = r + s.r;
      if (dx * dx + dz * dz < rr * rr) return graves[i];
    }
    return null;
  }

  function update(dt, t) {
    dt = Math.min(dt || 0, 0.1);
    T += dt;
    V.uTime.value = T;
    renderer.getDrawingBufferSize(dbs);
    ffU.uScale.value = ptScale.value = dbs.y / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
    updateCracks(dt); updateCraters(dt); updateHoles(dt); updateProps(dt); updateUpgrades(dt); hoard.update(dt);
    updateSky(dt); updateCritters(); update6(dt);
    dust.update(dt); sparks.update(dt); drops.update(dt); lavaBits.update(dt); coins.update(dt);
    if (warm > 0) { if (--warm === 0) root.remove(warmGroup); else for (const o of warmList) o.visible = true; }
    // grave pops: rise out of the ground, then squash and stretch
    for (const g of graves) {
      if (g._pop >= 0) {
        g._pop += dt;
        const p = g._pop, rise = smooth(0, 0.22, p);
        g.mesh.position.y = -1.2 * (1 - rise) + (p < 0.22 ? 0.25 * rise : 0);
        const w = p < 0.22 ? 0.25 * (1 - rise) : Math.exp(-(p - 0.22) * 5.5) * Math.sin((p - 0.22) * 19) * 0.38;
        const sy = 1 + w, sxz = 1 / Math.sqrt(Math.max(0.3, sy));
        g._pivot.scale.set(sxz, sy, sxz);
        const mk = smooth(0.1, 0.35, p);
        g._mound.scale.set(g._moundS.x * (0.3 + 0.7 * mk) * (1 - 0.3 * w), 1 + 1.4 * Math.max(0, w), g._moundS.z * (0.3 + 0.7 * mk));
        if (p > 1.2) { g._pop = -1; g.mesh.position.y = 0; g._pivot.scale.set(1, 1, 1); g._mound.scale.copy(g._moundS); }
      }
      if (g._shake >= 0) {
        g._shake += dt;
        const s = g._shake, k = g._shakeK, a = Math.exp(-s * 6) * Math.sin(s * 34) * 0.12 * k;
        g._pivot.rotation.z = g._pivot.userData.rz ?? (g._pivot.userData.rz = g._pivot.rotation.z);
        g._pivot.rotation.z = g._pivot.userData.rz + a;
        const b = Math.exp(-s * 7) * Math.sin(Math.min(s * 14, Math.PI) + s * 6) * 0.9 * k;
        g._mound.scale.set(g._moundS.x * (1 + 0.15 * Math.max(0, b)), 1 + 1.3 * Math.max(0, b), g._moundS.z * (1 + 0.15 * Math.max(0, b)));
        if (s > 0.9) { g._shake = -1; g._pivot.rotation.z = g._pivot.userData.rz; g._mound.scale.copy(g._moundS); }
      }
    }
    // dirt clods
    let any = false;
    for (let i = 0; i < CL; i++) {
      const c = clodState[i];
      if (c.t > 1.5) continue;
      any = true;
      c.t += dt; c.vy -= 11 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      if (c.y < 0.02) { c.y = 0.02; c.vy *= -0.3; c.vx *= 0.6; c.vz *= 0.6; }
      const s = c.s * (c.t < 1.1 ? 1 : Math.max(0, 1 - (c.t - 1.1) / 0.4));
      q.setFromEuler(e.set(c.r + c.t * 6, c.r, c.t * 4)); m4.compose(pv.set(c.x, c.y, c.z), q, sv.set(s, s, s));
      clods.setMatrixAt(i, m4);
    }
    if (any) clods.instanceMatrix.needsUpdate = true;
    // lantern flicker
    if (glowK > 0) {
      const f = 1 + 0.08 * Math.sin(T * 13) + 0.05 * Math.sin(T * 31);
      for (const l of lampLights) l.intensity = 7 * glowK * f;
    }
  }

  prog(1);
  return {
    graves,
    setGraves,
    activeGraves: n => graves.slice(0, n),
    graveAt,
    shakeGrave,
    impact,
    setNight,
    setMood,                                   // v4: setMood('bloodmoon' | 'frost' | 'storm', k 0..1)
    mood: name => moodK[name] ?? 0,
    onField: (x, z) => inRoundRect(x, z, HX, HZ, RC),
    update,
    // v3: ground damage, events and garden upgrades
    crack, crater, hole, spawnProp, resetGround,
    setUpgrades, sprinklerBurst,
    gnome: () => gnomeH,
    // v5: the treasure hoard { x, z, r, setAmount(k), take() -> Vector3, give(), top() -> Vector3, amount, root }
    hoard: { x: hoard.x, z: hoard.z, r: hoard.r, root: hoard.root, setAmount: hoard.setAmount, take: hoard.take, give: hoard.give, top: hoard.top, get amount() { return hoard.amount; } },
    sun, hemi, root,
    _renderInfo: () => renderer.info,           // v6 test hook (perf checks)
  };
}
