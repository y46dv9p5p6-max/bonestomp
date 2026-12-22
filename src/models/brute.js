// Bone Brute: a wave mini-boss. A big bulky glossy toy skeleton warrior (~1.8 tall) with massive
// shoulders, stubby legs, a dented cooking pot as a helmet, a red-painted pot-lid shield and a big
// bone club. Takes several stomps: setDamage(0..3) knocks pieces off (the game throws copies made
// with makePiece()). Same conventions as skeleton.js: shared geometry/materials, build() returns
// the pose API, every setter re-applies the whole pose.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 1.8;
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
    bone: plastic(0xf4e8c8, { roughness: 0.37 }),
    paint: plastic(0x2a1a16, { roughness: 0.5, clearcoat: 0.3 }),
    pot: plastic(0x8d96a3, { roughness: 0.32, metalness: 0.35, clearcoat: 0.8 }),   // battered grey pot
    potDark: plastic(0x5c636e, { roughness: 0.4, metalness: 0.3 }),
    red: plastic(0xe8322a, { roughness: 0.34 }),                                      // pads, cuffs
    shield: plastic(0xd9241f, { roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35 }), // painted lid
    wood: plastic(0xf2b53a, { roughness: 0.42, clearcoat: 0.4 }),                     // yellow-ochre rim
    white: plastic(0xfff8ea, { roughness: 0.3 }),
    leather: plastic(0x8e4a24, { roughness: 0.45, clearcoat: 0.4 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff5a00, emissiveIntensity: 2.2, roughness: 0.3 }),
    star: new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xff9a00, emissiveIntensity: 0.7, roughness: 0.35 }),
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
function boneGeo(len, r) {
  const k = r * 1.38, o = r * 0.85;
  return merge([
    xf(cap(r, len, 3, 10), [0, -len / 2, 0]),
    xf(sph(k), [-o, 0, 0]), xf(sph(k), [o, 0, 0]),
    xf(sph(k), [-o, -len, 0]), xf(sph(k), [o, -len, 0]),
  ]);
}
const ribGeo = (R, tube, y, sx = 1.15, sz = 0.8) =>
  xf(xf(new THREE.TorusGeometry(R, tube, 7, 20, Math.PI * 1.5), [0, 0, 0], [0, 0, -Math.PI / 4]),
    [0, y, 0], [Math.PI / 2, 0, 0], [sx, 1, sz]);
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
// push vertices near `c` inward along -dir (a dent in the pot)
function dent(g, c, dir, rad, depth) {
  const p = g.attributes.position, v = new THREE.Vector3(), C = new THREE.Vector3(...c), Dn = new THREE.Vector3(...dir).normalize();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = v.distanceTo(C);
    if (d < rad) { const f = Math.cos(d / rad * Math.PI / 2); v.addScaledVector(Dn, -depth * f * f); p.setXYZ(i, v.x, v.y, v.z); }
  }
  g.computeVertexNormals();
  return g;
}

const _e = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
const EYE = { x: 0.088, y: 0.215, z: 0.172 };
let G = null;
function geos() {
  if (G) return G;
  G = {};
  // torso: pelvis, thick spine, barrel ribcage, sternum, shoulder yoke with massive shoulder balls
  G.torso = merge([
    xf(rbox(0.52, 0.17, 0.3, 0.075), [0, 0.57, -0.01]),
    xf(sph(0.1, 10, 8), [-0.17, 0.6, 0], [0, 0, 0], [1.1, 0.9, 1]),
    xf(sph(0.1, 10, 8), [0.17, 0.6, 0], [0, 0, 0], [1.1, 0.9, 1]),
    xf(cap(0.065, 0.46, 3, 8), [0, 0.85, -0.15]),
    ribGeo(0.26, 0.058, 0.78, 1.2, 0.82), ribGeo(0.31, 0.062, 0.9, 1.22, 0.84), ribGeo(0.33, 0.064, 1.02, 1.24, 0.85),
    xf(rbox(0.11, 0.32, 0.06, 0.03), [0, 0.91, 0.27], [-0.1, 0, 0]),
    xf(cap(0.085, 0.8, 3, 10), [0, 1.12, -0.04], [0, 0, Math.PI / 2]),
    xf(cap(0.06, 0.08, 3, 8), [0, 1.17, -0.04]),
  ]);
  // massive red-painted shoulder pads (domes) over bone shoulder balls
  G.shoulder = merge([xf(sph(0.165, 14, 10), [-0.5, 1.12, -0.02]), xf(sph(0.165, 14, 10), [0.5, 1.12, -0.02])]);
  G.pad = merge([-1, 1].map(s => xf(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42),
    [s * 0.52, 1.13, -0.02], [0, 0, s * -0.35], [1, 0.85, 1.05])));
  G.padRim = merge([-1, 1].map(s => xf(xf(new THREE.TorusGeometry(0.192, 0.03, 6, 18), [0, 0.04, 0], [Math.PI / 2, 0, 0], [1, 1.05, 1]),
    [s * 0.52, 1.13, -0.02], [0, 0, s * -0.35])));
  // leather belt with a big yellow buckle over the pelvis
  G.belt = xf(rbox(0.6, 0.09, 0.36, 0.04), [0, 0.6, -0.01]);
  G.buckle = xf(rbox(0.14, 0.11, 0.04, 0.02), [0, 0.6, 0.175]);
  G.thigh = boneGeo(0.17, 0.068);
  G.shin = boneGeo(0.16, 0.064);
  G.foot = merge([xf(rbox(0.25, 0.15, 0.34, 0.07), [0, -0.075, 0.055]), xf(sph(0.08), [0, -0.01, -0.03])]);
  G.upperArm = boneGeo(0.26, 0.072);
  G.foreArm = boneGeo(0.24, 0.082);
  G.fist = merge([
    xf(rbox(0.21, 0.19, 0.19, 0.075), [0, -0.09, 0]),
    xf(cap(0.035, 0.06, 2, 6), [0, -0.06, 0.1], [Math.PI / 2, 0, 0]),
  ]);
  G.cuff = xf(new THREE.CylinderGeometry(0.105, 0.115, 0.08, 14), [0, 0.0, 0]);
  // skull: blocky heavy cranium, angry V brow ridge, cheekbones, upper teeth
  G.cranium = merge([
    xf(rbox(0.42, 0.34, 0.38, 0.14, 3), [0, 0.25, 0]),
    xf(rbox(0.36, 0.1, 0.3, 0.045), [0, 0.12, 0.04]),
    xf(rbox(0.2, 0.07, 0.08, 0.03), [-0.09, 0.3, 0.17], [0, 0, -0.32]),
    xf(rbox(0.2, 0.07, 0.08, 0.03), [0.09, 0.3, 0.17], [0, 0, 0.32]),
    xf(cap(0.05, 0.06, 2, 6), [0, 0.04, -0.06]),
  ]);
  const gap = (x, y, z, h, tilt = 0) => xf(new THREE.BoxGeometry(0.016, h, 0.014), [x, y, z], [0, 0, tilt]);
  const sock = (x, tilt) => xf(sph(0.075, 14, 8), [x, EYE.y, EYE.z + 0.015], [0, 0, tilt], [1.1, 0.85, 0.35]);
  G.paint = merge([
    sock(-EYE.x, -0.3), sock(EYE.x, 0.3),
    xf(new THREE.CylinderGeometry(0.035, 0.035, 0.024, 3), [0, 0.15, 0.2], [Math.PI / 2, 0, Math.PI]),
    gap(-0.07, 0.085, 0.188, 0.05), gap(0, 0.085, 0.19, 0.05), gap(0.07, 0.085, 0.188, 0.05),
  ]);
  G.glow = xf(sph(0.044, 10, 7), [0, 0, 0], [0, 0, 0], [1.2, 0.8, 0.7]);   // one eye, centred
  G.crack = merge([
    xf(new THREE.BoxGeometry(0.018, 0.1, 0.014), [0.1, 0.41, 0.07], [-0.9, 0, 0.6]),
    xf(new THREE.BoxGeometry(0.018, 0.09, 0.014), [0.07, 0.385, 0.14], [-1.1, 0, -0.5]),
    xf(new THREE.BoxGeometry(0.018, 0.08, 0.014), [0.1, 0.33, 0.19], [0, 0, 0.5]),
    xf(new THREE.BoxGeometry(0.018, 0.07, 0.014), [-0.14, 0.32, 0.19], [0, 0, -0.4]),
  ]);
  // big underbite jaw with two tusks
  G.jaw = merge([
    xf(rbox(0.38, 0.12, 0.3, 0.05), [0, -0.04, 0.12]),
    xf(new THREE.ConeGeometry(0.035, 0.1, 8), [-0.12, 0.05, 0.245], [0.15, 0, 0.12]),
    xf(new THREE.ConeGeometry(0.035, 0.1, 8), [0.12, 0.05, 0.245], [0.15, 0, -0.12]),
    xf(rbox(0.1, 0.04, 0.03, 0.012), [0, 0.03, 0.26]),
  ]);
  G.jawPaint = merge([gap(-0.035, 0.02, 0.272, 0.035), gap(0.035, 0.02, 0.272, 0.035)]);
  // dented cooking pot (origin at the rim centre)
  const potBody = new THREE.CylinderGeometry(0.235, 0.25, 0.22, 20, 3);
  potBody.translate(0, 0.11, 0);
  G.pot = merge([
    dent(dent(potBody, [0.17, 0.15, 0.17], [1, 0.3, 1], 0.13, 0.05), [-0.2, 0.06, -0.12], [-1, 0, -0.6], 0.1, 0.03),
    xf(new THREE.TorusGeometry(0.255, 0.026, 6, 20), [0, 0.012, 0], [Math.PI / 2, 0, 0]),
    xf(new THREE.TorusGeometry(0.236, 0.016, 6, 20), [0, 0.22, 0], [Math.PI / 2, 0, 0]),
  ]);
  G.potDark = merge([
    xf(new THREE.TorusGeometry(0.055, 0.02, 6, 10, Math.PI), [-0.26, 0.12, 0], [0, Math.PI / 2, Math.PI / 2]),
    xf(new THREE.TorusGeometry(0.055, 0.02, 6, 10, Math.PI), [0.26, 0.12, 0], [0, Math.PI / 2, -Math.PI / 2]),
    xf(new THREE.CylinderGeometry(0.03, 0.04, 0.035, 8), [0, 0.235, 0]),
  ]);
  // pot-lid shield (axis +Z = outward face; origin at its centre)
  G.shieldRed = xf(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 22), [0, 0, 0], [Math.PI / 2, 0, 0]);
  G.shieldRim = merge([
    xf(new THREE.TorusGeometry(0.31, 0.035, 6, 24), [0, 0, 0]),
    xf(sph(0.065, 10, 7), [0, 0, 0.04], [0, 0, 0], [1, 1, 0.7]),
  ]);
  G.shieldMark = merge([
    xf(boneGeo(0.26, 0.026), [-0.092, -0.092, 0.035], [0, 0, Math.PI * 0.75]),
    xf(boneGeo(0.26, 0.026), [0.092, -0.092, 0.037], [0, 0, -Math.PI * 0.75]),
  ]);
  // big bone club (origin at the grip, extends along +Y)
  G.club = merge([
    xf(cap(0.05, 0.58, 3, 10), [0, 0.22, 0], [0, 0, 0], [1, 1, 1]),
    xf(cap(0.09, 0.12, 3, 10), [0, 0.6, 0]),
    xf(sph(0.14, 14, 10), [-0.1, 0.72, 0]), xf(sph(0.14, 14, 10), [0.1, 0.72, 0]),
    xf(sph(0.065, 10, 7), [-0.045, -0.1, 0]), xf(sph(0.065, 10, 7), [0.045, -0.1, 0]),
  ]);
  G.looseBone = xf(boneGeo(0.42, 0.07), [0, 0.21, 0]);
  G.looseRib = ribGeo(0.28, 0.058, 0, 1.2, 0.82);
  G.star = starGeo(0.12, 0.055, 0.03);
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

// ------------------------------------------------------------------ pieces
function meshIn(parent, geo, mat, p, r) {
  const o = new THREE.Mesh(geo, mat);
  o.castShadow = true; o.receiveShadow = true;
  if (p) o.position.set(...p);
  if (r) o.rotation.set(...r);
  parent.add(o); return o;
}
function fillHelmet(grp, centred) {
  const m = mats(), g = geos(), y = centred ? -0.12 : 0;
  meshIn(grp, g.pot, m.pot, [0, y, 0]); meshIn(grp, g.potDark, m.potDark, [0, y, 0]);
  return grp;
}
function fillShield(grp) {
  const m = mats(), g = geos();
  meshIn(grp, g.shieldRed, m.shield); meshIn(grp, g.shieldRim, m.wood); meshIn(grp, g.shieldMark, m.white);
  return grp;
}

// Fresh throwable copy of a piece ('helmet' | 'shield' | 'bone' | 'club'), origin at its centre.
// Uses the shared geometry/materials: just remove it from the scene, don't dispose its geometry.
export function makePiece(name) {
  const grp = new THREE.Group(); grp.name = 'brute-' + name;
  const m = mats(), g = geos();
  if (name === 'helmet') fillHelmet(grp, true);
  else if (name === 'shield') fillShield(grp);
  else if (name === 'club') meshIn(grp, g.club, m.bone, [0, -0.3, 0]);
  else meshIn(grp, g.looseBone, m.bone, [0, -0.21, 0]);
  return grp;
}

// ------------------------------------------------------------------ build
export function build() {
  const m = mats(), g = geos();
  const mesh = (geo, mat, parent, p, r, shadow = true) => {
    const o = meshIn(parent, geo, mat, p, r); o.castShadow = shadow; return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group();
  root.name = 'brute';
  const body = group(root);
  mesh(g.torso, m.bone, body);
  mesh(g.shoulder, m.bone, body);
  mesh(g.pad, m.red, body);
  mesh(g.padRim, m.wood, body);
  mesh(g.belt, m.leather, body);
  mesh(g.buckle, m.wood, body);

  const leg = side => {
    const hip = group(body, [side * 0.19, 0.5, 0]);
    mesh(g.thigh, m.bone, hip);
    const knee = group(hip, [0, -0.18, 0]);
    mesh(g.shin, m.bone, knee);
    const ankle = group(knee, [0, -0.17, 0]);
    mesh(g.foot, m.bone, ankle);
    return { hip, knee, ankle };
  };
  const arm = side => {
    const sh = group(body, [side * 0.53, 1.1, -0.02]);
    mesh(g.upperArm, m.bone, sh);
    const elbow = group(sh, [0, -0.28, 0]);
    const fore = group(elbow);
    mesh(g.foreArm, m.bone, fore);
    const wrist = group(fore, [0, -0.27, 0]);
    mesh(g.cuff, m.red, wrist, [0, 0.03, 0]);
    mesh(g.fist, m.bone, wrist);
    return { sh, elbow, fore, wrist };
  };
  const L = leg(1), R = leg(-1);      // L/R from the brute's own view (it faces +Z)
  const AL = arm(1), AR = arm(-1);    // AL holds the shield, AR the club

  const club = group(AR.wrist, [0, -0.09, 0.02]);
  mesh(g.club, m.bone, club);
  const shield = group(AL.wrist, [0.06, -0.1, 0.14]);
  fillShield(shield);

  const head = group(body, [0, 1.16, 0.04]);
  head.scale.setScalar(1.15);
  mesh(g.cranium, m.bone, head);
  mesh(g.paint, m.paint, head, null, null, false);
  const glows = [-1, 1].map(s => mesh(g.glow, m.glow, head, [s * EYE.x, EYE.y - 0.008, EYE.z + 0.03], [0, 0, s * 0.3], false));
  const crack = mesh(g.crack, m.paint, head, null, null, false); crack.visible = false;
  const jaw = group(head, [0, 0.09, -0.07]);
  mesh(g.jaw, m.bone, jaw);
  mesh(g.jawPaint, m.paint, jaw, null, null, false);
  const helmet = group(head, [0.015, 0.3, -0.01]);
  helmet.rotation.set(-0.12, 0.3, 0.13);
  fillHelmet(helmet, false);

  // ---- the heap (random per instance)
  const pile = group(root); pile.visible = false;
  const loose = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const spots = [[-0.5, 0.15], [0.45, 0.25], [0.05, -0.45], [-0.4, -0.32], [0.5, -0.2], [-0.1, 0.48]];
  spots.forEach(([x, z], i) => {
    const b = mesh(g.looseBone, m.bone, pile, [x + rnd(-0.05, 0.05), 0.08 + (i > 3 ? 0.12 : 0), z + rnd(-0.05, 0.05)]);
    b.rotation.order = 'YXZ';
    b.rotation.set(Math.PI / 2 + rnd(-0.15, 0.15), rnd(0, Math.PI * 2), 0);
    loose.push({ o: b, base: b.position.clone(), rot: b.rotation.clone(), ph: rnd(0, 6.3) });
  });
  [[0.06, 0.08, 0.2], [-0.05, 0.16, -0.15]].forEach(([x, y, r]) => {
    const rib = mesh(g.looseRib, m.bone, pile, [x, y, rnd(-0.05, 0.08)], [r, rnd(0, 6.3), 0.1]);
    loose.push({ o: rib, base: rib.position.clone(), rot: rib.rotation.clone(), ph: rnd(0, 6.3) });
  });
  const pclub = mesh(g.club, m.bone, pile, [-0.65, 0.12, 0.3], [Math.PI / 2, 0, rnd(0.6, 1.2)]);
  loose.push({ o: pclub, base: pclub.position.clone(), rot: pclub.rotation.clone(), ph: rnd(0, 6.3) });
  const pskull = group(pile, [0.08, 0.2, 0.12]);
  pskull.rotation.set(-0.3, rnd(-0.5, 0.5), 0.45);
  mesh(g.cranium, m.bone, pskull, [0, -0.2, 0]);
  mesh(g.paint, m.paint, pskull, [0, -0.2, 0], null, false);
  mesh(g.crack, m.paint, pskull, [0, -0.2, 0], null, false);
  const pjaw = group(pskull, [0, -0.2 + 0.09, -0.07]);
  pjaw.rotation.set(0.45, 0, 0.15);
  mesh(g.jaw, m.bone, pjaw);
  const skullBase = { p: pskull.position.clone(), r: pskull.rotation.clone() };
  const pHelmet = fillHelmet(group(pile, [0.62, 0.24, -0.05]), false);
  pHelmet.rotation.set(Math.PI - 0.35, 0, 0.2);   // upside down, rocking
  const pShield = fillShield(group(pile, [-0.2, 0.06, -0.62]));
  pShield.rotation.set(-Math.PI / 2 + 0.15, 0, 0.3);

  // dizzy stars over the heap
  const stars = group(root, [0.08, 0.62, 0.12]); stars.visible = false;
  const starM = [0, 1, 2].map(() => mesh(g.star, m.star, stars, null, null, false));

  const flash = makeFlasher(root);

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, hurt: 0, damage: 0, t: 0, seed: Math.random() * 10 };

  function apply() {
    const { phase: p, walk: a, panic: pk, rise: rk, hurt: hk, angry: ak } = S;
    const t = S.t + S.seed;
    const dmg = S.damage;
    const sw = Math.sin(p), cw = Math.cos(p);
    const breathe = Math.sin(t * 1.8) * (1 - a) * 0.015;
    // heavy stomping gait: short legs, big body drop on each foot plant
    const legAmp = 0.42 + 0.2 * pk;
    L.hip.rotation.x = -sw * legAmp * a;
    R.hip.rotation.x = sw * legAmp * a;
    L.knee.rotation.x = Math.max(0, cw) * 0.7 * a;
    R.knee.rotation.x = Math.max(0, -cw) * 0.7 * a;
    L.ankle.rotation.x = -L.hip.rotation.x * 0.5 - L.knee.rotation.x * 0.6;
    R.ankle.rotation.x = -R.hip.rotation.x * 0.5 - R.knee.rotation.x * 0.6;
    L.hip.rotation.z = 0.06; R.hip.rotation.z = -0.06;
    const lift = Math.pow(Math.abs(cw), 0.6);       // 1 mid-stride, 0 at the stomp
    // arms: walk swing (shield held forward, club ready) -> angry (club raised) -> hurt / panic / rise
    let lx = sw * 0.3 * a - 0.45, rx = -sw * 0.35 * a - 0.25, lz = 0.2, rz = 0.22, le = 0.7, re = 0.55;
    rx = lerp(rx, -0.75 + Math.sin(t * 7) * 0.12, ak); re = lerp(re, 0.45, ak); rz = lerp(rz, 0.75, ak);
    lx = lerp(lx, -0.85, ak);
    const flap = Math.sin(t * 20);
    lx = lerp(lx, -2.6 + flap * 0.3, pk); rx = lerp(rx, -2.6 - flap * 0.3, pk);
    lz = lerp(lz, 0.5, pk); rz = lerp(rz, 0.5, pk); le = lerp(le, 0.25, pk); re = lerp(re, 0.25, pk);
    const claw = Math.sin(t * 11);
    lx = lerp(lx, -2.8 + claw * 0.3, rk); rx = lerp(rx, -2.8 - claw * 0.3, rk);
    lz = lerp(lz, 0.25, rk); rz = lerp(rz, 0.25, rk); le = lerp(le, 0.5 + Math.abs(claw) * 0.3, rk); re = lerp(re, 0.5 + Math.abs(claw) * 0.3, rk);
    lx = lerp(lx, -1.9, hk); rx = lerp(rx, -1.8, hk); lz = lerp(lz, 0.8, hk); rz = lerp(rz, 0.85, hk);
    le = lerp(le, 0.5, hk); re = lerp(re, 0.6, hk);
    if (dmg >= 3) { lx = lerp(lx, 0.1 + Math.sin(t * 3) * 0.2, 0.8); lz = 0.35; }  // limp stump
    AL.sh.rotation.set(lx, 0, lz); AR.sh.rotation.set(rx, 0, -rz);
    AL.elbow.rotation.x = -le; AR.elbow.rotation.x = -re;
    AL.wrist.rotation.set(0, -0.35, 0);
    AR.wrist.rotation.set(0, 0.2, 0);
    // club: aim it in body space (outward / up / a bit forward), following part of the arm swing
    const up = Math.max(pk, rk, hk);
    _e.set(lerp(0.45 - sw * 0.25 * a, -0.15 + Math.sin(t * 7) * 0.15, ak) - 0.4 * up, 0, lerp(lerp(0.75, 0.38, ak), 1.55, up));
    _qa.setFromEuler(_e);
    _qb.setFromEuler(AR.sh.rotation).multiply(_qc.setFromEuler(AR.elbow.rotation)).multiply(_qc.setFromEuler(AR.wrist.rotation));
    club.quaternion.copy(_qb.invert().multiply(_qa));
    // body: drop, sway, swagger
    body.position.y = lift * 0.05 * a + breathe + Math.abs(Math.sin(t * 18)) * 0.03 * pk + 0.04 * hk;
    body.position.z = -0.08 * hk;
    body.rotation.z = sw * 0.1 * a + Math.sin(t * 24) * 0.06 * rk;
    body.rotation.y = sw * 0.16 * a;
    body.rotation.x = 0.1 * a + 0.08 * ak - 0.1 * pk - 0.12 * rk - 0.38 * hk;
    if (dmg >= 3) body.rotation.z += Math.sin(t * 2.6) * 0.08 + 0.05;
    // head
    head.rotation.x = -0.06 * ak - 0.2 * pk - 0.3 * rk - 0.35 * hk + Math.sin(p * 2) * 0.05 * a;
    head.rotation.z = -sw * 0.08 * a + (dmg >= 3 ? 0.16 + Math.sin(t * 3.3) * 0.08 : 0);
    head.rotation.y = Math.sin(t * 8) * 0.25 * pk - body.rotation.y * 0.5;
    const grunt = Math.max(0, Math.sin(t * 5)) * 0.08;
    let jo = lerp(grunt, 0.02, ak);
    jo = lerp(jo, 0.5 + Math.sin(t * 28) * 0.1, pk);
    jo = lerp(jo, 0.55, hk);
    jo = lerp(jo, 0.3 + Math.max(0, Math.sin(t * 9)) * 0.2, rk);
    jaw.rotation.set(jo, 0, dmg >= 3 ? 0.12 : 0);
    const gs = 0.9 + 0.35 * ak + Math.sin(t * 6) * 0.06 * (0.3 + ak) - 0.35 * hk;
    for (const e of glows) e.scale.set(gs, gs * (1 - 0.35 * hk), gs);
    // damage
    helmet.visible = dmg < 1;
    shield.visible = dmg < 2;
    AL.fore.visible = dmg < 3;
    crack.visible = dmg >= 3;
    // collapse: standing body crumples (0..0.6), heap drops in (0.4..1)
    const k = S.collapsed, c = smooth(k / 0.6);
    body.visible = k < 0.6;
    body.scale.set(1 + 0.3 * c, 1 - 0.65 * c, 1 + 0.3 * c);
    const hp = smooth((k - 0.4) / 0.6);
    pile.visible = k > 0.4;
    pile.position.y = (1 - hp) * 0.7;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    pHelmet.visible = dmg < 1; pShield.visible = dmg < 2;
    const ft = S.flailT, fa = S.flail;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.03 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.06 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.03 * j);
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
    pskull.position.set(skullBase.p.x, skullBase.p.y + Math.max(0, Math.sin(ft * 19)) * 0.07 * fa, skullBase.p.z);
    pskull.rotation.set(skullBase.r.x, skullBase.r.y + Math.sin(ft * 17) * 0.25 * fa, skullBase.r.z + Math.sin(ft * 31) * 0.12 * fa);
    pHelmet.rotation.z = 0.2 + Math.sin(t * 4.5) * 0.12 * hp;
    stars.visible = k > 0.7;
    if (stars.visible) {
      starM.forEach((s, i) => {
        const ang = t * 2.6 + i * Math.PI * 2 / 3;
        s.position.set(Math.cos(ang) * 0.32, Math.sin(ang * 2) * 0.04, Math.sin(ang) * 0.32);
        s.rotation.set(0, -ang + Math.PI / 2, 0);
        s.scale.setScalar(smooth((k - 0.7) / 0.3) * (0.85 + 0.15 * Math.sin(t * 7 + i)));
      });
    }
  }
  apply();

  return {
    root,
    height: HEIGHT,
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    setHurt(k) { S.hurt = clamp01(k); apply(); },
    // 0 full armour, 1 helmet gone, 2 shield gone too, 3 cracked + wobbly + shield forearm missing
    setDamage(level) { S.damage = Math.max(0, Math.min(3, Math.round(level || 0))); apply(); },
    // live Object3Ds (use getWorldPosition / getWorldQuaternion to spawn a flying copy there)
    pieces() { return { helmet, shield, arm: AL.fore }; },
    makePiece,
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
