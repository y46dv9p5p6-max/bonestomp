// The player's giant cartoon foot, v2 (modelled in Blender: blender/foot2.py -> assets/blender/foot2.glb).
// Origin = bottom centre of the sole, toes toward -Z, heel toward +Z, big toe on -X (a right foot).
// A cartoon leg (calf, knee, rolled denim shorts: blender/foot2_leg.py) rises from the ankle and leaves the top of the screen (it stays upright while the foot
// tilts, like a real ankle, and folds away into a short stump when the foot lies down on its side).
//
//   const foot = await createFoot(); scene.add(foot.root);
//   foot.setGear('sneaker'); foot.setFatigue(0.8); foot.squash(k); foot.stub(); foot.update(dt, t);
//   title screen: foot.tickle(k) every frame while hovered (0..1), foot.boop() for a squishy poke
//
// Juice, all in here: every toe is rigged in the vertex shader (curl, splay, wiggle, a swelling red big
// toe on a stub), toes lift and spread as the foot drops, splay flat on impact and spring back, the
// whole foot squashes on a wobbly spring, droops and trembles when tired, sweats, steams and stinks.
import * as THREE from 'three';
import { loadGLB } from '../glb.js';

export const GEAR = ['bare', 'sock', 'sandal', 'sneaker', 'boot', 'steel', 'gold'];

// which shared parts each gear shows: foot = bare foot, shin = ankle + shin only (above closed footwear),
// sock = material of the short sock worn under closed shoes (null = none)
const CFG = {
  bare: { foot: true },
  sock: { shin: true },
  sandal: { foot: true },
  sneaker: { shin: true, sock: 'knit_sneaker' },
  boot: { shin: true, sock: 'knit_boot' },
  steel: { shin: true, sock: 'knit_steel' },
  gold: { shin: true, sock: null },
};
const SHOE = { sneaker: 1, boot: 1, steel: 1, gold: 1, sock: 1 };
const LEG_LEN = 13;              // long enough to leave the top of the game camera's view

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const b2t = a => new THREE.Vector3(a[0], a[2], -a[1]);       // Blender (Z up) -> three (Y up)

// the GLBs are quantised (KHR_mesh_quantization, see blender/foot2_pack.py): turn positions back into
// floats in foot units, so the object-space shader effects and the toe rig work in real coordinates
function dequantize(g) {
  g.scene.traverse(o => {
    const p = o.isMesh && o.geometry.attributes.position;
    if (!p || !p.normalized) return;
    const s = o.scale.x, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { a[i * 3] = p.getX(i) * s; a[i * 3 + 1] = p.getY(i) * s; a[i * 3 + 2] = p.getZ(i) * s; }
    o.geometry.setAttribute('position', new THREE.BufferAttribute(a, 3));
    o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    o.scale.set(1, 1, 1);
  });
  return g;
}
let gltfPromise = null, legPromise = null;
const loadModel = () => gltfPromise || (gltfPromise = loadGLB(import('../../assets/blender/foot2.glb.js')).then(dequantize));
const loadLeg = () => legPromise || (legPromise = loadGLB(import('../../assets/blender/foot2_leg.glb.js')).then(dequantize));

// ------------------------------------------------------------------ shader patches
// Vertex: toe rig (two nearest toes per vertex, attribute `toe` = (i1, w1, i2, w2)) + leg bend/stretch.
const VERT_PARS = /* glsl */`
varying vec3 vPos;
uniform float uTime;
#ifdef TOES
attribute vec4 toe;
uniform vec3 uToeBase[5];
uniform vec3 uToeDir[5];
uniform vec3 uToeTip[5];
uniform float uToeCurl[5];
uniform float uToeSplay[5];
uniform float uSwell;
vec3 rotAxis(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void toeMove(int i, float w, inout vec3 p, inout vec3 n) {
  if (w <= 0.0) return;
  vec3 b = uToeBase[i], d = uToeDir[i];
  vec3 ax = normalize(cross(vec3(0.0, 1.0, 0.0), d));      // knuckle hinge (horizontal)
  float curl = uToeCurl[i] * w, splay = uToeSplay[i] * w;
  vec3 q = p - b;
  q = rotAxis(q, ax, curl); n = rotAxis(n, ax, curl);
  q = rotAxis(q, vec3(0.0, 1.0, 0.0), splay); n = rotAxis(n, vec3(0.0, 1.0, 0.0), splay);
  p = b + q;
}
#endif
#ifdef LEG
uniform mat3 uBend;
uniform float uLegLen, uLegSq, uLegSqY, uLegYs;
#endif
`;
const VERT_NORMAL = /* glsl */`
vec3 dfP = position, dfN = objectNormal;
#ifdef TOES
{
  vec3 p0 = dfP, n0 = dfN;
  vec3 p1 = p0, n1 = n0, p2 = p0, n2 = n0;
  toeMove(int(toe.x + 0.5), toe.y, p1, n1);
  toeMove(int(toe.z + 0.5), toe.w, p2, n2);
  dfP = p0 + (p1 - p0) + (p2 - p0);
  dfN = normalize(n0 + (n1 - n0) + (n2 - n0));
  // stubbed big toe swells around its bulb
  float sw = (int(toe.x + 0.5) == 0 ? toe.y : 0.0) + (int(toe.z + 0.5) == 0 ? toe.w : 0.0);
  vec3 c = uToeTip[0];
  dfP = c + (dfP - c) * (1.0 + uSwell * smoothstep(0.35, 0.9, sw));
}
#endif
#ifdef LEG
{
  // leg-local: the rim sits at y = 0. Fold the long shorts tube away when lying down (only above the
  // cuff, uLegLen), keep it slim above the squashing foot, then bend it upright (uBend) above the ankle.
  float y = dfP.y <= uLegYs ? dfP.y : uLegYs + (dfP.y - uLegYs) * uLegLen;
  if (position.y > ${(LEG_LEN + 0.001).toFixed(3)}) y = uLegYs + (${LEG_LEN.toFixed(1)} - uLegYs) * uLegLen + (dfP.y - ${LEG_LEN.toFixed(1)});
  float keep = smoothstep(0.0, 1.1, y);
  vec2 xz = dfP.xz * mix(1.0, uLegSq, keep);
  vec3 p = vec3(xz.x, y * mix(1.0, uLegSqY, keep), xz.y);
  float w = smoothstep(0.02, 1.4, y);
  vec3 pb = uBend * p;
  dfP = mix(p, pb, w);
  dfN = normalize(mix(dfN, uBend * dfN, w));
}
#endif
objectNormal = dfN;
`;
const VERT_POS = /* glsl */`
transformed = dfP;
vPos = dfP;
`;

const FRAG_PARS = /* glsl */`
varying vec3 vPos;
uniform float uTime, uFlush, uStub, uBump, uFreq, uKnit, uStripeMode;
uniform vec3 uStripeA, uStripeB, uStripeC, uToe0, uLegOff;
uniform float uLegCut;
float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fHash(i), fHash(i + vec3(1,0,0)), f.x), mix(fHash(i + vec3(0,1,0)), fHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fHash(i + vec3(0,0,1)), fHash(i + vec3(1,0,1)), f.x), mix(fHash(i + vec3(0,1,1)), fHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 fPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

function patch(mat, key, U, o = {}) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, o.uniforms || {});
    const defs = (o.toes ? '#define TOES\n' : '') + (o.leg ? '#define LEG\n' : '');
    let vs = sh.vertexShader.replace('#include <common>', defs + '#include <common>\n' + VERT_PARS);
    vs = vs.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + VERT_NORMAL);
    vs = vs.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_POS);
    sh.vertexShader = vs;
    let fs = sh.fragmentShader.replace('#include <common>', defs + '#include <common>\n' + FRAG_PARS);
    let col = '';
    if (o.skin) col += `
      #ifndef LEG
      if (vPos.y > uLegCut) discard;            // the leg mesh takes over from here (seamless rim)
      #endif
      { vec3 P = vPos + uLegOff;
        vec3 dT = P - uToe0;
        float wToe = 1.0 - smoothstep(0.14, 0.26, length(dT));
        float region = max(smoothstep(-0.25, -0.5, P.z), smoothstep(0.3, 0.55, P.z) * smoothstep(0.45, 0.15, P.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 0.62, 0.6), uFlush * (0.4 + 0.6 * region));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.12, 0.12), uStub * wToe); }`;
    if (o.stripes) col += `
      { vec3 P = vPos; vec3 c = diffuseColor.rgb;
        float s = P.y * 13.0; float f = fract(s); float aa = fwidth(s) * 1.2;
        float band = smoothstep(0.5 - aa, 0.5 + aa, f) * (1.0 - smoothstep(1.0 - aa, 1.0, f));
        band = max(band, 1.0 - smoothstep(0.0, aa, f));
        float idx = mod(floor(s), 4.0);
        vec3 stripe = idx < 1.5 ? uStripeB : uStripeC;
        float legPart = uStripeMode > 1.5 ? step(0.62, P.y) * step(P.y, 0.86) : step(0.465, P.y);
        c = mix(c, stripe, band * legPart);
        if (uStripeMode < 1.5) {
          float cap = max(smoothstep(-0.34, -0.37, P.z), smoothstep(0.36, 0.39, P.z) * smoothstep(0.34, 0.31, P.y));
          c = mix(c, uStripeA, cap);
          c = mix(c, uStripeA, smoothstep(0.92, 0.935, P.y));
        }
        diffuseColor.rgb = c; }`;
    fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n' + col);
    if (o.bump) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 P = vPos * uFreq;
        float h = fNoise(P * 9.0) * 0.6 + fNoise(P * 23.0) * 0.4;
        if (uKnit > 0.0) h = mix(h, abs(fract((vPos.x * 0.7 + vPos.z) * 36.0 + abs(fract(vPos.y * 36.0) - 0.5)) - 0.5) * 2.0, uKnit);
        normal = fPerturb(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) * uBump, faceDirection); }`);
    if (o.skin) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        // warm light bleeding through the edges (fake subsurface) + a touch of inner glow
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.45, 0.32) * (pow(1.0 - ndv, 2.5) * 0.35 + 0.05); }`);
    sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ------------------------------------------------------------------ materials
const P = o => new THREE.MeshPhysicalMaterial(o);
function makeMaterial(name, src, U, bumpK = 1) {
  const c = src && src.color ? src.color.clone() : new THREE.Color('#ffffff');
  const base = { color: c, vertexColors: true };
  const bumpU = (b, f = 1, knit = 0) => ({ uBump: { value: b * bumpK }, uFreq: { value: f }, uKnit: { value: knit } });
  const knitU = (mode, a, b, cc) => ({ ...bumpU(0.12, 1, 0.7), uStripeMode: { value: mode }, uStripeA: { value: new THREE.Color(a) }, uStripeB: { value: new THREE.Color(b) }, uStripeC: { value: new THREE.Color(cc) } });
  const knit = (key, col, mode, a, b, cc) => patch(P({ color: col, vertexColors: true, roughness: 0.9, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.5 }),
    'foot2-knit', U, { bump: 1, stripes: 1, uniforms: knitU(mode, a, b, cc) });
  switch (name) {
    case 'skin': return patch(P({ ...base, color: '#ffb48f', roughness: 0.46, sheen: 0.55, sheenColor: new THREE.Color('#ffc4a8'), sheenRoughness: 0.45, clearcoat: 0.18, clearcoatRoughness: 0.4, specularIntensity: 0.5 }),
      'foot2-skin', U, { skin: 1, toes: 1 });
    case 'nail': return patch(P({ ...base, color: '#ffd6cf', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.2 }), 'foot2-nail', U, { toes: 1 });
    case 'knit_sock': return knit(name, '#fff3df', 1, '#ff5f6d', '#ff5f6d', '#2ec4b6');
    case 'knit_sneaker': return knit(name, '#ffffff', 2, '#ffffff', '#ff4d4d', '#2f6fe0');
    case 'knit_boot': return knit(name, '#e9dcc8', 2, '#e9dcc8', '#c0392b', '#c0392b');
    case 'knit_steel': return knit(name, '#3a3f4a', 2, '#3a3f4a', '#ffcc22', '#ffcc22');
  }
  const prefix = name.split('_')[0];
  const rough = src?.roughness ?? 0.5;
  switch (prefix) {
    case 'gloss': return patch(P({ ...base, roughness: Math.min(rough, 0.4), clearcoat: 0.8, clearcoatRoughness: 0.12 }), 'foot2-plain', U);
    case 'rubber': return patch(P({ ...base, roughness: Math.max(rough, 0.7), sheen: 0.3, sheenColor: new THREE.Color('#ffffff') }), 'foot2-plain', U);
    case 'fabric': return patch(P({ ...base, roughness: 0.85, sheen: 0.9, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.6), sheenRoughness: 0.5 }),
      'foot2-fab', U, { bump: 1, uniforms: bumpU(0.25, 1.4, 0.7) });
    case 'leather': return patch(P({ ...base, roughness: rough, clearcoat: 0.45, clearcoatRoughness: 0.35 }), 'foot2-lea', U, { bump: 1, uniforms: bumpU(0.06, 1.6) });
    case 'suede': return patch(P({ ...base, roughness: 0.95, sheen: 1, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.45), sheenRoughness: 0.6 }), 'foot2-sue', U, { bump: 1, uniforms: bumpU(0.15, 2.5) });
    case 'metal': return patch(P({ ...base, roughness: Math.max(0.2, Math.min(rough, 0.32)), metalness: 1, envMapIntensity: 1.5, clearcoat: 0.7, clearcoatRoughness: 0.05 }), 'foot2-plain', U);
    case 'gem': return P({ color: c, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0, emissive: c.clone().multiplyScalar(0.35), specularIntensity: 1, flatShading: true });
    case 'feather': return patch(P({ ...base, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color('#fff8e0'), sheenRoughness: 0.4 }), 'foot2-plain', U);
  }
  return patch(P({ ...base, roughness: rough, metalness: src?.metalness ?? 0 }), 'foot2-plain', U);
}

// ------------------------------------------------------------------ toe weights (computed once per geometry)
function toeAttribute(geo, toes) {
  if (geo.attributes.toe) return;
  const p = geo.attributes.position, n = p.count;
  const arr = new Float32Array(n * 4);
  const v = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    v.fromBufferAttribute(p, k);
    let best = [[1e9, 0, 0], [1e9, 0, 0]];
    for (let i = 0; i < toes.length; i++) {
      const t = toes[i];
      d.subVectors(t.tip, t.base);
      const L2 = d.lengthSq();
      const s = clamp(q.subVectors(v, t.base).dot(d) / L2, -0.6, 1.2);
      const dist = q.copy(t.base).addScaledVector(d, clamp(s, 0, 1)).distanceTo(v) / (t.r * 1.15);
      const w = smooth(-0.15, 0.55, s);
      const e = [dist, i, w];
      if (dist < best[0][0]) best = [e, best[0]]; else if (dist < best[1][0]) best[1] = e;
    }
    // soft split between the two nearest toes (smooth across the creases between them)
    const a = best[0][0], b = best[1][0];
    let f = clamp(0.5 + (b - a) * 2.2, 0.5, 1);
    arr[k * 4] = best[0][1]; arr[k * 4 + 1] = best[0][2] * f;
    arr[k * 4 + 2] = best[1][1]; arr[k * 4 + 3] = best[1][2] * (1 - f);
  }
  geo.setAttribute('toe', new THREE.BufferAttribute(arr, 4));
}

// the long shorts tube that continues the Blender shorts (leg-local: from y0 up to LEG_LEN, rounded end)
function tubeGeometry(rx, rz, cz, y0) {
  const seg = 40, ys = [y0 - 0.03, y0, y0 + 0.4, y0 + 1.2, y0 + 2.5, 7, 9.5, LEG_LEN];
  const cap = [0.35, 0.65, 0.85, 0.96, 1];
  const pos = [], nor = [], col = [], idx = [];
  const ring = (y, s, ny) => {
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      pos.push(c * rx * s, y, cz + sn * rz * s);
      const nx = c / rx, nz = sn / rz, l = Math.hypot(nx, nz) || 1, h = Math.sqrt(Math.max(0, 1 - ny * ny));
      nor.push(nx / l * h, ny, nz / l * h);
      col.push(1, 1, 1);
    }
  };
  ys.forEach((y, i) => ring(y, i === 0 ? 0.985 : 1, 0));
  cap.forEach(k => { const a = k * Math.PI / 2; ring(LEG_LEN + Math.sin(a) * 0.3, Math.cos(a) + (k === 1 ? 0.0001 : 0), Math.sin(a)); });
  const rows = ys.length + cap.length;
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * (seg + 1) + i, b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// ------------------------------------------------------------------ small fx geometry
function dropGeo() {
  const g = new THREE.SphereGeometry(0.05, 12, 9);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {           // teardrop: pull the top into a point
    const y = p.getY(i) / 0.05;
    if (y > 0) { const k = 1 - y * 0.75; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); p.setY(i, p.getY(i) * (1 + y * 0.9)); }
  }
  g.computeVertexNormals();
  return g;
}
function starGeo() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.034 : 0.08;
    i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 2 });
  g.center();
  return g;
}
function stinkGeo() {
  const pts = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector3(Math.sin(t * Math.PI * 2.2) * 0.05, t * 0.34, 0)); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.014, 6, false);
}
function bandaidGeo() {
  const strip = (w, h, r) => {
    const s = new THREE.Shape(), x = w / 2, y = h / 2;
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r);
    s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r);
    s.quadraticCurveTo(-x, -y, -x + r, -y);
    return s;
  };
  const opts = { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 6 };
  const a = new THREE.ExtrudeGeometry(strip(0.3, 0.085, 0.04), opts); a.rotateZ(0.65);
  const b = new THREE.ExtrudeGeometry(strip(0.3, 0.085, 0.04), opts); b.rotateZ(-0.65); b.translate(0, 0, 0.004);
  const pad = new THREE.ExtrudeGeometry(strip(0.09, 0.08, 0.02), opts); pad.translate(0, 0, 0.012);
  const bend = g => {
    g = g.toNonIndexed();
    const p = g.attributes.position, R = 0.3;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = R + z;
      p.setX(i, Math.sin(x / R) * r); p.setZ(i, Math.cos(x / R) * r - R);
    }
    g.computeVertexNormals();
    return g;
  };
  return { strips: [bend(a), bend(b)], pad: bend(pad) };
}

// ------------------------------------------------------------------ factory
export async function createFoot(opts = {}) {
  const [gltf, legGltf] = await Promise.all([loadModel(), loadLeg()]);
  const src = gltf.scene.clone(true);
  const sharedSrc = gltf.scene.getObjectByName('shared');
  const meta = sharedSrc?.userData || {};
  const toes = JSON.parse(meta.toes || '[]').map(t => ({ base: b2t(t.base), tip: b2t(t.tip), r: t.r }));
  const legInfo = JSON.parse(meta.leg || '{"ank":[0,-0.3],"rx":0.2,"ry":0.218,"z0":1.05}');
  const LEG_Y0 = legInfo.z0 ?? 1.05;

  const U = {
    uTime: { value: 0 }, uFlush: { value: 0 }, uStub: { value: 0 }, uSwell: { value: 0 },
    uToe0: { value: toes[0] ? toes[0].tip.clone() : new THREE.Vector3() }, uLegOff: { value: new THREE.Vector3() },
    uLegCut: { value: LEG_Y0 },
    uToeBase: { value: toes.map(t => t.base.clone()) },
    uToeTip: { value: toes.map(t => t.tip.clone()) },
    uToeDir: { value: toes.map(t => { const d = t.tip.clone().sub(t.base); d.y = 0; return d.normalize(); }) },
    uToeCurl: { value: [0, 0, 0, 0, 0] }, uToeSplay: { value: [0, 0, 0, 0, 0] },
    uBump: { value: 0 }, uFreq: { value: 1 }, uKnit: { value: 0 }, uStripeMode: { value: 0 },
    uStripeA: { value: new THREE.Color() }, uStripeB: { value: new THREE.Color() }, uStripeC: { value: new THREE.Color() },
  };
  const bumpK = opts.bump ?? 1;
  const matCache = {};
  const getMat = (name, srcMat) => matCache[name] || (matCache[name] = makeMaterial(name, srcMat, U, bumpK));

  const root = new THREE.Group(); root.name = 'foot';
  const shake = new THREE.Group(); root.add(shake);
  const squashG = new THREE.Group(); shake.add(squashG);
  const popG = new THREE.Group(); squashG.add(popG);
  const liftG = new THREE.Group(); popG.add(liftG);
  const fxG = new THREE.Group(); squashG.add(fxG);

  // collect parts
  const parts = {}, gears = {};
  src.traverse(o => {
    if (!o.isMesh) return;
    const n = o.material && o.material.name;
    o.material = getMat(n, o.material);
    if (n === 'skin' || n === 'nail') toeAttribute(o.geometry, toes);
    o.castShadow = true; o.receiveShadow = true;
  });
  const shared = src.getObjectByName('shared');
  for (const c of [...shared.children]) { parts[c.name] = c; liftG.add(c); }
  for (const id of GEAR) {
    const g = src.getObjectByName('gear_' + id);
    if (g) { g.visible = false; popG.add(g); gears[id] = { group: g, lift: +(g.userData.lift || 0) }; }
    else gears[id] = { group: new THREE.Group(), lift: 0 };
  }
  const sockMats = {};
  for (const k of ['knit_sneaker', 'knit_boot', 'knit_steel']) sockMats[k] = getMat(k);

  // the leg (blender/foot2_leg.py): shapely calf, knee, rolled denim shorts; plus a long tube in here
  const legMeta = JSON.parse(legGltf.scene.getObjectByName('leg')?.userData.legmeta || '{"ank":[0,-0.3],"z0":1.05,"rx":0.445,"ry":0.465,"tube":4.38,"hem":3.02}');
  const legU = { uBend: { value: new THREE.Matrix3() }, uLegLen: { value: 1 }, uLegSq: { value: 1 }, uLegSqY: { value: 1 },
    uLegYs: { value: legMeta.hem - LEG_Y0 + 0.6 } };
  const legSkin = patch(P({ color: '#ffb48f', vertexColors: true, roughness: 0.46, sheen: 0.55, sheenColor: new THREE.Color('#ffc4a8'), sheenRoughness: 0.45, clearcoat: 0.18, clearcoatRoughness: 0.4, specularIntensity: 0.5 }),
    'foot2-leg', U, { skin: 1, leg: 1, uniforms: { ...legU, uLegOff: { value: new THREE.Vector3(0, LEG_Y0, 0) } } });
  const legFab = c => patch(P({ color: c, vertexColors: true, roughness: 0.82, sheen: 0.8, sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.55), sheenRoughness: 0.5 }),
    'foot2-legfab', U, { leg: 1, bump: 1, uniforms: { ...legU, uBump: { value: 0.1 * bumpK }, uFreq: { value: 1.2 }, uKnit: { value: 0 } } });
  const legMats = { skin: legSkin };
  const leg = new THREE.Group(); leg.name = 'leg';
  const ankZ = -legMeta.ank[1];
  leg.position.set(legMeta.ank[0], LEG_Y0, ankZ);
  const legMeshes = [];
  legGltf.scene.getObjectByName('leg').children.forEach(src0 => {
    if (!src0.isMesh) return;
    const n = src0.material.name;
    const mat = legMats[n] || (legMats[n] = legFab('#' + src0.material.color.getHexString(THREE.SRGBColorSpace)));
    const geo = src0.geometry.clone();
    geo.translate(-legMeta.ank[0], -LEG_Y0, -ankZ);
    const m = new THREE.Mesh(geo, mat); m.name = src0.name; m.frustumCulled = false; m.receiveShadow = true;
    leg.add(m); legMeshes.push(m);
  });
  {
    const m = new THREE.Mesh(tubeGeometry(legMeta.rx * 1.008, legMeta.ry * 1.008, 0, legMeta.tube - LEG_Y0), legMats.fabric_denim || legFab('#3f6fc4'));
    m.name = 'leg_tube'; m.frustumCulled = false; m.receiveShadow = true;
    leg.add(m); legMeshes.push(m);
  }
  // v5b: the player wants ONLY the foot, no leg going up into the sky. The leg stays built (cheap)
  // but hidden; a soft rounded skin dome closes the ankle where the leg used to start.
  leg.visible = false;
  const capMat = new THREE.MeshPhysicalMaterial({ color: '#ffb48f', roughness: 0.46, sheen: 0.55, sheenColor: new THREE.Color('#ffc4a8'), sheenRoughness: 0.45, clearcoat: 0.18, clearcoatRoughness: 0.4, specularIntensity: 0.5 });
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
  cap.name = 'ankle_cap';
  cap.scale.set(legInfo.rx * 1.01, Math.min(legInfo.rx, legInfo.ry) * 0.7, legInfo.ry * 1.01);
  cap.position.set(legInfo.ank[0], LEG_Y0 - 0.004, -legInfo.ank[1]);
  cap.castShadow = true; cap.receiveShadow = true;
  liftG.add(cap);


  // band-aid (placed per gear by raycasting the visible surface)
  const bandMat = new THREE.MeshPhysicalMaterial({ color: '#f3c48e', roughness: 0.65, sheen: 0.5, sheenColor: new THREE.Color('#fff0d8') });
  const padMat = new THREE.MeshPhysicalMaterial({ color: '#fff3e2', roughness: 0.8 });
  const BG = bandaidGeo();
  const bandaid = new THREE.Group();
  BG.strips.forEach(g => { const m = new THREE.Mesh(g, bandMat); m.castShadow = true; bandaid.add(m); });
  { const m = new THREE.Mesh(BG.pad, padMat); bandaid.add(m); }
  bandaid.visible = false; popG.add(bandaid);
  const bandSpot = {};

  // sweat drops, steam puffs, stink lines, pain stars
  const dropMat = new THREE.MeshPhysicalMaterial({ color: '#8fd8ff', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.9, emissive: new THREE.Color('#3aa0ff'), emissiveIntensity: 0.25 });
  const DG = dropGeo();
  const drops = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(DG, dropMat); m.visible = false; fxG.add(m);
    drops.push({ m, on: false, t: 0, v: new THREE.Vector3(), s: 1 });
  }
  const puffGeo = new THREE.IcosahedronGeometry(0.06, 2);
  const puffs = [];
  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.8, depthWrite: false });
    const m = new THREE.Mesh(puffGeo, mat); m.visible = false; fxG.add(m);
    puffs.push({ m, on: false, t: 0, v: new THREE.Vector3() });
  }
  const SG = stinkGeo();
  const stinks = [];
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: '#9be35a', roughness: 0.6, emissive: new THREE.Color('#4d8a1a'), emissiveIntensity: 0.5, transparent: true, opacity: 0, depthWrite: false });
    const m = new THREE.Mesh(SG, mat); m.visible = false; fxG.add(m);
    stinks.push({ m, on: false, t: 0, a: 0 });
  }
  const starMat = new THREE.MeshStandardMaterial({ color: '#ffe23d', roughness: 0.35, emissive: new THREE.Color('#ffb000'), emissiveIntensity: 0.7 });
  const STG = starGeo();
  const stars = [];
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(STG, starMat); m.visible = false; m.castShadow = true; fxG.add(m); stars.push(m); }

  let gear = null, fatigue = 0, popT = 9, stubT = 9, sweatAcc = 0, puffAcc = 0, stinkAcc = 0;
  let sqX = 0, sqV = 0, sqIn = 0;              // squash spring
  let spX = 0, spV = 0;                        // toe splay spring (kicked on impact)
  let wobT = 9, wobA = 0, lastY = null, fallK = 0, lieK = 0, legLen = 1;
  let tickleIn = 0, tk = 0, bpX = 0, bpV = 0, flushBase = 0;   // title-screen petting: tickle + boop
  let spawn = [], collar = new THREE.Vector3(0, 1, 0.29);
  const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3(), nm = new THREE.Matrix3();
  const qW = new THREE.Quaternion(), qB = new THREE.Quaternion(), qI = new THREE.Quaternion(), mB = new THREE.Matrix4();
  const UP = new THREE.Vector3(0, 1, 0), upL = new THREE.Vector3(), sW = new THREE.Vector3(), pW = new THREE.Vector3();
  const toeSeed = [0, 1.7, 3.1, 4.4, 5.6];

  function visibleMeshes() {
    const a = [];
    popG.traverseVisible(m => { if (m.isMesh && m.parent !== leg && m.parent !== bandaid) a.push(m); });
    return a;
  }

  function placeBandaid(id) {
    if (!bandSpot[id]) {
      popG.updateMatrixWorld(true);
      const L = gears[id].lift;
      // the inner ankle (medial side): with the game's yaw that side faces the camera
      const from = popG.localToWorld(new THREE.Vector3(-1.6, L + 0.42, -0.1));
      const to = popG.localToWorld(new THREE.Vector3(0.0, L + 0.42, 0.24));
      const ray = new THREE.Raycaster(from, to.sub(from).normalize());
      const meshes = visibleMeshes().filter(m => !/collar|lace|wing|gem/.test(m.name));
      const h = ray.intersectObjects(meshes, false)[0];
      if (h) {
        const inv = new THREE.Matrix4().copy(popG.matrixWorld).invert();
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld).transformDirection(inv);
        bandSpot[id] = { p: popG.worldToLocal(h.point.clone()), n };
      } else bandSpot[id] = { p: new THREE.Vector3(-0.2, L + 0.36, 0.45), n: new THREE.Vector3(-0.5, 0, 0.8).normalize() };
    }
    const s = bandSpot[id];
    bandaid.position.copy(s.p).addScaledVector(s.n, 0.004);
    bandaid.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(s.n, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
    bandaid.rotateZ(0.2);
  }

  function collectSpawn() {
    popG.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(popG.matrixWorld).invert();
    spawn = [];
    let top = -1;
    for (const m of visibleMeshes()) {
      if (/lace|hook|flower|gem|wing|rivet/.test(m.name)) continue;
      const mw = m.matrixWorld.clone().premultiply(inv);
      nm.getNormalMatrix(mw);
      const pa = m.geometry.attributes.position, na = m.geometry.attributes.normal;
      const step = Math.max(1, Math.floor(pa.count / 150));
      for (let i = 0; i < pa.count; i += step) {
        tmpV.fromBufferAttribute(pa, i).applyMatrix4(mw);
        tmpN.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
        if (/collar|upper/.test(m.name) && tmpV.y > top && tmpV.z > 0) top = tmpV.y;
        if (tmpV.y > 0.15 && tmpV.y < 1.0 && tmpN.y > -0.3) spawn.push({ p: tmpV.clone(), n: tmpN.clone() });
      }
    }
    collar.set(0, (top > 0 ? top : 0.9) + 0.03, 0.3);
  }

  function setGear(id) {
    if (!gears[id]) id = 'bare';
    if (id === gear) return;
    gear = id;
    popG.scale.set(1, 1, 1);
    const c = CFG[id];
    for (const k in gears) gears[k].group.visible = k === id;
    const fv = !!c.foot;
    ['foot', 'nails'].forEach(n => parts[n] && (parts[n].visible = fv));
    if (parts.shin) parts.shin.visible = !!c.shin;
    if (parts.anklesock) { parts.anklesock.visible = !!c.sock; if (c.sock) parts.anklesock.material = sockMats[c.sock]; }
    liftG.position.y = gears[id].lift;
    collectSpawn();
    placeBandaid(id);
    bandaid.visible = fatigue > 0.6;
    popT = 0;
    drops.forEach(d => { d.on = false; d.m.visible = false; });
  }

  function setFatigue(f) {
    fatigue = clamp(f || 0, 0, 1);
    U.uFlush.value = flushBase = smooth(0.15, 1, fatigue) * 0.85;
    bandaid.visible = fatigue > 0.6;
  }

  function squash(k) {
    k = clamp(k || 0, 0, 1);
    if (k > sqIn + 0.25) {                       // a fresh stomp: squash at once, toes splay, jelly wobble
      sqX = Math.max(sqX, k); sqV = 0;
      spX = Math.max(spX, 0.6 + 0.4 * k); spV = 6 * k;
      wobT = 0; wobA = (Math.random() < 0.5 ? -1 : 1) * (0.6 + 0.4 * k);
    }
    sqIn = k;
  }

  function stub() { stubT = 0; }

  // title screen: call tickle(k) every frame while the pointer is on the foot (0..1); boop() on a click
  function tickle(k) { tickleIn = Math.max(tickleIn, clamp(k || 0, 0, 1)); }
  function boop() {
    bpX = 1; bpV = 0;                           // instant squish, springs back past rest
    spX = Math.max(spX, 0.9); spV = 7;          // toes splay
    wobT = 0; wobA = (Math.random() < 0.5 ? -1 : 1) * 1.1;
  }

  function emitDrop() {
    const d = drops.find(d => !d.on);
    if (!d || !spawn.length) return;
    const s = spawn[(Math.random() * spawn.length) | 0];
    d.on = true; d.t = 0; d.s = rnd(0.8, 1.4);
    d.m.visible = true;
    d.m.position.copy(s.p).addScaledVector(s.n, 0.02);
    d.v.copy(s.n).multiplyScalar(rnd(0.7, 1.3)); d.v.y = Math.abs(d.v.y) * 0.5 + rnd(0.8, 1.5);
  }
  function emitPuff() {
    const p = puffs.find(p => !p.on);
    if (!p) return;
    p.on = true; p.t = 0; p.m.visible = true;
    const a = Math.random() * Math.PI * 2;
    p.m.position.set(collar.x + Math.cos(a) * 0.26, collar.y, collar.z + Math.sin(a) * 0.26);
    p.v.set(Math.cos(a) * 0.3, rnd(0.4, 0.7), Math.sin(a) * 0.3);
  }
  function emitStink() {
    const s = stinks.find(s => !s.on);
    if (!s) return;
    s.on = true; s.t = 0; s.m.visible = true;
    s.a = rnd(0, Math.PI * 2);
    s.m.position.set(collar.x + Math.cos(s.a) * 0.42, collar.y - 0.25, collar.z + Math.sin(s.a) * 0.42);
  }

  function update(dt, t) {
    dt = Math.min(dt || 0, 0.1);
    U.uTime.value = t;
    const f = fatigue;

    // how the foot moves (read from the root the game drives): falling fast -> anticipation
    const y = root.position.y;
    const vy = lastY === null || dt <= 0 ? 0 : (y - lastY) / dt;
    lastY = y;
    fallK += (clamp(-vy / 9, 0, 1) - fallK) * Math.min(1, dt * 14);
    lieK = smooth(0.15, 1.1, Math.abs(root.rotation.z));

    // gear pop: elastic scale bounce
    popT += dt;
    const pop = popT < 1.2 ? 1 - 0.42 * Math.exp(-popT * 7) * Math.cos(popT * 22) : 1;
    popG.scale.set(pop + (1 - pop) * 0.3, pop, pop + (1 - pop) * 0.3);

    // squash spring: follows the decaying k with a springy overshoot (stretches past rest)
    // (fixed sub-steps keep the stiff springs stable even on slow frames)
    for (let n = Math.ceil(dt / 0.006), h = dt / Math.max(1, n), i = 0; i < n; i++) {
      sqV += (-300 * (sqX - sqIn) - 14 * sqV) * h; sqX += sqV * h;
      spV += (-170 * spX - 9 * spV) * h; spX += spV * h;
      if (bpX !== 0 || bpV !== 0) { bpV += (-240 * bpX - 11 * bpV) * h; bpX += bpV * h; }
    }
    if (Math.abs(bpX) + Math.abs(bpV) < 1e-4) bpX = bpV = 0;
    // tickle follows the pointer quickly and fades when it stops being called
    if (tickleIn > 0 || tk > 0) {
      tk += (tickleIn - tk) * Math.min(1, dt * (tickleIn > tk ? 10 : 4));
      if (tk < 0.002 && tickleIn === 0) tk = 0;
      U.uFlush.value = flushBase + 0.22 * tk;   // a giggly blush
    }
    tickleIn = 0;
    const s = clamp(sqX, -0.5, 1.2);
    const sy = (1 - 0.3 * s) * (1 - 0.24 * bpX), sxz = (1 + 0.2 * s) * (1 + 0.16 * bpX);
    squashG.scale.set(sxz, sy, sxz);

    // jelly wobble after an impact
    wobT += dt;
    const wob = wobT < 1 ? wobA * Math.exp(-wobT * 6) * Math.sin(wobT * 30) : 0;

    // stub
    stubT += dt;
    const st = stubT < 0.9 ? Math.sin(Math.min(1, stubT / 0.08) * Math.PI / 2) * (1 - smooth(0.45, 0.9, stubT)) : 0;
    U.uStub.value = st;
    U.uSwell.value = st * (0.32 + 0.08 * Math.sin(stubT * 42));

    // toe rig: idle wiggle, droop when tired, lift + spread while falling, splay flat on impact,
    // clench on a stub (big toe jerks up)
    const live = (1 - 0.75 * f);
    for (let i = 0; i < 5; i++) {
      const out = i === 0 ? -1 : (i - 1) / 3;          // which way this toe spreads (big toe -> -X)
      const wig = 0.07 * live * Math.sin(t * (2.6 + i * 0.37) + toeSeed[i]) * (0.6 + 0.4 * Math.sin(t * 0.7 + i));
      let curl = wig + 0.22 * smooth(0.3, 1, f) - 0.32 * fallK - 0.25 * spX;
      if (st > 0) curl += i === 0 ? -0.75 * st : 0.55 * st;
      if (f > 0.85) curl += Math.sin(t * 40 + i * 2) * 0.03 * (f - 0.85) / 0.15;
      let splay = (0.12 * fallK + 0.16 * spX) * (i === 0 ? 1.3 : 0.9) * (i === 0 ? 1 : out + 0.35) * (i === 0 ? 1 : -1);
      if (tk > 0) {                              // tickled: toes scrunch and wiggle one after another
        curl += tk * (0.16 + 0.38 * Math.sin(t * 13 + i * 1.3) + 0.12 * Math.sin(t * 29 + i * 2.1));
        splay += tk * 0.14 * Math.sin(t * 9.5 + i * 1.7);
      }
      U.uToeCurl.value[i] = curl;
      U.uToeSplay.value[i] = splay;
    }

    // tremble when exhausted + the impact wobble (inside our own root)
    if (f > 0.85) {
      const a = (f - 0.85) / 0.15;
      shake.position.set(Math.sin(t * 53) * 0.01 * a, Math.abs(Math.sin(t * 41)) * 0.008 * a, Math.sin(t * 61 + 1) * 0.01 * a);
      shake.rotation.set(Math.sin(t * 37) * 0.018 * a, 0, Math.sin(t * 45 + 2) * 0.022 * a + wob * 0.06);
    } else { shake.position.set(0, 0, 0); shake.rotation.set(wob * 0.03, 0, wob * 0.06); }
    if (tk > 0) {                                // squirm
      shake.rotation.x += tk * 0.05 * Math.sin(t * 8.3 + 1);
      shake.rotation.y += tk * 0.07 * Math.sin(t * 6.1);
      shake.rotation.z += tk * 0.07 * Math.sin(t * 11.2);
      shake.position.y += tk * 0.03 * Math.abs(Math.sin(t * 10.5));
    }

    // the leg: upright in the world (the ankle bends), slim above the squash, folds away when lying down
    legLen += ((lieK > 0.5 ? 0.06 : 1) - legLen) * Math.min(1, dt * (lieK > 0.5 ? 5 : 3));
    legU.uLegLen.value = legLen;
    const pS = popG.scale;
    legU.uLegSq.value = 1 / (sxz * (pS.x || 1));
    legU.uLegSqY.value = 1 / (sy * (pS.y || 1));
    liftG.updateWorldMatrix(true, false);
    liftG.matrixWorld.decompose(pW, qW, sW);
    upL.copy(UP).applyQuaternion(qW.invert());
    qB.setFromUnitVectors(UP, upL.normalize());
    qB.slerp(qI, Math.max(lieK, 0.0));
    mB.makeRotationFromQuaternion(qB);
    legU.uBend.value.setFromMatrix4(mB);
    for (const m of legMeshes) m.castShadow = false;   // a 13-unit leg would draw a long streak across the field

    // stars circling the stubbed big toe
    const showStars = stubT < 0.95;
    const toe0 = toes[0] ? toes[0].tip : new THREE.Vector3(-0.25, 0.13, -0.52);
    stars.forEach((m, i) => {
      m.visible = showStars;
      if (!m.visible) return;
      const a = t * 7 + i / stars.length * Math.PI * 2;
      const k = Math.sin(Math.min(1, stubT / 0.15) * Math.PI / 2) * (1 - smooth(0.7, 0.95, stubT));
      const toeY = toe0.y + liftG.position.y;
      m.position.set(toe0.x + Math.cos(a) * 0.24, toeY + 0.34 + Math.sin(a * 2) * 0.03, toe0.z + Math.sin(a) * 0.24);
      m.scale.setScalar(k * (1 + 0.2 * Math.sin(t * 20 + i)));
      m.rotation.set(0.3, -a, t * 6);
    });

    // sweat (skin gears sweat more; shoes sweat less) + steam and stink for shoes
    if (f > 0.3) {
      sweatAcc += dt * (2 + 14 * (f - 0.3) / 0.7) * (SHOE[gear] ? 0.4 : 1);
      while (sweatAcc >= 1) { sweatAcc -= 1; emitDrop(); }
      if (SHOE[gear]) {
        puffAcc += dt * (1 + 6 * (f - 0.3)); while (puffAcc >= 1) { puffAcc -= 1; emitPuff(); }
        if (f > 0.5) { stinkAcc += dt * (0.6 + 2 * (f - 0.5)); while (stinkAcc >= 1) { stinkAcc -= 1; emitStink(); } }
      }
    } else sweatAcc = puffAcc = stinkAcc = 0;
    for (const d of drops) {
      if (!d.on) continue;
      d.t += dt;
      d.v.y -= 7 * dt;
      d.m.position.addScaledVector(d.v, dt);
      const grow = Math.min(1, d.t / 0.12);
      d.m.scale.set(d.s * grow * 0.9, d.s * grow * (1 + Math.min(0.6, Math.abs(d.v.y) * 0.15)), d.s * grow * 0.9);
      tmpV.copy(d.v).normalize();
      d.m.quaternion.setFromUnitVectors(UP, tmpV.negate());
      if (d.t > 1.4 || d.m.position.y < -1) { d.on = false; d.m.visible = false; }
    }
    for (const p of puffs) {
      if (!p.on) continue;
      p.t += dt;
      p.m.position.addScaledVector(p.v, dt); p.v.multiplyScalar(1 - dt * 1.5);
      const k = p.t / 1.1;
      p.m.scale.setScalar(0.5 + k * 1.6);
      p.m.material.opacity = 0.75 * (1 - k) * Math.min(1, p.t / 0.1);
      if (k >= 1) { p.on = false; p.m.visible = false; }
    }
    for (const s of stinks) {
      if (!s.on) continue;
      s.t += dt;
      const k = s.t / 1.8;
      s.m.position.y += dt * 0.35;
      s.m.rotation.set(0, -s.a + Math.PI / 2, Math.sin(t * 4 + s.a) * 0.15);
      s.m.scale.set(1 + Math.sin(t * 6 + s.a) * 0.3, 1, 1);
      s.m.material.opacity = 0.85 * Math.sin(Math.PI * Math.min(1, k));
      if (k >= 1) { s.on = false; s.m.visible = false; }
    }
  }

  setGear('bare');
  setFatigue(0);
  popT = 9;

  return {
    root, setGear, setFatigue, squash, stub, update, tickle, boop,
    sole: { w: 0.85, l: 1.3 },
    get gear() { return gear; },
    get fatigue() { return fatigue; },
  };
}
