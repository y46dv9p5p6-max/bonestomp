// "Grabby Hand": a big cartoon skeleton-hand toy (same glossy off-white bone plastic and chunky
// dog-bone style as the toy skeleton) bursting out of a small clay dirt mound (part of the model,
// origin at the ground, y = 0). ~0.92 tall when fully out. Hot-pink painted fingertips, a beaded
// friendship bracelet and a gold ring with a big blue gem. It pops up near the garden and tries to
// snatch a vegetable: setGrab(1) closes it into a fist around an orange carrot.
// Extras: setEmerge(k) (0 hidden in the mound .. 1 fully out, fingers wiggle), setGrab(k)
// (0 open .. 1 fist holding a carrot; the carrot shows only while grabbing).
// setCollapsed(k): the finger bones scatter over the mound (dead). setHide(k) ducks it back in.
// Geometry and materials are shared by every instance (module-level cache). Most bone parts use
// ONE vertex-coloured plastic material, so a hand is ~15 draw calls standing.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.93;
const HS = 1.12;            // the whole hand is built at 1/HS and scaled up (chunkier read)
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// mound half-extents / height, wrist height, palm size
const MD = { x: 0.35, z: 0.32, h: 0.13 };
const WRIST = 0.33;
const PALM = { w: 0.3, h: 0.245, d: 0.13 };
const KNUCKLE_X = [-0.105, -0.035, 0.035, 0.105];
const PROX = [0.115, 0.13, 0.122, 0.1];
const DIST = [0.085, 0.095, 0.09, 0.078];
const SPLAY = [0.2, 0.06, -0.06, -0.2];

const C = {
  bone: 0xf3e8c9, paint: 0xa89270, pink: 0xff4f9a, gem: 0x34c9ff,
  beads: [0xff4f9a, 0x34c9ff, 0xffd23a, 0x9b5cff, 0xffffff],
  carrot: 0xff7a1a, carrotDark: 0xe0560c, leaf: 0x3fbf3a,
  dirt: 0x8a5530, dirtDark: 0x6c3f20, hole: 0x2a160b,
};

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  M = {
    // vertex-coloured glossy toy plastic (bone, paint, pink tips, beads, gem, carrot)
    toy: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.37, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.2 }),
    gold: new THREE.MeshPhysicalMaterial({ color: 0xffc634, roughness: 0.25, metalness: 0.6, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    // dirt: matte modelling clay like the world, not plastic
    clay: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78, sheen: 0.35, sheenColor: 0xc89060, sheenRoughness: 0.6 }),
  };
  return M;
}

// ------------------------------------------------------------------ shared geometry
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => g.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 3, rs = 10) => new THREE.CapsuleGeometry(r, len, cs, rs);
// bake a flat vertex colour into a geometry
const col = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const merge = list => {
  const flat = list.map(g => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv'); return f; });
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => g.dispose());
  return out;
};
// displace every vertex along its direction from c by f(dir)
function bump(geo, c, f) {
  const pos = geo.attributes.position, d = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    d.copy(p).sub(c);
    const len = d.length();
    if (len < 1e-6) continue;
    d.divideScalar(len);
    p.addScaledVector(d, f(d, p));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  return geo;
}
// mound surface height (used to lay the scattered bones on it)
const moundY = (x, z) => MD.h * Math.sqrt(Math.max(0, 1 - (x / MD.x) ** 2 - (z / MD.z) ** 2));

// finger bones: pivot at the joint, the bone points up +Y
const proxGeo = (len, extra = []) => merge([
  col(xf(cap(0.042, len, 3, 10), [0, len / 2, 0]), C.bone),
  col(xf(sph(0.05, 12, 8), [0, len, 0]), C.bone),                         // knuckle knob
  ...extra,
]);
const distGeo = len => merge([
  col(xf(cap(0.04, len * 0.7, 3, 10), [0, len * 0.42, 0]), C.bone),
  col(xf(sph(0.047, 12, 9), [0, len, 0.004], [0, 0, 0], [1, 1.08, 1]), C.pink), // painted fingertip
]);
// chunky dog bone lying along Y (for the scattered pile)
const looseBone = (len, r) => merge([
  col(xf(cap(r, len, 3, 10), [0, 0, 0]), C.bone),
  ...[-1, 1].flatMap(e => [-1, 1].map(s => col(xf(sph(r * 1.35, 10, 8), [s * r * 0.8, e * len / 2, 0]), C.bone))),
]);
const beadRing = (R, r, n) => merge(Array.from({ length: n }, (_, i) => {
  const a = i / n * Math.PI * 2;
  return col(xf(sph(r, 9, 6), [Math.cos(a) * R, 0, Math.sin(a) * R]), C.beads[i % C.beads.length]);
}));

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // --- dirt mound: lumpy clay dome + a lumpy rim around the hole + a few crumbs
  const dome = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  bump(dome, new THREE.Vector3(), d => (1 - d.y * 0.85) * (0.08 * Math.sin(d.x * 7.3 + d.z * 2.1) * Math.cos(d.z * 6.1 - d.x) + 0.05 * Math.sin(d.x * 11 + 1)));
  xf(dome, [0, -0.01, 0], [0, 0, 0], [MD.x, MD.h, MD.z]);
  const rim = new THREE.TorusGeometry(0.118, 0.042, 8, 26);
  bump(rim, new THREE.Vector3(), d => 0.012 * Math.sin(Math.atan2(d.y, d.x) * 7));
  xf(rim, [0, MD.h - 0.008, 0], [Math.PI / 2, 0, 0], [1, 1, 0.75]);
  const crumbs = [];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.4 * Math.sin(i * 2.7), r = 1.0 + 0.1 * Math.sin(i * 4.1), s = 0.034 + 0.014 * Math.sin(i * 1.9);
    crumbs.push(col(xf(sph(1, 10, 7), [Math.sin(a) * MD.x * r, s * 0.35, Math.cos(a) * MD.z * r], [i, i * 2, 0], [s * 1.25, s * 0.8, s]), i % 2 ? C.dirtDark : C.dirt));
  }
  G.mound = merge([
    col(dome, C.dirt), col(rim, C.dirt), ...crumbs,
    col(xf(new THREE.CircleGeometry(0.1, 20), [0, MD.h + 0.006, 0], [-Math.PI / 2, 0, 0], [1, 0.9, 1]), C.hole),
  ]);

  // --- forearm: one chunky dog bone rising out of the hole, wrist knobs on top, bead bracelet
  G.forearm = merge([
    col(xf(cap(0.062, 0.6, 3, 12), [0, WRIST - 0.33, 0]), C.bone),
    col(xf(sph(0.078, 12, 9), [-0.05, WRIST - 0.025, 0]), C.bone),
    col(xf(sph(0.078, 12, 9), [0.05, WRIST - 0.025, 0]), C.bone),
    xf(beadRing(0.078, 0.031, 11), [0, WRIST - 0.115, 0]),
  ]);
  // --- palm (pivot = wrist): rounded block, knuckle knobs, three painted bone grooves
  G.palm = merge([
    col(xf(rbox(PALM.w, PALM.h, PALM.d, 0.058, 3), [0, PALM.h / 2, 0]), C.bone),
    ...KNUCKLE_X.map(x => col(xf(sph(0.052, 12, 8), [x, PALM.h, 0]), C.bone)),
    ...[-0.07, 0, 0.07].map((x, i) => col(xf(rbox(0.018, 0.12, 0.012, 0.006, 1), [x, 0.118, PALM.d / 2 + 0.001], [0, 0, (i - 1) * -0.08]), C.paint)),
  ]);
  G.prox = PROX.map((len, i) => proxGeo(len, i === 2 ? [col(xf(sph(0.03, 10, 8), [0, 0.05, 0.062], [0, 0, 0], [1, 1, 0.7]), C.gem)] : []));
  G.dist = DIST.map(distGeo);
  G.thumbProx = proxGeo(0.085);
  G.thumbDist = distGeo(0.078);
  G.ring = xf(new THREE.TorusGeometry(0.047, 0.014, 6, 16), [0, 0.05, 0], [Math.PI / 2, 0, 0]);

  // --- carrot held in the fist: lying along X, tip toward +X, leaves toward -X
  const ridge = (x, r) => col(xf(new THREE.TorusGeometry(r, 0.009, 5, 14), [x, 0, 0], [0, Math.PI / 2, 0]), C.carrotDark);
  // body cone from x = -0.17 (top) to x = +0.37 (tip)
  const CR = 0.088, CL = 0.54, cx = 0.1, rAt = x => CR * (cx + CL / 2 - x) / CL;
  G.carrot = merge([
    col(xf(new THREE.ConeGeometry(CR, CL, 16, 1), [cx, 0, 0], [0, 0, -Math.PI / 2]), C.carrot),
    col(xf(sph(CR, 16, 8), [cx - CL / 2, 0, 0], [0, 0, 0], [0.5, 1, 1]), C.carrot),
    ridge(0.24, rAt(0.24) + 0.002), ridge(0.13, rAt(0.13) + 0.002),
    // three leaf blades fanning out of the top
    ...[-0.55, 0, 0.55].map((a, i) => col(xf(sph(1, 8, 6), [-0.27 - Math.abs(a) * 0.02, Math.sin(a) * 0.075, (i - 1) * 0.015], [0, (i - 1) * 0.3, a], [0.11, 0.028, 0.035]), C.leaf)),
  ]);
  // --- scattered pile pieces
  G.looseArm = looseBone(0.3, 0.055);
  G.bracelet = beadRing(0.078, 0.031, 11);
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
  const mesh = (geo, mat, parent, p, r) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = true; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group();
  root.name = 'grabbyHand';
  const mound = mesh(g.mound, m.clay, root);
  mound.castShadow = false;

  // the hand: arm (slides out of the hole) -> wrist -> palm, fingers, thumb, carrot
  const arm = group(root);
  const sway = group(arm);
  mesh(g.forearm, m.toy, sway);
  const wrist = group(sway, [0, WRIST, 0]);
  mesh(g.palm, m.toy, wrist);
  const fingers = KNUCKLE_X.map((x, i) => {
    const base = group(wrist, [x, PALM.h, 0]);
    const splay = group(base); splay.rotation.z = SPLAY[i];
    mesh(g.prox[i], m.toy, splay);
    if (i === 2) mesh(g.ring, m.gold, splay);
    const mid = group(splay, [0, PROX[i] + 0.005, 0]);
    mesh(g.dist[i], m.toy, mid);
    return { base, splay, mid, ph: i * 1.3 };
  });
  const thumb = group(wrist, [-0.15, 0.065, 0.02]);
  thumb.rotation.order = 'YZX';
  mesh(g.thumbProx, m.toy, thumb);
  const thumbMid = group(thumb, [0, 0.09, 0]);
  mesh(g.thumbDist, m.toy, thumbMid);
  const carrot = mesh(g.carrot, m.toy, wrist, [0.02, 0.19, 0.1], [0, 0, 0.12]);
  carrot.visible = false;

  // ---- the scattered pile (dead): palm, forearm, finger bones, bracelet, ring lying on the mound
  const pile = group(root); pile.visible = false;
  const loose = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const lay = (geo, mat, x, z, lift, rx, ry, rz) => {
    const o = mesh(geo, mat, pile, [x, moundY(x, z) + lift, z]);
    o.rotation.order = 'YXZ'; o.rotation.set(rx, ry, rz);
    loose.push({ o, base: o.position.clone(), rot: o.rotation.clone(), ph: rnd(0, 6.3) });
    return o;
  };
  lay(g.palm, m.toy, 0.02 + rnd(-0.03, 0.03), -0.02, 0.0, -Math.PI / 2 + 0.25, rnd(-0.6, 0.6), 0);
  lay(g.looseArm, m.toy, -0.06, 0.24, 0.05, Math.PI / 2, rnd(1.1, 1.6), 0.1);
  const spots = [[-0.3, 0.08], [0.31, 0.12], [0.17, -0.24], [-0.22, -0.2], [0.33, -0.08], [-0.33, -0.06], [0.12, 0.3], [-0.12, -0.3], [0.22, 0.27], [-0.29, 0.22]];
  const pieces = [...g.prox, ...g.dist, g.thumbProx, g.thumbDist];
  spots.forEach(([x, z], i) => lay(pieces[i], m.toy, x + rnd(-0.03, 0.03), z + rnd(-0.03, 0.03), 0.04, Math.PI / 2 + rnd(-0.2, 0.2), rnd(0, 6.3), 0));
  lay(g.bracelet, m.toy, 0.24, 0.2, 0.025, 0.15, 0, rnd(-0.2, 0.2));
  lay(g.ring, m.gold, -0.1, -0.12, -0.02, 0.2, 0, 0.1);

  const flash = makeFlasher(root);
  const S = { emerge: 1, grab: 0, phase: 0, walk: 0, panic: 0, angry: 0, hide: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, t: 0 };

  function apply() {
    const { t, panic: pk, angry: ak, rise: rk } = S;
    const gk = smooth(S.grab);
    const e = S.emerge * (1 - smooth(S.hide));
    // collapse: the standing hand drops into the hole (0..0.5), the bones land on the mound (0.3..1)
    const k = S.collapsed, c = smooth(k / 0.5);
    const out = e * (1 - c);
    arm.visible = out > 0.01;
    const sc = lerp(0.55, 1, out);
    arm.scale.setScalar(sc * HS);
    // fingertips go from just inside the hole (out = 0) to full height (out = 1)
    arm.position.y = lerp(MD.h - 0.06, HEIGHT, out) - (HEIGHT + 0.02) * sc;
    mound.scale.set(1, 1 + 0.28 * Math.sin(Math.PI * clamp01(S.emerge / 0.45)) * (1 - S.hide) * (1 - c) - 0.12 * smooth(k), 1);

    // whole-hand sway / waving, panic shake, angry tremble, rise clawing
    const sw = Math.sin(S.phase) * S.walk;
    const shake = Math.sin(t * 31) * 0.05 * pk + Math.sin(t * 40) * 0.035 * ak + Math.sin(t * 26) * 0.06 * rk;
    sway.rotation.z = sw * 0.22 + Math.sin(t * 1.7) * 0.05 * out + shake;
    sway.rotation.x = Math.sin(t * 1.3 + 1) * 0.04 + Math.cos(S.phase * 2) * 0.05 * S.walk;
    sway.position.y = Math.abs(Math.sin(t * 20)) * 0.03 * pk;
    wrist.rotation.x = -0.22 + 0.12 * gk + Math.sin(t * 2.1) * 0.04;
    wrist.rotation.z = Math.sin(t * 1.9) * 0.06 * (1 - gk) + Math.sin(t * 34) * 0.05 * ak * (1 - gk);
    wrist.rotation.y = Math.sin(t * 13) * 0.18 * pk;

    // fingers: open + wiggling while out, clawing on rise, splayed when panicking, a shaking fist
    // when angry, a full fist when grabbing
    const curl = Math.max(gk, 0.8 * ak * (1 - gk));
    const wig = out * (1 - curl) * (1 - pk * 0.5);
    for (const f of fingers) {
      const w = Math.sin(t * 7.5 + f.ph);
      const claw = rk * (0.55 + 0.35 * Math.sin(t * 13 + f.ph));
      f.base.rotation.x = 0.12 * (1 - curl) + curl * 1.45 + w * 0.32 * wig + claw * 0.5 - 0.25 * pk;
      f.base.rotation.z = Math.sin(t * 29 + f.ph) * 0.12 * pk;
      f.mid.rotation.x = 0.15 * (1 - curl) + curl * 1.6 + (w * 0.22 + 0.2) * wig + claw * 0.8 - 0.15 * pk;
    }
    {
      // thumb: sticks out to the side when open, wraps across the front of the fist when closed
      const w = Math.sin(t * 6.3 + 2);
      thumb.rotation.set(curl * 1.15, curl * 0.35, lerp(0.95, 0.25, curl) + w * 0.15 * wig + 0.25 * pk);
      thumbMid.rotation.set(curl * 0.4, 0, -curl * 1.1 + 0.15 * (1 - curl));
    }
    carrot.visible = S.grab > 0.55;
    carrot.scale.setScalar(0.4 + 0.6 * smooth((S.grab - 0.55) / 0.3));

    // pile
    const hp = smooth((k - 0.3) / 0.7);
    pile.visible = k > 0.3;
    pile.position.y = (1 - hp) * 0.4;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    const ft = S.flailT, fa = S.flail;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.02 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.04 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.02 * j);
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
  }
  apply();

  return {
    root,
    height: HEIGHT,
    // 0 = completely hidden inside the mound, 1 = fully out (fingers wiggle). Default 1.
    setEmerge(k) { S.emerge = clamp01(k); apply(); },
    // 0 = open hand, 1 = closed fist holding a carrot (carrot visible above ~0.55)
    setGrab(k) { S.grab = clamp01(k); apply(); },
    // the hand doesn't walk: phase/amount make it wave side to side (e.g. while it burrows along)
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },        // fingers splay and shake
    setAngry(k) { S.angry = clamp01(k); apply(); },        // a trembling shaking fist
    setHide(k) { S.hide = clamp01(k); apply(); },          // ducks back into the mound
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) { S.flail = 0; } else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },          // frantic clawing (position stays with setEmerge)
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(v => (Array.isArray(v) ? v : [v]).forEach(x => x.dispose()));
  if (M) Object.values(M).forEach(x => x.dispose());
  G = M = null;
}
