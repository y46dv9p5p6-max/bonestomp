// Skull Hopper: a fast little wind-up toy skull (~0.56 tall) on two tiny bone legs with
// big round hot-pink feet, a chattering jaw, angry painted brows, a pink crest and a stubby
// bone tail. Cheap glossy injection-moulded plastic like the toy skeleton. It moves in quick
// hops: the game moves its y position, setHop(k) only does the pose / squash and stretch.
// Geometry and materials are shared module-wide; setFlash swaps in per-instance clones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SCALE = 0.95;
const HEIGHT = 0.58;   // measured standing, crest included
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const fract = v => v - Math.floor(v);

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.34, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.18, ...o,
  });
  M = {
    bone: plastic(0xf7ecd0, { roughness: 0.36 }),               // bright ivory
    pink: plastic(0xff3f8e, { roughness: 0.3 }),                // hot-pink accent
    paint: plastic(0x2b1523, { roughness: 0.5, clearcoat: 0.3 }), // dark plum-black paint
    white: plastic(0xffffff, { roughness: 0.2, clearcoat: 1 }),
    glint: new THREE.MeshStandardMaterial({ color: 0xff2a10, emissive: 0xff1200, emissiveIntensity: 1.3, roughness: 0.3 }),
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
    xf(cap(r, len, 3, 8), [0, -len / 2, 0]),
    xf(sph(k, 10, 7), [-o, 0, 0]), xf(sph(k, 10, 7), [o, 0, 0]),
    xf(sph(k, 10, 7), [-o, -len, 0]), xf(sph(k, 10, 7), [o, -len, 0]),
  ]);
}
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

// skull-local frame: origin = neck pivot at the bottom of the cranium, face toward +Z
const CR = { y: 0.19, rx: 0.2, ry: 0.172, rz: 0.18 }; // cranium ellipsoid
const EYE = { x: 0.08, y: 0.195, z: 0.16 };
const LEG = { th: 0.066, sh: 0.066, fh: 0.046 };
const HIP_STRAIGHT = LEG.fh + LEG.th + LEG.sh;

let G = null;
function geos() {
  if (G) return G;
  G = {};
  const tooth = (x, y, z, s = 1) => xf(rbox(0.046 * s, 0.05 * s, 0.03, 0.012), [x, y, z]);
  G.cranium = merge([
    xf(sph(1, 18, 13), [0, CR.y, 0], [0, 0, 0], [CR.rx, CR.ry, CR.rz]),
    xf(rbox(0.27, 0.085, 0.2, 0.04), [0, 0.05, 0.065]),             // upper muzzle
    xf(sph(0.06, 10, 7), [-0.15, 0.11, 0.07], [0, 0, 0], [1, 0.8, 1]), // cheekbones
    xf(sph(0.06, 10, 7), [0.15, 0.11, 0.07], [0, 0, 0], [1, 0.8, 1]),
    tooth(-0.078, 0.008, 0.15), tooth(-0.026, 0.004, 0.158), tooth(0.026, 0.004, 0.158), tooth(0.078, 0.008, 0.15),
  ]);
  const sock = (x, tilt) => xf(sph(0.07, 14, 8), [x, EYE.y, EYE.z], [0, 0, tilt], [1, 1.15, 0.42]);
  const gap = (x, y, z, h, tilt = 0) => xf(new THREE.BoxGeometry(0.012, h, 0.012), [x, y, z], [0, 0, tilt]);
  G.sockets = merge([sock(-EYE.x, 0.2), sock(EYE.x, -0.2)]);
  G.paint = merge([
    xf(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 3), [0, 0.118, 0.172], [Math.PI / 2, 0, Math.PI]), // nose
    xf(sph(0.1, 10, 6), [0, 0.035, 0.035], [0, 0, 0], [1.1, 0.45, 1.1]),                               // dark mouth inside
    gap(-0.052, 0.006, 0.166, 0.04), gap(0, 0.004, 0.174, 0.04), gap(0.052, 0.006, 0.166, 0.04),
  ]);
  G.shine = merge([
    xf(sph(0.02, 8, 6), [-EYE.x - 0.022, EYE.y + 0.03, EYE.z + 0.028]),
    xf(sph(0.02, 8, 6), [EYE.x - 0.022, EYE.y + 0.03, EYE.z + 0.028]),
    xf(sph(0.009, 6, 4), [-EYE.x + 0.02, EYE.y - 0.025, EYE.z + 0.028]),
    xf(sph(0.009, 6, 4), [EYE.x + 0.02, EYE.y - 0.025, EYE.z + 0.028]),
  ]);
  G.glint = sph(0.032, 8, 6);   // one eye glint, centred
  // X eyes for the dazed state
  const xbar = (x, a) => xf(rbox(0.11, 0.024, 0.02, 0.01), [x, EYE.y, EYE.z + 0.012], [0, 0, a]);
  G.xeyes = merge([xbar(-EYE.x, 0.75), xbar(-EYE.x, -0.75), xbar(EYE.x, 0.75), xbar(EYE.x, -0.75)]);
  // zig-zag crack over the crown
  const seg = (x, y, z, a, rx) => xf(new THREE.BoxGeometry(0.014, 0.075, 0.012), [x, y, z], [rx, 0, a]);
  G.crack = merge([seg(0.04, 0.345, 0.07, 0.5, -0.4), seg(0.01, 0.335, 0.12, -0.6, -0.75), seg(0.04, 0.3, 0.16, 0.4, -1.05)]);
  G.brow = xf(cap(0.024, 0.07, 3, 8), [0, 0, 0], [0, 0, Math.PI / 2]);
  G.crest = merge([
    xf(sph(0.05, 10, 8), [0, 0.335, 0.08]),
    xf(sph(0.062, 10, 8), [0, 0.35, -0.005]),
    xf(sph(0.05, 10, 8), [0, 0.325, -0.09]),
  ]);
  G.jaw = merge([
    xf(rbox(0.24, 0.06, 0.19, 0.028), [0, -0.035, 0.075]),
    tooth(-0.05, 0.005, 0.15, 0.85), tooth(0, 0.005, 0.155, 0.85), tooth(0.05, 0.005, 0.15, 0.85),
  ]);
  G.thigh = boneGeo(LEG.th, 0.021);
  G.shin = boneGeo(LEG.sh, 0.02);
  G.foot = merge([
    xf(sph(1, 12, 9), [0, -0.002, 0.03], [0, 0, 0], [0.078, 0.048, 0.1]),
  ]);
  G.tailBone = boneGeo(0.09, 0.017);
  G.tailTip = sph(0.032, 10, 7);
  G.star = starGeo(0.085, 0.038, 0.024);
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

// hop keyframes: [k, squash-Y, leg bend, airborne, skull tilt, jaw]
const HOP = [
  [0.00, 0.74, 0.95, 0, 0.06, 0.04],
  [0.15, 1.24, 0.0, 0, -0.14, 0.25],
  [0.30, 1.07, 0.55, 1, -0.08, 0.3],
  [0.50, 0.96, 1.0, 1, -0.2, 0.38],
  [0.75, 1.1, 0.05, 1, 0.06, 0.15],
  [0.82, 1.0, 0.3, 0, 0.08, 0.05],
  [0.90, 0.7, 1.0, 0, 0.1, 0.0],
  [1.00, 0.74, 0.95, 0, 0.06, 0.04],
];
const hopOut = [0, 0, 0, 0, 0];
function hopPose(k) {
  k = fract(k);
  let i = 0; while (i < HOP.length - 2 && k > HOP[i + 1][0]) i++;
  const a = HOP[i], b = HOP[i + 1], u = smooth((k - a[0]) / (b[0] - a[0]));
  for (let j = 0; j < 5; j++) hopOut[j] = lerp(a[j + 1], b[j + 1], u);
  return hopOut;
}

// ------------------------------------------------------------------ build
export function build() {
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
  root.name = 'hopper';
  const toy = group(root); toy.scale.setScalar(SCALE);
  const rig = group(toy);                   // squash & stretch around the feet

  const leg = side => {
    const hip = group(rig, [side * 0.078, HIP_STRAIGHT, -0.035]);
    mesh(g.thigh, m.bone, hip);
    const knee = group(hip, [0, -LEG.th, 0]);
    mesh(g.shin, m.bone, knee);
    const ankle = group(knee, [0, -LEG.sh, 0]);
    mesh(g.foot, m.pink, ankle);
    return { hip, knee, ankle, side };
  };
  const L = leg(-1), R = leg(1);

  const skull = group(rig, [0, HIP_STRAIGHT + 0.03, 0]);
  mesh(g.cranium, m.bone, skull);
  const sockets = mesh(g.sockets, m.paint, skull);
  mesh(g.paint, m.paint, skull, null, null, false);
  const shine = mesh(g.shine, m.white, skull, null, null, false);
  const glints = [-1, 1].map(s => mesh(g.glint, m.glint, skull, [s * EYE.x, EYE.y - 0.008, EYE.z + 0.02], null, false));
  const xeyes = mesh(g.xeyes, m.paint, skull, null, null, false); xeyes.visible = false;
  const crack = mesh(g.crack, m.paint, skull, null, null, false); crack.visible = false;
  mesh(g.crest, m.pink, skull);
  const brow = side => {
    const b = group(skull, [side * 0.085, 0.29, 0.135]);
    b.rotation.order = 'XZY';
    mesh(g.brow, m.pink, b, null, null, false);
    return b;
  };
  const BL = brow(-1), BR = brow(1);
  const jaw = group(skull, [0, 0.04, -0.02]);
  mesh(g.jaw, m.bone, jaw);
  const tail = group(skull, [0, 0.07, -0.16]);
  mesh(g.tailBone, m.bone, tail);
  mesh(g.tailTip, m.pink, tail, [0, -0.1, 0]);

  // dizzy stars orbiting the head when knocked out
  const stars = group(toy, [0, 0.42, 0]); stars.visible = false;
  const starM = [0, 1, 2].map(() => mesh(g.star, m.star, stars, null, null, false));

  const flash = makeFlasher(root);

  const S = { hopK: 0, hop: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, t: 0, seed: Math.random() * 10 };

  function apply() {
    const t = S.t + S.seed, pk = S.panic, ak = S.angry, rk = S.rise;
    const H = hopPose(S.hopK), a = S.hop;
    const idleB = Math.sin(t * 3.1);
    let sy = lerp(1 + idleB * 0.025, H[0], a);
    let bend = lerp(0.18 + idleB * 0.05, H[1], a);
    let air = lerp(0, H[2], a);
    let tilt = lerp(0.04, H[3], a) + 0.12 * ak;
    let jawO = lerp(Math.max(0, Math.sin(t * 11)) * 0.18, H[4], a);
    let roll = 0, yaw = 0;
    // panic: chattering wildly, shaking
    jawO = lerp(jawO, 0.3 + Math.abs(Math.sin(t * 46)) * 0.32, pk);
    roll += Math.sin(t * 31) * 0.13 * pk; yaw += Math.sin(t * 19) * 0.3 * pk;
    sy += Math.sin(t * 40) * 0.04 * pk;
    // rise: wriggling up out of the ground, face to the sky, feet paddling
    tilt = lerp(tilt, -0.45 + Math.sin(t * 9) * 0.12, rk);
    roll += Math.sin(t * 17) * 0.18 * rk;
    sy = lerp(sy, 1.12 + Math.sin(t * 14) * 0.08, rk);
    jawO = lerp(jawO, 0.25 + Math.max(0, Math.sin(t * 22)) * 0.25, rk);
    // collapse: squashed flat, rolled on its side, legs splayed, dazed
    const k = S.collapsed, c = smooth(k / 0.5);
    const ft = S.flailT, fa = S.flail * c;
    sy = lerp(sy, 0.86 + 0.14 * (1 - smooth((k - 0.2) / 0.3)), c);
    bend = lerp(bend, 0.6, c); air = lerp(air, 1, c);
    tilt = lerp(tilt, 0.15, c);
    roll = lerp(roll, 1.15 + Math.sin(ft * 21) * 0.12 * fa, c);
    jawO = lerp(jawO, 0.55 + Math.sin(ft * 30) * 0.15 * fa, c);

    const sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    rig.scale.set(sxz, sy, sxz);
    rig.rotation.z = Math.sin(t * 23) * 0.06 * rk;

    const A = bend * 1.05;
    const hipY = lerp(LEG.fh + (LEG.th + LEG.sh) * Math.cos(A), HIP_STRAIGHT, air);
    const kick = Math.sin(t * 20) * 0.6 * rk;
    for (const l of [L, R]) {
      const kk = (l.side < 0 ? kick : -kick) + Math.sin(ft * 26 + l.side * 1.7) * 0.7 * fa;
      l.hip.position.y = lerp(hipY, 0.2, c);
      l.hip.rotation.set(-A + kk - 0.5 * c, 0, l.side * (0.12 + 1.25 * c));
      l.knee.rotation.x = 2 * A;
      l.ankle.rotation.x = -A - kk * 0.5;
    }
    skull.position.set(0.09 * c, lerp(hipY + 0.03, 0.17, c), 0);
    skull.rotation.set(tilt, yaw, roll, 'ZXY');
    jaw.rotation.x = jawO;
    tail.rotation.set(2.3 + Math.sin(t * 14) * 0.2 + jawO * 0.4, 0, Math.sin(t * 9) * 0.35 + Math.sin(t * 33) * 0.3 * pk);

    // face
    const daze = k > 0.35;
    sockets.visible = shine.visible = !daze; xeyes.visible = crack.visible = daze;
    const es = 1 + 0.25 * pk - 0.08 * ak;
    sockets.scale.set(es, es, 1); shine.scale.set(es, es, 1);
    sockets.position.y = shine.position.y = EYE.y * (1 - es);
    sockets.position.x = shine.position.x = 0;
    const gs = (0.55 + 0.45 * ak + Math.sin(t * 8) * 0.08 * ak) * es;
    for (const e of glints) { e.visible = ak > 0.02 && !daze; e.scale.setScalar(gs); }
    const browRaise = 0.03 * pk - 0.018 * ak;
    const browTilt = 0.38 + 0.25 * ak - 0.75 * pk;
    BL.position.y = BR.position.y = 0.29 + browRaise + (daze ? 0.02 : 0);
    BL.rotation.set(-0.55, 0, daze ? 0.3 : -browTilt); BR.rotation.set(-0.55, 0, daze ? -0.3 : browTilt);

    // stars
    stars.visible = k > 0.6;
    if (stars.visible) {
      stars.position.set(0.09, 0.36, 0.02);
      starM.forEach((s, i) => {
        const ang = t * 3.2 + i * Math.PI * 2 / 3;
        s.position.set(Math.cos(ang) * 0.2, Math.sin(ang * 2) * 0.025, Math.sin(ang) * 0.2);
        s.rotation.set(0, -ang + Math.PI / 2, 0);
        s.scale.setScalar(smooth((k - 0.6) / 0.3) * (0.85 + 0.15 * Math.sin(t * 7 + i)));
      });
    }
  }
  apply();

  return {
    root,
    height: HEIGHT,
    // phase in radians (2π = one hop); amount blends from idle into the hop cycle
    setWalk(phase, amount) { S.hopK = fract(phase / (Math.PI * 2)); S.hop = clamp01(amount); apply(); },
    // k 0..1 = phase of one hop: 0 crouched/squashed, 0.15 launch stretch, 0.5 airborne tuck, 0.9 landing squash
    setHop(k) { S.hopK = fract(k); S.hop = 1; apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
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
