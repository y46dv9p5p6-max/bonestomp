// "Grave Mole": a chubby, grumpy toy mole (~0.72 tall standing), cheap glossy plastic. Chocolate-
// charcoal fur, a tan belly patch, a dented yellow miner's helmet with a glowing lamp, huge pink
// spade paws with long digging claws, tiny squinting eyes under bushy cream brows, a big pink
// nose and two buck teeth. It tunnels under the field: setBurrow(k) sinks it into a lumpy clay
// dirt mound (part of the model) until only the helmet and its lamp peek out of the top.
// Geometry and materials are shared by all instances (module-level cache).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.72;
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// body ellipsoid, head ellipsoid, flip pivot height, how far the mole sinks when burrowed
const B = { y: 0.27, z: -0.01, x: 0.29, ry: 0.27, rz: 0.26 };
const H = { y: 0.47, z: 0.08, x: 0.215, ry: 0.19, rz: 0.2 };
const PIVOT = 0.27;
const SINK = 0.49;
const MOUND = { x: 0.41, y: 0.22, z: 0.47, cz: -0.06 };

const RED_STEPS = 6;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const WHITE = new THREE.Color(0xffffff);

// per-instance hit flash: materials stay shared until this instance first flashes, then it gets
// its own clones (same shader program, no recompile) whose emissive blends toward white with k
// (keeping each material's own glow, e.g. the helmet lamp)
function makeFlash(root) {
  const own = new Map();
  let k = 0, on = false;
  const tint = c => c.emissive.copy(c.userData.e0).lerp(WHITE, k * 0.95);
  const inst = mat => {
    if (!on || !mat.emissive) return mat;
    let c = own.get(mat);
    if (!c) {
      c = mat.clone();
      c.userData.e0 = mat.emissive.clone().multiplyScalar(mat.emissiveIntensity);
      c.emissiveIntensity = 1; tint(c); own.set(mat, c);
    }
    return c;
  };
  return {
    inst,
    set(v) {
      k = clamp01(v);
      if (!on && k <= 0) return;
      if (!on) { on = true; root.traverse(o => { if (o.isMesh) o.material = inst(o.material); }); }
      own.forEach(tint);
    },
    dispose() { own.forEach(c => c.dispose()); own.clear(); on = false; },
  };
}

let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.36, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2, ...o,
  });
  const pink = new THREE.Color(0xff6fa0), red = new THREE.Color(0xff1f2e);
  M = {
    fur: plastic(0x5a3f36, { roughness: 0.4 }),
    belly: plastic(0xe6b98a, { roughness: 0.4 }),
    paw: plastic(0xff86ad, { roughness: 0.34 }),
    claw: plastic(0xffaac8, { roughness: 0.3, clearcoat: 0.85 }),
    // the nose goes from pink to angry red: a few pre-made steps instead of per-instance materials
    nose: Array.from({ length: RED_STEPS }, (_, i) => plastic(pink.clone().lerp(red, (i / (RED_STEPS - 1)) * 0.85), { roughness: 0.28, clearcoat: 0.9 })),
    eye: plastic(0xfbf8ee, { roughness: 0.25, clearcoat: 0.9 }),
    paint: plastic(0x1a1210, { roughness: 0.4, clearcoat: 0.5 }),
    brow: plastic(0xf2e6cf, { roughness: 0.45, clearcoat: 0.4 }),
    teeth: plastic(0xfffbea, { roughness: 0.3 }),
    helmet: plastic(0xffc61a, { roughness: 0.3, clearcoat: 0.85 }),
    helmetDark: plastic(0xe08a00, { roughness: 0.35 }),
    housing: plastic(0x3a3f4a, { roughness: 0.3, metalness: 0.3 }),
    lamp: plastic(0xfff0a0, { roughness: 0.15, clearcoat: 1, emissive: 0xffd040, emissiveIntensity: 1.1 }),
    // dirt: matte modelling clay like the world, not plastic
    dirt: new THREE.MeshPhysicalMaterial({ color: 0x94582f, roughness: 0.72, sheen: 0.4, sheenColor: 0xd8a070, sheenRoughness: 0.6 }),
    clod: new THREE.MeshPhysicalMaterial({ color: 0x7a4626, roughness: 0.75, sheen: 0.3, sheenColor: 0xc08050 }),
    star: plastic(0xffd21c, { roughness: 0.3 }),
    steam: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, transparent: true, opacity: 0.85 }),
  };
  return M;
}

// ------------------------------------------------------------------ shared geometry
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => g.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 3, rs = 10) => new THREE.CapsuleGeometry(r, len, cs, rs);
const merge = list => {
  const flat = list.map(g => g.index ? g.toNonIndexed() : g);
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => g.dispose());
  return out;
};
// displace every vertex along its direction from c by f(dir) (lumpy clay / dents)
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
const star = (r = 0.06) => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? r * 0.43 : r;
    i ? sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : sh.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  return xf(new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 }), [0, 0, -0.01]);
};

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // chubby pear: body + head as one fur mesh, with a few soft "fur lump" bulges
  const body = xf(sph(1, 20, 14), [0, B.y, B.z], [0, 0, 0], [B.x, B.ry, B.rz]);
  const head = xf(sph(1, 20, 14), [0, H.y, H.z], [0, 0, 0], [H.x, H.ry, H.rz]);
  const cheeks = [-1, 1].map(s => xf(sph(0.11, 12, 8), [s * 0.13, 0.41, 0.16], [0, 0, 0], [1, 0.85, 0.9]));
  G.fur = merge([body, head, ...cheeks]);
  G.belly = xf(sph(1, 16, 10), [0, 0.22, 0.1], [0, 0, 0], [0.2, 0.17, 0.17]);
  // tufts of hair on top of the head (only seen when the helmet has flown off)
  G.tufts = merge([-1, 0, 1].map(i => xf(new THREE.ConeGeometry(0.035, 0.11, 8, 1), [i * 0.045, 0.66, 0.04 - Math.abs(i) * 0.02], [-0.25, 0, -i * 0.5])));

  // features on the head ellipsoid at azimuth az / elevation el
  const place = (az, el, lift = 0) => {
    const d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const p = new THREE.Vector3(d.x * H.x, d.y * H.ry + H.y, d.z * H.rz + H.z);
    const n = new THREE.Vector3(d.x / H.x, d.y / H.ry, d.z / H.rz).normalize();
    p.addScaledVector(n, lift);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    return { p, q, m: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)) };
  };
  const on = (geo, az, el, lift, local) => { if (local) xf(geo, ...local); return geo.applyMatrix4(place(az, el, lift).m); };
  const EYE = { az: 0.36, el: 0.36 };
  G.eyes = merge([-1, 1].map(s => on(sph(0.058, 12, 8), s * EYE.az, EYE.el, -0.012, [[0, 0, 0], [0, 0, 0], [1.15, 1, 0.6]])));
  G.pupils = merge([-1, 1].map(s => on(sph(0.031, 10, 8), s * (EYE.az - 0.06), EYE.el - 0.03, 0.018, [[0, 0, 0], [0, 0, 0], [1, 1, 0.45]])));
  // heavy fur lids: squint slanting down toward the snout
  G.lids = merge([-1, 1].map(s => on(new THREE.SphereGeometry(0.064, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), s * EYE.az, EYE.el, -0.012,
    [[0, -0.004, 0], [0.25, 0, s * 0.45], [1.18, 1.05, 0.72]])));
  // bushy cream brows: a clump of blobs, the inner end lowest
  G.brow = merge([
    xf(sph(0.034, 8, 6), [-0.045, 0.004, 0]), xf(sph(0.04, 9, 7), [0, 0.008, 0.004]),
    xf(sph(0.036, 8, 6), [0.045, 0.0, 0]), xf(sph(0.026, 7, 5), [0.075, -0.01, -0.004]),
    xf(sph(0.024, 7, 5), [-0.07, 0.016, -0.006]),
  ]);
  xf(G.brow, [0, 0, 0], [0, 0, 0], [1, 0.85, 0.7]);
  G.browBase = [-1, 1].map(s => { const pl = place(s * 0.33, 0.66, 0.006); return { p: pl.p, q: pl.q, s }; });
  // snout + big pink nose + buck teeth + grumpy mouth line + whiskers
  G.snout = xf(cap(0.07, 0.08, 3, 12), [0, 0.42, 0.28], [Math.PI / 2 - 0.12, 0, 0], [1.15, 1, 0.9]);
  G.nose = xf(sph(0.066, 16, 12), [0, 0.44, 0.365], [0, 0, 0], [1.3, 0.95, 1]);
  G.noseGlint = xf(sph(0.018, 8, 6), [-0.03, 0.475, 0.42], [0, 0, 0], [1, 1, 0.5]);
  G.teeth = merge([-1, 1].map(s => xf(rbox(0.042, 0.06, 0.024, 0.01, 1), [s * 0.023, 0.345, 0.33], [0.15, 0, s * 0.06])));
  const paint = [
    xf(cap(0.009, 0.05, 2, 6), [-0.038, 0.372, 0.326], [0, -0.3, Math.PI / 2 + 0.45]),
    xf(cap(0.009, 0.05, 2, 6), [0.038, 0.372, 0.326], [0, 0.3, Math.PI / 2 - 0.45]),
    xf(sph(0.014, 6, 4), [-0.026, 0.43, 0.425]), xf(sph(0.014, 6, 4), [0.026, 0.43, 0.425]),   // nostrils
  ];
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    paint.push(xf(cap(0.0055, 0.11, 1, 4), [s * 0.11, 0.425 + (i - 1) * 0.022, 0.3], [0, s * 0.25, s * (Math.PI / 2 + (i - 1) * 0.22)]));
  }
  G.paint = merge(paint);

  // miner's helmet (origin = where it sits on the head): dented dome, brim, ridge, lamp
  const HR = 0.175;
  const dome = new THREE.SphereGeometry(HR, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const dent = new THREE.Vector3(Math.sin(0.9) * Math.cos(0.75), Math.sin(0.75), Math.cos(0.9) * Math.cos(0.75)).normalize();
  bump(dome, new THREE.Vector3(), d => -0.045 * Math.exp(-d.distanceToSquared(dent) / 0.03) - 0.02 * Math.exp(-d.distanceToSquared(new THREE.Vector3(-0.7, 0.5, -0.5).normalize()) / 0.02));
  xf(dome, [0, 0, 0], [0, 0, 0], [1.05, 0.88, 1.12]);
  G.helmet = merge([
    dome,
    xf(new THREE.TorusGeometry(HR + 0.01, 0.026, 6, 28), [0, 0.005, 0], [Math.PI / 2, 0, 0], [1.08, 1.17, 0.8]),
    // a short peaked visor at the front
    xf(new THREE.CylinderGeometry(0.15, 0.15, 0.025, 20, 1, false, -0.8, 1.6), [0, 0.0, 0.12], [0.18, 0, 0], [1, 1, 1]),
  ]);
  G.ridge = xf(new THREE.TorusGeometry(HR * 0.97, 0.022, 6, 24, Math.PI * 0.86), [0, 0, 0], [0, Math.PI / 2, 0], [1, 0.88, 1.12]);
  xf(G.ridge, [0, 0, 0], [Math.PI * 0.07, 0, 0]);
  const lampEl = 0.42;
  const lampP = new THREE.Vector3(0, Math.sin(lampEl) * HR * 0.88, Math.cos(lampEl) * HR * 1.12);
  const lampQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, Math.sin(lampEl) / 0.88, Math.cos(lampEl) / 1.12).normalize());
  const lampM = new THREE.Matrix4().compose(lampP, lampQ, new THREE.Vector3(1, 1, 1));
  G.housing = merge([
    new THREE.CylinderGeometry(0.068, 0.058, 0.07, 16, 1).translate(0, 0.02, 0),
    new THREE.TorusGeometry(0.066, 0.014, 6, 16).rotateX(Math.PI / 2).translate(0, 0.055, 0),
  ]).applyMatrix4(lampM);
  G.lamp = xf(new THREE.SphereGeometry(0.056, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.05, 0], [0, 0, 0], [1, 0.55, 1]).applyMatrix4(lampM);
  G.helmetSeat = new THREE.Vector3(0, 0.585, -0.02);
  G.helmetTilt = -0.42;

  // arm (pivot = shoulder, hanging along -Y) ending in a big flat pink spade paw with claws
  G.arm = xf(cap(0.06, 0.07, 3, 10), [0, -0.05, 0]);
  G.paw = xf(sph(1, 12, 8), [0, -0.15, 0.0], [0, 0, 0], [0.105, 0.085, 0.05]);
  G.claws = merge([-1.5, -0.5, 0.5, 1.5].map(i => merge([
    xf(new THREE.ConeGeometry(0.024, 0.11, 7, 1), [0, -0.055, 0]),
    xf(sph(0.024, 7, 3), [0, 0, 0], [0, 0, 0], [1, 0.5, 1]),
  ]).applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(i * 0.046, -0.215 + Math.abs(i) * 0.016, 0.012),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25, 0, i * 0.14)), new THREE.Vector3(1, 1, 1)))));
  // foot (pivot = hip)
  G.leg = xf(cap(0.06, 0.03, 2, 8), [0, -0.03, 0]);
  G.foot = merge([
    xf(sph(0.075, 12, 8), [0, -0.075, 0.04], [0, 0, 0], [1, 0.55, 1.4]),
    ...[-1, 0, 1].map(i => xf(sph(0.022, 8, 6), [i * 0.035, -0.09, 0.14 - Math.abs(i) * 0.015], [0, 0, 0], [1, 0.8, 1.3])),
  ]);
  G.tail = xf(cap(0.03, 0.06, 2, 8), [0, 0.03, 0]);

  // dirt mound: a lumpy clay dome (origin on the ground), with chunky crumbs around the foot
  const mound = new THREE.SphereGeometry(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2);
  bump(mound, new THREE.Vector3(), (d) => 0.07 * Math.sin(d.x * 7.3 + d.z * 2.1) * Math.cos(d.z * 6.1 - d.x) + 0.05 * Math.sin(d.y * 9 + d.x * 5) - 0.04 * d.y * d.y);
  xf(mound, [0, -0.01, 0], [0, 0, 0], [MOUND.x, MOUND.y, MOUND.z]);
  const lumps = [];
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * Math.PI * 2 + 0.3 * Math.sin(i * 3.1), r = 0.94 + 0.08 * Math.sin(i * 5.7);
    const s = 0.065 + 0.025 * Math.sin(i * 2.3);
    lumps.push(xf(sph(1, 7, 5), [Math.sin(a) * MOUND.x * r, s * 0.3, Math.cos(a) * MOUND.z * r], [i, i * 2, 0], [s * 1.2, s * 0.8, s]));
  }
  // a few knobs on top
  for (const [x, z, s] of [[0.12, 0.1, 0.07], [-0.14, -0.05, 0.08], [0.05, -0.2, 0.065], [-0.1, 0.2, 0.06]]) {
    const y = MOUND.y * Math.sqrt(Math.max(0, 1 - (x / MOUND.x) ** 2 - (z / MOUND.z) ** 2)) - s * 0.35;
    lumps.push(xf(sph(1, 7, 5), [x, y, z], [x * 9, 0, z * 7], [s * 1.2, s * 0.8, s]));
  }
  G.mound = merge([mound, ...lumps]);
  G.mound.translate(0, 0, MOUND.cz);
  G.clod = bump(sph(0.04, 8, 6), new THREE.Vector3(), d => 0.012 * Math.sin(d.x * 9 + d.y * 7));
  G.puff = merge([xf(sph(0.06, 8, 6), [0, 0, 0]), xf(sph(0.045, 8, 6), [0.045, 0.03, 0]), xf(sph(0.04, 8, 6), [-0.04, 0.035, 0.01])]);
  G.star = star(0.06);
  return G;
}

// matrix of obj relative to root (walks up the parent chain)
function relMatrix(obj, root, out) {
  obj.updateMatrix(); out.copy(obj.matrix);
  for (let o = obj.parent; o && o !== root; o = o.parent) { o.updateMatrix(); out.premultiply(o.matrix); }
  return out;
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

  const root = new THREE.Group(); root.name = 'mole';
  const sink = group(root);                          // sinks into the ground for setBurrow
  const flip = group(sink, [0, PIVOT, 0]);           // falls onto its back for setCollapsed
  const body = group(flip, [0, -PIVOT, 0]);          // "feet at y=0" coords
  const tilt = group(body, [0, 0.12, 0]);            // waddle / dig pitch about the hips
  const inner = group(tilt, [0, -0.12, 0]);
  mesh(g.fur, m.fur, inner);
  mesh(g.belly, m.belly, inner, null, null, false);
  const tufts = mesh(g.tufts, m.fur, inner, null, null, false);
  const headP = group(inner, [0, 0.4, 0.05]);        // head nods about the neck
  const head = group(headP, [0, -0.4, -0.05]);
  mesh(g.eyes, m.eye, head, null, null, false);
  const pupils = mesh(g.pupils, m.paint, head, null, null, false);
  const lids = mesh(g.lids, m.fur, head, null, null, false);
  const brows = g.browBase.map(() => mesh(g.brow, m.brow, head, null, null, false));
  mesh(g.snout, m.fur, head);
  const nose = mesh(g.nose, m.nose[0], head);
  mesh(g.noseGlint, m.eye, head, null, null, false);
  mesh(g.teeth, m.teeth, head, null, null, false);
  mesh(g.paint, m.paint, head, null, null, false);
  const seat = new THREE.Object3D(); seat.position.copy(g.helmetSeat); seat.rotation.x = g.helmetTilt; head.add(seat);
  // the helmet lives in root space so it can fly off and land beside the knocked-out mole
  const helmet = group(root);
  mesh(g.helmet, m.helmet, helmet);
  mesh(g.ridge, m.helmetDark, helmet, null, null, false);
  mesh(g.housing, m.housing, helmet, null, null, false);
  mesh(g.lamp, m.lamp, helmet, null, null, false);
  const puffs = [0, 1].map(() => mesh(g.puff, m.steam, head, [0, 0, 0], null, false));

  const arms = [-1, 1].map(s => {
    const sh = group(inner, [s * 0.23, 0.33, 0.12]);
    const a = group(sh);
    mesh(g.arm, m.fur, a);
    const pawP = group(a, [0, -0.07, 0]);
    const pw = group(pawP, [0, 0.07, 0]);
    mesh(g.paw, m.paw, pw);
    mesh(g.claws, m.claw, pw, null, null, false);
    return { sh, a, pawP, s };
  });
  const legs = [-1, 1].map(s => {
    const hip = group(inner, [s * 0.13, 0.09, 0.02]);
    const l = group(hip); l.rotation.y = s * 0.3;
    mesh(g.leg, m.fur, l);
    mesh(g.foot, m.paw, l);
    return { hip, s };
  });
  const tail = group(inner, [0, 0.12, -0.25]);
  mesh(g.tail, m.paw, tail, null, [-2.2, 0, 0]);

  const mound = mesh(g.mound, m.dirt, root);
  const clods = [0, 1, 2, 3].map(() => mesh(g.clod, m.clod, root, [0, 0, 0], null, false));
  const stars = [0, 1, 2].map(() => mesh(g.star, m.star, root, [0, 0, 0], null, false));
  const limbs = [...arms.map(a => a.sh), ...legs.map(l => l.hip), tail];

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, burrow: 0, dig: 0, digAmt: 0, t: 0 };
  const flash = makeFlash(root);
  const offPos = new THREE.Vector3(0.43, 0.1, 0.12);
  const offQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0.6, -2.0));

  function apply() {
    const { phase: p, walk: a, panic: pk, angry: ak, rise: rk, t } = S;
    const fk = smooth(S.collapsed), bk = clamp01(S.burrow), bs = smooth(bk);
    const sw = Math.sin(p);
    const flailOn = S.flail * smooth(S.collapsed * 1.5 - 0.3);
    const ft = S.flailT;
    // digging motion: while burrowing in / out, or tunnelling (setDig)
    const mid = Math.sin(Math.PI * bk);
    const digK = Math.max(mid, S.digAmt * (bk > 0.5 ? 1 : 0.7));
    const dp = S.dig + t * 14 * mid;
    // ---- legs: short waddle steps, kick when knocked out
    for (const l of legs) {
      const ph = l.s < 0 ? 0 : Math.PI;
      let rx = -Math.sin(p + ph) * 0.6 * a + Math.sin(t * 30 + ph) * 0.8 * pk;
      const lift = Math.max(0, Math.cos(p + ph)) * 0.04 * a;
      rx = lerp(rx, -0.6 + Math.sin(ft * 19 + ph) * 0.7, flailOn);
      l.hip.rotation.set(rx, 0, l.s * (0.2 * flailOn + Math.sin(ft * 13 + ph) * 0.2 * flailOn));
      l.hip.position.y = 0.09 + lift;
    }
    // ---- arms: held out front like spades; swim-scoop when digging; wave up when panicking/rising
    for (const ar of arms) {
      const s = ar.s, ph = s < 0 ? 0 : Math.PI;
      let rx = -0.75 + Math.sin(p + ph) * 0.35 * a, rz = s * 0.55, ry = -s * 0.5;
      // scoop: big alternating paddling strokes
      const sc = Math.sin(dp * 1.0 + ph);
      rx = lerp(rx, -1.2 + sc * 0.7, digK);
      rz = lerp(rz, s * (0.75 + Math.cos(dp + ph) * 0.25), digK);
      // panic: flap both paws over the head
      rx = lerp(rx, -2.4 + Math.sin(t * 24 + ph) * 0.5, pk);
      rz = lerp(rz, s * 0.5, pk);
      // rise: claws reaching up high, clawing at the air
      rx = lerp(rx, -2.8 + Math.sin(t * 9 + ph) * 0.35, rk);
      rz = lerp(rz, s * 0.3, rk);
      // knocked out: splayed out, twitching
      rx = lerp(rx, -1.4 + Math.sin(ft * 17 + ph) * 0.35, flailOn > 0 ? flailOn : fk * 0.8);
      rz = lerp(rz, s * 1.2, fk);
      ar.a.rotation.set(rx, ry * (1 - fk), rz, 'XZY');
      ar.pawP.rotation.set(0.3 - 0.3 * rk, s * 0.2, Math.sin(t * 11 + ph) * 0.15 * rk);
    }
    // ---- body: waddle; leans forward while digging; leans back when rising
    tilt.rotation.z = Math.sin(p) * 0.1 * a + Math.sin(t * 29) * 0.05 * pk + Math.sin(dp * 0.5) * 0.08 * digK;
    tilt.rotation.x = Math.cos(p * 2) * 0.03 * a + 0.35 * mid - 0.18 * rk + Math.sin(t * 2.2) * 0.015;
    inner.position.y = -0.12 + Math.abs(sw) * 0.03 * a + Math.abs(Math.sin(t * 24)) * 0.03 * pk;
    tilt.scale.set(1 + 0.03 * Math.sin(p * 2) * a, 1 - 0.04 * Math.sin(p * 2) * a, 1);
    headP.rotation.x = -0.15 * rk + Math.sin(p * 2) * 0.04 * a + 0.12 * ak - 0.25 * fk;
    headP.rotation.y = Math.sin(t * 13) * 0.15 * pk + Math.sin(ft * 9) * 0.2 * flailOn;
    // ---- face: bushy brows crash down with anger, nose reddens, steam puffs out of the ears
    const fury = 0.55 + 0.45 * ak;
    brows.forEach((b, i) => {
      const base = g.browBase[i], s = base.s;
      _q.setFromAxisAngle(_z, s * (0.3 + 0.3 * fury) - s * 0.65 * pk - s * 0.4 * fk);
      b.quaternion.copy(base.q).multiply(_q);
      _v.set(0, -0.016 * ak + 0.035 * pk + 0.02 * fk, 0.004).applyQuaternion(base.q);
      b.position.copy(base.p).add(_v);
    });
    lids.position.set(0, 0.022 * pk - 0.014 * fk, -0.018 * pk);
    pupils.scale.setScalar(1 - 0.45 * pk);
    nose.material = flash.inst(m.nose[Math.round(ak * (RED_STEPS - 1))]);
    nose.scale.setScalar(1 + Math.sin(t * 10) * 0.04 * ak);
    puffs.forEach((pf, i) => {
      const life = ((t * 1.5 + i / 2) % 1), side = i ? 1 : -1;
      pf.visible = ak > 0.05 && bk < 0.4;
      pf.position.set(side * (0.2 + life * 0.18), 0.5 + life * 0.14, 0.02 - life * 0.04);
      pf.scale.setScalar((0.5 + life * 1.0) * Math.min(1, (1 - life) * 3) * ak);
    });
    tail.rotation.y = Math.sin(p * 2) * 0.5 * a + Math.sin(ft * 15) * 0.6 * flailOn;
    // ---- knocked out on its back (head toward -Z), with a bounce
    flip.rotation.x = -Math.PI / 2 * fk;
    flip.position.set(0, lerp(PIVOT, 0.255, fk) + Math.sin(Math.PI * fk) * 0.3 + Math.sin(ft * 21) * 0.01 * flailOn, 0.1 * fk);
    flip.rotation.z = Math.sin(ft * 8) * 0.05 * flailOn;
    // ---- burrow: sink into the clay mound, which swells up around it and wobbles while tunnelling
    sink.position.y = -SINK * bs;
    sink.rotation.x = -0.12 * bs;
    sink.position.z = -0.04 * bs;
    seat.position.y = g.helmetSeat.y + 0.07 * bs;   // (head is buried) helmet pokes up out of the mound
    const wob = S.digAmt * bs;
    mound.visible = bk > 0.005;
    const grow = smooth(bk * 1.25);
    mound.scale.set(
      lerp(0.55, 1, grow) * (1 + Math.sin(S.dig * 2) * 0.05 * wob),
      Math.max(0.01, grow) * (1 + Math.abs(Math.sin(S.dig)) * 0.12 * wob + Math.sin(t * 20) * 0.04 * mid),
      lerp(0.55, 1, grow) * (1 - Math.sin(S.dig * 2) * 0.04 * wob));
    mound.rotation.set(Math.sin(S.dig * 2 + 1) * 0.06 * wob, 0, Math.sin(S.dig) * 0.07 * wob);
    for (const o of limbs) o.visible = bk < 0.97;
    // flying dirt clods while it digs in / out or tunnels
    const spray = Math.max(mid, wob);
    clods.forEach((c, i) => {
      const life = ((t * 1.7 + i / clods.length) % 1);
      const ang = i * 2.1 + Math.floor(t * 1.7 + i / clods.length) * 1.3;
      c.visible = spray > 0.05;
      const r = 0.22 + life * 0.35;
      c.position.set(Math.sin(ang) * r, MOUND.y * grow * 0.7 + Math.sin(Math.PI * life) * 0.42, MOUND.cz + Math.cos(ang) * r * 0.9 - 0.1);
      c.rotation.set(t * 7 + i, t * 5, 0);
      c.scale.setScalar(Math.max(0.01, spray * Math.min(1, (1 - life) * 4) * (0.8 + 0.4 * (i % 2))));
    });
    // ---- helmet: sits on the head; flies off and lands upside down beside it when knocked out
    relMatrix(seat, root, _m).decompose(_v, _q, _s);
    const hk = smooth(S.collapsed * 1.35);
    _v2.copy(offPos); _v2.y += Math.sin(Math.PI * hk) * 0.55;
    helmet.position.copy(_v).lerp(_v2, hk);
    _q2.copy(offQ);
    if (flailOn > 0) _q2.multiply(_q3.setFromAxisAngle(_z, Math.sin(ft * 5) * 0.12 * flailOn));
    helmet.quaternion.copy(_q).slerp(_q2, hk);
    tufts.visible = hk > 0.3;
    tufts.scale.set(1, Math.max(0.01, smooth((hk - 0.3) / 0.5)), 1);
    // dizzy stars circling over the knocked-out mole
    stars.forEach((st, i) => {
      st.visible = fk > 0.6;
      const a2 = t * 3 + i * Math.PI * 2 / 3;
      st.position.set(Math.cos(a2) * 0.3, 0.62 + Math.sin(a2 * 2) * 0.03, -0.12 + Math.sin(a2) * 0.22);
      st.rotation.set(0, t * 4 + i, 0);
      st.scale.setScalar(fk > 0.6 ? smooth((fk - 0.6) / 0.4) : 0.01);
    });
  }
  apply();

  return {
    root,
    height: HEIGHT,
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    // 0 = standing above ground, 1 = tunnelling: only the dirt mound + helmet lamp show
    setBurrow(k) { S.burrow = clamp01(k); apply(); },
    get burrow() { return S.burrow; },
    // phase (radians, keep increasing while it moves): wobbles the mound / scoops the paws.
    // amount (default 1) fades the effect; setDig(null) stops it.
    setDig(phase, amount = 1) { if (phase == null) S.digAmt = 0; else { S.dig = phase; S.digAmt = clamp01(amount); } apply(); },
    // knocked out on its back, helmet beside it, stars; setFlail(t) twitches the legs
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    // 1 = climbing out (claws up high), 0 = normal
    setRise(k) { S.rise = clamp01(k); apply(); },
    setFlash(k) { flash.set(k); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g && g.isBufferGeometry && g.dispose());
  if (M) Object.values(M).flat().forEach(m => m.dispose());
  G = M = null;
}
