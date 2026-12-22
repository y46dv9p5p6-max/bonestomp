// Bone Hound: a four-legged toy skeleton dog from the Bonestomp skeleton toy line (~0.8 tall,
// ~1.1 long nose to tail tip). Big skull with a long snout and a glossy black nose, floppy
// dog-bone ears, a spine of round vertebrae, a deep ribcage, chunky dog-bone legs, a wagging
// bony tail, and a red spiked collar with a gold tag. Same glossy off-white bone plastic and
// sloppy painted sockets as skeleton.js. Fast and zig-zaggy: setWalk(phase, amount) is a
// galloping run cycle meant for large phase rates (~12-18 rad/s). Extras: setBark(k) opens the
// jaw. Geometry and materials are shared module-wide; setFlash clones materials per instance.
//
// build({ rider: true }): a Bone Rider (skeleton.js variant 'rider', a little jockey with a red cape
// and a striped lance) sits in a red-and-leather saddle on the hound's back and bounces along with
// the gallop. Extras then: setRider(on) (false = knocked off: the rider vanishes, the empty saddle
// stays; spawn a standalone skeleton build({ variant: 'rider' }) with setSeated(0) where it lands),
// riderOn (boolean), rider (the rider's own model API). setPanic/setAngry/setFlail/setFlash/update/
// setCollapsed are passed on to the rider; when the hound collapses, the rider tumbles off beside
// it and becomes its own little bone heap. height is 1.17 with a rider (0.8 without).
import * as THREE from 'three';
import { build as buildSkeleton, RIDER_SCALE } from './skeleton.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.8;
const SCALE = 0.8;      // whole-figure scale (authored a bit big)
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.36, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.2, ...o,
  });
  M = {
    bone: plastic(0xf3e8c9, { roughness: 0.37 }),
    paint: plastic(0x2a1c16, { roughness: 0.5, clearcoat: 0.3 }),
    nose: plastic(0x1e1418, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 }),
    red: plastic(0xe0262a, { roughness: 0.33 }),
    gold: plastic(0xffbe2e, { roughness: 0.28, metalness: 0.45, clearcoat: 0.9, clearcoatRoughness: 0.12 }),
    glint: new THREE.MeshStandardMaterial({ color: 0xff1a0a, emissive: 0xff0800, emissiveIntensity: 1.1, roughness: 0.3 }),
    star: new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xff9a00, emissiveIntensity: 0.7, roughness: 0.35 }),
    leather: plastic(0x8c4f24, { roughness: 0.45, clearcoat: 0.45 }),
  };
  return M;
}

// ------------------------------------------------------------------ shared geometry
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...p),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s));
  return g.applyMatrix4(m);
};
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 3, rs = 10) => new THREE.CapsuleGeometry(r, len, cs, rs);
const merge = list => {
  const flat = list.map(g => g.index ? g.toNonIndexed() : g);
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => g.dispose());
  return out;
};
// dog bone hanging from its pivot down to y = -len
function boneGeo(len, r, ws = 8) {
  const k = r * 1.38, o = r * 0.85;
  return merge([
    xf(cap(r, len, 2, ws), [0, -len / 2, 0]),
    xf(sph(k, 8, 6), [-o, 0, 0]), xf(sph(k, 8, 6), [o, 0, 0]),
    xf(sph(k, 8, 6), [-o, -len, 0]), xf(sph(k, 8, 6), [o, -len, 0]),
  ]);
}
// vertical rib hoop around the Z axis (gap at the bottom), centre (0, y, z)
const hoop = (R, tube, y, z, sx = 1, sy = 1.0) =>
  xf(new THREE.TorusGeometry(R, tube, 6, 14, Math.PI * 1.55), [0, y, z], [0, 0, -Math.PI / 2 + Math.PI * 0.225], [sx, sy, 1]);
function starGeo(R, r, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R;
    i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: depth * 0.5, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

// key body points (dog faces +Z)
const HEAD_S = 1.12;
const SHO = { y: 0.4, z: 0.2 }, HIP = { y: 0.41, z: -0.28 };
const LIFT = 0.07;                         // legs are longer than the authored torso heights
const NECK = [0, 0.575 + LIFT, 0.415];    // head pivot (in body space)
// where the rider's seat sits on the saddle (authored body space; the hound is scaled by SCALE)
export const RIDER_SEAT = [0, 0.665, -0.06];

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // spine (round vertebrae along a gentle arch), pelvis, shoulder blades, ribcage, sternum, neck
  const vert = [];
  const N = 9;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), z = lerp(HIP.z - 0.02, SHO.z + 0.03, u), y = 0.455 + Math.sin(u * Math.PI) * 0.035;
    vert.push(xf(sph(i % 2 ? 0.045 : 0.053, 9, 6), [0, y, z], [0, 0, 0], [1, 0.95, 0.82]));
  }
  G.torso = merge([
    ...vert,
    xf(cap(0.022, 0.5, 2, 8), [0, 0.47, (HIP.z + SHO.z) / 2], [Math.PI / 2, 0, 0]),
    xf(rbox(0.21, 0.08, 0.15, 0.035), [0, HIP.y + 0.01, HIP.z]),
    xf(sph(0.055, 8, 6), [-0.095, HIP.y, HIP.z], [0, 0, 0], [1, 1, 1.2]),
    xf(sph(0.055, 8, 6), [0.095, HIP.y, HIP.z], [0, 0, 0], [1, 1, 1.2]),
    xf(sph(0.07, 8, 6), [-0.1, SHO.y + 0.04, SHO.z - 0.01], [0.3, 0, 0], [0.42, 1.05, 0.9]),
    xf(sph(0.07, 8, 6), [0.1, SHO.y + 0.04, SHO.z - 0.01], [0.3, 0, 0], [0.42, 1.05, 0.9]),
    hoop(0.105, 0.029, 0.365, -0.13, 0.95), hoop(0.126, 0.031, 0.35, -0.035, 1.02),
    hoop(0.134, 0.032, 0.345, 0.06, 1.02), hoop(0.122, 0.031, 0.355, 0.15, 0.95),
    xf(cap(0.03, 0.26, 2, 8), [0, 0.235, 0.03], [Math.PI / 2 + 0.12, 0, 0]),
    xf(sph(0.042, 8, 6), [0, 0.49, 0.275]), xf(sph(0.04, 8, 6), [0, 0.52, 0.33]), xf(sph(0.037, 8, 6), [0, 0.548, 0.385]),
  ]);
  G.torso.translate(0, LIFT, 0);
  G.upperLeg = boneGeo(0.185, 0.036);
  G.lowerLeg = boneGeo(0.165, 0.033);
  G.thigh = boneGeo(0.18, 0.041);
  G.shin = boneGeo(0.135, 0.034);
  G.meta = boneGeo(0.1, 0.031);
  // chunky paw: rounded pad + three toe knobs (front), origin at the ankle
  G.paw = merge([
    xf(rbox(0.11, 0.055, 0.12, 0.026), [0, -0.027, 0.027]),
    xf(sph(0.026, 8, 6), [-0.03, -0.022, 0.08]), xf(sph(0.026, 8, 6), [0, -0.02, 0.088]), xf(sph(0.026, 8, 6), [0.03, -0.022, 0.08]),
  ]);
  // skull (origin = neck pivot): big round cranium, brow, long boxy snout, upper teeth
  G.cranium = merge([
    xf(rbox(0.29, 0.22, 0.25, 0.1, 2), [0, 0.09, 0.03]),
    xf(sph(0.145, 12, 9), [0, 0.12, 0.01], [0, 0, 0], [1, 0.82, 0.95]),
    xf(sph(0.045, 9, 6), [-0.075, 0.178, 0.125], [0, 0, 0], [1.2, 0.6, 0.8]),
    xf(sph(0.045, 9, 6), [0.075, 0.178, 0.125], [0, 0, 0], [1.2, 0.6, 0.8]),
    xf(rbox(0.165, 0.11, 0.24, 0.05), [0, 0.045, 0.235], [0.1, 0, 0]),
    xf(rbox(0.15, 0.04, 0.05, 0.016), [0, -0.012, 0.32]),
  ]);
  const gap = (x, y, z, h, tilt = 0) => xf(new THREE.BoxGeometry(0.012, h, 0.012), [x, y, z], [0, 0, tilt]);
  const sock = (x, y, r, tilt) => xf(sph(r, 14, 8), [x, y, 0.15], [-0.35, x * 2.4, tilt], [1.0, 1.1, 0.34]);
  G.paint = merge([
    sock(-0.07, 0.12, 0.046, 0.3), sock(0.071, 0.118, 0.045, -0.25),
    gap(-0.045, -0.012, 0.346, 0.036, 0.05), gap(0.003, -0.012, 0.347, 0.036, -0.05), gap(0.047, -0.012, 0.346, 0.036, 0.04),
  ]);
  G.nose = xf(sph(0.042, 12, 8), [0, 0.085, 0.352], [0, 0, 0], [1.25, 0.8, 0.75]);
  G.glint = merge([xf(sph(0.024, 8, 6), [-0.07, 0.12, 0.163]), xf(sph(0.024, 8, 6), [0.071, 0.118, 0.163])]);
  // lower jaw (origin = jaw hinge)
  G.jaw = merge([
    xf(rbox(0.15, 0.05, 0.24, 0.022), [0, -0.012, 0.11]),
    xf(rbox(0.13, 0.03, 0.04, 0.012), [0, 0.018, 0.215]),
  ]);
  G.jawPaint = merge([gap(-0.03, 0.02, 0.236, 0.026, -0.05), gap(0.03, 0.02, 0.236, 0.026, 0.05)]);
  // floppy ear: a flattened dog bone hanging from its pivot
  G.ear = merge([
    xf(cap(0.042, 0.13, 2, 8), [0, -0.085, 0], [0, 0, 0], [0.5, 1, 1]),
    xf(sph(0.046, 9, 7), [0, -0.165, -0.032], [0, 0, 0], [0.55, 1, 1]),
    xf(sph(0.046, 9, 7), [0, -0.165, 0.032], [0, 0, 0], [0.55, 1, 1]),
    xf(sph(0.045, 9, 7), [0, 0, 0], [0, 0, 0], [0.7, 0.8, 1]),
  ]);
  // red collar with gold spikes (axis = +Y; the build tilts it onto the neck)
  G.collar = xf(new THREE.TorusGeometry(0.088, 0.034, 8, 18), [0, 0, 0], [Math.PI / 2, 0, 0], [1, 1, 1]);
  // orient the spikes radially (cone tip +Y -> outward)
  G.spikes = merge(Array.from({ length: 6 }, (_, i) => {
    const a = (i + 0.5) / 6 * Math.PI * 2;
    const c = new THREE.ConeGeometry(0.026, 0.07, 7);
    c.rotateX(Math.PI / 2);            // tip -> +Z
    c.translate(0, 0, 0.13);
    c.rotateY(a);
    return c;
  }));
  // gold tag (origin = its ring at the top)
  G.tag = merge([
    xf(new THREE.TorusGeometry(0.014, 0.006, 5, 10), [0, -0.01, 0]),
    xf(new THREE.CylinderGeometry(0.036, 0.036, 0.014, 14), [0, -0.05, 0], [Math.PI / 2, 0, 0]),
  ]);
  // tail segment: vertebra + short shaft toward -Z, and a bone-knob tip
  G.tailSeg = [0.04, 0.035, 0.03].map((r, i) => merge([
    xf(sph(r, 9, 7), [0, 0, 0]),
    xf(cap(r * 0.78, 0.06, 2, 7), [0, 0, -0.042], [Math.PI / 2, 0, 0]),
  ]));
  // the last segment carries the bone-knob tip
  G.tailSeg[2] = merge([G.tailSeg[2], xf(sph(0.034, 9, 7), [-0.024, 0, -0.1]), xf(sph(0.034, 9, 7), [0.024, 0, -0.1])]);
  // heap pieces
  G.looseBone = xf(boneGeo(0.2, 0.03, 6), [0, 0.1, 0]);
  G.looseRib = xf(new THREE.TorusGeometry(0.12, 0.025, 6, 12, Math.PI * 1.3), [0, 0, 0], [Math.PI / 2, 0, 0]);
  G.looseSpine = merge(Array.from({ length: 5 }, (_, i) => xf(sph(0.042, 8, 6), [0, 0, (i - 2) * 0.07], [0, 0, 0], [1, 0.9, 0.85])));
  G.star = starGeo(0.075, 0.035, 0.022);
  // saddle (body space): leather seat with a horn and a cantle, a red blanket, a girth strap, stirrups
  const sy = RIDER_SEAT[1], sz = RIDER_SEAT[2];
  G.saddle = merge([
    xf(rbox(0.2, 0.06, 0.25, 0.028), [0, sy - 0.03, sz]),
    xf(rbox(0.17, 0.06, 0.045, 0.02), [0, sy + 0.005, sz - 0.115], [-0.25, 0, 0]),       // cantle
    xf(new THREE.CylinderGeometry(0.022, 0.03, 0.07, 8), [0, sy + 0.01, sz + 0.12]),      // horn
    xf(sph(0.03, 8, 6), [0, sy + 0.05, sz + 0.125], [0, 0, 0], [1.2, 0.8, 1]),
    ...[-1, 1].map(s => xf(rbox(0.022, 0.12, 0.2, 0.01), [s * 0.115, sy - 0.085, sz], [0, 0, s * 0.25])),   // side flaps
  ]);
  G.blanket = merge([
    xf(rbox(0.25, 0.025, 0.31, 0.012), [0, sy - 0.065, sz]),
    ...[-1, 1].map(s => xf(rbox(0.022, 0.17, 0.3, 0.01), [s * 0.135, sy - 0.14, sz], [0, 0, s * 0.3])),
  ]);
  G.girth = xf(new THREE.TorusGeometry(0.15, 0.017, 6, 20), [0, 0.355 + LIFT, sz + 0.01], [0, 0, 0], [1.0, 1.05, 1.4]);
  G.stirrups = merge([-1, 1].flatMap(s => [
    xf(new THREE.BoxGeometry(0.012, 0.16, 0.025), [s * 0.17, sy - 0.17, sz + 0.06], [0, 0, s * 0.3]),
    xf(new THREE.TorusGeometry(0.03, 0.01, 5, 10), [s * 0.2, sy - 0.27, sz + 0.06], [0, Math.PI / 2, 0]),
  ]));
  return G;
}

// --- per-instance hit flash: lazily cloned materials, swapped in only while flashing
const WHITE = new THREE.Color(1, 1, 1);
function makeFlasher(root) {
  const meshes = [];
  root.traverse(o => { if (o.isMesh) meshes.push({ o, base: o.material }); });
  let clones = null, on = false;
  const set = k => {
    if (!(k > 0.001)) { if (on) { for (const m of meshes) m.o.material = m.base; on = false; } return; }
    if (!clones) { clones = new Map(); for (const m of meshes) if (!clones.has(m.base)) clones.set(m.base, m.base.clone()); }
    for (const [b, c] of clones) {
      c.color.copy(b.color).lerp(WHITE, k);
      c.emissive.copy(b.emissive).lerp(WHITE, k * 0.85);
      c.emissiveIntensity = lerp(b.emissiveIntensity, 1, k);
    }
    if (!on) { for (const m of meshes) m.o.material = clones.get(m.base); on = true; }
  };
  set.dispose = () => { set(0); if (clones) clones.forEach(c => c.dispose()); clones = null; };
  return set;
}

// ------------------------------------------------------------------ build
export function build(opts = {}) {
  const m = mats(), g = geos();
  const mesh = (geo, mat, parent, p, r, shadow = true) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = shadow; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group();
  root.name = 'hound';
  const scaler = group(root); scaler.scale.setScalar(SCALE);
  const body = group(scaler);
  mesh(g.torso, m.bone, body);

  // legs: front = shoulder > elbow > wrist (paw); back = hip > knee (thigh fwd) > hock > ankle
  const front = side => {
    const sh = group(body, [side * 0.1, SHO.y + LIFT, SHO.z]);
    mesh(g.upperLeg, m.bone, sh);
    const el = group(sh, [0, -0.19, 0]);
    mesh(g.lowerLeg, m.bone, el);
    const wr = group(el, [0, -0.17, 0]);
    mesh(g.paw, m.bone, wr);
    return { sh, el, wr };
  };
  const back = side => {
    const hip = group(body, [side * 0.1, HIP.y - 0.01 + LIFT, HIP.z]);
    mesh(g.thigh, m.bone, hip);
    const knee = group(hip, [0, -0.185, 0]);
    mesh(g.shin, m.bone, knee);
    const hock = group(knee, [0, -0.14, 0]);
    mesh(g.meta, m.bone, hock);
    const ank = group(hock, [0, -0.105, 0]);
    mesh(g.paw, m.bone, ank);
    return { hip, knee, hock, ank };
  };
  const FL = front(1), FR = front(-1), BL = back(1), BR = back(-1);

  // collar on the neck (tilted forward with the neck), tag dangling at the front
  const collar = group(body, [0, 0.51 + LIFT, 0.315]);
  collar.rotation.x = 0.9;
  mesh(g.collar, m.red, collar);
  mesh(g.spikes, m.gold, collar);
  const tag = group(collar, [0, -0.005, 0.1]);
  tag.rotation.x = -0.9;
  mesh(g.tag, m.gold, tag);

  // head
  const head = group(body, NECK);
  head.scale.setScalar(HEAD_S);
  mesh(g.cranium, m.bone, head);
  mesh(g.paint, m.paint, head, null, null, false);
  mesh(g.nose, m.nose, head);
  const jaw = group(head, [0, 0.0, 0.1]);
  mesh(g.jaw, m.bone, jaw, [0, 0, -0.1 + 0.09]);
  mesh(g.jawPaint, m.paint, jaw, [0, 0, -0.1 + 0.09], null, false);
  const glint = mesh(g.glint, m.glint, head, null, null, false);
  glint.visible = false;
  const ears = [-1, 1].map(s => {
    const e = group(head, [s * 0.15, 0.17, 0.0]);
    mesh(g.ear, m.bone, e);
    return e;
  });

  // tail chain (base at the back of the pelvis)
  const tailBase = group(body, [0, HIP.y + 0.04 + LIFT, HIP.z - 0.09]);
  const tail = [];
  let parent = tailBase;
  g.tailSeg.forEach((geo, i) => {
    const s = group(parent, i ? [0, 0, -0.08] : [0, 0, 0]);
    mesh(geo, m.bone, s);
    tail.push(s); parent = s;
  });

  // ---- the heap: loose bones, ribs, spine, the collar lying flat, skull on top (random per instance)
  const pile = group(scaler); pile.visible = false;
  const loose = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const spots = [[-0.28, 0.08], [0.26, 0.16], [0.02, -0.27], [-0.22, -0.2], [0.27, -0.13], [-0.06, 0.26], [0.12, 0.05]];
  spots.forEach(([x, z], i) => {
    const b = mesh(g.looseBone, m.bone, pile, [x + rnd(-0.03, 0.03), 0.035 + (i > 4 ? 0.05 : 0), z + rnd(-0.03, 0.03)]);
    b.rotation.order = 'YXZ';
    b.rotation.set(Math.PI / 2 + rnd(-0.12, 0.12), rnd(0, Math.PI * 2), 0);
    loose.push({ o: b, base: b.position.clone(), rot: b.rotation.clone(), ph: rnd(0, 6.3) });
  });
  [[0.04, 0.035, -0.08], [-0.1, 0.06, 0.05]].forEach(([x, y, z]) => {
    const r = mesh(g.looseRib, m.bone, pile, [x, y, z], [rnd(-0.2, 0.2), rnd(0, 6.3), rnd(-0.15, 0.15)]);
    loose.push({ o: r, base: r.position.clone(), rot: r.rotation.clone(), ph: rnd(0, 6.3) });
  });
  const sp = mesh(g.looseSpine, m.bone, pile, [0.1, 0.04, -0.02], [0, rnd(0, 6.3), 0]);
  loose.push({ o: sp, base: sp.position.clone(), rot: sp.rotation.clone(), ph: rnd(0, 6.3) });
  const pcollar = group(pile, [0.2, 0.035, 0.2]);
  pcollar.rotation.set(0.12, rnd(0, 6), 0.08);
  mesh(g.collar, m.red, pcollar); mesh(g.spikes, m.gold, pcollar);
  mesh(g.tag, m.gold, pcollar, [0, -0.0, 0.11], [-Math.PI / 2, 0, 0]);
  const pskull = group(pile, [0.0, 0.15, 0.02]);
  pskull.scale.setScalar(HEAD_S);
  pskull.rotation.set(-0.15, rnd(-0.6, 0.6), 0.35);
  mesh(g.cranium, m.bone, pskull, [0, -0.02, -0.12]);
  mesh(g.paint, m.paint, pskull, [0, -0.02, -0.12], null, false);
  mesh(g.nose, m.nose, pskull, [0, -0.02, -0.12]);
  const pjaw = group(pskull, [0, -0.02, -0.02]);
  pjaw.rotation.x = 0.4;
  mesh(g.jaw, m.bone, pjaw, [0, 0, -0.01]);
  const pears = [-1, 1].map(s => {
    const e = group(pskull, [s * 0.15, 0.15, -0.12]);
    e.rotation.z = s * 1.2;
    mesh(g.ear, m.bone, e);
    return e;
  });
  const skullBase = { p: pskull.position.clone(), r: pskull.rotation.clone() };
  const stars = group(pskull, [0, 0.3, -0.1]); stars.visible = false;
  const starM = [0, 1, 2].map(() => mesh(g.star, m.star, stars, null, null, false));

  // saddle + rider
  let rider = null, riderOn = false;
  if (opts.rider) {
    mesh(g.blanket, m.red, body);
    mesh(g.saddle, m.leather, body);
    mesh(g.girth, m.leather, body);
    mesh(g.stirrups, m.gold, body);
  }
  const flash = makeFlasher(root);
  if (opts.rider) {        // added after the flasher: the rider flashes itself
    rider = buildSkeleton({ variant: 'rider' });
    rider.setSeated(1);
    rider.root.scale.setScalar(1 / SCALE);     // same world size as a standalone rider
    scaler.add(rider.root);
    riderOn = true;
  }
  const seat = new THREE.Vector3(), fallTo = new THREE.Vector3(0.42, 0, 0.12), qI = new THREE.Quaternion();

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, bark: 0, t: 0, seed: Math.random() * 10 };

  function apply() {
    const { phase: p, walk: a, panic: pk, rise: rk, angry: ak, bark: bk } = S;
    const t = S.t + S.seed;
    const sw = Math.sin(p), cw = Math.cos(p);
    const idle = 1 - a;
    // ---- gallop: back pair then front pair, slightly split (rotary gallop); body rocks once per stride
    const legA = 0.75 + 0.2 * pk;
    const ph = [p, p + 0.55, p + Math.PI + 0.25, p + Math.PI + 0.8];   // BL, BR, FL, FR
    const swing = i => Math.sin(ph[i]);
    const lift = i => Math.max(0, Math.cos(ph[i]));   // leg folds while swinging forward
    const fl = S.flail * (S.collapsed < 0.6 ? 1 : 0);
    const tw = i => fl * (Math.sin(S.flailT * 31 + i * 2.1) > 0.3 ? 0.5 : 0.1) * Math.sin(S.flailT * 47 + i);
    [FL, FR].forEach((L, j) => {
      const i = 2 + j, s = swing(i);
      L.sh.rotation.x = -s * legA * a + tw(i);
      L.el.rotation.x = -lift(i) * 1.1 * a + 0.05 * idle + tw(i) * 0.6;
      L.wr.rotation.x = lift(i) * 0.9 * a;
    });
    [BL, BR].forEach((L, i) => {
      const s = swing(i);
      L.hip.rotation.x = -0.42 - s * legA * a * 0.9 + tw(i);
      L.knee.rotation.x = 0.95 + lift(i) * 0.6 * a + tw(i) * 0.6;
      L.hock.rotation.x = -0.53 - lift(i) * 0.5 * a;
      L.ank.rotation.x = 0;
    });
    // body: bound (up when legs are gathered), pitch rock, spine stretch feel
    let by = Math.max(0, Math.sin(p - 0.6)) * 0.07 * a + Math.sin(t * 2.6) * 0.006 * idle;
    let pitch = Math.sin(p + 0.9) * 0.11 * a;
    let roll = Math.sin(p * 0.5) * 0.04 * a;
    // panic: yelping, low scramble, whole body shivers
    by += Math.abs(Math.sin(t * 22)) * 0.02 * pk;
    roll += Math.sin(t * 37) * 0.04 * pk;
    // rise: climbing out, front paws up and paddling
    const climb = Math.sin(t * 12);
    pitch = lerp(pitch, -0.5 + climb * 0.06, rk);
    if (rk > 0) {
      [FL, FR].forEach((L, j) => {
        const c = j ? climb : -climb;
        L.sh.rotation.x = lerp(L.sh.rotation.x, -1.0 - c * 0.45, rk);
        L.el.rotation.x = lerp(L.el.rotation.x, -0.9 - Math.max(0, c) * 0.5, rk);
        L.wr.rotation.x = lerp(L.wr.rotation.x, 0.6, rk);
      });
    }
    // pitch around the back hips (so the hind paws stay planted while rearing)
    const py = HIP.y + LIFT, pz = HIP.z;
    body.rotation.set(pitch, 0, roll);
    body.position.set(0, py - (py * Math.cos(pitch) - pz * Math.sin(pitch)) + by,
      pz - (py * Math.sin(pitch) + pz * Math.cos(pitch)));
    [BL, BR].forEach(L => { L.hip.rotation.x -= pitch * smooth(rk * 1.5); });
    // head: bob against the bound, look around when idle, up when yelping/climbing, down when angry
    head.rotation.x = -0.2 - Math.sin(p + 0.9) * 0.09 * a + Math.sin(t * 1.3) * 0.05 * idle
      - 0.4 * pk - 0.15 * rk + 0.25 * ak - 0.2 * bk + pitch * -0.3 * rk;
    head.rotation.y = Math.sin(t * 0.9) * 0.3 * idle * (1 - pk) + Math.sin(t * 11) * 0.22 * pk;
    head.rotation.z = Math.sin(t * 0.7) * 0.1 * idle + roll * 0.5;
    // jaw: pant while running, snarl when angry, yelp, bark
    let jo = (0.12 + Math.sin(p * 2) * 0.06) * a + Math.max(0, Math.sin(t * 6)) * 0.08 * idle;
    jo = lerp(jo, 0.06 + Math.sin(t * 40) * 0.03, ak * (1 - bk));
    jo = lerp(jo, 0.55 + Math.sin(t * 26) * 0.15, pk);
    jo = Math.max(jo, bk * 0.72);
    jaw.rotation.x = jo;
    // ears: flop with the gallop, flatten back when panicking, perk when barking
    ears.forEach((e, i) => {
      const s = i ? 1 : -1;
      const flop = Math.sin(p - 1.2 + i * 0.4) * 0.45 * a + Math.sin(t * 2 + i) * 0.06 * idle;
      e.rotation.set(lerp(flop * 0.8 - 0.1, -1.7 + Math.sin(t * 24 + i) * 0.1, pk) - 0.4 * bk,
        0, s * lerp(0.32 + Math.abs(flop) * 0.45, 0.5, pk) + s * 0.25 * bk);
    });
    // tail: wag (faster when happy-running), stiff up when angry, tucked between the legs when scared
    const wagF = lerp(lerp(9, 16, a), 22, ak);
    tailBase.rotation.x = lerp(lerp(0.5, 0.8, ak), -1.3, pk) + Math.sin(p) * 0.15 * a;
    tail.forEach((s, i) => {
      s.rotation.y = Math.sin(t * wagF - i * 0.7) * lerp(0.32, 0.12, pk) * (i ? 1 : 0.8);
      s.rotation.x = lerp(0.1, 0.3, pk) - lerp(0, 0.06, ak);
    });
    // collar tag jingles
    tag.rotation.set(-0.9 + Math.sin(p * 2) * 0.35 * a + Math.sin(t * 5) * 0.05, 0, Math.sin(p) * 0.3 * a);
    // anger glint
    glint.visible = ak > 0.02;
    glint.scale.setScalar(0.5 + 0.5 * ak + Math.sin(t * 8) * 0.08 * ak);
    // ---- collapse: crumple (0..0.6), heap drops in (0.4..1)
    const k = S.collapsed, c = smooth(k / 0.6);
    body.visible = k < 0.6;
    body.scale.set(1 + 0.35 * c, 1 - 0.7 * c, 1 + 0.2 * c);
    const hp = smooth((k - 0.4) / 0.6);
    pile.visible = k > 0.4;
    pile.position.y = (1 - hp) * 0.3;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    const ft = S.flailT, fa = S.flail;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.018 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.035 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.018 * j);
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
    pskull.position.set(skullBase.p.x, skullBase.p.y + Math.max(0, Math.sin(ft * 19)) * 0.04 * fa, skullBase.p.z);
    pskull.rotation.set(skullBase.r.x, skullBase.r.y + Math.sin(ft * 17) * 0.25 * fa + Math.sin(t * 1.7) * 0.12 * hp,
      skullBase.r.z + Math.sin(ft * 31) * 0.1 * fa);
    pjaw.rotation.x = 0.4 + Math.max(0, Math.sin(t * 7)) * 0.2 * fa;
    pears.forEach((e, i) => { e.rotation.x = Math.sin(t * 3 + i * 2) * 0.25 * hp; });
    if (rider) {             // the rider rides the saddle; on collapse it tumbles off beside the heap
      const fall = smooth(k / 0.5);
      seat.set(...RIDER_SEAT).multiply(body.scale).applyQuaternion(body.quaternion).add(body.position);
      rider.root.position.lerpVectors(seat, fallTo, fall);
      rider.root.position.y += Math.sin(Math.PI * fall) * 0.25;
      rider.root.quaternion.copy(body.quaternion).slerp(qI, fall);
      rider.root.rotateZ(-Math.sin(Math.PI * fall) * 1.2);
      rider.setSeated(1 - fall);
      rider.setCollapsed(k);
    }
    stars.visible = k > 0.7;
    if (stars.visible) {
      starM.forEach((s, i) => {
        const ang = t * 3 + i * Math.PI * 2 / 3;
        s.position.set(Math.cos(ang) * 0.2, Math.sin(ang * 2) * 0.03, Math.sin(ang) * 0.2);
        s.rotation.set(0, -ang + Math.PI / 2, 0);
        s.scale.setScalar(smooth((k - 0.7) / 0.3) * (0.85 + 0.15 * Math.sin(t * 7 + i)));
      });
    }
  }
  apply();

  const api = {
    root,
    height: rider ? 1.17 : HEIGHT,
    // galloping run; call with fast phase rates (~12-18 rad/s)
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); if (rider) rider.setWalk(phase, amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); if (rider) rider.setPanic(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); if (rider) rider.setAngry(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    // t = time (s): heap bones (and standing legs) twitch; null stops it
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } if (rider) rider.setFlail(t); apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    // 0 closed .. 1 jaw wide open (head jerks up a little)
    setBark(k) { S.bark = clamp01(k); apply(); },
    setFlash(k) { flash(clamp01(k)); if (rider) rider.setFlash(k); },
    update(dt, t) { S.t = t ?? S.t + dt; if (rider) rider.update(dt, t); apply(); },
    dispose() { flash.dispose(); if (rider) rider.dispose(); },
  };
  if (rider) {
    api.rider = rider;
    api.riderOn = true;
    // false = the rider was knocked off (hidden; the empty saddle stays), true = back on
    api.setRider = on => { riderOn = api.riderOn = !!on; rider.root.visible = riderOn; };
  }
  return api;
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => Array.isArray(g) ? g.forEach(x => x.dispose()) : g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
