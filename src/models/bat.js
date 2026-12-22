// Bone Bat: a cheap glossy plastic toy bat (~0.6 tall, wingspan ~1.25). An oversized ivory skull
// head with big teal ears, a pink leaf nose, two white fangs and furious red-glinting sockets,
// a chubby teal body with painted bone ribs, tiny pink claw feet, and big violet membrane wings
// stretched over ivory finger bones (inner + outer wing, so they fold). It flies: the game sets
// the position (cruises at y≈1.5, dives low to be stompable). setFlap(phase) / setDive(k) do the
// pose only. Geometry and materials are shared module-wide; setFlash swaps in per-instance clones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.62;   // feet to ear tips, wings level
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.34, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.18, ...o,
  });
  M = {
    bone: plastic(0xf7ecd0, { roughness: 0.36 }),
    teal: plastic(0x16c4b4, { roughness: 0.32 }),
    wing: plastic(0x8a3cff, { roughness: 0.38, clearcoat: 0.55 }),
    pink: plastic(0xff4f9a, { roughness: 0.3 }),
    paint: plastic(0x2b1523, { roughness: 0.5, clearcoat: 0.3 }),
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
// a capsule bone from a to b (in the XZ plane, y = lift), knobbed ends
function boneBetween(a, b, r, lift = 0, knob = 1.35) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  const ang = Math.atan2(-dz, dx);
  return merge([
    xf(cap(r, len, 2, 8), [(a[0] + b[0]) / 2, lift, (a[1] + b[1]) / 2], [0, ang, Math.PI / 2]),
    xf(sph(r * knob, 8, 6), [b[0], lift, b[1]]),
  ]);
}
// a flat wing panel from a 2D outline (x = span, y = backward), lying in the XZ plane
function panel(draw) {
  const s = new THREE.Shape(); draw(s);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -0.006);
  g.rotateX(-Math.PI / 2);  // shape +Y -> -Z (backward), extrusion -> vertical thickness
  return g;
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

// wing layout (right wing, shoulder-local; left is mirrored). x = outward, z = forward
const WRIST = 0.25;
const TIPS = [[0.27, 0.03], [0.24, -0.19], [0.1, -0.27]];   // finger tips, wrist-local (x, z)
const BODY_Y = 0.2;      // rig pivot (body centre) above the feet
const SHOULDER = [0.075, 0.07, -0.005];
const HEAD = [0, 0.1, 0.005];
const EYE = { x: 0.056, y: 0.115, z: 0.108 };

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // --- body (rig-local, pivot at body centre)
  G.body = merge([
    xf(sph(1, 16, 12), [0, -0.005, 0], [0, 0, 0], [0.105, 0.125, 0.098]),
    xf(sph(1, 10, 8), [0, -0.1, -0.06], [0.6, 0, 0], [0.04, 0.05, 0.03]),   // little tail nub
  ]);
  const rib = (y, w) => xf(cap(0.012, w, 2, 6), [0, y, 0.093 - Math.abs(y) * 0.25], [0, 0, Math.PI / 2]);
  G.ribs = merge([rib(0.035, 0.07), rib(-0.005, 0.085), rib(-0.045, 0.07), xf(cap(0.013, 0.1, 2, 6), [0, -0.005, 0.096])]);
  G.leg = merge([xf(cap(0.014, 0.05, 2, 6), [0, -0.03, 0])]);
  G.foot = merge([
    xf(sph(1, 10, 7), [0, -0.012, 0.01], [0, 0, 0], [0.028, 0.016, 0.03]),
    xf(cap(0.009, 0.018, 2, 6), [-0.014, -0.016, 0.036], [Math.PI / 2, 0, 0.3]),
    xf(cap(0.009, 0.018, 2, 6), [0, -0.016, 0.04], [Math.PI / 2, 0, 0]),
    xf(cap(0.009, 0.018, 2, 6), [0.014, -0.016, 0.036], [Math.PI / 2, 0, -0.3]),
  ]);
  // --- head (head-local, pivot at the neck)
  G.skull = merge([
    xf(sph(1, 18, 14), [0, 0.11, 0], [0, 0, 0], [0.135, 0.118, 0.122]),
    xf(rbox(0.13, 0.06, 0.09, 0.028), [0, 0.045, 0.075]),                       // muzzle
    xf(sph(0.045, 10, 8), [-0.085, 0.075, 0.06], [0, 0, 0], [1, 0.8, 1]),         // cheekbones
    xf(sph(0.045, 10, 8), [0.085, 0.075, 0.06], [0, 0, 0], [1, 0.8, 1]),
  ]);
  const sock = (x, tilt) => xf(sph(1, 14, 8), [x, EYE.y, EYE.z], [0, x > 0 ? 0.45 : -0.45, tilt], [0.046, 0.05, 0.02]);
  G.sockets = merge([sock(-EYE.x, 0.35), sock(EYE.x, -0.35)]);
  G.mouthPaint = xf(sph(1, 12, 6), [0, 0.022, 0.07], [0, 0, 0], [0.06, 0.018, 0.06]);
  G.nose = merge([
    xf(sph(0.022, 10, 8), [-0.013, 0.083, 0.124], [0, 0, 0], [1, 0.85, 0.7]),
    xf(sph(0.022, 10, 8), [0.013, 0.083, 0.124], [0, 0, 0], [1, 0.85, 0.7]),
    xf(new THREE.ConeGeometry(0.014, 0.04, 8), [0, 0.112, 0.118], [-0.25, 0, 0]),   // nose leaf
  ]);
  const fang = (x, y, z, h, flip = 1) => xf(new THREE.ConeGeometry(0.014, h, 8), [x, y, z], [flip > 0 ? Math.PI : 0, 0, 0]);
  G.fangs = merge([fang(-0.034, 0.003, 0.112, 0.05), fang(0.034, 0.003, 0.112, 0.05)]);
  G.shine = merge([
    xf(sph(0.013, 8, 6), [-EYE.x - 0.016, EYE.y + 0.02, EYE.z + 0.016]),
    xf(sph(0.013, 8, 6), [EYE.x - 0.014, EYE.y + 0.02, EYE.z + 0.016]),
  ]);
  G.glint = sph(0.022, 8, 6);
  G.brow = xf(cap(0.017, 0.055, 3, 8), [0, 0, 0], [0, 0, Math.PI / 2]);
  G.jaw = merge([
    xf(rbox(0.11, 0.032, 0.085, 0.014), [0, -0.016, 0.055]),
    fang(-0.026, 0.012, 0.09, 0.026, -1), fang(0.026, 0.012, 0.09, 0.026, -1),
  ]);
  G.ear = xf(new THREE.ConeGeometry(0.058, 0.16, 12, 1), [0, 0.08, 0], [0, 0, 0], [1, 1, 0.55]);
  G.earIn = xf(new THREE.ConeGeometry(0.034, 0.1, 10, 1), [0, 0.06, 0.022], [0, 0, 0], [1, 1, 0.4]);
  // dizzy X eyes (crashed)
  const xbar = (x, a) => xf(rbox(0.07, 0.018, 0.016, 0.008), [x, EYE.y, EYE.z + 0.012], [0, x > 0 ? 0.45 : -0.45, a]);
  G.xeyes = merge([xbar(-EYE.x, 0.75), xbar(-EYE.x, -0.75), xbar(EYE.x, 0.75), xbar(EYE.x, -0.75)]);
  // --- wings (right side; the left wing reuses them mirrored)
  G.innerWing = panel(s => {
    s.moveTo(-0.02, -0.03); s.lineTo(WRIST, -0.035);
    s.lineTo(WRIST + 0.02, 0.2);
    s.quadraticCurveTo(0.13, 0.12, -0.01, 0.2);
    s.lineTo(-0.02, -0.03);
  });
  const [F1, F2, F3] = TIPS.map(([x, z]) => [x, -z]);   // to shape space (y backward)
  G.outerWing = panel(s => {
    s.moveTo(-0.01, -0.035);
    s.quadraticCurveTo(0.15, -0.065, F1[0], F1[1]);
    s.quadraticCurveTo(0.2, 0.08, F2[0], F2[1]);
    s.quadraticCurveTo(0.14, 0.17, F3[0], F3[1]);
    s.quadraticCurveTo(0.06, 0.17, 0.02, 0.2);
    s.lineTo(-0.01, -0.035);
  });
  G.armBone = merge([boneBetween([0, 0], [WRIST, 0.035], 0.02, 0.012, 1.25), xf(sph(0.028, 10, 8), [0, 0.012, 0])]);
  G.fingers = merge([
    ...TIPS.map(([x, z]) => boneBetween([0, 0.035], [x, z], 0.011, 0.012, 1.5)),
    xf(new THREE.ConeGeometry(0.016, 0.06, 8), [0.0, 0.02, 0.07], [Math.PI / 2 - 0.3, 0, 0]),   // thumb claw
  ]);
  G.star = starGeo(0.06, 0.027, 0.02);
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
  root.name = 'bat';
  const rig = group(root, [0, BODY_Y, 0]);
  mesh(g.body, m.teal, rig);
  mesh(g.ribs, m.bone, rig, null, null, false);
  const legs = [-1, 1].map(s => {
    const hip = group(rig, [s * 0.042, -0.1, 0.0]);
    mesh(g.leg, m.bone, hip);
    const ft = mesh(g.foot, m.pink, hip, [0, -0.07, 0]);
    return { hip, ft, s };
  });

  const head = group(rig, HEAD);
  head.rotation.order = 'YXZ';
  mesh(g.skull, m.bone, head);
  const sockets = mesh(g.sockets, m.paint, head, null, null, false);
  const shine = mesh(g.shine, m.white, head, null, null, false);
  const glints = [-1, 1].map(s => mesh(g.glint, m.glint, head, [s * EYE.x, EYE.y - 0.006, EYE.z + 0.006], null, false));
  const xeyes = mesh(g.xeyes, m.paint, head, null, null, false); xeyes.visible = false;
  mesh(g.mouthPaint, m.paint, head, null, null, false);
  mesh(g.nose, m.pink, head, null, null, false);
  mesh(g.fangs, m.white, head, null, null, false);
  const brow = side => {
    const b = group(head, [side * 0.052, 0.168, 0.108]);
    b.rotation.order = 'YXZ';
    mesh(g.brow, m.teal, b, null, null, false);
    return b;
  };
  const BL = brow(-1), BR = brow(1);
  const jaw = group(head, [0, 0.03, 0.01]);
  mesh(g.jaw, m.bone, jaw);
  const ears = [-1, 1].map(s => {
    const e = group(head, [s * 0.075, 0.19, -0.015]);
    mesh(g.ear, m.teal, e); mesh(g.earIn, m.pink, e, null, null, false);
    return { e, s };
  });

  const wings = [-1, 1].map(s => {
    const sh = group(rig, [s * SHOULDER[0], SHOULDER[1], SHOULDER[2]]);
    const mir = group(sh); mir.scale.x = s;          // mirror the right-wing geometry for the left
    const arm = group(mir);                           // flap / sweep / twist (applied in mirrored space)
    mesh(g.innerWing, m.wing, arm);
    mesh(g.armBone, m.bone, arm);
    const wr = group(arm, [WRIST, 0, 0.035]);
    mesh(g.outerWing, m.wing, wr, [0, 0, -0.035]);
    mesh(g.fingers, m.bone, wr, [0, 0, -0.035]);
    return { arm, wr, s };
  });

  const stars = group(root, [0, 0.3, 0]); stars.visible = false;
  const starM = [0, 1, 2].map(() => mesh(g.star, m.star, stars, null, null, false));

  const flash = makeFlasher(root);

  const S = { flapPh: 0, ownFlap: false, walk: 0, walkPh: 0, dive: 0, panic: 0, angry: 0, collapsed: 0,
    flail: 0, flailT: 0, rise: 0, t: 0, seed: Math.random() * 10 };

  function apply() {
    const t = S.t + S.seed, pk = S.panic, ak = S.angry, rk = S.rise, dk = smooth(S.dive);
    const k = S.collapsed, c = smooth(k / 0.5), fa = S.flail * c, ft = S.flailT;
    // panic / rise flap faster and wider (only when the clock drives the flap)
    const ph = S.flapPh;
    const sn = Math.sin(ph), cs = Math.cos(ph);

    // --- flap (cruise) ---
    let amp = 0.72 + 0.25 * pk + 0.3 * rk;
    let shZ = 0.12 + amp * sn;                 // + = wing up
    let wrZ = 0.4 * Math.sin(ph - 0.9) - 0.05; // outer wing lags behind
    let wrY = 0.32 * Math.max(0, cs) * (1 - 0.5 * pk);   // fold back a bit on the upstroke
    let shY = 0.08 + 0.06 * cs;                // sweep
    let shX = 0;                               // twist
    let bob = -0.035 * sn;
    // --- dive: wings swept back in a tight V, nose down
    const dv = Math.sin(t * 30) * 0.05;        // wing buzz while diving
    shZ = lerp(shZ, 0.42 + dv, dk); shY = lerp(shY, 0.72, dk); wrZ = lerp(wrZ, 0.12, dk); wrY = lerp(wrY, 0.5, dk);
    shX = lerp(shX, -0.25, dk); bob *= 1 - dk;
    let pitch = lerp(0.08 + 0.04 * Math.sin(ph), 0.8, dk);
    let roll = Math.sin(S.walkPh * 0.5) * 0.12 * S.walk * (1 - dk) + Math.sin(t * 23) * 0.12 * pk;
    // rise: nose up, flapping hard out of the hole
    pitch = lerp(pitch, -0.45 + Math.sin(t * 9) * 0.08, rk);
    roll += Math.sin(t * 13) * 0.15 * rk;
    // --- crashed: on its back, wings flat on the ground, crumpled
    const tw = Math.sin(ft * 25) * fa, tw2 = Math.sin(ft * 19 + 1.3) * fa;
    pitch = lerp(pitch, -1.28 + 0.05 * tw, c); roll = lerp(roll, 0.12 + 0.05 * tw2, c);
    rig.position.y = lerp(BODY_Y + bob, 0.105, c);
    rig.position.z = lerp(0, 0.05, c);
    rig.rotation.set(pitch, Math.sin(t * 17) * 0.15 * pk, roll, 'YXZ');

    for (const w of wings) {
      const crumple = w.s > 0 ? 1 : 0.6;
      const z = lerp(shZ, -0.12 + 0.22 * (w.s > 0 ? tw : tw2), c);
      const y = lerp(shY, 0.25 + 0.15 * crumple, c);
      const x = lerp(shX, 1.28, c);
      w.arm.rotation.set(x, y, z, 'XYZ');
      w.wr.rotation.set(lerp(0, 0.5 * crumple, c), lerp(wrY, 0.9 * crumple + 0.1 * tw2, c), lerp(wrZ, -0.25 - 0.3 * crumple, c), 'XYZ');
    }

    // head: counter the dive a bit (looks at its target), jaw screech
    let hx = lerp(-0.06, -0.45, dk) + 0.25 * rk * 0 - 0.06 * ak;
    hx = lerp(hx, 0.25, c);
    head.rotation.set(hx, Math.sin(t * 2.1) * 0.12 * (1 - c) + Math.sin(t * 27) * 0.2 * pk, Math.sin(t * 1.3) * 0.05 + 0.2 * c);
    let jo = 0.12 + Math.max(0, Math.sin(t * 6)) * 0.12;
    jo = lerp(jo, 0.55, Math.max(dk, pk, rk * 0.8)) + Math.sin(t * 40) * 0.12 * pk;
    jo = lerp(jo, 0.45 + 0.15 * tw, c);
    jaw.rotation.x = jo;
    for (const e of ears) {
      const flick = Math.sin(t * 3 + e.s) * 0.08;
      e.e.rotation.set(lerp(-0.1, -0.7, dk) - 0.25 * pk, 0, -e.s * (0.42 + flick + 0.35 * dk) - e.s * 0.25 * c);
    }
    // legs: dangle and kick; tucked back in the dive; kicking in the air when crashed
    for (const l of legs) {
      const kk = Math.sin(t * 4 + l.s) * 0.12 + Math.sin(t * 22 + l.s * 2) * 0.4 * (pk + rk) + Math.sin(ft * 28 + l.s * 1.7) * 0.6 * fa;
      l.hip.rotation.set(lerp(0.1 + kk, -0.9, dk) + 0.3 * c, 0, l.s * (0.15 + 0.3 * c));
      l.ft.rotation.x = lerp(0.2, -0.6, dk);
    }

    // face
    const daze = k > 0.35;
    sockets.visible = shine.visible = !daze; xeyes.visible = daze;
    const es = 1 + 0.25 * pk - 0.06 * ak;
    sockets.scale.set(es, es, 1); shine.scale.set(es, es, 1);
    sockets.position.y = shine.position.y = EYE.y * (1 - es);
    const gs = (0.6 + 0.5 * ak + Math.sin(t * 8) * 0.08 * ak) * es;
    for (const e of glints) { e.visible = !daze; e.scale.setScalar(gs); }
    const tilt = 0.5 + 0.2 * ak + 0.15 * dk - 0.9 * pk;
    BL.rotation.set(-0.4, -0.45, daze ? 0.3 : -tilt); BR.rotation.set(-0.4, 0.45, daze ? -0.3 : tilt);
    BL.position.y = BR.position.y = 0.168 + 0.02 * pk - 0.008 * ak;

    stars.visible = k > 0.6;
    if (stars.visible) {
      stars.position.set(0, 0.3, -0.12);
      starM.forEach((s, i) => {
        const ang = t * 3.2 + i * Math.PI * 2 / 3;
        s.position.set(Math.cos(ang) * 0.19, Math.sin(ang * 2) * 0.025, Math.sin(ang) * 0.19);
        s.rotation.set(0, -ang + Math.PI / 2, 0);
        s.scale.setScalar(smooth((k - 0.6) / 0.3) * (0.85 + 0.15 * Math.sin(t * 7 + i)));
      });
    }
  }
  apply();

  return {
    root,
    height: HEIGHT,
    // flying: a little banking sway; the flap itself is setFlap (or automatic, see update)
    setWalk(phase, amount) { S.walkPh = phase; S.walk = clamp01(amount); apply(); },
    // wing flap pose, phase in radians (2π = one beat; sin(phase) > 0 = wings up).
    // Once called, the game owns the flap; until then update() flaps on its own.
    setFlap(phase) { S.flapPh = phase; S.ownFlap = true; apply(); },
    // 0 = cruising, 1 = diving: wings swept back in a V, nose down, jaw open
    setDive(k) { S.dive = clamp01(k); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) {
      const now = t ?? S.t + dt;
      if (!S.ownFlap) {
        const d = Math.max(0, Math.min(0.1, now - S.t));
        S.flapPh += d * (11 + 9 * S.panic + 12 * S.rise) * (1 - 0.85 * smooth(S.dive)) * (1 - smooth(S.collapsed));
      }
      S.t = now; apply();
    },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
