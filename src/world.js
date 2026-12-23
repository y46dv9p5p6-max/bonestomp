// The world: a cheerful claymation diorama of a meadow graveyard with the player's toy castle at the front.
// Every prop is modelled in Blender (blender/world_props.py, blender/world_slab.py) as squeezed
// plasticine blobs and shipped as base64 GLB modules. At load time each prop's coloured pieces are
// merged into one vertex-coloured geometry and share one clay material with a procedural
// fingerprint/smudge normal map painted on a canvas. Grass is thousands of instanced clay tufts that
// sway in the wind and get squashed flat by stomps (all in the vertex shader).
// Layout: slab top at y = 0. v8: the map is bigger (x in [-10, 10], z in [-8, 8]) and the player's toy castle
// (HOARD = its spot and footprint) stands in the MIDDLE of the field; 14 graves ring it on an ellipse 4.5 - 6.5 units
// out, so enemies arrive from every side. It has 3 lives shown by an authored damage model (blender/world_castle.py):
// world.home.setDamage(0..3). LINE_Z is still exported for older code but no longer means anything (it is past the
// front edge, so "z < LINE_Z" clamps never block).
// v8 themes: world.setTheme('lava' | 'meadow') switches the whole look live (THEMES lists them; 'lava' is the default):
// black volcanic ash with glowing cracks and fire tufts, burned trees, a lava fall, a smoky red sky with ash and embers.
// Trees, bushes and the burned set are modelled in blender/world_trees.py.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLB } from './glb.js';

export const W = 24, D = 19;                          // v8b: bigger map (v8 20 x 16, v7 16 x 12); integers (the crack grid has 1 x 1 cells)
export const LINE_Z = D / 2 + 1;                      // v8: legacy only, past the front edge on purpose (old "z < LINE_Z" clamps never block)
export const PLAY = { x0: -10.6, x1: 10.6, z0: -8.2, z1: 8.2 };   // where enemies walk (inside the border trees, fence and flower strip)
export const HOARD = { x: 0, z: 0, r: 1.3 };          // v8: the castle in the middle (footprint radius r: the rocky plinth; about 3 tall with its flag). Name kept for old code
const CASTLE_S = 1.3;                                  // v8: the Blender castle (plinth r ~1.0) is scaled up to suit the bigger field
export const THEMES = ['lava', 'meadow'];             // v8: world.setTheme(name); the first one is the default

const HX = W / 2, HZ = D / 2, RC = 0.75, LIP = 0.2;   // slab half extents, corner radius, rim radius
const PHONE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const SEA = -2.5;                                     // v8 lava map: level of the lava sea round the island (the slab top is y = 0)

// v8: CC0 photo textures (assets/tex, see assets/CREDITS.md) ship as base64 modules like the GLBs; decoded through a
// Blob + createImageBitmap, so no data:/blob: URL is ever fetched (the artifact host blocks those).
async function loadTex(modulePromise, { srgb = false, repeat = true } = {}) {
  const m = await modulePromise;
  const bytes = Uint8Array.from(atob(m.default), c => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const t = new THREE.Texture(bmp);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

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
// v8 trees and bushes (blender/world_trees.py): like extractProp, but everything stays in one geometry with an aEm
// attribute (1 on 'glow*' ember pieces, which the sway material makes glow) and 'leaf*' pieces get a soft
// top-light and a little noise colour variation, so the clumps read as foliage instead of flat blobs.
function extractTree(gltf, name) {
  const node = gltf.scene.getObjectByName(name);
  if (!node) throw new Error('world: missing tree ' + name);
  gltf.scene.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert(), m = new THREE.Matrix4(), parts = [];
  let ymax = 0.01;
  node.traverse(o => { if (o.isMesh) { const g = o.geometry; g.computeBoundingBox(); ymax = Math.max(ymax, g.boundingBox.max.y + o.getWorldPosition(new THREE.Vector3()).y); } });
  node.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    const mn = o.material.name, glow = mn.startsWith('glow'), leaf = mn.startsWith('leaf');
    const base = glow ? o.material.color.clone() : deepen(o.material.color.clone());
    const p = g.attributes.position, nrm = g.attributes.normal, c = new Float32Array(p.count * 3), em = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let r = base.r, gg = base.g, b = base.b;
      if (!glow) {
        let k = 0.55 + 0.45 * smooth(-0.02, 0.3, y);
        if (leaf) {
          const n = vnoise(x * 3.3 + 7, z * 3.3 + y * 2.1), up = nrm.getY(i);
          k *= (0.84 + 0.24 * n) * (0.82 + 0.26 * smooth(-0.4, 0.9, up)) * (0.86 + 0.2 * smooth(0.3, 1.0, y / ymax));
          const warm = smooth(0.55, 1.0, up) * 0.06;                      // sun-kissed tops lean a touch yellow
          r *= 1 + warm * 2.2; b *= 1 - warm;
        }
        r *= k; gg *= k; b *= k;
      }
      c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b; em[i] = glow ? 1 : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const sg = slim(g); sg.setAttribute('aEm', new THREE.BufferAttribute(em, 1));
    parts.push(sg);
  });
  return { body: mergeGeometries(parts), glow: null };
}
// v8 lava map: the burned counterpart of a meadow colour (linear RGB, in place). kind 0 = scenery (dark),
// 1 = tombstones (stay fairly light so they read), 2 = rock / soil (dark basalt with a warm cast).
const _scc = new THREE.Color();
function scorch(c, kind = 0) {
  c.getHSL(_hsl);
  const Y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const green = smooth(0.13, 0.19, _hsl.h) * (1 - smooth(0.42, 0.5, _hsl.h)) * smooth(0.15, 0.35, _hsl.s);
  const warmH = 1 - smooth(0.09, 0.13, _hsl.h) + smooth(0.93, 0.97, _hsl.h);     // reds, oranges, browns
  if (kind === 1) {
    _scc.setRGB(Y, Y, Y).lerp(c, 0.35).multiplyScalar(0.62);
    const ash = 0.05 + 0.12 * Y; _scc.lerp(new THREE.Color(ash * 1.05, ash, ash * 0.97), green);
    return c.copy(_scc);
  }
  const k = (kind === 2 ? 0.2 : 0.28) * (1 - 0.4 * smooth(0.45, 0.85, Y));   // pale things (fence, cream) char darker
  _scc.setRGB(Y, Y, Y).lerp(c, 0.22 * (1 - green)).multiplyScalar(k);
  _scc.r *= 1 + 0.18 * warmH; _scc.b *= 1 - 0.1 * warmH;
  const ash = 0.022 + 0.1 * Y; _scc.lerp(new THREE.Color(ash * 1.04, ash, ash * 0.96), green);
  return c.copy(_scc);
}
function scorchArray(src, kind = 0) {
  const out = src.slice(), c = new THREE.Color();
  for (let i = 0; i < out.length; i += 3) { c.setRGB(out[i], out[i + 1], out[i + 2]); scorch(c, kind); out[i] = c.r; out[i + 1] = c.g; out[i + 2] = c.b; }
  return out;
}
// v7 castle props: pieces with a 'glow*' material go to `glow` (lit window), 'gloss*' to `gloss` (glossy toy plastic:
// roof tiles, flag finials, the shield), 'cloth*' to `cloth` (the flag cloth, fluttered on the CPU), the rest is clay.
// Also returns the prop's own transform (pos, quat) so pieces can sit where Blender put them.
function extractCastle(gltf, name, { ao = true } = {}) {
  const node = gltf.scene.getObjectByName(name);
  if (!node) throw new Error('world: missing castle prop ' + name);
  gltf.scene.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  const out = { body: [], gloss: [], glow: [], cloth: [] };
  node.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    const mn = o.material.name, kind = mn.startsWith('glow') ? 'glow' : mn.startsWith('gloss') ? 'gloss' : mn.startsWith('cloth') ? 'cloth' : 'body';
    const col = kind === 'glow' ? o.material.color.clone() : deepen(o.material.color.clone()), p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = ao && kind === 'body' ? 0.62 + 0.38 * smooth(-0.02, 0.32, p.getY(i)) : 1;
      c[i * 3] = col.r * k; c[i * 3 + 1] = col.g * k; c[i * 3 + 2] = col.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    out[kind].push(slim(g));
  });
  for (const k in out) out[k] = out[k].length ? mergeGeometries(out[k]) : null;
  out.pos = node.position.clone(); out.quat = node.quaternion.clone();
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
const MOOD_U = { uFrost: { value: 0 }, uDesat: { value: 0 },
  // v8g: the winter storm: frost only covers the side of the map the storm front has already passed.
  // covered where uIceDir * x < uIceS (a soft 1.6-wide edge); uIceS = 999 means everywhere. uCamW = camera.matrixWorld.
  uIce: { value: 0 }, uIceS: { value: 999 }, uIceDir: { value: 1 }, uCamW: { value: new THREE.Matrix4() } };
const ICE_GLSL = `uniform float uIce, uIceS, uIceDir; uniform mat4 uCamW;
float iceMask(float wx) { return clamp((uIceS - uIceDir * wx) / 1.6 + 0.5, 0.0, 1.0); }`;
const iceMaskJS = wx => Math.min(1, Math.max(0, (MOOD_U.uIceS.value - MOOD_U.uIceDir.value * wx) / 1.6 + 0.5));
function moodHook(sh) {
  Object.assign(sh.uniforms, MOOD_U);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFrost, uDesat;\n' + ICE_GLSL)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uFrost + uDesat > 0.001) {
  float upF = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  float fr = uFrost * (0.3 + 0.7 * smoothstep(0.1, 0.8, upF)) * iceMask((uCamW * vec4(-vViewPosition, 1.0)).x);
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
  uCrk: { value: null },                                   // W x D crack severity grid (ground.js cells)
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
float crk = texture2D(uCrk, vec2((ip.x + ${HX.toFixed(1)}) / ${W.toFixed(1)}, (ip.z + ${HZ.toFixed(1)}) / ${D.toFixed(1)})).r;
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
  float bq = (d - ring) / 0.55;                            // (pow() of a negative base is NaN on many GPUs: black squares)
  float band = exp(-bq * bq) * exp(-age * 2.6) * uPow[i];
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
// v8: 14 mounds (where enemies climb out) on a ring round the castle: an ellipse that fits the field, 4.5 - 6.5 units
// out, alternating a little in and out, with jitter in angle and radius so it does not read like a clock face.
// Each grave faces the castle: its stone stands STONE_BACK behind the mound, on the outside.
const STONE_BACK = 0.46, STONE_S = 1.15, GRAVE_N = 14;
const GRAVE_XZ = (() => {
  const rr = mulberry32(8080), out = [];
  for (let i = 0; i < GRAVE_N; i++) {
    const a = (i + 0.5) / GRAVE_N * Math.PI * 2 + (rr() - 0.5) * 0.24;     // a = 0: straight behind the castle (-z)
    const d = (i % 2 ? 6.3 : 5.3) + (rr() - 0.5) * 0.8;          // v8b: a little wider on the bigger map
    out.push([HOARD.x + Math.sin(a) * d * 1.13, HOARD.z - Math.cos(a) * d * 0.93]);
  }
  return out;
})();
function orderGraves(list) {
  // farthest-point ordering by angle round the castle: any prefix (activeGraves(n)) is spread all round the ring.
  // The first grave is the one most nearly behind the castle (the title screen shows 3).
  const ang = p => Math.atan2(p[0] - HOARD.x, -(p[1] - HOARD.z));
  const dA = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return Math.min(d, Math.PI * 2 - d); };
  const left = list.slice(), out = [];
  const first = left.reduce((b, p) => (Math.abs(ang(p)) < Math.abs(ang(b)) ? p : b));
  out.push(first); left.splice(left.indexOf(first), 1);
  while (left.length) {
    let best = null, bs = -1e9;
    for (const p of left) {
      const s = Math.min(...out.map(q => dA(ang(p), ang(q))));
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
  Object.assign(sun.shadow.camera, { left: -13.5, right: 13.5, top: 12.5, bottom: -12.5, near: 2, far: 50 });   // v8: bigger map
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
  const [slabGL, P, EV, CG, TG, LG, TX] = await Promise.all([
    loadGLB(import('../assets/blender/world_slab.glb.js')).then(g => { prog(0.3); return g; }),
    loadGLB(import('../assets/blender/world_props.glb.js')).then(g => { prog(0.45); return g; }),
    loadGLB(import('../assets/blender/world_events.glb.js')).then(g => { prog(0.55); return g; }),
    loadGLB(import('../assets/blender/world_castle.glb.js')),
    loadGLB(import('../assets/blender/world_trees.glb.js')).then(g => { prog(0.62); return g; }),
    loadGLB(import('../assets/blender/world_lava.glb.js')),
    Promise.all([                                          // v8 lava map textures (CC0: Poly Haven, ambientCG)
      loadTex(import('../assets/tex/lava_molten.jpg.js'), { srgb: true }), loadTex(import('../assets/tex/lava_crust.jpg.js')),
      loadTex(import('../assets/tex/ash_diff.jpg.js')), loadTex(import('../assets/tex/ash_nor.jpg.js')),
      loadTex(import('../assets/tex/cliff_diff.jpg.js')),
    ]).then(([molten, crust, ash, ashN, cliff]) => ({ molten, crust, ash, ashN, cliff })),
  ]);
  for (const n of ['chest_base', 'chest_lid', 'volcano', 'geyser_base', 'bone_hand', 'pit_rim', 'shard', 'gnome_body', 'gnome_mallet',
    'picket', 'sprinkler', 'balloon', 'islet_a', 'islet_b']) G[n] = extractProp(EV, n);
  G.hedge = extractProp(EV, 'hedge', { tl: true });
  const CP = {};                                           // v7: the castle and its damage pieces (blender/world_castle.py)
  for (const n of ['castle_0', 'castle_1', 'castle_2', 'castle_3', 'brk1_0', 'brk1_1', 'brk1_2', 'brk2_0', 'brk2_1', 'brk2_2', 'brk2_3', 'brk2_4']) CP[n] = extractCastle(CG, n);
  for (const n of ['roof_fl_0', 'roof_fl_1', 'roof_fr', 'roof_k', 'flag_0', 'flag_1', 'flag_2', 'flag_3', 'chunk_stone', 'chunk_tile', 'chunk_plank']) CP[n] = extractCastle(CG, n, { ao: false });
  { const d = CG.scene.getObjectByName('roof_fr_down'); CP.roof_fr_down = { pos: d.position.clone(), quat: d.quaternion.clone() }; }
  for (const n of ['cloud_a', 'cloud_b', 'cloud_c', 'meteor', 'parachute', 'shrine_skull']) G[n] = extractProp(EV, n, { ao: false });
  for (const n of ['giftbox', 'shrine']) G[n] = extractProp(EV, n);
  for (const n of ['tomb_round', 'tomb_cross', 'tomb_obelisk', 'tomb_cracked', 'tomb_heart', 'mound', 'fence', 'mushrooms', 'lantern', 'scarecrow']) G[n] = extractProp(P, n);
  for (const n of ['border_pebble', 'pebble', 'tuft_a', 'tuft_b', 'tuft_c', 'flower_daisy', 'flower_tulip', 'flower_sun']) G[n] = extractProp(P, n, { ao: false });
  // v8 vegetation (blender/world_trees.py): meadow trees and bushes, the burned lava set (ember pieces carry aEm = 1)
  for (const n of ['tree_oak', 'tree_apple', 'tree_pine', 'tree_birch', 'bush_leafy', 'bush_berry', 'bush_flower',
    'tree_burnt_a', 'tree_burnt_b', 'tree_burnt_pine', 'shrub_burnt', 'rock_ember']) G[n] = extractTree(TG, n);
  for (const n of ['obsidian', 'ash_tuft']) G[n] = extractProp(TG, n, { ao: false });
  for (const n of ['volcano_a', 'volcano_b']) G[n] = extractTree(LG, n);   // v8 lava scenery (blender/world_lava.py)
  prog(0.7);

  // ---- slab: Blender sides + a flat clay top made here
  const statics = [];
  const slabParts = [];
  {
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
      slabParts.push(boxUV(slim(g), 1.4));
    });
  }
  // the lawn (meadow) / volcanic ash (lava) top: one vertex-coloured plane with two colour sets; lava cracks glow in its shader
  const topU = { uLava: { value: 0 }, uTime: V.uTime, uNightL: { value: 0 }, tAsh: { value: TX.ash }, tAshN: { value: TX.ashN } };
  const topMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, normalMap: fp, normalScale: new THREE.Vector2(0.55, 0.55) });
  topMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, topU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWxz;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWxz = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
if (uLava > 0.001) {                                        // v8: real burned-ground detail (CC0 photo texture) on the ash
  float ad = texture2D(tAsh, vWxz * 0.3).r;
  diffuseColor.rgb *= mix(1.0, 0.45 + 1.25 * ad, uLava * 0.85);
}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uLava > 0.001) {
  vec3 tn = texture2D(tAshN, vWxz * 0.3).xyz * 2.0 - 1.0;
  vec3 wn = normalize(vec3(tn.x * 0.9, tn.z, -tn.y * 0.9));
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(wn, 0.0)).xyz), uLava * 0.75));
}`).replace('#include <common>', `#include <common>
uniform float uLava, uTime, uNightL; uniform sampler2D tAsh, tAshN; varying vec2 vWxz;
vec2 lh2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float lvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lh2(i).x, lh2(i + vec2(1, 0)).x, f.x), mix(lh2(i + vec2(0, 1)).x, lh2(i + vec2(1, 1)).x, f.x), f.y); }
// distance to the nearest voronoi cell border (cracked basalt plates)
float vedge(vec2 p) {
  vec2 n = floor(p), f = fract(p), mg = vec2(0.0), mr = vec2(0.0); float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), o = lh2(n + g), r = g + o - f; float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(float(i), float(j)), o = lh2(n + g), r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return md;
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{                                                          // v8g: snow drifts and twinkling ice crystals where it is frozen
  float sn = uFrost * iceMask(vWxz.x);
  if (sn > 0.001) {
    float dr = lvn(vWxz * 0.9) * 0.6 + lvn(vWxz * 3.1 + 5.0) * 0.4;
    diffuseColor.rgb *= mix(1.0, 0.86 + 0.2 * dr, sn);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.93, 1.05), sn * (1.0 - smoothstep(0.3, 0.6, dr)));
    vec2 gc = floor(vWxz * 22.0); float gr = lh2(gc).x;
    float tw = step(0.965, gr) * max(0.0, sin(uTime * (2.0 + gr * 5.0) + gr * 60.0));
    totalEmissiveRadiance += vec3(0.9, 0.96, 1.0) * tw * tw * sn * 1.6;
  }
}
if (uLava > 0.001) {
  vec2 wp = vWxz + vec2(lvn(vWxz * 1.3) - 0.5, lvn(vWxz * 1.3 + 9.0) - 0.5) * 0.45;
  float e = vedge(wp * 0.62);
  float big = lvn(vWxz * 0.3 + 3.0);
  // hot cracks out in the border band; on the field only a few faint, thin ones (enemies must stay readable)
  float field = max(abs(vWxz.x) / ${(HX - 1.4).toFixed(2)}, abs(vWxz.y) / ${(HZ - 1.3).toFixed(2)});
  float rim = smoothstep(0.86, 1.0, field);
  float zone = mix(0.35 * smoothstep(0.55, 0.75, big), 1.0 * smoothstep(0.3, 0.55, big), rim);
  float w = 0.02 + 0.03 * rim;
  float crack = (1.0 - smoothstep(0.0, w, e)) * zone;
  float halo = (1.0 - smoothstep(0.0, w * 3.0, e)) * zone;
  float pulse = 0.78 + 0.22 * sin(uTime * 1.3 + big * 14.0 + vWxz.x * 0.7);
  diffuseColor.rgb *= 1.0 - 0.6 * halo * uLava;
  float iceG = 1.0 - uIce * iceMask(vWxz.x);               // v8g: frozen cracks stop glowing and turn icy blue
  totalEmissiveRadiance += (vec3(1.0, 0.34, 0.05) * crack * 1.7 + vec3(0.8, 0.14, 0.02) * halo * 0.12) * pulse * uLava * (0.8 + 0.5 * uNightL) * iceG;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.8, 0.95), crack * uLava * (1.0 - iceG));
  // smouldering ember patches
  float pat = smoothstep(0.74, 0.86, lvn(vWxz * 0.9 + 17.0)) * smoothstep(0.9, 1.02, field);
  totalEmissiveRadiance += vec3(0.8, 0.2, 0.03) * pat * (0.35 + 0.25 * sin(uTime * 2.1 + vWxz.y * 3.0)) * uLava * iceG;
}`);
    moodHook(sh);
  };
  topMat.customProgramCacheKey = () => 'bonestomp-top';
  let topMesh;
  {
    const top = new THREE.PlaneGeometry(2 * HX, 2 * HZ, 140, 112);
    top.rotateX(-Math.PI / 2);
    const p = top.attributes.position, hx = HX - LIP + 0.03, hz = HZ - LIP + 0.03, r = RC - LIP + 0.03;
    const c = new Float32Array(p.count * 3), cl = new Float32Array(p.count * 3);
    // v4: richer, slightly deeper greens; the play area is a calm mown lawn with soft stripes
    const base = teal(new THREE.Color(0x6aae3e)), light = teal(new THREE.Color(0x7dbf4a)), dark = teal(new THREE.Color(0x559633)), tmp = new THREE.Color();
    // v8 lava: charcoal ash, lighter ash drifts, scorched reddish earth toward the borders
    const ash = new THREE.Color(0x2c2a2a), ashL = new THREE.Color(0x4c4848), ashD = new THREE.Color(0x181617), burnt = new THREE.Color(0x33201a);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), z = p.getZ(i);
      x = Math.max(-hx, Math.min(hx, x)); z = Math.max(-hz, Math.min(hz, z));
      const cx = Math.abs(x) - (hx - r), cz = Math.abs(z) - (hz - r);
      if (cx > 0 && cz > 0) { const l = Math.hypot(cx, cz); if (l > r) { x = Math.sign(x) * (hx - r + cx / l * r); z = Math.sign(z) * (hz - r + cz / l * r); } }
      const edge = !inRoundRect(x, z, hx - 0.05, hz - 0.05, r);
      p.setXYZ(i, x, edge ? -0.004 : 0.0, z);
      const n = fbm(x * 0.35 + 3, z * 0.35 + 7), n2 = vnoise(x * 1.6, z * 1.6);
      const lawn = (1 - smooth(PLAY.x1 - 0.6, PLAY.x1 + 0.6, Math.abs(x))) * (1 - smooth(PLAY.z0 + 0.4, PLAY.z0 - 0.4, z)) * (1 - smooth(PLAY.z1 - 0.2, PLAY.z1 + 0.4, z));
      tmp.copy(base).lerp(light, smooth(0.5, 0.75, n) * (0.85 - 0.45 * lawn)).lerp(dark, smooth(0.45, 0.2, n) * (0.7 - 0.35 * lawn));
      const stripe = smooth(-0.25, 0.25, Math.sin((x + 0.5) * Math.PI / 1.1));   // mower stripes along z
      tmp.multiplyScalar((0.96 + 0.08 * n2) * (1 + lawn * (0.045 * stripe - 0.02)));
      c[i * 3] = tmp.r; c[i * 3 + 1] = tmp.g; c[i * 3 + 2] = tmp.b;
      const n3 = fbm(x * 0.6 + 21, z * 0.6 + 4);
      tmp.copy(ash).lerp(ashL, smooth(0.5, 0.78, n3) * (0.55 + 0.3 * lawn)).lerp(ashD, smooth(0.42, 0.18, n) * 0.8).lerp(burnt, (1 - lawn) * smooth(0.35, 0.65, n2) * 0.45);
      tmp.multiplyScalar(0.92 + 0.16 * n2);
      cl[i * 3] = tmp.r; cl[i * 3 + 1] = tmp.g; cl[i * 3 + 2] = tmp.b;
    }
    top.setAttribute('color', new THREE.BufferAttribute(c, 3));
    top.userData.lavaColor = cl;
    top.computeVertexNormals();
    boxUV(top, 2.2);
    topMesh = new THREE.Mesh(top, topMat);
    topMesh.receiveShadow = true;
    root.add(topMesh);
  }

  // ---- static props (all merged into one draw call)
  const blockers = [];                     // circles where no grass grows: [x, z, r]
  const swayParts = [], swayLava = [];
  const put = (name, x, z, o = {}, rBlock = 0, into = statics) => {
    into.push(boxUV(placed(G[name].body, x, z, o), 0.9));
    if (rBlock) blockers.push([x, z, rBlock * (o.s || 1)]);
  };
  // fence: back row and both sides (v8: longer for the bigger slab)
  const FX = HX - 0.26, FZ = HZ - 0.26, nBack = Math.round((2 * HX - 3) / 2);
  for (let k = 0; k < nBack; k++) put('fence', -(nBack - 1) + 2 * k + rnd(-0.03, 0.03), -FZ + rnd(-0.04, 0.04), { ry: rnd(-0.04, 0.04), tilt: 0.06, sy: rnd(0.92, 1.06) }, 0);
  for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) put('fence', sx * FX, -FZ + 1.2 + 2 * k, { ry: sx * Math.PI / 2 + rnd(-0.04, 0.04), tilt: 0.06, sy: rnd(0.92, 1.06) }, 0);
  for (let x = -nBack; x <= nBack; x += 1) blockers.push([x, -FZ, 0.25]);
  for (const sx of [-1, 1]) for (let z = -FZ + 0.2; z <= -FZ + 10.2; z += 1) blockers.push([sx * FX, z, 0.25]);
  // trees: back and side edges, a couple at the front corners (v8: four species from Blender, lava map: burned trees)
  const trees = [['tree_oak', -9.15, -7.1, 1.15], ['tree_pine', -6.9, -7.45, 1.15], ['tree_apple', -4.6, -7.35, 1.05], ['tree_birch', -2.4, -7.5, 1.12],
    ['tree_oak', -0.1, -7.55, 1.0], ['tree_pine', 2.2, -7.45, 1.2], ['tree_birch', 4.4, -7.5, 1.08], ['tree_apple', 6.6, -7.4, 1.1], ['tree_pine', 9.05, -6.9, 1.08],
    ['tree_birch', -9.4, -4.3, 0.98], ['tree_oak', -9.45, -1.1, 0.92], ['tree_pine', -9.4, 2.4, 0.9], ['tree_apple', 9.45, -3.4, 0.95], ['tree_birch', 9.4, 0.2, 0.95], ['tree_oak', 9.45, 3.3, 0.88],
    ['tree_pine', -9.3, 5.6, 0.72], ['tree_birch', 9.3, 6.2, 0.7]];
  const BURNT = { tree_oak: 'tree_burnt_a', tree_apple: 'tree_burnt_b', tree_pine: 'tree_burnt_pine', tree_birch: 'tree_burnt_b' };
  for (const [n, x, z, s] of trees) {
    const ry = rnd(-0.6, 0.6), tint = [rnd(0.94, 1.05), rnd(0.96, 1.04), rnd(0.92, 1.02)];
    put(n, x, z, { s, ry, tilt: 0.05, tint }, 0.45, swayParts);
    put(BURNT[n], x, z, { s: s * (n === 'tree_birch' ? 0.95 : 1.05), ry: ry + rnd(-0.5, 0.5), tilt: 0.06 }, 0, swayLava);
  }
  const bushes = [['bush_leafy', -8.1, -7.35, 1], ['bush_berry', -5.75, -7.6, 1.05], ['bush_flower', -3.5, -7.6, 0.95], ['bush_leafy', -1.25, -7.7, 1], ['bush_berry', 1.1, -7.7, 0.95],
    ['bush_flower', 3.3, -7.6, 1], ['bush_leafy', 5.5, -7.65, 0.95], ['bush_berry', 7.8, -7.45, 0.95],
    ['bush_berry', -9.5, -5.8, 0.95], ['bush_flower', -9.55, -2.7, 0.9], ['bush_leafy', -9.55, 0.7, 0.9], ['bush_berry', -9.55, 4.0, 0.85],
    ['bush_flower', 9.55, -5.2, 0.9], ['bush_leafy', 9.55, -1.6, 0.9], ['bush_berry', 9.55, 1.8, 0.85], ['bush_flower', 9.55, 4.7, 0.8],
    // the front strip: a few low bushes (they never hide anything)
    ['bush_leafy', -8.3, 7.25, 0.68], ['bush_flower', -5.4, 7.6, 0.55], ['bush_berry', -2.6, 7.65, 0.5], ['bush_leafy', 2.7, 7.65, 0.52], ['bush_flower', 5.5, 7.55, 0.55], ['bush_berry', 8.3, 7.15, 0.66]];
  for (const [n, x, z, s] of bushes) {
    put(n, x, z, { s, ry: rnd(-3, 3), tilt: 0.05 }, 0.5, swayParts);
    put(R() < 0.55 ? 'shrub_burnt' : 'rock_ember', x, z, { s: s * rnd(0.95, 1.25), ry: rnd(-3, 3), tilt: 0.05 }, 0, swayLava);
  }
  for (const [x, z, s] of [[-9.2, 0.15, 1], [8.7, -5.9, 0.9], [-4.2, -6.9, 0.8], [9.25, 2.6, 0.85], [-8.4, -5.6, 0.7], [2.3, -6.95, 0.75], [-7.0, 7.4, 0.6], [7.0, 7.1, 0.65]]) put('mushrooms', x, z, { s, ry: rnd(-3, 3) }, 0.25);
  const lanterns = [[-9.0, 3.4], [8.3, -6.85]];
  const glowGeos = [];
  for (const [x, z] of lanterns) {
    put('lantern', x, z, { ry: rnd(-0.3, 0.3) }, 0.2);
    glowGeos.push(placed(G.lantern.glow, x, z, {}));
  }
  blockers.push([HOARD.x, HOARD.z, HOARD.r + 0.08]);
  blockers.push([9.2, 4.6, 0.22], [-9.25, -5.1, 0.22], [-4.4, 7.55, 0.22], [4.4, 7.55, 0.22]);   // extra lanterns (placed further down)
  const scareGeo = boxUV(placed(G.scarecrow.body, 0, 0, { ry: 0, s: 1 }), 0.9);   // shown by setUpgrades({scare})
  let staticMesh, swayMesh, swayLavaMesh, slabMesh, swayMatRef;
  const slabU = { uLava: topU.uLava, uTime: V.uTime, tCliff: { value: TX.cliff } };
  const slabMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, normalMap: fp, normalScale: new THREE.Vector2(0.5, 0.5) });
  slabMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, slabU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp, vWn;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLava, uTime; uniform sampler2D tCliff; varying vec3 vWp, vWn; float cliffL;')
      .replace('#include <color_fragment>', `#include <color_fragment>
cliffL = 0.5;
if (uLava > 0.001) {
  vec3 an = abs(normalize(vWn)); an = an * an; an /= an.x + an.y + an.z;
  cliffL = texture2D(tCliff, vWp.zy * vec2(0.22, 0.42)).r * an.x + texture2D(tCliff, vWp.xy * vec2(0.22, 0.42)).r * an.z + texture2D(tCliff, vWp.xz * 0.25).r * an.y;
  float cv = smoothstep(0.22, 0.72, cliffL);
  vec3 rock = mix(vec3(0.02, 0.017, 0.019), vec3(0.24, 0.19, 0.17), cv * cv);
  float k = 0.75 + 0.25 * smoothstep(0.02, -0.3, vWp.y);   // the rolled rim on top turns to basalt too
  diffuseColor.rgb = mix(diffuseColor.rgb, rock, uLava * k);
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (uLava > 0.001) {
  float hot = 1.0 - smoothstep(${SEA.toFixed(2)}, ${(SEA + 0.75).toFixed(2)}, vWp.y);
  float vein = (1.0 - smoothstep(0.12, 0.24, cliffL)) * (1.0 - smoothstep(${(SEA + 0.2).toFixed(2)}, -0.3, vWp.y));
  totalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * (hot * hot * (1.0 + 0.3 * sin(uTime * 1.7 + vWp.x * 0.9 + vWp.z * 0.7)) + vein * 0.5) * uLava * (1.0 - uIce * iceMask(vWp.x));
}`);
    moodHook(sh);
  };
  slabMat.customProgramCacheKey = () => 'bonestomp-slab8';
  const swayU = { uEmber: { value: 0 } };
  {
    // v8: the slab sides are their own mesh: on the lava map they become layered basalt cliffs (triplanar CC0 rock
    // texture) glowing hot where they meet the lava sea
    slabMesh = new THREE.Mesh(mergeGeometries(slabParts), slabMat);
    slabMesh.castShadow = slabMesh.receiveShadow = true;
    root.add(slabMesh);
    const merged = mergeGeometries(statics);
    staticMesh = new THREE.Mesh(merged, clay);
    staticMesh.castShadow = staticMesh.receiveShadow = true;
    root.add(staticMesh);
    // trees and bushes sway gently (vertex shader on world-space positions); lava: ember pieces glow (aEm)
    const swayMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, normalMap: fp, normalScale: new THREE.Vector2(0.5, 0.5) });
    swayMat.onBeforeCompile = sh => {
      sh.uniforms.uTime = V.uTime; sh.uniforms.uEmber = swayU.uEmber;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aEm; varying float vEm;').replace('#include <begin_vertex>', `#include <begin_vertex>
float swk = smoothstep(0.25, 2.6, position.y); swk *= swk;
float swo = sin(uTime * 1.3 + position.x * 0.6 + position.z * 0.4) * 0.06 + sin(uTime * 2.2 + position.x * 1.7 + position.y * 2.0) * 0.012;
transformed.x += swo * swk; transformed.z += swo * swk * 0.35;
vEm = aEm * (0.7 + 0.3 * sin(uTime * 3.1 + position.x * 5.0 + position.y * 7.0));`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uEmber; varying float vEm;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vEm * uEmber;');
      moodHook(sh);
    };
    swayMat.customProgramCacheKey = () => 'bonestomp-sway8';
    swayMatRef = swayMat;
    swayMesh = new THREE.Mesh(mergeGeometries(swayParts), swayMat);
    swayMesh.castShadow = swayMesh.receiveShadow = true;
    root.add(swayMesh);
    swayLavaMesh = new THREE.Mesh(mergeGeometries(swayLava), swayMat);
    swayLavaMesh.castShadow = swayLavaMesh.receiveShadow = true; swayLavaMesh.visible = false;
    root.add(swayLavaMesh);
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

  // ---- graves (v8: a ring round the castle, each facing it; the stone stands on the outside)
  const stoneKinds = [['tomb_round', 0.42], ['tomb_cross', 0.36], ['tomb_obelisk', 0.3], ['tomb_cracked', 0.42], ['tomb_heart', 0.5]];
  const stoneGeo = stoneKinds.map(([n]) => boxUV(G[n].body.clone(), 0.9));
  const moundGeo = boxUV(G.mound.body.clone(), 0.9);
  const ordered = orderGraves(GRAVE_XZ);
  const graves = ordered.map(([x, z], i) => {
    const kind = [0, 1, 3, 2, 4, 0, 1, 4, 3, 0, 2, 1, 4, 3][i % 14];
    const face = Math.atan2(HOARD.x - x, HOARD.z - z) + rnd(-0.22, 0.22);      // local +z (the mound side) toward the castle
    const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = face; grp.visible = false;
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
    const cs = Math.cos(face), sn = Math.sin(face), px = pivot.position.x, pz = pivot.position.z;
    const sx = x + px * cs + pz * sn, sz = z - px * sn + pz * cs;
    blockers.push([x, z, 0.5], [sx, sz, 0.48]);
    return { x, z, mesh: grp, face, stone: { x: sx, z: sz, r: stoneKinds[kind][1] * STONE_S }, _pivot: pivot, _mound: mound, _moundS: mound.scale.clone(), _pop: -1, _shake: -1, _shakeK: 1 };
  });
  prog(0.84);

  // ---- grass tufts, flowers, pebbles (instanced)
  const free = (x, z, pad = 0) => {
    if (!inRoundRect(x, z, HX - 0.32, HZ - 0.32, RC - 0.3)) return false;
    for (const [bx, bz, br] of blockers) { const dx = x - bx, dz = z - bz; if (dx * dx + dz * dz < (br + pad) * (br + pad)) return false; }
    return true;
  };
  // v4 "clean": the play field (where enemies walk) is a calm mown lawn; flowers, pebbles and tall tufts stay at the borders
  // v8: the play field is the whole inner rectangle round the castle
  const inPlay = (x, z, pad = 0) => Math.abs(x) < PLAY.x1 - 0.3 + pad && z > PLAY.z0 + 0.1 - pad && z < PLAY.z1 - 0.1 + pad;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), col = new THREE.Color();
  const tintGrass = g => {                // darker base, lighter rounded tips
    const p = g.attributes.position, c = g.attributes.color;
    for (let i = 0; i < p.count; i++) { const k = 0.68 + 0.5 * smooth(0, 0.24, p.getY(i)); c.setXYZ(i, k, k, k); }
    return boxUV(g, 0.35);
  };
  const GRASS = ['#6aae3d', '#78bb45', '#82c24b', '#8fcb54', '#5fa337', '#73b742'].map(h => teal(new THREE.Color(h)));   // v4: deeper, v5: a bit teal
  const ASHG = ['#3a3533', '#2e2a29', '#45403c', '#353030', '#4d4540', '#2a2524'].map(h => new THREE.Color(h));         // v8 lava: dry ashy tufts
  const nTufts = PHONE ? 1500 : 2500;                    // v8f: fewer (perf); the border band stays dense
  const spots = [];
  for (let tries = 0; spots.length < nTufts && tries < nTufts * 6; tries++) {
    const x = rnd(-HX, HX), z = rnd(-HZ, HZ);
    const edge = Math.max(smooth(PLAY.x1 - 1.4, PLAY.x1 + 0.6, Math.abs(x)), smooth(PLAY.z0 + 1.2, PLAY.z0 - 0.6, z), smooth(PLAY.z1 - 0.2, PLAY.z1 + 0.5, z));
    let dens = (0.12 + 0.88 * smooth(0.38, 0.66, fbm(x * 0.5 + 11, z * 0.5 + 2))) * (0.55 + 0.45 * edge) + 0.35 * edge;
    if (inPlay(x, z)) dens *= 0.075;
    if (R() > dens || !free(x, z)) continue;
    spots.push([x, z]);
  }
  const tuftKinds = ['tuft_a', 'tuft_b', 'tuft_c'].map(n => tintGrass(G[n].body.clone()));
  const ashTuft = tintGrass(G.ash_tuft.body.clone());
  const buckets = [[], [], []];
  for (const s of spots) buckets[R() < 0.45 ? 0 : R() < 0.6 || inPlay(s[0], s[1]) ? 1 : 2].push(s);
  const vegMeshes = [], tuftMeshes = [], flowerMeshes = [];
  buckets.forEach((list, k) => {
    const im = new THREE.InstancedMesh(tuftKinds[k], veg, list.length);
    const lavaCols = new Float32Array(list.length * 3);
    list.forEach(([x, z], i) => {
      const s = rnd(1.05, 1.65) * (k === 2 ? 1.25 : 1);
      q.setFromEuler(e.set(rnd(-0.12, 0.12), rnd(0, 6.28), rnd(-0.12, 0.12)));
      // short, mown grass where enemies walk so even small ones stay visible; lush at the edges
      const play = inPlay(x, z) ? 0.42 : 1;
      m4.compose(pv.set(x, 0, z), q, sv.set(s * (play < 1 ? 0.8 : 1), s * rnd(0.85, 1.2) * play, s * (play < 1 ? 0.8 : 1)));
      im.setMatrixAt(i, m4);
      const n = fbm(x * 0.35 + 3, z * 0.35 + 7);
      im.setColorAt(i, col.copy(pick(GRASS)).lerp(GRASS[3], smooth(0.55, 0.8, n) * 0.5).multiplyScalar(play < 1 ? rnd(1.0, 1.05) : rnd(0.94, 1.06)));
      col.copy(pick(ASHG)).multiplyScalar(rnd(0.85, 1.15));
      if (R() < 0.035 && play === 1) col.setRGB(0.32, 0.1, 0.03);           // a few smouldering tufts
      col.toArray(lavaCols, i * 3);
    });
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.userData.lavaColor = lavaCols;
    if (k === 0) im.userData.lavaGeo = ashTuft;
    im.userData.full = list.length;   // v8f: setDetail() draws fewer of them on slow devices (spots are random, so it thins evenly)
    root.add(im); vegMeshes.push(im); tuftMeshes.push(im);
  });
  // flowers: little clumps
  const flowerKinds = ['flower_daisy', 'flower_tulip', 'flower_sun'].map(n => boxUV(G[n].body.clone(), 0.35));
  const fl = [[], [], []];
  for (let c = 0; c < 44; c++) {
    let cx, cz, t = 0;
    do { cx = rnd(-HX + 0.4, HX - 0.4); cz = rnd(-HZ + 0.4, HZ - 0.3); t++; } while ((!free(cx, cz, 0.05) || inPlay(cx, cz, 0.2)) && t < 40);
    if (inPlay(cx, cz, 0.2)) continue;
    const k = c % 3, n = 3 + (R() * 5 | 0);
    for (let i = 0; i < n; i++) { const x = cx + rnd(-0.35, 0.35), z = cz + rnd(-0.3, 0.3); if (free(x, z) && !inPlay(x, z)) fl[k].push([x, z]); }
  }
  // the front strip: a border of flower clumps along the front edge
  for (let x = -9.2; x <= 9.3; x += 1.15) {
    const z = HZ - 0.55 + rnd(-0.2, 0.15);
    for (let i = 0; i < 4; i++) { const fx = x + rnd(-0.4, 0.4), fz = Math.min(HZ - 0.3, z + rnd(-0.18, 0.15)); if (free(fx, fz) && !inPlay(fx, fz)) fl[(((i + (x * 3 | 0)) % 3) + 3) % 3].push([fx, fz]); }
  }
  fl.forEach((list, k) => {
    const im = new THREE.InstancedMesh(flowerKinds[k], veg, list.length);
    list.forEach(([x, z], i) => {
      const s = rnd(0.9, 1.4);
      q.setFromEuler(e.set(rnd(-0.15, 0.15), rnd(0, 6.28), rnd(-0.15, 0.15)));
      m4.compose(pv.set(x, 0, z), q, sv.set(s, s, s)); im.setMatrixAt(i, m4);
      im.setColorAt(i, col.setScalar(rnd(0.95, 1.08)));
    });
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    root.add(im); vegMeshes.push(im); flowerMeshes.push(im);
  });
  // v8 lava: obsidian shards and glowing coals where the flowers were (hidden on the meadow)
  const lavaDecor = [];
  {
    const shards = [...fl[0], ...fl[2]].filter((_, i) => i % 2 === 0), coalsP = fl[1].filter((_, i) => i % 2 === 0).concat(fl[0].filter((_, i) => i % 5 === 1));
    const ob = new THREE.InstancedMesh(boxUV(G.obsidian.body.clone(), 0.3), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.1, envMapIntensity: 1.6 }), shards.length);
    shards.forEach(([x, z], i) => {
      const s = rnd(1.0, 1.8);
      q.setFromEuler(e.set(rnd(-0.2, 0.2), rnd(0, 6.28), rnd(-0.2, 0.2))); m4.compose(pv.set(x, 0, z), q, sv.set(s, s * rnd(0.8, 1.3), s)); ob.setMatrixAt(i, m4);
      ob.setColorAt(i, col.setScalar(rnd(0.8, 1.3)));
    });
    ob.castShadow = true; ob.receiveShadow = true; ob.frustumCulled = false; ob.visible = false;
    const coalMat = new THREE.MeshStandardMaterial({ color: 0x3a1a10, emissive: 0xff5a12, emissiveIntensity: 1.6, roughness: 0.8 });
    const coalGeo = new THREE.IcosahedronGeometry(0.06, 1); coalGeo.scale(1, 0.55, 1);
    const coal = new THREE.InstancedMesh(coalGeo, coalMat, coalsP.length);
    coalsP.forEach(([x, z], i) => {
      const s = rnd(0.7, 1.5);
      q.setFromEuler(e.set(0, rnd(0, 6.28), 0)); m4.compose(pv.set(x, 0.01, z), q, sv.set(s, s, s)); coal.setMatrixAt(i, m4);
      coal.setColorAt(i, col.setScalar(rnd(0.6, 1.4)));
    });
    coal.frustumCulled = false; coal.visible = false;
    root.add(ob, coal); lavaDecor.push(ob, coal);
    lavaDecor.coalMat = coalMat;
  }
  // meadow pebbles
  let pebbleMesh;
  {
    const geo = boxUV(G.pebble.body.clone(), 0.3), list = [];
    for (let i = 0; i < 600 && list.length < 100; i++) { const x = rnd(-HX + 0.4, HX - 0.4), z = rnd(-HZ + 0.4, HZ - 0.2); if (free(x, z, 0.05) && !inPlay(x, z, 0.1)) list.push([x, z]); }
    const im = new THREE.InstancedMesh(geo, clay, list.length);
    const tints = ['#d9d3e8', '#efe6d4', '#c9c4dd', '#f6f1e6', '#e2cdb8'].map(h => new THREE.Color(h));
    const lavaT = ['#3a3438', '#2a2629', '#4a3f3c', '#332c2e', '#5a2a1c'].map(h => new THREE.Color(h));
    const lc = new Float32Array(list.length * 3);
    list.forEach(([x, z], i) => {
      const s = rnd(0.6, 1.5);
      q.setFromEuler(e.set(0, rnd(0, 6.28), 0)); m4.compose(pv.set(x, 0, z), q, sv.set(s, s * rnd(0.7, 1.1), s)); im.setMatrixAt(i, m4);
      im.setColorAt(i, col.copy(pick(tints)));
      pick(lavaT).toArray(lc, i * 3);
    });
    im.userData.lavaColor = lc;
    im.castShadow = im.receiveShadow = true;
    root.add(im);
    pebbleMesh = im;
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
      pos.set([rnd(-HX + 0.5, HX - 0.5), rnd(0.2, 1.4), rnd(-HZ + 0.2, HZ - 0.5)], i * 3);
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
  const aoHoard = aoList.push([HOARD.x, HOARD.z - 0.02, 2.5 * CASTLE_S]) - 1;                                // v7: soft contact shadow under the castle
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

  // ---- cracks: decal pool on the W x D grid (1 x 1 cells, same as ground.js) + raised clay shards
  const crkData = new Uint8Array(W * D);
  const crkTexData = new THREE.DataTexture(crkData, W, D, THREE.RedFormat, THREE.UnsignedByteType);
  crkTexData.magFilter = crkTexData.minFilter = THREE.LinearFilter; crkTexData.needsUpdate = true;
  V.uCrk.value = crkTexData;
  const NCELL = W * D;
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
  const cellIdx = (x, z) => Math.max(0, Math.min(W - 1, Math.floor(x + HX))) + W * Math.max(0, Math.min(D - 1, Math.floor(z + HZ)));
  function crack(x, z, k) {
    k = clamp01(k || 0);
    const i = cellIdx(x, z);
    let c = cells.get(i);
    if (!c) {
      if (k <= 0) return;
      const rs = mulberry32(i * 977 + 13);
      c = { i, x: (i % W) - HX + 0.5, z: Math.floor(i / W) - HZ + 0.5, k: 0, cur: 0, pop: 1, var: rs() * 4 | 0, rot: rs() * 6.283, ox: (rs() - 0.5) * 0.2, oz: (rs() - 0.5) * 0.2, shards: [], rs };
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
    for (const g of graves) if (g._seal) { g._seal.visible = false; g.sealT = 0; }
    for (const p of prints) p.m.visible = false;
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
      const glow = row === 2 ? smooth(0.85, 1, c.k) * (0.6 + 0.4 * Math.sin(T * 3 + c.i)) * Math.max(0.12 + 0.9 * night, 0.75 * lavaK) : 0;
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

  // ---- v8h: footprints: every stomp leaves a soft print in the ground's own colour that fades away.
  // The shape follows the foot's gear: bare toes, a sock, a sandal sole, sneaker tread or a chunky boot.
  const PRINT_KIND = { bare: 'bare', sock: 'sock', sandal: 'sandal', sneaker: 'sneaker', boot: 'boot', steel: 'boot', gold: 'gold' };
  const printTexes = {};
  const printTex = kind => printTexes[kind] || (printTexes[kind] = canvasTex(128, 192, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    const blob = (x, y, rx, ry, a = 0) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 6.283); g.fill(); g.restore(); };
    const sole = (pad = 0) => {      // a shoe outline: wide at the ball, narrow waist, round heel
      g.beginPath(); g.moveTo(64, 14 - pad);
      g.bezierCurveTo(104 + pad, 14, 112 + pad, 70, 100 + pad, 104); g.bezierCurveTo(92, 124, 90, 140, 92 + pad, 160);
      g.bezierCurveTo(94, 186 + pad, 38, 186 + pad, 40 - pad, 160); g.bezierCurveTo(42, 140, 36, 122, 26 - pad, 100);
      g.bezierCurveTo(14 - pad, 64, 26, 14, 64, 14 - pad); g.fill();
    };
    g.fillStyle = '#fff';
    if (kind === 'bare' || kind === 'sock') {
      g.filter = kind === 'sock' ? 'blur(5px)' : 'blur(2.5px)';
      blob(64, 122, 30, 46, 0.08); blob(61, 166, 25, 19); blob(66, 92, 36, 24, 0.1);
      if (kind === 'bare') for (const [x, y, r] of [[36, 46, 13], [58, 36, 10], [77, 38, 8.5], [93, 46, 7.5], [105, 58, 6.5]]) blob(x, y, r, r * 1.2);
      else blob(68, 58, 40, 24, 0.12);                 // a sock: the toes blur into one soft pad
    } else {
      g.filter = 'blur(1.5px)'; sole();
      g.filter = 'none'; g.fillStyle = 'rgba(0,0,0,0.55)';
      if (kind === 'sandal') { g.fillRect(30, 104, 70, 6); }
      if (kind === 'sneaker') for (let y = 30; y < 176; y += 12) { g.beginPath(); for (let x = 24; x <= 106; x += 10) g.lineTo(x, y + ((x / 10) & 1 ? 4 : -2)); g.lineWidth = 3.5; g.strokeStyle = 'rgba(0,0,0,0.5)'; g.stroke(); }
      if (kind === 'boot' || kind === 'gold') {
        g.fillRect(20, 128, 90, 12);                      // the gap in front of the heel block
        for (let y = 26; y < 120; y += 18) for (let x = 30 + ((y / 18) & 1) * 9; x < 100; x += 18) g.fillRect(x, y, 10, 10);
        for (let y = 148; y < 178; y += 14) for (let x = 46; x < 88; x += 14) g.fillRect(x, y, 8, 8);
        if (kind === 'gold') {           // the golden boot stamps a star into its heel
          g.fillStyle = '#fff'; g.fillRect(44, 144, 44, 36); g.fillStyle = 'rgba(0,0,0,0.6)'; g.beginPath();
          for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i & 1 ? 6 : 15; g.lineTo(66 + Math.cos(a) * r, 162 + Math.sin(a) * r); }
          g.fill();
        }
      }
    }
  }, false));
  const printGeo = flatQuad(1);
  const prints = [];
  const PRINT_COL = { lava: [0x0a0605, 0.42], meadow: [0x24561a, 0.2] };
  function footprint(x, z, rot = 0, size = 1, gear = 'bare') {
    if (!onFieldXZ(x, z)) return;
    let p = prints.length >= 10 ? prints.shift() : null;
    if (!p) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x000000, transparent: true, depthWrite: false, roughness: 1,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      p = { m: new THREE.Mesh(printGeo, mat) }; p.m.renderOrder = 1; p.m.receiveShadow = true; root.add(p.m);
    }
    const kind = PRINT_KIND[gear] || 'bare', tex = printTex(kind);
    if (p.m.material.alphaMap !== tex) { p.m.material.alphaMap = tex; p.m.material.needsUpdate = true; }
    const [col, op] = PRINT_COL[theme] || PRINT_COL.meadow;
    p.m.material.color.set(col); p.op = op; p.age = 0;
    const wide = kind === 'boot' || kind === 'gold' ? 1.12 : 1;
    p.m.position.set(x, 0.014, z); p.m.rotation.y = rot; p.m.scale.set(size * 1.0 * wide, 1, size * 1.5 * wide); p.m.visible = true;
    prints.push(p);
  }
  function updatePrints(dt) {
    for (const p of prints) {
      if (!p.m.visible) continue;
      p.age += dt;
      const k = Math.max(0, 1 - p.age / 5);
      p.m.material.opacity = p.op * Math.min(1, k * 2.5) * Math.min(1, p.age * 10);
      if (k <= 0) p.m.visible = false;
    }
  }
  const onFieldXZ = (x, z) => inRoundRect(x, z, HX - 0.4, HZ - 0.4, RC);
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

  // ================================================================ v7: the castle (replaces the treasure hoard)
  // A toy castle with 3 lives. Each damage level (0 intact, 1 hurt, 2 badly hurt, 3 rubble) is its own Blender body;
  // roofs, the flag and the pieces that break off are separate so they can fly. setDamage() swaps bodies under a
  // squash + dust burst while the newly broken pieces tumble away; collapse() sinks the castle into a rubble heap.
  const home = (() => {
    const grp = new THREE.Group(); grp.name = 'castle'; grp.position.set(HOARD.x, 0, HOARD.z); grp.scale.setScalar(CASTLE_S); root.add(grp);
    const pivot = new THREE.Group(); grp.add(pivot);                  // squash / shake pivot at the base
    const glossM = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.22, normalMap: fp, normalScale: new THREE.Vector2(0.2, 0.2) });
    glossM.onBeforeCompile = moodHook; glossM.customProgramCacheKey = () => 'bonestomp-gloss';
    const winM = vcGlow();
    const msh = (geo, mat, shadow = true) => { const o = new THREE.Mesh(geo, mat); o.castShadow = shadow; o.receiveShadow = true; return o; };
    const cloths = [];
    const build = (P, parent = pivot, at = P.pos) => {
      const g = new THREE.Group(); g.position.copy(at); g.quaternion.copy(P.quat);
      if (P.body) g.add(msh(boxUV(P.body, 0.5), clay));
      if (P.gloss) g.add(msh(boxUV(P.gloss, 0.5), glossM));
      if (P.glow) g.add(msh(P.glow, winM, false));
      if (P.cloth) {                                                  // flag cloth: keep the rest pose for the flutter
        const geo = P.cloth.clone(), m = msh(geo, clay); g.add(m);
        geo.computeBoundingBox();
        cloths.push({ g, geo, rest: Float32Array.from(geo.attributes.position.array), ax: geo.boundingBox.min.x, ay: geo.boundingBox.max.y });
      }
      g.userData.home = { p: g.position.clone(), q: g.quaternion.clone() };
      parent.add(g); return g;
    };
    const bodies = [0, 1, 2, 3].map(i => build(CP['castle_' + i]));
    // v8g: soot: every lost life makes the castle visibly darker and more scorched (bodies and roofs)
    const SOOT = [1, 0.74, 0.6, 0.47, 0.36, 0.27, 0.6];   // v8h: 6 stages by HP (index 6 = the collapsed heap)
    const sootMat = (base, k) => { if (k === 1) return base; const m = base.clone(); m.color.setRGB(k * 1.04, k, k * 0.94); m.onBeforeCompile = base.onBeforeCompile; m.customProgramCacheKey = base.customProgramCacheKey; return m; };
    const SOOTM = SOOT.map(k => new Map([[clay, sootMat(clay, k)], [glossM, sootMat(glossM, k)]]));
    const sootify = (o, L) => o.traverse(m => { if (!m.isMesh) return; m.userData.mat0 ||= m.material; const r = SOOTM[L].get(m.userData.mat0); if (r) m.material = r; });
    bodies.forEach((b, i) => sootify(b, i === 3 ? 6 : i * 2));
    let wear = 0;   // v8h: the worse half-step inside a damage level (more soot, smoke and fire)
    const roofFL = [build(CP.roof_fl_0), build(CP.roof_fl_1)], roofFR = build(CP.roof_fr), roofK = build(CP.roof_k);
    const flags = [0, 1, 2].map(i => build(CP['flag_' + i], roofK, CP['flag_' + i].pos.clone().sub(CP.roof_k.pos)));
    const flag3 = build(CP.flag_3);
    const brk1 = [0, 1, 2].map(i => build(CP['brk1_' + i], grp)), brk2 = [0, 1, 2, 3, 4].map(i => build(CP['brk2_' + i], grp));
    for (const b of [...brk1, ...brk2]) b.visible = false;
    const DOWN = CP.roof_fr_down, roofTilt = new THREE.Quaternion();
    // night: the keep window glows and casts a little warm light (the one point light the hoard used to have)
    const lightH = new THREE.PointLight(0xffb850, 0, 3.4 * CASTLE_S, 1.6); lightH.position.set(0, 1.0, 0.32);   // keep window: front face z ~ +0.19, y ~ 1.0 grp.add(lightH);
    const haloH = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffc35a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    haloH.position.set(0, 1.0, 0.24); haloH.scale.setScalar(0.9); grp.add(haloH);

    // ---- debris: instanced stones, roof tiles and planks with simple physics (they keep their spin when they land)
    function makeChunks(P, mat, n) {
      const im = new THREE.InstancedMesh(boxUV(mergeGeometries([P.body, P.gloss].filter(Boolean)), 0.5), mat, n);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; im.visible = false;
      for (let i = 0; i < n; i++) { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); }
      root.add(im);
      const st = Array.from({ length: n }, () => ({ t: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1 }));
      let next = 0, live = false;
      const dq = new THREE.Quaternion(), ax = new THREE.Vector3();
      return {
        im,
        emit(x, y, z, vx, vy, vz, s = 1, life = r2(1.4, 2.0)) {
          const c = st[next]; next = (next + 1) % n;
          c.t = 0; c.life = life; c.s = s; c.p.set(x, y, z); c.v.set(vx, vy, vz);
          c.q.setFromEuler(e.set(r2(0, 6), r2(0, 6), r2(0, 6))); c.w.set(r2(-12, 12), r2(-12, 12), r2(-12, 12));
          live = true; im.visible = true;
        },
        update(dt) {
          if (!live) return;
          let any = false;
          for (let i = 0; i < n; i++) {
            const c = st[i];
            if (c.t > c.life) { if (c.t < 90) { c.t = 99; m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); any = true; } continue; }
            any = true; c.t += dt; c.v.y -= 12 * dt;
            c.p.addScaledVector(c.v, dt);
            const rest = 0.03 * c.s;
            if (c.p.y < rest) { c.p.y = rest; c.v.y *= -0.3; c.v.x *= 0.55; c.v.z *= 0.55; c.w.multiplyScalar(0.5); }
            const wl = c.w.length();
            if (wl > 1e-3) { dq.setFromAxisAngle(ax.copy(c.w).divideScalar(wl), wl * dt); c.q.premultiply(dq); }
            const u = c.t / c.life, k = c.s * (u < 0.75 ? 1 : Math.max(0, 1 - (u - 0.75) / 0.25));
            m4.compose(c.p, c.q, sv.set(k, k, k)); im.setMatrixAt(i, m4);
          }
          im.instanceMatrix.needsUpdate = true;
          live = any; im.visible = any;
        },
      };
    }
    const stones = makeChunks(CP.chunk_stone, clay, PHONE ? 36 : 56), tiles = makeChunks(CP.chunk_tile, glossM, 20), planks = makeChunks(CP.chunk_plank, clay, 10);

    // ---- tumbling pieces: a broken-off group flies with spin, bounces, then shrinks away (life) or stays (life = 0)
    const tumblers = [];
    const tw = new THREE.Vector3(), tq = new THREE.Quaternion();
    function tumble(o, vx, vy, vz, spin, life = 2.2, rest = 0.05) {
      o.visible = true;
      const wp = o.getWorldPosition(new THREE.Vector3()), wq = o.getWorldQuaternion(new THREE.Quaternion());
      grp.attach(o);                                                  // keep its pose, fly in castle space
      o.position.copy(grp.worldToLocal(wp)); o.quaternion.copy(grp.quaternion.clone().invert().multiply(wq));
      tumblers.push({ o, v: new THREE.Vector3(vx, vy, vz), w: new THREE.Vector3(r2(-1, 1), r2(-1, 1), r2(-1, 1)).normalize().multiplyScalar(spin), t: 0, life, rest, s0: o.scale.x });
    }
    function updateTumblers(dt) {
      for (let i = tumblers.length - 1; i >= 0; i--) {
        const b = tumblers[i]; b.t += dt;
        b.v.y -= 11 * dt; b.o.position.addScaledVector(b.v, dt);
        if (b.o.position.y < b.rest) {
          if (b.v.y < -1.5) puffRing(grp.position.x + b.o.position.x * CASTLE_S, grp.position.z + b.o.position.z * CASTLE_S, 0.25, 4, null, 0.04);
          b.o.position.y = b.rest; b.v.y *= -0.28; b.v.x *= 0.5; b.v.z *= 0.5; b.w.multiplyScalar(0.45);
        }
        const wl = b.w.length();
        if (wl > 1e-3) { tq.setFromAxisAngle(tw.copy(b.w).divideScalar(wl), wl * dt); b.o.quaternion.premultiply(tq); }
        if (b.life > 0 && b.t > b.life) {
          const k = Math.max(0, 1 - (b.t - b.life) / 0.35);
          b.o.scale.setScalar(b.s0 * k + 1e-4);
          if (k <= 0) { b.o.visible = false; tumblers.splice(i, 1); }
        }
      }
    }
    function restore(o, parent) {                                     // put a piece back where Blender had it
      parent.add(o); o.position.copy(o.userData.home.p); o.quaternion.copy(o.userData.home.q); o.scale.setScalar(1);
    }

    // ---- state
    let level = 0, sq = 0, sqv = 0, shT = 9, shK = 0, flagK = 0, fall = null, col = null, smokeT = 0;
    const lp = new THREE.Vector3();
    const at = (x, y, z) => lp.set(x, y, z).applyMatrix4(pivot.matrixWorld);
    function configure() {
      const L = level;
      const stage = Math.min(5, L * 2 + wear);
      bodies.forEach((b, i) => { b.visible = i === L; b.position.set(0, 0, 0); b.scale.set(1, 1, 1); });
      if (L < 3) sootify(bodies[L], stage);
      restore(roofFL[0], pivot); restore(roofFL[1], pivot); restore(roofK, pivot); restore(roofFR, pivot);
      roofFL[0].visible = L === 0; roofFL[1].visible = false;   // v8g: the first hit blows the front-left roof clean off roofK.visible = L < 3; roofFR.visible = L < 3;
      for (const o of [roofK, roofFR, ...roofFL]) sootify(o, L < 3 ? stage : 4);
      if (stage === 1) {                                              // v8h: first scratches: the front roofs knocked crooked
        roofFL[0].quaternion.multiply(roofTilt.setFromEuler(e.set(0.1, 0, 0.2)));
        roofK.quaternion.multiply(roofTilt.setFromEuler(e.set(0.02, 0, -0.06)));
        roofFR.quaternion.multiply(roofTilt.setFromEuler(e.set(-0.05, 0, 0.14)));
      }
      if (L === 1) {                                                  // v8g: already crooked after the first hit
        roofK.quaternion.multiply(roofTilt.setFromEuler(e.set(0.04, 0, -0.09)));
        roofFR.quaternion.multiply(roofTilt.setFromEuler(e.set(-0.1, 0, 0.3)));
        roofFL[1].quaternion.multiply(roofTilt.setFromEuler(e.set(0.08, 0, 0.22)));
      }
      if (L >= 2) {                                                   // a badly crooked keep roof, the front-right roof lies in front
        roofK.quaternion.multiply(roofTilt.setFromEuler(e.set(0.1, 0, -0.22)));
        roofFL[1].quaternion.multiply(roofTilt.setFromEuler(e.set(0.14, 0, 0.18)));
        roofFR.position.copy(DOWN.pos); roofFR.quaternion.copy(DOWN.quat);
      }
      flags.forEach((f, i) => { f.visible = i === Math.min(L, 2); });
      flag3.visible = L === 3; flag3.scale.setScalar(1);
      for (const b of [...brk1, ...brk2]) b.visible = false;
      m4.compose(pv.set(aoList[aoHoard][0], 0.004, aoList[aoHoard][1]), q.identity(), sv.set(aoList[aoHoard][2] * (L === 3 ? 1.05 : 1), 1, aoList[aoHoard][2] * 0.85));
      aoMesh.setMatrixAt(aoHoard, m4); aoMesh.instanceMatrix.needsUpdate = true;
    }
    function stopAnims() {
      for (const b of tumblers) b.o.visible = false;
      tumblers.length = 0; fall = null; col = null;
      for (const b of [...brk1, ...brk2]) restore(b, grp);
    }
    // a burst of stones (and tiles) from a point on the castle (castle-local coordinates, x/z outward bias)
    function debris(x, y, z, n, sp = 1, tilesToo = 0) {
      pivot.updateMatrixWorld();
      for (let i = 0; i < n; i++) {
        const a = Math.atan2(z - 0.0, x) + r2(-0.9, 0.9), v = r2(1, 2.6) * sp, wpos = at(x + r2(-0.06, 0.06), y + r2(-0.05, 0.05), z + r2(-0.04, 0.04));
        const set = i < tilesToo ? tiles : stones;
        set.emit(wpos.x, wpos.y, wpos.z, Math.cos(a) * v, r2(1.8, 3.8) * Math.sqrt(sp), Math.sin(a) * v, r2(0.6, 1.15));
      }
    }
    function dustAt(x, y, z, n, r = 0.3, col = null) {
      pivot.updateMatrixWorld(); const w = at(x, y, z);
      for (let i = 0; i < n; i++) {
        const a = r2(0, 6.283), sp = r2(0.4, 1.4);
        dust.emit({ x: w.x + Math.cos(a) * r * 0.4, y: w.y + r2(-0.05, 0.1), z: w.z + Math.sin(a) * r * 0.4, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: r2(0.3, 1.2), drag: 2.5, g: -0.3,
          life: r2(0.7, 1.1), s0: r2(0.14, 0.22), s1: r2(0.4, 0.6), col: col ?? [0xe9dfcc, 0xd8cbb3, 0xf3ecdc][i % 3], a: 0.85 });
      }
    }
    // shake + squash + a few stones off the walls; fx/fz (world) = where the blow came from (debris flies off that side)
    function hit(power = 1, fx, fz) {
      const pw = Math.max(0.3, Math.min(2.5, +power || 1));
      sqv += 3.2 * pw; shT = 0; shK = pw; flagK = Math.min(2, flagK + 1.2 * pw);
      let a = r2(-2.4, -0.7);                                         // default: the front half
      if (fx !== undefined && fz !== undefined) a = Math.atan2(fz - HOARD.z, fx - HOARD.x);
      const x = Math.cos(a) * 0.55, z = Math.sin(a) * 0.45;
      debris(x, r2(0.3, 0.6), z, Math.round(3 + 2.5 * pw), 0.9);
      dustAt(x, 0.35, z, Math.round(4 + 3 * pw), 0.3);
      for (let i = 0; i < 6; i++) { const w = at(x, 0.4, z); sparks.emit({ x: w.x, y: w.y, z: w.z, vx: r2(-1.6, 1.6), vy: r2(1, 2.5), vz: r2(-1.6, 1.6), g: 4, drag: 2, life: 0.35, s0: 0.14, s1: 0.02, col: 0xfff2c0 }); }
      puffRing(grp.position.x, grp.position.z, 0.95, Math.round(6 + 4 * pw), null, 0.05);
    }
    function breakTo(L) {
      pivot.updateMatrixWorld();
      if (L === 1) {
        brk1.forEach((b, i) => { restore(b, grp); tumble(b, (i === 1 ? 1 : -1) * r2(0.4, 0.9), r2(2.6, 3.4), r2(1.3, 2.0), r2(6, 10), 2.4, 0.055); });
        dustAt(-0.29, 0.62, 0.32, 6, 0.2); dustAt(0.29, 0.62, 0.32, 6, 0.2); dustAt(-0.5, 1.15, 0.45, 4, 0.15, 0xf0b89a);
        debris(0, 0.6, 0.35, 6, 1, 2);
        hit(1.4);
      } else if (L === 2) {
        brk2.forEach((b, i) => { restore(b, grp); tumble(b, r2(-0.6, 0.6), r2(1.6, 2.6), r2(1.8, 2.8), r2(5, 9), 2.6, i < 3 ? 0.03 : 0.05); });
        fall = { t: 0, p0: roofFR.position.clone(), q0: roofFR.quaternion.clone(), landed: false };
        dustAt(0, 0.25, 0.4, 10, 0.3); dustAt(-0.3, 0.45, 0.35, 10, 0.3); dustAt(0.62, 0.7, 0.32, 8, 0.25);
        debris(-0.3, 0.45, 0.35, 10, 1.1); debris(0.62, 0.75, 0.32, 6, 0.9, 3);
        for (let i = 0; i < 3; i++) { const w = at(0, 0.2, 0.36); planks.emit(w.x, w.y, w.z, r2(-1, 1), r2(1.5, 3), r2(1.5, 2.6), 1); }
        hit(1.8);
      }
      configure();
      if (L === 2 && fall) { roofFR.position.copy(fall.p0); roofFR.quaternion.copy(fall.q0); }   // it falls from up there
      if (L === 1) { pivot.updateMatrixWorld(); tumble(roofFL[0], -r2(1.0, 1.4), r2(3.0, 3.6), r2(0.9, 1.3), r2(5, 8), 2.6, 0.12); dustAt(-0.62, 1.0, 0.3, 8, 0.25, 0xf0b89a); debris(-0.62, 1.0, 0.3, 6, 1, 4); }
    }
    function setDamage(L, animate = true) {
      L = Math.max(0, Math.min(3, Math.round(+L || 0)));
      if (L === level && !col) return;
      if (L === 3 && animate) { collapse(); return; }
      if (!animate || L < level) { stopAnims(); level = L; configure(); return; }
      if (col) { stopAnims(); }
      while (level < L) { level++; breakTo(level); }
    }
    function collapse() {
      if (col || level === 3) return;
      stopAnims();
      const from = level;
      col = { t: 0, from, swapped: false };
      configure();
      pivot.updateMatrixWorld();
      // the roofs (and the flag on the keep) tumble off outward
      const out = [[roofK, 0, 0.4, 0]]; if (from === 0) out.push([roofFL[0], -1, 0.2, 0.4]);
      if (from < 2) out.push([roofFR, 1, 0.2, 0.4]);
      for (const [o, sx, , sz] of out) tumble(o, sx * r2(0.9, 1.4) + r2(-0.3, 0.3), r2(2.6, 3.6), 0.9 + sz + r2(0, 0.5), r2(4, 7), 1.5, 0.12);
      hit(2.2);
      sqv += 4;
    }
    function updateCollapse(dt) {
      const c = col; c.t += dt; const t = c.t;
      const cur = bodies[c.from], rub = bodies[3];
      const u = smooth(0.12, 1.0, t);
      cur.position.set(Math.sin(t * 57) * 0.035 * (1 - u), -1.25 * u * u, Math.cos(t * 43) * 0.02 * (1 - u));
      cur.scale.set(1 + 0.12 * u, Math.max(0.05, 1 - 0.5 * u), 1 + 0.12 * u);
      if (t > 0.3) {
        rub.visible = true;
        const k = easeBack((t - 0.3) / 0.65);
        rub.scale.set(1.12 - 0.12 * clamp01((t - 0.3) / 0.65), Math.max(0.01, k), 1.12 - 0.12 * clamp01((t - 0.3) / 0.65));
        rub.position.y = -0.25 * (1 - clamp01((t - 0.3) / 0.5));
      } else rub.visible = false;
      if (t > 0.95) { flag3.visible = true; flag3.scale.setScalar(Math.max(0.001, easeBack((t - 0.95) / 0.35))); if (!c.flagged) { c.flagged = true; flagK = 2; } } else flag3.visible = false;
      // continuous debris and dust while it goes down; three big dust waves
      if (t < 0.95 && Math.random() < dt * 30) debris(r2(-0.7, 0.7), r2(0.2, 0.9) * (1 - u), r2(-0.2, 0.5), 1, 1.2, Math.random() < 0.3 ? 1 : 0);
      for (const [tt, n, r] of [[0.05, 10, 0.8], [0.35, 18, 1.1], [0.7, 18, 1.3], [1.05, 12, 1.2]]) {
        if (t - dt < tt && t >= tt) {
          for (let i = 0; i < n; i++) {
            const a = i / n * 6.283 + r2(-0.2, 0.2), sp = r2(0.8, 2.0) * r;
            dust.emit({ x: grp.position.x + Math.cos(a) * r * 0.6, y: r2(0.05, 0.6), z: grp.position.z + Math.sin(a) * r * 0.5, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp * 0.8, vy: r2(0.5, 1.8), drag: 2.2, g: -0.35,
              life: r2(1.0, 1.6), s0: r2(0.25, 0.4), s1: r2(0.7, 1.05), col: [0xe9dfcc, 0xd8cbb3, 0xcfc2ab, 0xf3ecdc][i % 4], a: 0.85 });
          }
          sqv += 2; shT = 0; shK = 1.2;
        }
      }
      if (t > 1.25) {
        level = 3; col = null; cur.visible = false; cur.position.set(0, 0, 0); cur.scale.set(1, 1, 1);
        rub.position.set(0, 0, 0); rub.scale.set(1, 1, 1); flag3.scale.setScalar(1);
      }
    }
    function updateFall(dt) {
      const f = fall; f.t += dt;
      const D = 0.75, u = clamp01(f.t / D);
      if (!f.landed) {
        const e2 = u * u * (1.6 - 0.6 * u);                           // accelerate toward the ground
        const ctrl = tw.copy(f.p0).lerp(DOWN.pos, 0.35); ctrl.y = f.p0.y + 0.35;
        const a = (1 - e2) * (1 - e2), b = 2 * (1 - e2) * e2, c = e2 * e2;
        roofFR.position.set(a * f.p0.x + b * ctrl.x + c * DOWN.pos.x, a * f.p0.y + b * ctrl.y + c * DOWN.pos.y, a * f.p0.z + b * ctrl.z + c * DOWN.pos.z);
        roofFR.quaternion.slerpQuaternions(f.q0, DOWN.quat, smooth(0, 1, Math.min(1, u * 1.15)));
        if (u >= 1) {
          f.landed = true; f.t = 0;
          const w = grp.localToWorld(tw.copy(DOWN.pos));
          puffRing(w.x, w.z, 0.5, 12, null, 0.05);
          for (let i = 0; i < 6; i++) tiles.emit(w.x + r2(-0.15, 0.15), 0.15, w.z + r2(-0.15, 0.15), r2(-1.5, 1.5), r2(1.5, 3), r2(-0.5, 1.8), r2(0.7, 1.1));
          sqv += 1.5;
        }
      } else {
        const k = Math.exp(-f.t * 7) * Math.abs(Math.sin(f.t * 18));
        roofFR.position.copy(DOWN.pos); roofFR.position.y += 0.07 * k;
        if (f.t > 0.6) { roofFR.position.copy(DOWN.pos); fall = null; }
      }
    }
    const v3 = new THREE.Vector3();
    function update(dt) {
      if (col) updateCollapse(dt);
      if (fall) updateFall(dt);
      updateTumblers(dt);
      stones.update(dt); tiles.update(dt); planks.update(dt);
      // squash spring and shake
      sqv += (-sq * 240 - sqv * 9) * dt; sq += sqv * dt;
      const s = Math.max(-0.22, Math.min(0.25, sq));
      pivot.scale.set(1 + 0.45 * s, 1 - s, 1 + 0.45 * s);
      if (shT < 0.6) {
        shT += dt; const k = Math.exp(-shT * 9) * shK;
        pivot.position.set(Math.sin(shT * 62) * 0.04 * k, 0, Math.cos(shT * 47) * 0.015 * k);
        pivot.rotation.z = Math.sin(shT * 51) * 0.025 * k;
      } else { pivot.position.set(0, 0, 0); pivot.rotation.z = 0; }
      // flag flutter: a travelling wave along the cloth, stronger for a moment after stomps and hits
      flagK = Math.max(0, flagK - dt * 1.2);
      for (const c of cloths) {
        if (!c.g.visible || !c.g.parent?.visible) continue;
        const p = c.geo.attributes.position, a = p.array, amp = 0.012 + 0.03 * Math.min(1.5, flagK);
        for (let i = 0; i < p.count; i++) {
          const x = c.rest[i * 3], y = c.rest[i * 3 + 1], d = Math.hypot(x - c.ax, y - c.ay);
          a[i * 3 + 2] = c.rest[i * 3 + 2] + Math.sin(T * (7 + 5 * Math.min(1, flagK)) - d * 24) * amp * Math.min(1, d / 0.12);
          a[i * 3 + 1] = y + Math.sin(T * 5.3 - d * 17) * amp * 0.25 * Math.min(1, d / 0.12);
        }
        p.needsUpdate = true;
      }
      // night glow from the keep window (only while it is still lit), smoke and embers when badly hurt
      const lit1 = level < 2 && !col;
      winM.emissiveIntensity = 0.7 + 1.9 * glowK;
      lightH.intensity = lit1 ? 1.8 * glowK * (0.92 + 0.08 * Math.sin(T * 2.7)) : 0;
      haloH.material.opacity = lit1 ? 0.75 * glowK : 0;
      const stg = col || level >= 3 ? 0 : level * 2 + wear;
      if (stg >= 1) {                                                   // v8h: a wisp, then grey smoke, then flames, black smoke and fire, then ablaze
        smokeT += dt;
        pivot.updateMatrixWorld();
        const bad = stg >= 3, RATE = [0, 3, 6, 11, 16, 26][stg], FIRE = [0, 0, 5, 12, 22, 38][stg];
        const SRC = stg >= 4 ? [[0.62, 0.62, 0.32], [-0.62, 0.95, 0.3], [0, 1.25, 0.1]] : stg === 3 ? [[-0.62, 1.0, 0.3], [0.62, 0.62, 0.32]] : [[-0.62, 1.0, 0.3]];
        if (Math.random() < dt * RATE) {
          const [sx, sy, sz] = SRC[(Math.random() * SRC.length) | 0], src = at(sx + r2(-0.08, 0.08), sy, sz + r2(-0.08, 0.08));
          dust.emit({ x: src.x, y: src.y, z: src.z, vx: r2(0.05, 0.25), vy: r2(0.55, 0.95), vz: r2(-0.08, 0.08), drag: 0.6, g: -0.2,
            life: r2(2.0, 3.0), s0: r2(0.14, 0.2), s1: bad ? r2(0.8, 1.15) : r2(0.55, 0.75),
            col: bad ? [0x3a3438, 0x4a4448, 0x2c272b][(Math.random() * 3) | 0] : [0x9c96a0, 0xaaa4ae, 0x8a8590][(Math.random() * 3) | 0], a: bad ? 0.72 : 0.5 });
        }
        // flames: bright licks at the base of each smoke source
        if (Math.random() < dt * FIRE) {
          const [sx, sy, sz] = SRC[(Math.random() * SRC.length) | 0], w = at(sx + r2(-0.09, 0.09), sy - 0.06, sz + r2(-0.05, 0.05));
          sparks.emit({ x: w.x, y: w.y, z: w.z, vx: r2(-0.15, 0.15), vy: r2(0.5, 1.2) * (stg === 5 ? 1.4 : 1), vz: r2(-0.15, 0.15), drag: 1.4, life: r2(0.35, 0.7),
            s0: stg === 5 ? r2(0.24, 0.36) : bad ? r2(0.18, 0.28) : r2(0.1, 0.16), s1: 0.02, col: [0xff7a1a, 0xffb02e, 0xffe07a][(Math.random() * 3) | 0] });
        }
      }
    }
    configure();
    return {
      x: HOARD.x, z: HOARD.z, r: HOARD.r, root: grp,
      get level() { return col ? 3 : level; },
      setDamage, hit, collapse,
      setWear(w) { w = w ? 1 : 0; if (w === wear) return; wear = w; if (!col) { configure(); if (w) { dustAt(0, 0.8, 0.35, 8, 0.3, 0x6a6468); debris(0.3, 0.7, 0.35, 4, 0.8); } } },
      reset() { stopAnims(); level = 0; wear = 0; sq = sqv = 0; shT = 9; configure(); },
      // world position above the castle (for floaters, hearts lost, etc.)
      top() { grp.updateMatrixWorld(); const lv = col ? 3 : level; return grp.localToWorld(new THREE.Vector3(0, lv >= 3 ? 0.95 : lv === 2 ? 1.85 : 2.1, 0.25)); },
      nudge(k) { flagK = Math.min(2, flagK + k * 1.5); sqv += 0.6 * k; },     // nearby stomps: the flag flutters, a tiny wobble
      update, meshes: [stones.im, tiles.im, planks.im],
    };
  })();

  // ---- garden upgrades (v7: they guard the castle; v8: the castle is in the middle, so they ring it all round)
  // Fence pickets on a full ring of radius 2.5 and the thorn hedge on a ring of 1.95 around HOARD (a = 0 is straight
  // behind the castle, -z). Fence levels 1..3 fill in 5 / 10 / 15 slots spread evenly round the ring.
  const FENCE_R = 2.5, HEDGE_R = 1.95, NSLOT = 15;     // v8: round the bigger castle
  const fenceOrder = [0, 5, 10, 3, 8, 13, 1, 6, 11, 4, 9, 14, 2, 7, 12];   // three evenly spread groups of five
  const mkSlots = (geo, rad, jitter) => {
    const im = new THREE.InstancedMesh(geo, clay, NSLOT);
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
    const step = 2 * Math.PI * rad / NSLOT;
    const sl = [...Array(NSLOT).keys()].map(i => {
      const a = 2 * Math.PI * i / NSLOT + r2(-0.03, 0.03), rr = rad + r2(-jitter, jitter);
      return { x: HOARD.x + Math.sin(a) * rr, z: HOARD.z - Math.cos(a) * rr, ry: Math.PI - a + r2(-0.04, 0.04), sx: step * 1.06, target: 0, s: 1, k: 0, t: 0 };   // +z of the model faces outward
    });
    sl.forEach((s, i) => { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); });
    root.add(im);
    return { im, sl };
  };
  const fence = mkSlots(ev(G.picket), FENCE_R, 0.02), hedge = mkSlots(ev(G.hedge), HEDGE_R, 0.03);
  const single = (geo, x, z, ry, s) => { const m = mesh(geo, clay); m.position.set(x, 0, z); m.rotation.y = ry; m.scale.setScalar(0.001); m.visible = false; root.add(m); return { m, s, target: 0, k: 0, t: 0 }; };
  const SCARE = [HOARD.x - 1.62, HOARD.z + 0.02], GNOME = [HOARD.x + 1.6, HOARD.z + 0.08], SPRINK = [HOARD.x, HOARD.z + 1.55];
  const scareU = single(scareGeo, SCARE[0], SCARE[1], 0.45, 0.95);
  const sprinkU = single(ev(G.sprinkler), SPRINK[0], SPRINK[1], 0, 1.35);
  let gnomeH = null, sprayT = -1;
  const upg = { fence: 0, scare: false, thorns: 0, sprinkler: false, gnome: false };
  function setUpgrades(o = {}) {
    Object.assign(upg, o);
    const fr = Math.max(0, Math.min(3, upg.fence | 0)), nf = [0, 5, 10, 15][fr];
    fenceOrder.forEach((si, j) => { const s = fence.sl[si]; const tg = j < nf ? 1 : 0; if (tg && !s.target) s.t = -j * 0.06; s.target = tg; });
    const tr = Math.max(0, Math.min(2, upg.thorns | 0));
    hedge.sl.forEach((s, i) => { const tg = tr >= 2 || (tr === 1 && i % 2 === 0) ? 1 : 0; if (tg && !s.target) s.t = -Math.min(i, NSLOT - i) * 0.05; s.target = tg; s.s = tr >= 2 ? 1.15 : 1; });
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
  function sprinklerBurst() { if (!upg.sprinkler) return; sprayT = 0; for (const a of [0, -1.6, 1.6, Math.PI]) impact(HOARD.x + Math.sin(a) * 2.3, HOARD.z - Math.cos(a) * 2.3, 1.1, 0.5); }

  // ---- extra lanterns (no point lights: emissive + halo only)
  let extraLanternMesh = null;
  const extraLanterns = [[9.2, 4.6], [-9.25, -5.1], [-4.4, 7.55], [4.4, 7.55]];      // v8: round the border (blockers pushed in the static props block)
  {
    const parts = [], glows = [];
    for (const [x, z] of extraLanterns) { parts.push(boxUV(placed(G.lantern.body, x, z, { s: 0.85 }), 0.9)); glows.push(placed(G.lantern.glow, x, z, { s: 0.85 })); }
    const lm = new THREE.Mesh(mergeGeometries(parts), clay); lm.castShadow = lm.receiveShadow = true; root.add(lm); extraLanternMesh = lm;
    root.add(new THREE.Mesh(mergeGeometries(glows), glowMat));
    for (const [x, z] of extraLanterns) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xffc46a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
      s.position.set(x, 0.9, z); s.scale.setScalar(1.7); root.add(s); halos.push(s);
    }
  }

  // ---- sky decor: clay clouds, floating islets, a hot-air balloon
  const skyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, normalMap: fp, normalScale: new THREE.Vector2(0.3, 0.3), emissive: 0xdde6f5, emissiveIntensity: 0.04 });
  const cloudDefs = [['cloud_a', -14.4, -1.5, -9.1, 1.7], ['cloud_b', 13.1, -1.0, -11, 1.6], ['cloud_c', 15.2, -2.2, -3.2, 1.5], ['cloud_a', -14, -3.0, 5.2, 1.4],
    ['cloud_b', 5.6, -2.5, -16.5, 2.0], ['cloud_c', -5, -1.6, -17, 1.8], ['cloud_b', 9.8, -3.4, 9.1, 1.6], ['cloud_c', -10, -3.0, 8.5, 1.5], ['cloud_a', -5.8, -7.6, 9.9, 1.7]];   // v8: pushed out for the bigger map
  const cloudKinds = ['cloud_a', 'cloud_b', 'cloud_c'];
  const cloudIM = cloudKinds.map(k => { const im = new THREE.InstancedMesh(boxUV(G[k].body.clone(), 1.6), skyMat, cloudDefs.filter(d => d[0] === k).length); im.frustumCulled = false; root.add(im); return im; });
  for (const im of cloudIM) for (let i = 0; i < im.count; i++) im.setColorAt(i, col.setRGB(0.8, 0.82, 0.86));   // v4: soft, not glaring white
  const cloudSt = cloudDefs.map(([k, x, y, z, s]) => ({ im: cloudIM[cloudKinds.indexOf(k)], i: 0, x, y, z, s, ph: r2(0, 6.28), sp: r2(0.04, 0.08), ry: r2(-0.4, 0.4),
    // v8 lava map: only the back clouds stay, lifted high above the map as big smoke puffs; the rest would sit in the lava
    yL: z < -8 ? r2(4.2, 6.2) : null, sL: s * 1.5 }));
  { const cnt = [0, 0, 0]; for (const c of cloudSt) c.i = cnt[cloudIM.indexOf(c.im)]++; }
  const islets = [['islet_a', 13.8, -1.8, 1.5, 1.0], ['islet_b', -13.6, -2.4, -3.6, 1.0]].map(([k, x, y, z, s]) => {
    const m = new THREE.Mesh(boxUV(G[k].body.clone(), 0.9), clay); m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = r2(0, 6.28);
    root.add(m); return { m, y, ph: r2(0, 6.28) };
  });
  const balloon = new THREE.Mesh(boxUV(G.balloon.body.clone(), 0.9), clay); balloon.scale.setScalar(1.0); root.add(balloon);
  function updateSky(dt) {
    for (const c of cloudSt) {
      const lv = lavaK > 0, cs = lv ? (c.yL === null ? 0 : c.sL) : c.s;
      const x = c.x + Math.sin(T * c.sp + c.ph) * 1.2, y = (lv && c.yL !== null ? c.yL : c.y) + Math.sin(T * 0.35 + c.ph) * 0.12;
      q.setFromEuler(e.set(0, c.ry + Math.sin(T * 0.05 + c.ph) * 0.1, 0));
      m4.compose(pv.set(x, y, c.z - (lv ? 3 : 0)), q, sv.set(cs, cs * (1 + 0.02 * Math.sin(T * 0.8 + c.ph)), cs)); c.im.setMatrixAt(c.i, m4);
    }
    for (const im of cloudIM) im.instanceMatrix.needsUpdate = true;
    for (const is of islets) { is.m.position.y = is.y + Math.sin(T * 0.6 + is.ph) * 0.15; is.m.rotation.y += dt * 0.03; }
    balloon.position.set(-7.8 + Math.sin(T * 0.03) * 1.8, -0.9 + Math.sin(T * 0.5) * 0.25, -15.5);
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
    const TIP = [1.75, 4.4], H = 7.2, pos = [], colA = [];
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
      idx.push(a, b, d, b, c, d);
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
    const SX = -6.3, SY = -0.62, SZ = HZ - 0.02;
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
    const defs = [[9.3, -3.2, 8.7, 0.46], [-9.9, -2.6, 8.2, 0.38], [4.9, -5.2, 7.8, 0.3], [12.4, -2.0, 1.8, 0.42]];
    const g = boxUV(G.islet_a.body.clone(), 0.9 * 0.4);      // tiny grassy islets drifting near the island
    const im = new THREE.InstancedMesh(g, clay, defs.length); im.frustumCulled = false;
    const st = defs.map(([x, y, z, s], i) => { im.setColorAt(i, col.setScalar(r6(0.92, 1.04))); return { x, y, z, s, ph: r6(0, 6.28), rx: r6(-0.12, 0.12), ry: r6(0, 6), rz: r6(-0.12, 0.12) }; });
    root.add(im);
    return { im, st };
  })();
  // ---- the waterfall: a ribbon arcing out of the spring and falling away into mist below the island
  const fallU = { uTime: V.uTime, uNight: { value: 0 }, uLava: { value: 0 }, uIceF: { value: 0 } };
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
      vertexShader: 'varying vec2 vUv; varying float vY; void main(){ vUv = uv; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uNight, uLava, uIceF; varying vec2 vUv; varying float vY;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  if (uLava > 0.5 && vY < ${(SEA - 0.03).toFixed(2)}) discard;           // v8: pours into the lava sea
  float x = vUv.x, t = vUv.y;
  float spd = (1.0 - 0.7 * uLava) * (1.0 - uIceF);          // v8: lava flows slowly; v8g: frozen solid stops it
  float streak = n(vec2(x * 9.0, t * 6.0 - uTime * 2.6 * spd)) * 0.6 + n(vec2(x * 23.0, t * 14.0 - uTime * 4.2 * spd)) * 0.4;
  float edge = smoothstep(0.0, 0.16, x) * smoothstep(1.0, 0.84, x);
  float foam = smoothstep(0.62, 0.85, streak) + smoothstep(0.1, 0.0, t) * 0.8 + (1.0 - edge) * 0.25;
  vec3 deep = mix(vec3(0.33, 0.72, 0.86), vec3(0.18, 0.3, 0.6), uNight), lite = mix(vec3(0.86, 0.97, 1.0), vec3(0.55, 0.65, 0.95), uNight);
  vec3 col = mix(deep, lite, clamp(foam + streak * 0.25, 0.0, 1.0));
  float fade = 1.0 - smoothstep(0.42, 0.9, t);
  float mist = smoothstep(0.35, 0.75, t) * (1.0 - smoothstep(0.75, 1.0, t)) * n(vec2(x * 5.0, t * 4.0 - uTime * 0.8));
  float a = edge * (0.72 + 0.28 * foam) * fade + mist * 0.35 * smoothstep(0.0, 0.3, x) * smoothstep(1.0, 0.7, x);
  col = mix(col, lite, mist);
  if (uLava > 0.001) {                                      // v8 lava fall: glowing orange-yellow with dark cooling crust, smoke below
    float crust = smoothstep(0.5, 0.78, n(vec2(x * 5.0, t * 4.5 - uTime * 0.8)) * 0.7 + n(vec2(x * 13.0, t * 11.0 - uTime * 1.3)) * 0.3);
    float heat = clamp(streak * 1.3 - 0.15 + smoothstep(0.12, 0.0, t) * 0.6 + (1.0 - edge) * 0.3, 0.0, 1.0);
    vec3 hot = mix(vec3(1.0, 0.3, 0.03), vec3(1.9, 1.15, 0.42), heat * heat);
    vec3 lc = mix(hot, vec3(0.2, 0.05, 0.03), crust * 0.8 * smoothstep(0.03, 0.2, t));
    float sp = 1.0 - smoothstep(${SEA.toFixed(2)}, ${(SEA + 0.7).toFixed(2)}, vY);   // splashing into the lava sea: white-hot
    lc = mix(lc, vec3(0.16, 0.12, 0.12), mist * 0.5 * (1.0 - sp));
    lc += vec3(1.3, 0.6, 0.15) * sp * sp;
    col = mix(col, lc, uLava);
    a = mix(a, edge * 0.98 * (1.0 - smoothstep(0.92, 1.0, t)) + mist * 0.3 * smoothstep(0.0, 0.3, x) * smoothstep(1.0, 0.7, x), uLava);
  }
  if (uIceF > 0.001) {                                      // v8g: a frozen waterfall: pale blue ice with white icicle streaks
    float ri = n(vec2(x * 11.0, t * 2.0)) * 0.7 + n(vec2(x * 31.0, t * 5.0)) * 0.3;
    vec3 ic = mix(vec3(0.45, 0.72, 0.9), vec3(0.93, 0.98, 1.0), smoothstep(0.4, 0.8, ri));
    ic = mix(ic, vec3(1.0), smoothstep(0.1, 0.0, t) * 0.8);
    col = mix(col, ic, uIceF);
    a = mix(a, edge * 0.95 * (1.0 - smoothstep(0.9, 1.0, t)), uIceF);
  }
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
    for (let i = 0; i < NF; i++) { pos.set([r6(-12.5, 12.5), r6(0.4, 2.6), r6(-HZ - 0.5, HZ - 0.5)], i * 3); sd.set([R6(), R6()], i * 2); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 2));
    const m = new THREE.ShaderMaterial({ uniforms: fluffU, transparent: true, depthWrite: false,
      vertexShader: `attribute vec2 seed; uniform float uTime, uDay, uScale, uWind; varying float vA; varying float vR;
void main() {
  vec3 p = position;
  p.x = mod(p.x + uTime * (0.22 + 0.18 * seed.x) * (0.6 + 0.4 * uWind) + 12.5, 25.0) - 12.5;
  p.y += sin(uTime * (0.6 + seed.y * 0.5) + seed.x * 30.0) * 0.25;
  p.z += sin(uTime * (0.4 + seed.x * 0.4) + seed.y * 20.0) * 0.35;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (0.07 + 0.06 * seed.y) * uScale / -mv.z;
  vA = uDay * smoothstep(12.5, 10.5, abs(p.x)) * (0.55 + 0.45 * sin(uTime * 0.7 + seed.y * 12.0));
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
    const st = Array.from({ length: n }, () => ({ hx: r2(-8.5, 8.5), hz: bee ? (R2() < 0.5 ? r2(6.6, 7.6) : r2(-7.6, -6.8)) : r2(-6.5, 6.8), a: r2(0.2, 0.45), b: r2(0.25, 0.5), p: r2(0, 6.28), p2: r2(0, 6.28), rx: bee ? r2(0.4, 1.0) : r2(1.2, 2.6), rz: bee ? r2(0.2, 0.5) : r2(0.8, 1.8), y: bee ? r2(0.35, 0.6) : r2(0.5, 1.2), lx: 0, lz: 0 }));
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
  const warmList = [dust.pts, sparks.pts, drops.im, lavaBits.im, coins.im, crackMesh, shardMesh, fence.im, hedge.im, scareU.m, sprinkU.m, ...home.meshes];
  const warmLate = () => warmList.push(swayMesh, swayLavaMesh, ...flowerMeshes, ...lavaDecor, flames, emberPatch, airAsh, ...poolGlow);   // v8 theme pieces (defined below)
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
    for (let i = 0; i < PN; i++) { pos.set([r2(-11.5, 11.5), r2(0, 9), r2(-9, 9.5)], i * 3); sd[i] = R2(); }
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
    MOOD_U.uFrost.value = lit.frost; MOOD_U.uIce.value = moodK.frost; MOOD_U.uDesat.value = lit.desat;   // v8g: the lava freezes too now
    V.uWind.value = lit.wind;
    precipU.uRain.value = moodK.storm; precipU.uSnow.value = moodK.frost * 0.75; precip.visible = moodK.storm + moodK.frost > 0.02;
    const g = Math.max(a, lit.glow * Math.max(moodK.bloodmoon, moodK.storm * 0.6));
    glowK = g;
    critterK = (1 - smooth(0.25, 0.7, Math.max(a, moodK.bloodmoon, moodK.storm))) * (1 - lavaK);   // v8: no butterflies over the lava
    glowMat.emissiveIntensity = 0.12 + 0.5 * lavaK + 2.6 * g;
    for (const l of lampLights) l.intensity = 7 * g;
    for (const h of halos) h.material.opacity = 0.9 * g;
    fluffU.uDay.value = critterK * (1 - moodK.storm);
    fallU.uNight.value = a;
    const ffA = Math.max(a, moodK.bloodmoon);
    ffU.uNight.value = ffA; fireflies.visible = ffA > 0.02;
    ffU.uCol.value.setRGB(1.0, 0.92, 0.45).lerp(tmpCol.setRGB(1.0, 0.45, 0.12), lavaK).lerp(tmpCol.setRGB(1.0, 0.28, 0.35), moodK.bloodmoon);
    lavaU.uNight.value = a; topU.uNightL.value = a;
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

  // ================================================================ v8: the experimental LAVA map and the theme switch
  // world.setTheme('lava' | 'meadow') swaps, live: vertex / instance colour sets (meadow copy <-> scorched copy), the
  // tree set (burned trees + charred shrubs / ember rocks), tufts (dry ash), flowers (obsidian shards + coals), the
  // waterfall (lava fall), the light rig, the painted sky (post.js), and shows the lava-only effects below.
  // Extra draw calls in lava mode: fire tufts (1), ember glow patches (1), drifting ash + embers (1), coals and
  // obsidian (2, instead of 3 flower meshes); the meadow trees are swapped, not added.
  const lavaU = { uTime: V.uTime, uScale: ptScale, uOn: { value: 0 }, uNight: { value: 0 } };
  // fire tufts: little animated flames (camera-facing points) in the border band and a few out on the field
  const fireSpots = [];
  {
    const RF = mulberry32(909), rf = (a, b) => a + RF() * (b - a);
    let inField = 0;
    for (let t = 0; fireSpots.length < (PHONE ? 26 : 38) && t < 900; t++) {
      const x = rf(-HX + 0.5, HX - 0.5), z = rf(-HZ + 0.5, HZ - 0.45);
      const border = !inPlay(x, z, -0.2);
      if (!border && (inField >= 5 || RF() > 0.1 || Math.hypot(x - HOARD.x, z - HOARD.z) < 2.8)) continue;
      if (!border && graves.some(g => Math.hypot(g.x - x, g.z - z) < 1.4)) continue;
      if (!free(x, z, 0.15)) continue;
      if (fireSpots.some(([fx, fz]) => Math.hypot(fx - x, fz - z) < 0.9)) continue;
      fireSpots.push([x, z, border ? rf(0.55, 0.85) : rf(0.4, 0.55), RF()]);
      if (!border) inField++;
    }
  }
  const flames = (() => {
    const n = fireSpots.length * 3, g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), sd = new Float32Array(n * 3);
    fireSpots.forEach(([x, z, s, ph], i) => {
      for (let k = 0; k < 3; k++) {                         // three tongues per tuft
        const j = i * 3 + k, a = ph * 6.28 + k * 2.1;
        pos.set([x + Math.cos(a) * s * 0.18 * (k > 0), 0, z + Math.sin(a) * s * 0.14 * (k > 0)], j * 3);
        sd.set([s * (k ? 0.72 : 1), ph * 17 + k * 3.1, k], j * 3);
      }
    });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 3));
    const m = new THREE.ShaderMaterial({ uniforms: lavaU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 seed; uniform float uTime, uScale; varying float vPh, vK;
void main() {
  vec3 p = position; float s = seed.x * (0.85 + 0.15 * sin(uTime * 7.0 + seed.y));
  p.y += s * 0.42;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = s * uScale / -mv.z;
  vPh = seed.y; vK = seed.z;
}`,
      fragmentShader: `uniform float uTime, uOn; varying float vPh, vK;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 c = gl_PointCoord; float y = 1.0 - c.y, x = c.x - 0.5;   // y: 0 at the bottom, 1 at the top
  x += sin(y * 7.0 - uTime * 9.0 + vPh) * 0.06 * y + (n(vec2(vPh, uTime * 3.0)) - 0.5) * 0.08 * y;
  float yy = clamp(y, 0.0, 1.0);
  float w = 0.36 * sqrt(yy * (1.0 - yy) * 1.3) * (1.0 - 0.35 * yy) + 0.02;
  float tongue = n(vec2(x * 6.0 + vPh, y * 4.0 - uTime * 5.0));
  float d = abs(x) / w;
  float body = (1.0 - smoothstep(0.55, 1.0, d + (tongue - 0.5) * 0.6 * yy)) * smoothstep(0.0, 0.08, yy) * (1.0 - smoothstep(0.62, 0.98, yy + tongue * 0.25));
  if (body < 0.01) discard;
  float core = (1.0 - smoothstep(0.0, 0.55, d)) * (1.0 - smoothstep(0.1, 0.6, yy));
  vec3 col = mix(vec3(0.9, 0.16, 0.02), vec3(1.0, 0.55, 0.08), smoothstep(0.2, 0.75, body));
  col = mix(col, vec3(1.25, 1.0, 0.55), core);
  gl_FragColor = vec4(col * body * uOn * (vK > 0.5 ? 0.8 : 1.15), body * uOn);
}` });
    const pt = new THREE.Points(g, m); pt.frustumCulled = false; pt.renderOrder = 3; pt.visible = false;
    root.add(pt); return pt;
  })();
  // a soft glow on the ash under each fire tuft
  const emberPatch = (() => {
    const im = new THREE.InstancedMesh(flatQuad(1), new THREE.MeshBasicMaterial({ color: 0xff5a14, map: blobTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }), fireSpots.length);
    fireSpots.forEach(([x, z, s], i) => { m4.compose(pv.set(x, 0.012, z), q.identity(), sv.set(s * 2.5, 1, s * 2.2)); im.setMatrixAt(i, m4); });
    im.frustumCulled = false; im.renderOrder = 1; im.visible = false;
    root.add(im); return im;
  })();
  // drifting ash flakes (falling, grey) and embers (rising, glowing) over the whole island
  const NA = PHONE ? 110 : 180;
  const airAsh = (() => {
    const g = new THREE.BufferGeometry(), pos = new Float32Array(NA * 3), sd = new Float32Array(NA * 3);
    const RA = mulberry32(919);
    for (let i = 0; i < NA; i++) { pos.set([(RA() - 0.5) * 2 * (HX + 2.5), RA() * 6, (RA() - 0.5) * 2 * (HZ + 1.5)], i * 3); sd.set([RA(), RA(), RA() < 0.42 ? 1 : 0], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd, 3));
    const m = new THREE.ShaderMaterial({ uniforms: lavaU, transparent: true, depthWrite: false,
      vertexShader: `attribute vec3 seed; uniform float uTime, uScale, uOn; varying float vA, vE, vR;
void main() {
  vec3 p = position; float em = seed.z;
  float sp = em > 0.5 ? 0.35 + 0.45 * seed.x : -(0.12 + 0.12 * seed.x);
  p.y = mod(p.y + uTime * sp, 6.0);
  p.x += sin(uTime * (0.3 + seed.y * 0.4) + seed.x * 20.0) * 0.6 + uTime * 0.12 * (em > 0.5 ? 0.3 : 1.0);
  p.x = mod(p.x + ${(HX + 2.5).toFixed(1)}, ${(2 * HX + 5).toFixed(1)}) - ${(HX + 2.5).toFixed(1)};
  p.z += cos(uTime * (0.25 + seed.x * 0.3) + seed.y * 13.0) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (em > 0.5 ? 0.06 + 0.05 * seed.y : 0.07 + 0.06 * seed.y) * uScale / -mv.z;
  float life = p.y / 6.0;
  vA = uOn * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.75, 1.0, life)) * (em > 0.5 ? 0.6 + 0.4 * sin(uTime * 6.0 + seed.x * 40.0) : 0.75);
  vE = em; vR = uTime * (0.5 + seed.x) + seed.y * 6.28;
}`,
      fragmentShader: `uniform float uNight; varying float vA, vE, vR;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  if (vE > 0.5) {
    float d = length(c), a = (1.0 - smoothstep(0.0, 0.5, d)); a *= a;
    if (a * vA < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(2.2, 0.75, 0.15), vec3(2.6, 1.6, 0.6), 1.0 - smoothstep(0.0, 0.18, d)), a * vA);
  } else {
    vec2 r = vec2(c.x * cos(vR) - c.y * sin(vR), c.x * sin(vR) + c.y * cos(vR));
    float a = 1.0 - smoothstep(0.32, 0.5, length(r * vec2(1.0, 2.2)));
    if (a * vA < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(0.42, 0.4, 0.4), vec3(0.16, 0.13, 0.15), uNight), a * vA);
  }
}` });
    const pt = new THREE.Points(g, m); pt.frustumCulled = false; pt.renderOrder = 4; pt.visible = false;
    root.add(pt); return pt;
  })();
  // the lava pool glow at the spring, and a dim glow lower down the fall
  const poolGlow = [0, 1].map(k => {
    const [SX, SY, SZ] = world6.spring;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xff7a22, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    sp.position.set(SX, SY - 0.1 - k * 1.6, SZ + 0.35 + k * 0.45); sp.scale.setScalar(k ? 3.2 : 1.9); sp.visible = false;
    root.add(sp); return sp;
  });
  const fallPoint = t => { const [SX, SY, SZ] = world6.spring, tt = t * 1.4; return [SX + (R2() - 0.5) * 0.3, SY - 0.06 - 9.5 * tt * tt * 0.55 - tt * 0.6, SZ + 0.05 + 0.75 * (1 - Math.exp(-tt * 3.2))]; };
  let fireT = 0;
  function updateLava(dt) {
    if (lavaK <= 0) return;
    seaU.uFast.value = scene.userData.gfxFast ? 1 : 0;
    seaU.uNight.value = smokeU.uNight.value = night;
    updateBubbles(dt);
    // sparks rising from the fire tufts and off the lava fall
    fireT += dt * (PHONE ? 5 : 9) * lavaK;
    while (fireT > 1) {
      fireT -= 1;
      const [x, z, s] = fireSpots[(Math.random() * fireSpots.length) | 0];
      sparks.emit({ x: x + r2(-0.1, 0.1), y: s * 0.6, z: z + r2(-0.1, 0.1), vx: r2(-0.3, 0.3), vy: r2(0.8, 1.6), vz: r2(-0.3, 0.3), g: -0.4, drag: 0.8, life: r2(0.7, 1.3), s0: r2(0.06, 0.1), s1: 0.01, col: R2() < 0.5 ? 0xff8a30 : 0xffc060 });
    }
    if (Math.random() < dt * 6 * lavaK) {
      const [x, y, z] = fallPoint(r2(0, 0.4));
      sparks.emit({ x, y, z, vx: r2(-0.4, 0.4), vy: r2(0.6, 1.4), vz: r2(0.1, 0.6), g: -0.2, drag: 0.6, life: r2(0.8, 1.4), s0: r2(0.08, 0.14), s1: 0.01, col: 0xffa040 });
    }
    if (Math.random() < dt * 2.5 * lavaK) {
      const [x, y, z] = fallPoint(r2(0.35, 0.6));
      dust.emit({ x, y, z, vx: r2(-0.1, 0.1), vy: r2(0.3, 0.6), vz: r2(0.1, 0.3), drag: 0.6, g: -0.15, life: r2(1.6, 2.4), s0: 0.3, s1: 0.9, col: 0x4a3c3a, a: 0.45 });
    }
    const f = 0.85 + 0.15 * Math.sin(T * 3.3) + 0.05 * Math.sin(T * 11);
    poolGlow[0].material.opacity = 0.9 * lavaK * f; poolGlow[1].material.opacity = 0.45 * lavaK * f;
    emberPatch.material.opacity = (0.42 + 0.18 * night) * lavaK * (0.9 + 0.1 * Math.sin(T * 5.0));
    lavaDecor.coalMat.emissiveIntensity = (1.3 + 0.8 * night) * (0.85 + 0.15 * Math.sin(T * 2.7));
  }

  // ---- v8 lava sea: fills the whole view round the island (the slab rises out of it like a basalt plateau).
  // Flowing molten lava (CC0 ambientCG Lava004, two-phase flow-mapped so it streams without stretching), dark crust
  // plates (ambientCG Lava001 colour + glowing seams, packed) drifting slowly over it, a white-hot contact rim
  // along the cliffs and a smoky haze far out. "Fast" graphics: one molten sample with a plain drift.
  const seaU = { uTime: V.uTime, uNight: { value: 0 }, uFast: { value: 0 }, tMolten: { value: TX.molten }, tCrust: { value: TX.crust }, uIce: MOOD_U.uIce, uIceS: MOOD_U.uIceS, uIceDir: MOOD_U.uIceDir, uCamW: MOOD_U.uCamW };
  const sea = (() => {
    const g = new THREE.PlaneGeometry(300, 300, 1, 1).rotateX(-Math.PI / 2);
    const m = new THREE.ShaderMaterial({ uniforms: seaU,
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime, uNight, uFast; uniform sampler2D tMolten, tCrust; varying vec3 vW;
${ICE_GLSL}
// v8b: cartoon lava (bright toy orange in flat colour steps, swirling yellow highlight lines, chunky blobs), not photo lava
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float sdIsle(vec2 p) { vec2 q = abs(p) - vec2(${(HX - RC).toFixed(2)}, ${(HZ - RC).toFixed(2)}); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${RC.toFixed(2)}; }
float cellD(vec2 p) {   // distance to the nearest blob centre (blobs bob around slowly)
  vec2 i = floor(p), f = fract(p); float d = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = vec2(h(i + g), h(i + g + 17.3));
    o = 0.5 + 0.38 * sin(uTime * 0.35 + 6.2831 * o);
    d = min(d, length(g + o - f));
  }
  return d;
}
void main() {
  vec2 p = vW.xz;
  float dI = sdIsle(p), t = uTime;
  vec2 away = normalize(p + vec2(0.001)), tang = vec2(-away.y, away.x);
  vec2 q = p * 0.16 - (away * 0.5 + tang * 0.3) * t * 0.06;
  // domain-warped noise gives big lazy swirls
  vec2 wq = q + vec2(n(q * 0.8 + t * 0.05), n(q * 0.8 - 4.1 - t * 0.04)) * 1.6;
  float v = n(wq) * 0.62 + n(wq * 2.2 + 7.0) * 0.38;
  if (uFast > 0.5) v = n(wq * 1.1);
  vec3 cDeep = vec3(0.62, 0.08, 0.01), cOr = vec3(0.86, 0.22, 0.015), cHi = vec3(0.98, 0.4, 0.03), cLine = vec3(1.0, 0.68, 0.16);
  float e = 0.025;
  vec3 col = mix(cDeep, cOr, smoothstep(0.38 - e, 0.38 + e, v));
  col = mix(col, cHi, smoothstep(0.6 - e, 0.6 + e, v));
  // thin bright swirl lines on the contour v = 0.5 and 0.72
  col = mix(col, cHi, (1.0 - smoothstep(0.0, 0.016, abs(v - 0.5))) * 0.7);
  col = mix(col, cLine, 1.0 - smoothstep(0.0, 0.012, abs(v - 0.72)));
  // chunky darker blobs of cooling lava with a bright rim (fewer close to the island)
  float c = cellD(p * 0.22 + vec2(t * 0.02, -t * 0.015));
  float blob = (1.0 - smoothstep(0.2, 0.23, c)) * step(0.55, h(floor(p * 0.22 + vec2(t * 0.02, -t * 0.015)) + 3.1)) * smoothstep(2.0, 4.0, dI);
  col = mix(col, vec3(0.4, 0.05, 0.02), blob);
  col = mix(col, cHi, (1.0 - smoothstep(0.0, 0.025, abs(c - 0.215))) * step(0.55, h(floor(p * 0.22 + vec2(t * 0.02, -t * 0.015)) + 3.1)) * smoothstep(2.0, 4.0, dI));
  // the shore: a wavy yellow-white foam line and a hot glow band where lava licks the cliffs
  float wav = 0.12 * sin(p.x * 1.7 + t * 1.6) + 0.12 * sin(p.y * 1.9 - t * 1.3);
  float foam = 1.0 - smoothstep(0.0, 0.07, abs(dI - 0.9 - wav));
  col = mix(col, cHi, 1.0 - smoothstep(0.2, 0.7, dI + wav * 0.4));
  col = mix(col, cLine, foam * 0.9);
  // v8g: frozen: the lava sea turns into a sheet of pale blue ice with white cracks and a frosty glitter
  float ice = uIce * iceMask(p.x);
  if (ice > 0.001) {
    float iv = n(p * 0.35) * 0.6 + n(p * 1.1 + 3.0) * 0.4;
    vec3 ic = mix(vec3(0.42, 0.68, 0.86), vec3(0.8, 0.93, 1.0), smoothstep(0.35, 0.75, iv));
    float ce = cellD(p * 0.3);
    ic = mix(ic, vec3(0.97, 0.99, 1.0), (1.0 - smoothstep(0.0, 0.05, abs(ce - 0.42))) * 0.8);
    ic = mix(ic, vec3(1.0), (1.0 - smoothstep(0.0, 0.6, dI)) * 0.85);                 // snow piled along the shore
    ic += vec3(0.25) * step(0.985, h(floor(p * 9.0))) * (0.5 + 0.5 * sin(uTime * 3.0 + h(floor(p * 9.0)) * 40.0));
    float frontGlow = 1.0 - smoothstep(0.0, 0.25, abs(iceMask(p.x) - 0.5));          // a white frosty line right at the front
    col = mix(col, ic, ice);
    col = mix(col, vec3(1.0), frontGlow * uIce * 0.7);
  }
  col *= 1.0 - 0.28 * uNight;
  // far out: soft warm haze
  float dist = length(vW - cameraPosition);
  col = mix(col, mix(mix(vec3(0.7, 0.2, 0.06), vec3(0.75, 0.85, 0.95), ice), vec3(0.3, 0.07, 0.04), uNight), smoothstep(35.0, 110.0, dist) * 0.7);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}` });
    const me = new THREE.Mesh(g, m); me.position.y = SEA; me.renderOrder = -2; me.frustumCulled = false; me.visible = false;
    root.add(me); return me;
  })();
  // point on the island outline pushed out along its normal (underside.per runs 0.3 inside the slab face)
  const shoreAt = (t, out) => {
    const [px, pz] = underside.per(t), [ax, az] = underside.per(t + 0.002), [bx, bz] = underside.per(t + 0.998);
    let nx = az - bz, nz = -(ax - bx); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    if (nx * px + nz * pz < 0) { nx = -nx; nz = -nz; }
    return [px + nx * (0.3 + out), pz + nz * (0.3 + out), nx, nz];
  };
  // the plateau's cliff foot: layered basalt ledges stepping out from under the slab down into the lava (lava map only)
  const cliffSkirt = (() => {
    const N = 160, K = 9, pos = [], colA = [], idx = [], Rk = mulberry32(77);
    const ledge = Array.from({ length: K + 1 }, (_, k) => k / K);
    for (let k = 0; k <= K; k++) {
      const s = ledge[k], y = -1.55 + (SEA - 0.6 + 1.55) * s;
      for (let i = 0; i < N; i++) {
        const t = i / N, n = fbm(t * 37 + k * 0.7, k * 1.9 + 3), n2 = vnoise(t * 140, k * 3.1);
        // strata: every other ring steps out (a ledge) and the rest drop vertically; wider toward the bottom
        const out = -0.12 + 0.95 * s * s + (k % 2 ? 0.1 : 0.0) + (n - 0.5) * 0.35 + (n2 - 0.5) * 0.06;
        const [x, z] = shoreAt(t, out);
        pos.push(x, y + (n2 - 0.5) * 0.08, z);
        const c = 0.05 + 0.05 * n + (k % 2 ? 0.02 : 0); colA.push(c * 1.1, c * 0.92, c * 0.95);
      }
    }
    for (let k = 0; k < K; k++) for (let i = 0; i < N; i++) {
      const a = k * N + i, b = k * N + (i + 1) % N, c = (k + 1) * N + (i + 1) % N, d = (k + 1) * N + i;
      idx.push(a, d, b, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const me = new THREE.Mesh(boxUV(g, 1.4), slabMat); me.receiveShadow = true; me.frustumCulled = false; me.visible = false;
    root.add(me); return me;
  })();
  // volcanoes smoking far out in the lava sea (blender/world_lava.py)
  const VOLC = [['volcano_a', -38, -62, 30, 0.4], ['volcano_b', 44, -58, 24, -0.6], ['volcano_b', -70, -30, 22, 2.0]];
  const volcanoes = (() => {
    const parts = [];
    for (const [n, x, z, s, ry] of VOLC)
      parts.push(placed(G[n].body, x, z, { s, ry, y: SEA - 0.2 }));
    const me = new THREE.Mesh(mergeGeometries(parts), swayMatRef); me.frustumCulled = false; me.visible = false;
    root.add(me); return me;
  })();
  // smoke columns rising from the volcano craters (camera-facing quads, animated noise in the shader)
  const smokeU = { uTime: V.uTime, uNight: { value: 0 } };
  const smoke = (() => {
    const P = [], UV = [], I = [];
    VOLC.map(([n, x, z, s]) => [x, z, s * (n === 'volcano_a' ? 0.62 : 0.48), s * 0.5]).forEach(([x, z, h, w], k) => {
      const y0 = SEA + h - 0.6, H = w * 3.2, b = k * 4;
      P.push(x - w * 0.5, y0, z, x + w * 0.5, y0, z, x + w * 1.3, y0 + H, z - 2, x - w * 1.3, y0 + H, z - 2);
      UV.push(0, 0, 1, 0, 1, 1, 0, 1); I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ uniforms: smokeU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uNight; varying vec2 vUv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 q = vec2((vUv.x - 0.5) * 3.0, vUv.y * 4.0 - uTime * 0.18);
  float d = n(q * 1.3) * 0.55 + n(q * 2.7 + 5.0) * 0.3 + n(q * 5.3 + 9.0) * 0.15;
  float w = 1.0 - smoothstep(0.15, 0.5, abs(vUv.x - 0.5) + (d - 0.5) * 0.35);
  float a = w * smoothstep(0.35, 0.65, d + 0.15 * (1.0 - vUv.y)) * smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  vec3 c = mix(vec3(0.16, 0.12, 0.12), vec3(0.05, 0.035, 0.04), uNight);
  c += vec3(0.6, 0.16, 0.03) * (1.0 - smoothstep(0.0, 0.3, vUv.y));          // lit from the crater below
  gl_FragColor = vec4(c, a * 0.8);
  #include <colorspace_fragment>
}` });
    const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = 2; me.visible = false;
    root.add(me); return me;
  })();
  // lava bubbles swelling and popping near the shore
  const NB = PHONE ? 10 : 18;
  const bubbles = (() => {
    const g = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x5a1a06, emissive: 0xff6a12, emissiveIntensity: 1.8, roughness: 0.4 });
    const im = new THREE.InstancedMesh(g, mat, NB); im.frustumCulled = false; im.visible = false;
    const st = Array.from({ length: NB }, () => ({ t: -r2(0, 3), x: 0, z: 0, s: 0.2, life: 1.5 }));
    for (let i = 0; i < NB; i++) { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); }
    root.add(im);
    return { im, st };
  })();
  function updateBubbles(dt) {
    const { im, st } = bubbles;
    for (let i = 0; i < NB; i++) {
      const b = st[i]; b.t += dt;
      if (b.t < 0) { m4.makeScale(0, 0, 0); im.setMatrixAt(i, m4); continue; }
      if (b.life === 1.5 && b.x === 0) {
        [b.x, b.z] = shoreAt(R2(), r2(1.3, 5)); b.s = r2(0.12, 0.3); b.life = r2(0.9, 1.8);
      }
      const u = b.t / b.life, k = b.s * Math.sqrt(Math.min(1, u)) * (1 + 0.08 * Math.sin(b.t * 20));
      m4.compose(pv.set(b.x, SEA - 0.02, b.z), q.identity(), sv.set(k, k * 0.8, k)); im.setMatrixAt(i, m4);
      if (u >= 1) {                                               // pop: a spray of hot sparks
        for (let j = 0; j < 6; j++) sparks.emit({ x: b.x, y: SEA + 0.1, z: b.z, vx: r2(-1, 1), vy: r2(1.2, 2.6), vz: r2(-1, 1), g: 5, drag: 1, life: r2(0.4, 0.8), s0: r2(0.1, 0.16), s1: 0.02, col: 0xffa040 });
        b.t = -r2(0.3, 2.5); b.x = 0; b.life = 1.5;
      }
    }
    im.instanceMatrix.needsUpdate = true;
  }

  // ---- the theme switch
  let theme = 'meadow', lavaK = 0;
  const swaps = [];               // [attribute, meadow array, lava array]
  const swap = (attr, lava) => { if (attr) swaps.push([attr, attr.array.slice(), lava]); };
  const geoSwap = (mesh, kind) => { const a = mesh.geometry.attributes.color; swap(a, scorchArray(a.array, kind)); };
  geoSwap(staticMesh, 0); geoSwap(world6.undersideMesh, 2); geoSwap(slabMesh, 2);
  if (extraLanternMesh) geoSwap(extraLanternMesh, 0);
  for (const g of stoneGeo) swap(g.attributes.color, scorchArray(g.attributes.color.array, 1));
  swap(moundGeo.attributes.color, scorchArray(moundGeo.attributes.color.array, 2));
  for (const is of islets) geoSwap(is.m, 2);
  swap(floaters.im.geometry.attributes.color, scorchArray(floaters.im.geometry.attributes.color.array, 2));
  swap(topMesh.geometry.attributes.color, topMesh.geometry.userData.lavaColor);
  for (const im of tuftMeshes) swap(im.instanceColor, im.userData.lavaColor);
  swap(pebbleMesh.instanceColor, pebbleMesh.userData.lavaColor);
  for (const im of cloudIM) { const a = im.instanceColor.array.slice(); for (let i = 0; i < a.length; i += 3) { a[i] = 0.13; a[i + 1] = 0.105; a[i + 2] = 0.1; } swap(im.instanceColor, a); }
  { const a = leaves.instanceColor.array.slice(); for (let i = 0; i < a.length; i += 3) { const g = i % 9 === 0 ? 0 : 0.16 + 0.1 * ((i * 7) % 5) / 5; a[i] = g ? g : 0.5; a[i + 1] = g ? g * 0.95 : 0.14; a[i + 2] = g ? g * 0.95 : 0.04; } swap(leaves.instanceColor, a); }
  { const a = clods.instanceColor.array.slice(), lc = [[0.07, 0.06, 0.06], [0.12, 0.1, 0.1], [0.05, 0.045, 0.045], [0.4, 0.1, 0.02]]; for (let i = 0; i < a.length / 3; i++) a.set(lc[i % 4], i * 3); swap(clods.instanceColor, a); }
  const DUST_M = DUSTC.slice(), DUST_L = [0x6a6260, 0x544c4a, 0x837a76];
  const tuftGeoM = tuftMeshes[0].geometry;
  const LAVA_LIGHT = {
    day: { sun: C(0xffe0c8), sunI: 2.3, sky: C(0xc0aaa6), gnd: C(0x2a1810), hemiI: 0.72, env: 0.2, fill: C(0xa08cc8), fillI: 0.32, rim: C(0xffa070), rimI: 0.6,
      fog: C(0x5a2c22), fogD: 0.12, tint: C(0xffffff), desat: 0, frost: 0, wind: 0.8, glow: 0.35 },
    night: { sun: C(0xff7a5a), sunI: 0.8, sky: C(0x8a3a5a), gnd: C(0x2a0a08), hemiI: 0.95, env: 0.1, fill: C(0x7a3a6a), fillI: 0.3, rim: C(0xff6a2a), rimI: 1.15,
      fog: C(0x2a0c10), fogD: 0.15, tint: C(0xffffff), desat: 0, frost: 0, wind: 0.8, glow: 1 },
  };
  const MEADOW_LIGHT = { day: {}, night: {} };
  for (const k of LK) { MEADOW_LIGHT.day[k] = DAY[k] instanceof THREE.Color ? DAY[k].clone() : DAY[k]; MEADOW_LIGHT.night[k] = NIGHT[k] instanceof THREE.Color ? NIGHT[k].clone() : NIGHT[k]; }
  const crackCol = crackMat.color.clone(), craterCol = craterMat.color.clone(), holeCol = holeMat.color.clone(), aoCol = aoMesh.material.color.clone();
  function applyThemeVis() {
    const L = theme === 'lava';
    swayMesh.visible = !L; swayLavaMesh.visible = L;
    for (const im of flowerMeshes) im.visible = !L;
    for (const o of lavaDecor) o.visible = L;
    flames.visible = emberPatch.visible = airAsh.visible = L;
    for (const s of poolGlow) s.visible = L;
    // v8 lava sea: the island stands in lava; the floating-island underside, islets, balloon and low clouds go away
    sea.visible = cliffSkirt.visible = volcanoes.visible = smoke.visible = bubbles.im.visible = L;
    world6.undersideMesh.visible = floaters.im.visible = balloon.visible = !L;
    for (const is of islets) is.m.visible = !L;
  }
  function setTheme(name) {
    if (!THEMES.includes(name)) { console.warn('world.setTheme: unknown theme ' + name); return theme; }
    theme = name;
    const L = name === 'lava';
    lavaK = L ? 1 : 0;
    for (const [attr, m, l] of swaps) { attr.array.set(L ? l : m); attr.needsUpdate = true; }
    tuftMeshes[0].geometry = L ? tuftMeshes[0].userData.lavaGeo : tuftGeoM;
    for (let i = 0; i < 3; i++) DUSTC[i] = L ? DUST_L[i] : DUST_M[i];
    const src = L ? LAVA_LIGHT : MEADOW_LIGHT;
    for (const k of LK) for (const [dst, s2] of [[DAY, src.day], [NIGHT, src.night]]) { if (dst[k] instanceof THREE.Color) dst[k].copy(s2[k]); else dst[k] = s2[k]; }
    topU.uLava.value = fallU.uLava.value = lavaK; lavaU.uOn.value = lavaK;
    swayU.uEmber.value = L ? 1.6 : 0;
    topMat.roughness = L ? 0.97 : 0.7;                        // dark ash: no warm sheen from the sun
    crackMat.color.copy(crackCol).multiplyScalar(L ? 0.42 : 1); craterMat.color.copy(craterCol).multiplyScalar(L ? 0.4 : 1); holeMat.color.copy(holeCol).multiplyScalar(L ? 0.55 : 1);
    aoMesh.material.color.copy(L ? C(0x0a0606) : aoCol); aoMesh.material.opacity = L ? 0.6 : 0.5;
    glowMat.color.set(L ? 0xffb070 : 0xffd98a); glowMat.emissive.set(L ? 0xff8a2a : 0xffb340);
    for (const l of lampLights) l.color.set(L ? 0xff8a3a : 0xffb45a);
    for (const h of halos) h.material.color.set(L ? 0xff9a4a : 0xffc46a);
    scene.userData.theme = name; scene.userData.sky?.setTheme?.(name);
    applyThemeVis();
    applyLight();
    return theme;
  }
  setNight(0);
  warmLate();
  setTheme(THEMES[0]);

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
  // v8h: a sealed grave: a stone lid slams down on the mound, two chains cross over it and a rune glows; no skeleton gets out
  const SEAL = (() => {
    const slab = new THREE.BoxGeometry(0.82, 0.12, 0.98, 1, 1, 1);
    const link = new THREE.TorusGeometry(0.042, 0.014, 6, 12).scale(1.5, 1, 1);
    const rune = new THREE.RingGeometry(0.15, 0.22, 28).rotateX(-Math.PI / 2);
    const star = new THREE.CircleGeometry(0.08, 5).rotateX(-Math.PI / 2);
    return { slab, link, rune, star,
      stone: new THREE.MeshStandardMaterial({ color: 0x8e8a9c, roughness: 0.85 }),
      iron: new THREE.MeshStandardMaterial({ color: 0x5d6370, metalness: 0.65, roughness: 0.38 }),
      glow: new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }) };
  })();
  function sealGrave(g, on, T = 15) {
    if (!g) return;
    if (!on) { if (g.sealT > 0) { g.sealT = 0.001; } return; }
    if (!g._seal) {
      const s = new THREE.Group();
      const slab = new THREE.Mesh(SEAL.slab, SEAL.stone); slab.castShadow = slab.receiveShadow = true; s.add(slab);
      for (const d of [-1, 1]) {        // two chains crossing corner to corner, links alternating flat and upright
        const ch = new THREE.Group(); ch.rotation.y = d * Math.atan2(0.98, 0.82); ch.position.y = 0.072; s.add(ch);
        for (let i = -7; i <= 7; i++) {
          const l = new THREE.Mesh(SEAL.link, SEAL.iron); l.castShadow = true;
          l.position.set(i * 0.086, i & 1 ? 0.012 : 0, 0); l.rotation.x = i & 1 ? 0 : Math.PI / 2; ch.add(l);
        }
      }
      const ring = new THREE.Mesh(SEAL.rune, SEAL.glow.clone()), star = new THREE.Mesh(SEAL.star, ring.material); ring.position.y = star.position.y = 0.1; ring.renderOrder = star.renderOrder = 3; s.add(ring, star);
      if (!moundGeo.boundingBox) moundGeo.computeBoundingBox();
      const bb = moundGeo.boundingBox, ms = g._moundS;
      s.userData.y = bb.max.y * 0.8 + 0.05;
      s.position.set((bb.min.x + bb.max.x) / 2 * ms.x, s.userData.y, (bb.min.z + bb.max.z) / 2 * ms.z);
      s.scale.set((bb.max.x - bb.min.x) * ms.x / 0.82, 1, (bb.max.z - bb.min.z) * ms.z / 0.98);
      s.userData.s = s.scale.clone();
      s.userData.glow = ring.material; g.mesh.add(s); g._seal = s;
    }
    g._seal.visible = true; g._seal.scale.copy(g._seal.userData.s); g.sealT = T; g._sealDrop = 0;
  }
  function updateSeals(dt) {
    for (const g of graves) {
      if (!g._seal || !g._seal.visible) continue;
      const s = g._seal;
      if (g._sealDrop >= 0) {     // falls from above and slams down
        g._sealDrop += dt; const k = Math.min(1, g._sealDrop / 0.28);
        s.position.y = s.userData.y + 1.8 * (1 - k * k);
        if (k >= 1) { g._sealDrop = -1; s.position.y = s.userData.y; burst(g.x, g.z, 10, 1); shakeGrave(g, 1.2); }
      }
      g.sealT -= dt;
      const left = g.sealT, blink = left < 3 ? (Math.sin(left * 18) > 0 ? 1 : 0.25) : 1;
      s.userData.glow.opacity = (0.75 + 0.25 * Math.sin(left * 4)) * blink;
      if (left <= 0) {             // the lid cracks and crumbles away
        s.scale.multiplyScalar(Math.max(0, 1 - dt * 6));
        if (s.scale.x < 0.05) { s.visible = false; g.sealT = 0; burst(g.x, g.z, 8, 0.8); }
      }
    }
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
    { const d = Math.hypot(x - HOARD.x, z - HOARD.z); if (d < r + 2.2) home.nudge(pw * 0.7 * (1 - d / (r + 2.2))); }   // v7: the castle flag flutters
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

  // ================================================================ v8g: the winter storm
  // winter(true): a blizzard front sweeps across the map from one side (about 1.4 s); behind it everything is frozen:
  // snowy ground and grass, the lava sea a sheet of ice, the lava fall frozen solid, the glowing cracks gone cold.
  // winter(false): a second storm sweeps back the other way and thaws it all.
  const WS = { S: -40, dir: 1, target: -40, on: false, speed: 24, front: 0 };
  const SW = HX + 4;
  const storm = (() => {
    const N = PHONE ? 260 : 460, seed = new Float32Array(N * 4), pos = new Float32Array(N * 3);
    for (let i = 0; i < N * 4; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const u = { uTime: V.uTime, uFront: { value: 0 }, uDir: { value: 1 }, uA: { value: 0 }, uScale: ptScale };
    const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 seed; uniform float uTime, uFront, uDir, uA, uScale; varying float vK, vA;
void main() {
  float sp = 0.7 + seed.w * 0.9;
  float ph = fract(seed.z + uTime * sp);
  vec3 p = vec3(uFront + uDir * (ph - 0.62) * (5.5 + seed.y * 3.0), 0.15 + seed.y * seed.y * 4.2, mix(-${(HZ + 3).toFixed(1)}, ${(HZ + 2).toFixed(1)}, seed.x));
  p.y += sin(uTime * 3.0 + seed.x * 40.0) * 0.25;
  vK = step(0.45, seed.w);                                  // streak or flake
  vA = uA * sin(ph * 3.14159) * (0.55 + 0.45 * seed.y);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (vK > 0.5 ? 0.9 + seed.y * 0.6 : 0.14 + seed.z * 0.12) * uScale / -mv.z;
}`,
      fragmentShader: `varying float vK, vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = vK > 0.5 ? exp(-c.y * c.y * 900.0) * (1.0 - smoothstep(0.2, 0.5, abs(c.x)))   // a thin horizontal wind streak
                     : 1.0 - smoothstep(0.25, 0.5, length(c));                              // a snow flake
  gl_FragColor = vec4(vec3(0.96, 0.98, 1.0), a * vA * (vK > 0.5 ? 0.75 : 0.95));
}` });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.visible = false; pts.renderOrder = 6; root.add(pts);
    // a wall of big soft snow clouds riding the front
    const clouds = [];
    for (let i = 0; i < (PHONE ? 10 : 16); i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: gtex, color: 0xf2f7ff, transparent: true, depthWrite: false, opacity: 0 }));
      sp.userData = { z: -HZ - 2 + (i + Math.random() * 0.8) / (PHONE ? 10 : 16) * (2 * HZ + 4), y: 0.6 + Math.random() * 2.2, s: 3 + Math.random() * 2.5, o: Math.random() * 6 };
      sp.renderOrder = 6; sp.visible = false; root.add(sp); clouds.push(sp);
    }
    return { pts, u, clouds };
  })();
  function winter(on, dir) {
    if (on) {
      if (WS.on) return;
      WS.on = true; WS.dir = dir || (Math.random() < 0.5 ? 1 : -1); WS.S = -SW; WS.target = SW;
    } else {
      if (!WS.on) return;
      WS.on = false; WS.target = -SW;                        // the thaw storm comes back from the far side
      if (WS.S >= 900) WS.S = SW;
    }
    MOOD_U.uIceDir.value = WS.dir;
  }
  function updateWinter(dt) {
    const moving = WS.S !== WS.target;
    if (moving) {
      WS.S = WS.S < WS.target ? Math.min(WS.target, WS.S + WS.speed * dt) : Math.max(WS.target, WS.S - WS.speed * dt);
      const k = clamp01((WS.S + SW) / (2 * SW));
      moodK.frost = k;                                       // the light turns cold as the front crosses
      MOOD_U.uIceS.value = WS.S; applyLight();
    }
    WS.front = WS.S * WS.dir;
    const a = moving ? 1 : 0;
    storm.u.uA.value += (a - storm.u.uA.value) * Math.min(1, dt * (a ? 12 : 5));
    const vis = storm.u.uA.value > 0.01;
    storm.pts.visible = vis; storm.u.uFront.value = WS.front; storm.u.uDir.value = WS.on ? WS.dir : -WS.dir;
    for (const c of storm.clouds) {
      c.visible = vis;
      if (!vis) continue;
      const d = c.userData;
      c.position.set(WS.front + Math.sin(T * 2 + d.o) * 0.8, d.y + Math.sin(T * 1.3 + d.o) * 0.3, d.z);
      c.scale.setScalar(d.s * (1 + 0.15 * Math.sin(T * 2.5 + d.o)));
      c.material.opacity = 0.55 * storm.u.uA.value;
    }
    fallU.uIceF.value = MOOD_U.uIce.value * iceMaskJS(world6.spring[0]);
  }
  const winterInfo = () => ({ on: WS.on, moving: WS.S !== WS.target, front: WS.front, dir: WS.dir, frozenAt: x => WS.on && MOOD_U.uIce.value > 0 && iceMaskJS(x) > 0.5 });
  function setCam(cam) { MOOD_U.uCamW.value = cam.matrixWorld; }
  function update(dt, t) {
    updatePrints(dt);
    updateSeals(dt);
    dt = Math.min(dt || 0, 0.1);
    updateWinter(dt);
    T += dt;
    V.uTime.value = T;
    renderer.getDrawingBufferSize(dbs);
    ffU.uScale.value = ptScale.value = dbs.y / (2 * Math.tan(THREE.MathUtils.degToRad(15)));
    updateCracks(dt); updateCraters(dt); updateHoles(dt); updateProps(dt); updateUpgrades(dt); home.update(dt);
    updateSky(dt); updateCritters(); update6(dt); updateLava(dt);
    dust.update(dt); sparks.update(dt); drops.update(dt); lavaBits.update(dt); coins.update(dt);
    if (warm > 0) { if (--warm === 0) { root.remove(warmGroup); applyThemeVis(); } else for (const o of warmList) o.visible = true; }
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
    activeGraves: n => { const a = graves.slice(0, n), open = a.filter(g => !(g.sealT > 0)); return open.length ? open : a; },
    allGraves: n => graves.slice(0, n), sealGrave,
    graveAt,
    shakeGrave,
    impact,
    setNight,
    winter, winterInfo, setCam,                // v8g: the winter storm (see updateWinter)
    setMood,                                   // v4: setMood('bloodmoon' | 'frost' | 'storm', k 0..1)
    mood: name => moodK[name] ?? 0,
    onField: (x, z) => inRoundRect(x, z, HX, HZ, RC),
    // v8: setTheme('lava' | 'meadow') switches the whole look live (returns the theme now shown); theme() reads it
    setTheme, theme: () => theme, themes: THEMES,
    update,
    // v3: ground damage, events and garden upgrades
    crack, crater, hole, spawnProp, resetGround, footprint,
    setUpgrades, sprinklerBurst,
    // v8f performance: 1 = every ground tuft, 0.5 = half of them
    setDetail(k) { for (const im of tuftMeshes) im.count = Math.max(1, Math.round(im.userData.full * Math.max(0.2, Math.min(1, k)))); },
    gnome: () => gnomeH,
    // v7: the castle with 3 lives { x, z, r, root, level, setDamage(0..3, animate = true), hit(power = 1, fromX, fromZ), collapse(), reset(), top() -> Vector3 }
    home: { x: home.x, z: home.z, r: home.r, root: home.root, get level() { return home.level; }, setDamage: home.setDamage, setWear: home.setWear, hit: home.hit, collapse: home.collapse, reset: home.reset, top: home.top },
    // compatibility shim for code written for the v5 treasure hoard (no-ops; take() returns the castle top)
    hoard: { x: home.x, z: home.z, r: home.r, root: home.root, setAmount() {}, take: () => home.top(), give() {}, top: home.top, amount: 1 },
    sun, hemi, root,
    _renderInfo: () => renderer.info,           // v6 test hook (perf checks)
  };
}
