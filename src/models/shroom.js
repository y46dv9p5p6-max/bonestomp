// "Grumpshroom": an angry walking toadstool toy (~1.0 tall), cheap glossy plastic. A lumpy,
// wavy orange cap with irregular cream warts, tipped back like a grumpy hat, a frilly peach gill
// skirt underneath, a chunky cream barrel body with tiny nub arms and blue stubby shoes, a
// furious face with a huge open frown and one snaggle tooth. When stomped it splits into two
// minis: build({ mini: true }) is a ~0.5 tall coral-pink variant with bigger eyes.
// Geometry and materials are shared by all instances (module-level cache).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 1.0, MINI = 0.5;
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

const STEM_TOP = 0.7;
const FACE = new THREE.Vector3(0, 0.47, 0.27);   // face anchor (eyes/brows/mouth scale around it)

// ------------------------------------------------------------------ shared materials
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

// per-instance hit flash: materials stay shared until this instance first flashes, then it gets
// its own clones (same shader program, no recompile) whose white emissive follows k
function makeFlash(root) {
  const own = new Map();
  let k = 0, on = false;
  const inst = mat => {
    if (!on || !mat.emissive) return mat;
    let c = own.get(mat);
    if (!c) { c = mat.clone(); c.emissive.set(0xffffff); c.emissiveIntensity = k; own.set(mat, c); }
    return c;
  };
  return {
    inst,
    set(v) {
      k = clamp01(v);
      if (!on && k <= 0) return;
      if (!on) { on = true; root.traverse(o => { if (o.isMesh) o.material = inst(o.material); }); }
      own.forEach(c => { c.emissiveIntensity = k * 0.95; });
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
  M = {
    cap: plastic(0xff7414, { roughness: 0.32 }),
    capMini: plastic(0xff4f8e, { roughness: 0.32 }),
    wart: plastic(0xfff4d8, { roughness: 0.4 }),
    gill: plastic(0xffc48c, { roughness: 0.45, side: THREE.DoubleSide }),
    gillMini: plastic(0xffd0e0, { roughness: 0.45, side: THREE.DoubleSide }),
    stem: plastic(0xfff0cf, { roughness: 0.4 }),
    shoe: plastic(0x3f55d8, { roughness: 0.32 }),
    shoeMini: plastic(0x7a3fe0, { roughness: 0.32 }),
    eye: plastic(0xffffff, { roughness: 0.25, clearcoat: 0.9 }),
    paint: plastic(0x1c0f0a, { roughness: 0.42, clearcoat: 0.4 }),
    mouth: plastic(0x5a1410, { roughness: 0.4, clearcoat: 0.5 }),
    brow: plastic(0x3a1a0c, { roughness: 0.45, clearcoat: 0.4 }),
    tooth: plastic(0xffffff, { roughness: 0.28 }),
    blush: plastic(0xff3d4f, { roughness: 0.4 }),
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
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // chunky barrel body (bottom to top so the lathe faces outward)
  const stemR = [[0, 0.12], [0.16, 0.12], [0.22, 0.15], [0.262, 0.22], [0.284, 0.33], [0.282, 0.45], [0.264, 0.56], [0.228, 0.645], [0.16, STEM_TOP], [0, STEM_TOP + 0.01]];
  G.stem = lathe(stemR, 22);
  const stemRadius = y => {
    for (let i = 1; i < stemR.length; i++) if (stemR[i][1] >= y) {
      const [r0, y0] = stemR[i - 1], [r1, y1] = stemR[i];
      return lerp(r0, r1, (y - y0) / Math.max(1e-6, y1 - y0));
    }
    return 0.15;
  };
  // lumpy wavy cap (cap-local, origin at the stem top), profile from the underside lip to the top
  const capP = [[0.33, -0.02], [0.385, -0.018], [0.418, 0.01], [0.43, 0.05], [0.416, 0.11], [0.378, 0.18], [0.315, 0.245], [0.225, 0.3], [0.117, 0.332], [0, 0.34]];
  G.cap = lathe(capP, 40).rotateY(Math.PI);   // seam at the back
  const lump = (phi, k) => 0.04 * Math.sin(3 * phi + 1.3) + 0.022 * Math.sin(5 * phi + 0.4) + 0.016 * Math.sin(8 * phi + 2.1) * k;
  const capY = (phi, k) => 0.032 * Math.sin(4 * phi + 0.7) * k * k * k;   // wavy rim, flat centre
  const pa = G.cap.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    const r = Math.hypot(x, z), phi = Math.atan2(x, z), k = r / 0.43;
    const s = 1 + lump(phi, k) * k;
    pa.setXYZ(i, x * s, y + capY(phi, k) + 0.02 * Math.sin(2 * phi) * (1 - k), z * s);
  }
  G.cap.deleteAttribute('uv'); G.cap.deleteAttribute('normal');
  G.cap = mergeVertices(G.cap);   // weld the lathe seam so it shades smoothly
  G.cap.computeVertexNormals();
  // gill skirt: a ribbed cone under the cap whose outer edge is a scalloped frill
  G.gill = new THREE.CylinderGeometry(0.41, 0.15, 0.07, 72, 1, true);
  const pg = G.gill.attributes.position;
  for (let i = 0; i < pg.count; i++) {
    const x = pg.getX(i), y = pg.getY(i), z = pg.getZ(i);
    const phi = Math.atan2(x, z), outer = y > 0;
    const k = outer ? 1 : 0.15;
    const s = (1 + lump(phi, 1) * k) * (1 + 0.045 * Math.abs(Math.sin(9 * phi)) * k);
    pg.setXYZ(i, x * s, y - 0.035 + (outer ? capY(phi, 1) - 0.022 - 0.016 * Math.abs(Math.sin(11 * phi)) : 0), z * s);
  }
  G.gill.computeVertexNormals();
  // cream warts of irregular sizes, set into the cap surface
  const warts = [];
  const W = [[0.1, 0.4, 0.085, 0.3], [0.62, 0.35, 0.07, 1.2], [0.68, 2.25, 0.062, 0.2], [0.82, -0.85, 0.074, 2.0], [0.55, -2.3, 0.066, 0.9],
    [1.02, 1.3, 0.05, 1.7], [1.0, 3.3, 0.056, 0.5], [1.06, 0.05, 0.046, 2.4], [0.4, 1.4, 0.05, 1.1], [0.42, -1.2, 0.042, 0.1], [1.12, -1.7, 0.042, 1.4]];
  for (const [th, phi, sz, rot] of W) {
    const r = Math.sin(th), k = r;
    const d = new THREE.Vector3(Math.sin(phi) * r * 0.425 * (1 + lump(phi, k) * k), Math.cos(th) * 0.33 + capY(phi, k) + 0.01, Math.cos(phi) * r * 0.425 * (1 + lump(phi, k) * k));
    const n = new THREE.Vector3(Math.sin(phi) * r / 0.425, Math.cos(th) / 0.33, Math.cos(phi) * r / 0.425).normalize();
    const w = xf(sph(sz, 10, 6), [0, 0, 0], [0, rot, 0], [1.15, 0.5, 0.85]);
    w.applyMatrix4(new THREE.Matrix4().compose(d.addScaledVector(n, -0.008), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), new THREE.Vector3(1, 1, 1)));
    warts.push(w);
  }
  G.warts = merge(warts);

  // face on the barrel at angle az (0 = front) and height y; local +Z = out of the surface
  const place = (az, y, lift = 0) => {
    const r = stemRadius(y) + lift;
    const p = new THREE.Vector3(Math.sin(az) * r, y, Math.cos(az) * r);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), az);
    return { p, q, m: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)) };
  };
  const on = (geo, az, y, lift, local) => { if (local) xf(geo, ...local); return geo.applyMatrix4(place(az, y, lift).m).translate(-FACE.x, -FACE.y, -FACE.z); };
  const EYE = { az: 0.36, y: 0.53 };
  G.eyes = merge([-1, 1].map(s => on(sph(0.106, 16, 12), s * EYE.az, EYE.y, -0.035, [[0, 0, 0], [0, 0, 0], [1, 1.18, 0.58]])));
  G.pupils = merge([-1, 1].map(s => on(sph(0.056, 12, 8), s * (EYE.az - 0.1), EYE.y - 0.02, 0.022, [[0, 0, 0], [0, 0, 0], [1, 1.12, 0.42]])));
  G.glints = merge([-1, 1].map(s => on(sph(0.015, 8, 6), s * (EYE.az - 0.07), EYE.y + 0.012, 0.036, [[0, 0, 0], [0, 0, 0], [1, 1, 0.5]])));
  G.lids = merge([-1, 1].map(s => on(new THREE.SphereGeometry(0.114, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), s * EYE.az, EYE.y, -0.035,
    [[0, 0.012, 0], [-0.05, 0, s * 0.45], [1, 1.18, 0.66]])));
  G.brow = rbox(0.19, 0.066, 0.075, 0.028, 3);
  G.browBase = [-1, 1].map(s => {
    const pl = place(s * 0.32, 0.625, 0.03);
    return { p: pl.p.sub(FACE), q: pl.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.4)), s };
  });
  // huge open frown (a dark arch) with a fat lower lip line and one snaggle tooth poking up
  // the frown is a thick arch (corners pulled way down), bent around the barrel
  const MW = 0.15, MH = 0.11;
  const ms = new THREE.Shape();
  for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; ms[i ? 'lineTo' : 'moveTo'](-Math.cos(a) * MW, Math.sin(a) * MH - 0.02); }
  for (let i = 16; i >= 0; i--) { const a = Math.PI * i / 16; ms.lineTo(-Math.cos(a) * MW * 0.86, Math.sin(a) * MH * 0.22 - 0.016); }
  const mouthGeo = new THREE.ExtrudeGeometry(ms, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 4 });
  const bend = (geo, R) => {   // wrap a flat (XY, +Z out) feature around a cylinder of radius R
    const pp = geo.attributes.position;
    for (let i = 0; i < pp.count; i++) { const x = pp.getX(i); pp.setZ(i, pp.getZ(i) + Math.sqrt(Math.max(0, R * R - x * x)) - R); }
    geo.computeVertexNormals(); return geo;
  };
  G.mouth = on(bend(mouthGeo, stemRadius(0.31)), 0, 0.3, -0.02);
  G.tooth = on(merge([xf(new THREE.ConeGeometry(0.032, 0.085, 8, 1), [0, 0.042, 0]), xf(sph(0.032, 8, 4), [0, 0, 0], [0, 0, 0], [1, 0.4, 1])]),
    0.19, 0.318, 0.03, [[0, 0, 0], [0, 0, -0.22]]);
  G.cheeks = merge([-1, 1].map(s => on(sph(0.055, 10, 6), s * 0.62, 0.37, -0.012, [[0, 0, 0], [0, 0, 0], [1.2, 0.75, 0.35]])));
  // tiny nub arms with round fists (pivot at the shoulder)
  G.arm = merge([xf(cap(0.042, 0.07, 2, 8), [0, -0.05, 0]), xf(sph(0.055, 10, 8), [0, -0.11, 0.01])]);
  // stubby leg with a chunky round shoe (pivot at hip)
  G.leg = xf(cap(0.06, 0.05, 2, 8), [0, -0.05, 0]);
  G.shoe = merge([xf(sph(0.09, 14, 8), [0, -0.105, 0.045], [0, 0, 0], [1, 0.62, 1.42]), xf(new THREE.CylinderGeometry(0.085, 0.09, 0.025, 14), [0, -0.13, 0.045], [0, 0, 0], [1, 1, 1.38])]);
  G.puff = merge([xf(sph(0.075, 10, 8), [0, 0, 0]), xf(sph(0.055, 10, 8), [0.06, 0.035, 0]), xf(sph(0.05, 10, 8), [-0.05, 0.045, 0.01])]);
  G.star = (() => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.028 : 0.065;
      i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    return xf(new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 }), [0, 0, -0.01]);
  })();
  G.stemRadius = stemRadius;
  return G;
}

// ------------------------------------------------------------------ build
export function build(opts = {}) {
  const mini = !!opts.mini;
  const m = mats(), g = geos();
  const mesh = (geo, mat, parent, p, r, shadow = true) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = shadow; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group(); root.name = mini ? 'shroom-mini' : 'shroom';
  const size = group(root); size.scale.setScalar(mini ? MINI / HEIGHT : 1);
  const tumble = group(size);                       // leans/tips over (collapse, rise)
  const body = group(tumble);                       // squash & stretch about the feet
  const stemG = group(body);                        // shrinks down when ducking under the cap
  mesh(g.stem, m.stem, stemG);
  const faceP = group(stemG, FACE.toArray());       // counter-scaled so the face never squashes
  const face = group(faceP);
  mesh(g.eyes, m.eye, face);
  const pupils = mesh(g.pupils, m.paint, face, null, null, false);
  const glints = mesh(g.glints, m.eye, face, null, null, false);
  const lids = mesh(g.lids, m.stem, face);
  const brows = g.browBase.map(() => mesh(g.brow, m.brow, face));
  const mouth = mesh(g.mouth, m.mouth, face, null, null, false);
  const tooth = mesh(g.tooth, m.tooth, face, null, null, false);
  const cheeks = mesh(g.cheeks, m.blush, face, null, null, false);
  const arms = [-1, 1].map(s => {
    const sh = group(stemG, [s * 0.265, 0.4, 0.02]);
    mesh(g.arm, m.stem, sh);
    return { sh, s };
  });
  const legs = [-1, 1].map(s => {
    const hip = group(body, [s * 0.11, 0.15, 0]);
    mesh(g.leg, m.stem, hip);
    mesh(g.shoe, mini ? m.shoeMini : m.shoe, hip, null, [0, s * 0.18, 0]);
    return { hip, s };
  });
  const capP = group(body, [0, STEM_TOP - 0.03, -0.05]);   // cap pivot at the stem top
  const capG = group(capP);
  mesh(g.cap, mini ? m.capMini : m.cap, capG);
  mesh(g.gill, mini ? m.gillMini : m.gill, capG);
  mesh(g.warts, m.wart, capG);
  const puffs = [0, 1, 2].map(() => mesh(g.puff, m.steam, size, [0, 0, 0], null, false));
  const stars = [0, 1, 2].map(() => mesh(g.star, m.star, size, [0, 0, 0], null, false));

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, hide: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, squash: 0, t: 0 };
  const flash = makeFlash(root);
  const eyeBoost = mini ? 1.3 : 1;

  function apply() {
    const { phase: p, walk: a, panic: pk, angry: ak, rise: rk, t } = S;
    const hs = smooth(S.hide), ck = smooth(S.collapsed);
    const flailOn = S.flail * smooth(S.collapsed * 1.5 - 0.3);
    const sw = Math.sin(p), stepBounce = Math.abs(Math.cos(p));
    // ---- squash & stretch: walk bounce, stomp pancake, dazed flattening
    const sq = Math.max(S.squash, 0.18 * ck);
    const bounce = (stepBounce - 0.5) * 0.08 * a + Math.sin(t * 30) * 0.03 * pk;
    const sy = (1 - 0.8 * sq) * (1 + bounce), sxz = (1 + 0.8 * sq) / Math.sqrt(1 + bounce);
    body.scale.set(sxz, sy, sxz);
    body.position.y = (1 - stepBounce) * 0.04 * a * (1 - sq);
    // ---- duck under the cap: barrel shrinks, cap drops over it, eyes peek out from below
    const st = 1 - 0.68 * hs;
    stemG.scale.set(1 + 0.08 * hs, st, 1 + 0.08 * hs);
    // ---- legs: stompy waddle, frantic when panicking, wiggling when dazed
    for (const l of legs) {
      const ph = l.s < 0 ? 0 : Math.PI;
      let rx = Math.sin(p + ph) * 0.6 * a, rz = -l.s * 0.05;
      let ly = 0.15 + Math.max(0, Math.cos(p + ph)) * 0.05 * a;
      rx = lerp(rx, Math.sin(t * 30 + ph) * 0.9, pk);
      const ft = S.flailT * 19 + ph;
      rx = lerp(rx, Math.sin(ft) * 0.6, flailOn);
      rz = lerp(rz, -l.s * (0.5 + 0.3 * Math.sin(ft * 1.4)), Math.max(flailOn, ck * 0.6));
      l.hip.rotation.set(rx, 0, rz);
      l.hip.position.set(l.s * 0.11, ly, 0);
      l.hip.scale.setScalar(Math.max(0.01, 1 - 0.75 * hs));
    }
    // ---- arms: swing, shake fists when angry, flap when panicking, reach up when climbing out
    for (const r of arms) {
      const ph = r.s < 0 ? Math.PI : 0;
      let rx = Math.sin(p + ph) * 0.7 * a, rz = r.s * 0.35;
      rx = lerp(rx, -1.6 + Math.sin(t * 22 + ph) * 0.35, ak * 0.8 * (1 - pk));
      rz = lerp(rz, r.s * 0.7, ak * 0.6);
      rx = lerp(rx, -2.6 + Math.sin(t * 26 + ph) * 0.4, pk);
      rz = lerp(rz, r.s * (0.9 + Math.sin(t * 26 + ph) * 0.4), pk);
      rx = lerp(rx, -2.8 + Math.sin(t * 13 + ph) * 0.4, rk);
      rz = lerp(rz, r.s * 0.3, rk);
      const ft = S.flailT * 17 + ph;
      rx = lerp(rx, Math.sin(ft) * 1.1, flailOn);
      rz = lerp(rz, r.s * (1.2 + Math.sin(ft * 1.2) * 0.4), Math.max(flailOn, ck * 0.5));
      r.sh.rotation.set(rx, 0, rz);
      r.sh.scale.setScalar(Math.max(0.01, 1 - 0.9 * hs));
    }
    // ---- cap: tipped back like a grumpy hat, jiggles a beat behind the body, drops when ducking
    capP.position.y = (STEM_TOP - 0.03) * st + 0.02 * hs;
    capG.rotation.x = -0.4 * (1 - hs) - 0.1 * pk + Math.sin(p * 2 - 0.9) * 0.06 * a - 0.25 * rk + Math.sin(t * 9) * 0.08 * rk;
    capG.rotation.z = -Math.sin(p - 0.8) * 0.1 * a + Math.sin(t * 34) * 0.05 * pk + Math.sin(t * 40) * 0.015 * ak;
    capG.position.set(0, Math.max(0, -Math.cos(p * 2)) * 0.02 * a, 0);
    const capSq = 1 + 0.06 * hs;
    capG.scale.set(capSq, 1 / capSq, capSq);
    // ---- whole body: lean back when climbing, waddle sway, tip over when dazed
    // dazed: slumps over backwards onto its cap, face up, feet in the air
    tumble.rotation.z = Math.sin(p) * 0.08 * a + 0.12 * ck + Math.sin(S.flailT * 6) * 0.08 * flailOn;
    tumble.rotation.x = -0.2 * rk + 0.08 * pk - 0.95 * ck + Math.sin(S.flailT * 8) * 0.05 * flailOn;
    tumble.position.y = 0.1 * ck + Math.sin(Math.PI * ck) * 0.25;
    // ---- face: never squashed (counter-scale); eyes pop on a stomp
    const pop = 1 + 0.55 * S.squash;
    faceP.position.set(FACE.x, FACE.y, FACE.z + (0.14 * S.squash) / sxz + 0.05 * hs);
    faceP.scale.set(eyeBoost * pop / (sxz * (1 + 0.08 * hs)), eyeBoost * pop / (sy * st), eyeBoost * pop / (sxz * (1 + 0.08 * hs)));
    faceP.position.y = FACE.y + (0.05 * hs + 0.1 * S.squash) / (st * sy);
    mouth.visible = tooth.visible = hs < 0.5;
    const fury = 0.6 + 0.4 * ak;
    brows.forEach((b, i) => {
      const base = g.browBase[i], s = base.s;
      _q.setFromAxisAngle(_z, s * (0.34 + 0.28 * fury) - s * 0.62 * pk - s * 0.5 * ck);
      b.quaternion.copy(base.q).multiply(_q);
      _v.set(0, -0.024 * ak + 0.045 * pk, 0).applyQuaternion(base.q);
      b.position.copy(base.p).add(_v);
      b.visible = S.squash < 0.6;
    });
    // dizzy: pupils roll around in circles; panic: tiny pupils
    lids.position.set(0, 0.022 * (1 - ak) + 0.03 * pk, -0.02 * pk);
    lids.visible = S.squash < 0.35;
    pupils.position.set(Math.cos(t * 9) * 0.025 * ck, Math.sin(t * 9) * 0.025 * ck, 0);
    pupils.position.y += 0.02 * S.squash;
    pupils.scale.setScalar(1 - 0.4 * Math.max(pk, S.squash));
    glints.visible = pk < 0.5 && ck < 0.5;
    mouth.scale.set(1, 1 + 0.35 * ak + 0.5 * pk, 1);
    tooth.position.y = 0.012 * ak;
    cheeks.visible = ak > 0.05;
    cheeks.scale.setScalar(0.6 + 0.4 * ak);
    puffs.forEach((pf, i) => {
      const life = ((t * 0.9 + i / 3) % 1), side = i === 1 ? 0 : (i ? 1 : -1);
      pf.visible = ak > 0.05 && hs < 0.5;
      pf.position.set(side * (0.12 + life * 0.15), 0.98 + life * 0.38, -0.1 - life * 0.06);
      pf.scale.setScalar((0.5 + life * 1.1) * Math.min(1, (1 - life) * 3) * ak);
    });
    stars.forEach((s2, i) => {
      s2.visible = ck > 0.6;
      const a2 = t * 3.2 + i * Math.PI * 2 / 3;
      s2.position.set(Math.cos(a2) * 0.34, 0.78 + Math.sin(a2 * 2) * 0.03, -0.05 + Math.sin(a2) * 0.28);
      s2.rotation.set(0, t * 4 + i, 0);
      s2.scale.setScalar(ck > 0.6 ? smooth((ck - 0.6) / 0.4) : 0.01);
    });
  }
  apply();

  return {
    root,
    height: mini ? MINI : HEIGHT,
    mini,
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    // ducks under its cap (eyes peek out from below the rim)
    setHide(k) { S.hide = clamp01(k); apply(); },
    // dazed: half flattened, tipped over, pupils spinning, stars circling; setFlail(t) wiggles limbs
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    // 1 = clawing out of the ground (arms up, leaning back, cap wobbling), 0 = normal
    setRise(k) { S.rise = clamp01(k); apply(); },
    // stomp pancake: 0 = normal, 1 = flat as a pancake with popping eyes
    setSquash(k) { S.squash = clamp01(k); apply(); },
    setFlash(k) { flash.set(k); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g.isBufferGeometry && g.dispose());
  if (M) Object.values(M).flat().forEach(m => m.dispose());
  G = M = null;
}
