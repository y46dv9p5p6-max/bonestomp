// "Boom Beetle": a round, glossy toy bomb beetle (~0.6 tall without its fuse, ~0.95 long), cheap
// plastic. Its shell is a shiny black cartoon bomb (big white glint, red lacquered rim and seam
// rivets), a fire-engine-red head wears a little steel nozzle cap with a curly rope fuse sticking
// out of it like an antenna. Six stubby black legs with red feet, big angry eyes, a cheeky
// lopsided grin. setFuse(k) lights the fuse: a sparkling flame at the tip, the shell blinks red
// faster and faster, the beetle swells and scrabbles in panic (the game does the explosion).
// Geometry and materials are shared by all instances (module-level cache).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.62;
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// shell ellipsoid centre / radii, head ellipsoid, flip pivot
const C = new THREE.Vector3(0, 0.31, -0.08);
const SH = { x: 0.33, y: 0.29, z: 0.38 };
const COV = 1.78;                      // shell covers polar angle 0..COV (a little past the equator)
const HD = { y: 0.27, z: 0.35, x: 0.18, ry: 0.16, rz: 0.155 };
const NECK = new THREE.Vector3(0, 0.26, 0.24);
const PIVOT = 0.31;

const HOT_STEPS = 6;
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);
const WHITE = new THREE.Color(0xffffff);

// per-instance hit flash: materials stay shared until this instance first flashes, then it gets
// its own clones (same shader program, no recompile) whose emissive blends toward white with k
// (keeping each material's own glow, e.g. the red-hot shell steps)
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
  const black = new THREE.Color(0x1d1c2a), hot = new THREE.Color(0xff2a10);
  M = {
    // shell blinks red while the fuse burns: pre-made glow steps instead of per-instance materials
    shell: Array.from({ length: HOT_STEPS }, (_, i) => {
      const f = i / (HOT_STEPS - 1);
      return plastic(black.clone().lerp(new THREE.Color(0xc81818), f * 0.85), { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, emissive: hot, emissiveIntensity: f * 0.9 });
    }),
    rim: plastic(0xe8202a, { roughness: 0.3 }),
    belly: plastic(0x6a1626, { roughness: 0.4 }),
    head: plastic(0xff3030, { roughness: 0.32 }),
    leg: plastic(0x23222e, { roughness: 0.35 }),
    foot: plastic(0xff4a2a, { roughness: 0.34 }),
    shine: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.2, emissive: 0xffffff, emissiveIntensity: 0.35 }),
    metal: plastic(0xb9c2cf, { roughness: 0.25, metalness: 0.6, clearcoat: 0.5 }),
    rope: plastic(0xffffff, { roughness: 0.55, clearcoat: 0.2, vertexColors: true }),
    char: plastic(0x2a1a12, { roughness: 0.6, clearcoat: 0.2 }),
    eye: plastic(0xfbf8ee, { roughness: 0.25, clearcoat: 0.9 }),
    paint: plastic(0x14101a, { roughness: 0.4, clearcoat: 0.5 }),
    teeth: plastic(0xfffbea, { roughness: 0.3 }),
    tongue: plastic(0xff7a9a, { roughness: 0.35 }),
    sparkCore: new THREE.MeshBasicMaterial({ color: 0xfffbd0 }),
    sparkRay: new THREE.MeshBasicMaterial({ color: 0xffb81c }),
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
// point + normal on the shell ellipsoid in unit direction d
function onShell(geo, d, lift = 0, up = new THREE.Vector3(0, 1, 0)) {
  d = d.clone().normalize();
  const p = new THREE.Vector3(d.x * SH.x, d.y * SH.y, d.z * SH.z).add(C);
  const n = new THREE.Vector3(d.x / SH.x, d.y / SH.y, d.z / SH.z).normalize();
  p.addScaledVector(n, lift);
  return geo.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(up, n), new THREE.Vector3(1, 1, 1)));
}

let G = null;
function geos() {
  if (G) return G;
  G = {};
  G.shell = xf(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, COV), C.toArray(), [0, 0, 0], [SH.x, SH.y, SH.z]);
  const rr = Math.sin(COV), ry = Math.cos(COV);
  // red lacquered rim along the shell edge + a seam down the middle with rivets
  const seamPts = [];
  for (let a = -0.25; a <= Math.PI + 0.001; a += Math.PI / 24) {
    const d = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
    if (a > Math.PI * 0.9) break;
    seamPts.push(new THREE.Vector3(0, d.y * SH.y, d.z * SH.z).add(C).add(new THREE.Vector3(0, d.y, d.z).multiplyScalar(0.004)));
  }
  const rivets = [];
  for (const a of [0.05, 0.5, 0.95, 1.4]) for (const s of [-1, 1]) {
    rivets.push(onShell(xf(sph(0.026, 8, 5), [0, 0, 0], [0, 0, 0], [1, 0.5, 1]), new THREE.Vector3(s * 0.16, Math.sin(a), Math.cos(a)), 0.0));
  }
  G.rim = merge([
    xf(new THREE.TorusGeometry(1, 0.045, 7, 32), [0, 0, 0], [Math.PI / 2, 0, 0], [SH.x * rr + 0.005, SH.z * rr + 0.005, 1]).translate(C.x, C.y + ry * SH.y, C.z),
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 24, 0.018, 5, false),
  ]);
  G.rivets = merge(rivets);
  // big white "cartoon bomb" glint (+ a small dot) on the upper left of the shell
  G.shine = merge([
    onShell(xf(sph(1, 14, 6), [0, 0, 0], [0, 0.5, 0], [0.085, 0.012, 0.045]), new THREE.Vector3(-0.5, 0.78, 0.25), 0.002),
    onShell(xf(sph(0.022, 8, 4), [0, 0, 0], [0, 0, 0], [1, 0.3, 1]), new THREE.Vector3(-0.28, 0.85, 0.55), 0.002),
  ]);
  G.belly = xf(sph(1, 18, 8), [0, 0.2, -0.06], [0, 0, 0], [0.27, 0.1, 0.33]);

  // head (in "neck" space: origin at NECK)
  const hc = new THREE.Vector3(0, HD.y - NECK.y, HD.z - NECK.z);
  G.head = xf(sph(1, 20, 14), hc.toArray(), [0, 0, 0], [HD.x, HD.ry, HD.rz]);
  const place = (az, el, lift = 0) => {
    const d = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const p = new THREE.Vector3(d.x * HD.x, d.y * HD.ry, d.z * HD.rz).add(hc);
    const n = new THREE.Vector3(d.x / HD.x, d.y / HD.ry, d.z / HD.rz).normalize();
    p.addScaledVector(n, lift);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    return { p, q, m: new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)) };
  };
  const on = (geo, az, el, lift, local) => { if (local) xf(geo, ...local); return geo.applyMatrix4(place(az, el, lift).m); };
  const EYE = { az: 0.4, el: 0.24 };
  G.eyes = merge([-1, 1].map(s => on(sph(0.074, 14, 9), s * EYE.az, EYE.el, -0.024, [[0, 0, 0], [0, 0, 0], [0.95, 1.15, 0.6]])));
  G.pupils = merge([-1, 1].map(s => on(sph(0.036, 12, 8), s * (EYE.az - 0.1), EYE.el - 0.05, 0.018, [[0, 0, 0], [0, 0, 0], [1, 1.15, 0.45]])));
  G.glints = merge([-1, 1].map(s => on(sph(0.012, 8, 6), s * (EYE.az - 0.07), EYE.el - 0.01, 0.03, [[0, 0, 0], [0, 0, 0], [1, 1, 0.5]])));
  G.lids = merge([-1, 1].map(s => on(new THREE.SphereGeometry(0.08, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), s * EYE.az, EYE.el, -0.024,
    [[0, 0.012, 0], [0.3, 0, s * 0.5], [0.97, 1.15, 0.68]])));
  G.brow = rbox(0.13, 0.045, 0.05, 0.02, 2);
  G.browBase = [-1, 1].map(s => { const pl = place(s * 0.36, 0.6, 0.016); return { p: pl.p, q: pl.q, s }; });
  // cheeky lopsided grin: dark mouth crescent with a white teeth strip and a pink tongue,
  // one corner hitched higher than the other
  const grin = (r, tube, arc) => new THREE.TorusGeometry(r, tube, 6, 18, arc).rotateZ(Math.PI + (Math.PI - arc) / 2);
  const mouthM = place(0.04, -0.3, -0.01);
  const mouthLocal = new THREE.Matrix4().compose(new THREE.Vector3(0, 0.035, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.16)), new THREE.Vector3(1.25, 0.95, 1));
  G.mouth = merge([
    xf(grin(0.062, 0.026, Math.PI * 0.95), [0, 0, 0], [0, 0, 0], [1, 1, 0.6]),
    xf(sph(0.012, 6, 4), [-0.083, 0.03, 0.0]),     // dimple
  ]).applyMatrix4(mouthLocal).applyMatrix4(mouthM.m);
  G.teeth = xf(grin(0.068, 0.012, Math.PI * 0.62), [0, 0.012, 0.012], [0, 0, 0], [1, 1, 0.6]).applyMatrix4(mouthLocal).applyMatrix4(mouthM.m);
  G.tongue = xf(sph(0.028, 10, 6), [0.018, -0.055, 0.014], [0, 0, 0], [1.2, 0.6, 0.5]).applyMatrix4(mouthLocal).applyMatrix4(mouthM.m);
  // little steel nozzle cap on the head; the fuse comes out of it
  const capTop = place(0, 1.25, 0);
  const capM = new THREE.Matrix4().compose(capTop.p, new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0)), new THREE.Vector3(1, 1, 1));
  G.cap = merge([
    new THREE.CylinderGeometry(0.05, 0.06, 0.07, 14, 1).translate(0, 0.02, 0),
    new THREE.TorusGeometry(0.052, 0.014, 6, 14).rotateX(Math.PI / 2).translate(0, 0.055, 0),
  ]).applyMatrix4(capM);
  G.fuseBase = new THREE.Vector3(0, 0.06, 0).applyMatrix4(capM);
  // curly rope fuse (corkscrew), origin at its base; twisted two-tone rope via vertex colours
  const pts = [];
  const turns = 1.75, N = 48;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const th = u * turns * Math.PI * 2;
    const r = 0.055 * smooth(u * 4) * (1 - 0.2 * u);
    pts.push(new THREE.Vector3(Math.sin(th) * r, 0.3 * u + 0.02 * smooth(u * 4), (Math.cos(th) - 1) * r * 0.9 - 0.03 * u));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const TS = 48, RS = 7;
  const fuse = new THREE.TubeGeometry(curve, TS, 0.021, RS, false);
  const col = new Float32Array(fuse.attributes.position.count * 3);
  const light = new THREE.Color(0xf2cf8a), darkC = new THREE.Color(0xa8763a);
  for (let i = 0; i <= TS; i++) for (let j = 0; j <= RS; j++) {
    const k = i * (RS + 1) + j;
    const stripe = (Math.floor(i * 0.5 + j * 0.6) % 2) ? light : darkC;
    stripe.toArray(col, k * 3);
  }
  fuse.setAttribute('color', new THREE.BufferAttribute(col, 3));
  G.fuse = fuse;
  G.fuseTip = curve.getPoint(1);
  G.tip = sph(0.025, 8, 6);
  // spark: bright core + a spiky burst of rays
  G.sparkCore = merge([sph(0.042, 10, 8)]);
  const rays = [];
  for (let i = 0; i < 10; i++) {
    const d = new THREE.Vector3(Math.sin(i * 2.4) * Math.cos(i * 1.3), Math.cos(i * 2.4) * 0.8 + 0.3, Math.sin(i * 1.3) * Math.sin(i * 2.4)).normalize();
    const L = 0.1 + 0.06 * (i % 3) / 2;
    rays.push(new THREE.ConeGeometry(0.02, L, 4, 1).translate(0, L / 2 + 0.02, 0)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)));
  }
  G.sparkRays = merge(rays);
  // stubby leg (pivot = hip, hanging along -Y) with a round red foot
  G.leg = xf(cap(0.034, 0.075, 2, 8), [0, -0.055, 0]);
  G.foot = xf(sph(0.045, 10, 8), [0, -0.12, 0.012], [0, 0, 0], [1, 0.75, 1.2]);
  G.puff = merge([xf(sph(0.06, 8, 6), [0, 0, 0]), xf(sph(0.045, 8, 6), [0.045, 0.03, 0]), xf(sph(0.04, 8, 6), [-0.04, 0.035, 0.01])]);
  G.star = (() => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.026 : 0.06;
      i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    return xf(new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 }), [0, 0, -0.01]);
  })();
  return G;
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

  const root = new THREE.Group(); root.name = 'beetle';
  const flip = group(root, [0, PIVOT, 0]);           // rolls onto its back for setCollapsed
  const body = group(flip, [0, -PIVOT, 0]);          // "feet at y=0" coords
  const tilt = group(body, C.toArray());             // waddle / swell about the shell centre
  const inner = group(tilt, [-C.x, -C.y, -C.z]);
  const shell = mesh(g.shell, m.shell[0], inner);
  mesh(g.rim, m.rim, inner);
  mesh(g.shine, m.shine, inner, null, null, false);
  mesh(g.rivets, m.metal, inner, null, null, false);
  mesh(g.belly, m.belly, inner);
  const neck = group(inner, NECK.toArray());
  mesh(g.head, m.head, neck);
  mesh(g.eyes, m.eye, neck, null, null, false);
  const pupils = mesh(g.pupils, m.paint, neck, null, null, false);
  const glints = mesh(g.glints, m.eye, neck, null, null, false);
  const lids = mesh(g.lids, m.head, neck, null, null, false);
  const brows = g.browBase.map(() => mesh(g.brow, m.paint, neck, null, null, false));
  const mouthG = group(neck);
  mesh(g.mouth, m.paint, mouthG, null, null, false);
  mesh(g.teeth, m.teeth, mouthG, null, null, false);
  mesh(g.tongue, m.tongue, mouthG, null, null, false);
  mesh(g.cap, m.metal, neck);
  const fuseG = group(neck, g.fuseBase.toArray());
  mesh(g.fuse, m.rope, fuseG);
  const tip = mesh(g.tip, m.char, fuseG, g.fuseTip.toArray(), null, false);
  const spark = group(fuseG, g.fuseTip.toArray());
  const core = mesh(g.sparkCore, m.sparkCore, spark, null, null, false);
  const rays = mesh(g.sparkRays, m.sparkRay, spark, null, null, false);
  const puffs = [0, 1].map(() => mesh(g.puff, m.steam, neck, [0, 0, 0], null, false));
  const stars = [0, 1, 2].map(() => mesh(g.star, m.star, root, [0, 0, 0], null, false));

  // legs: [x, z, side, row] (row 0 = front)
  const legs = [];
  [0.12, -0.08, -0.27].forEach((z, row) => [-1, 1].forEach(s => {
    const hip = group(inner, [s * 0.2, 0.17, z]);
    const l = group(hip);
    l.rotation.set(0, s * (row === 0 ? 0.5 : row === 2 ? -0.5 : 0), s * 0.45);
    mesh(g.leg, m.leg, l);
    mesh(g.foot, m.foot, l);
    legs.push({ hip, s, row, z });
  }));

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, fuse: 0, blink: 0, t: 0, lastT: null };
  const flash = makeFlash(root);

  function apply() {
    const { phase: p, walk: a, angry: ak, rise: rk, t } = S;
    const fz = S.fuse, lit = fz > 0;
    const pk = Math.max(S.panic, lit ? 0.6 + 0.4 * fz : 0);      // a lit fuse = PANIC
    const fk = smooth(S.collapsed);
    const flailOn = S.flail * smooth(S.collapsed * 1.5 - 0.3);
    const ft = S.flailT;
    // ---- legs: tripod gait (front+back of one side with the middle of the other)
    for (const l of legs) {
      const ph = ((l.row === 1) === (l.s < 0)) ? 0 : Math.PI;
      let rx = -Math.sin(p + ph) * 0.6 * a, lift = Math.max(0, Math.cos(p + ph)) * 0.035 * a;
      rx = lerp(rx, Math.sin(t * 34 + ph + l.row) * 0.9, pk);
      lift = lerp(lift, Math.max(0, Math.cos(t * 34 + ph + l.row)) * 0.04, pk);
      if (l.row === 0) { rx = lerp(rx, -1.3 + Math.sin(t * 14 + ph) * 0.5, rk); lift = lerp(lift, 0.04, rk); }
      const fl = ft * 20 + ph + l.row * 1.7;
      rx = lerp(rx, Math.sin(fl) * 0.8, flailOn);
      const rz = l.s * (0.4 + Math.sin(fl * 1.3) * 0.35) * flailOn;
      l.hip.rotation.set(rx, 0, rz);
      l.hip.position.y = 0.17 + lift;
    }
    // ---- body: bouncy waddle, swells while the fuse burns, nose up when climbing out
    const swell = 1 + 0.1 * fz + Math.max(0, Math.sin(S.blink * Math.PI * 2)) * 0.04 * fz;
    tilt.scale.set(swell * (1 + Math.sin(p * 2) * 0.02 * a), swell * (1 - Math.sin(p * 2) * 0.03 * a), swell);
    tilt.rotation.z = Math.sin(p) * 0.06 * a + Math.sin(t * 37) * 0.05 * pk;
    tilt.rotation.x = -0.4 * rk + Math.cos(p * 2) * 0.03 * a + Math.sin(t * 2.3) * 0.012;
    inner.position.y = -C.y + Math.abs(Math.sin(p)) * 0.03 * a + Math.abs(Math.sin(t * 30)) * 0.025 * pk;
    // ---- shell blinks red, faster as the fuse burns down
    const pulse = lit ? Math.pow(0.5 + 0.5 * Math.sin(S.blink * Math.PI * 2), 2) * (0.45 + 0.55 * fz) : 0;
    shell.material = flash.inst(m.shell[Math.round(pulse * (HOT_STEPS - 1))]);
    // ---- head: bobs; counter-rolls when flipped so the face (and fuse) stay upright
    neck.rotation.x = Math.sin(p * 2) * 0.05 * a - 0.12 * pk - 0.2 * rk + 0.35 * fk;
    neck.rotation.y = Math.sin(p) * 0.08 * a + Math.sin(t * 15) * 0.14 * pk + Math.sin(ft * 9) * 0.25 * flailOn;
    neck.rotation.z = -Math.PI * fk;
    neck.position.set(0, NECK.y - 0.05 * fk, NECK.z + 0.03 * pk);
    // ---- face: anger slams the brows, panic pops the eyes and turns the grin into an "eek"
    const fury = 0.6 + 0.4 * ak;
    brows.forEach((b, i) => {
      const base = g.browBase[i], s = base.s;
      _q.setFromAxisAngle(_z, s * (0.4 + 0.25 * fury) - s * 1.0 * pk);
      b.quaternion.copy(base.q).multiply(_q);
      _v.set(s * 0.018 * pk, -0.02 * ak + 0.045 * pk, 0.005).applyQuaternion(base.q);
      b.position.copy(base.p).add(_v);
    });
    lids.position.set(0, 0.03 * pk + 0.03 * fk, -0.025 * pk);
    pupils.scale.setScalar(1 - 0.45 * pk);
    glints.visible = pk < 0.5;
    mouthG.scale.set(1 - 0.25 * pk, 1 + 0.6 * pk, 1);
    mouthG.position.y = -0.02 * pk;
    puffs.forEach((pf, i) => {
      const life = ((t * 1.6 + i / 2) % 1), side = i ? 1 : -1;
      pf.visible = ak > 0.05 && !lit;
      pf.position.set(side * (0.17 + life * 0.14), 0.12 + life * 0.12, 0.08 - life * 0.04);
      pf.scale.setScalar((0.45 + life * 1.0) * Math.min(1, (1 - life) * 3) * ak);
    });
    // ---- fuse: wiggles; burns shorter; sparkles at its tip
    fuseG.rotation.set(Math.sin(t * 5) * 0.08 + Math.sin(p * 2) * 0.1 * a - 0.2 * pk * Math.sin(t * 21),
      0, Math.sin(t * 3.7) * 0.08 + Math.sin(t * 23) * 0.12 * pk);
    fuseG.scale.set(1, 1 - 0.55 * fz, 1);
    spark.visible = lit;
    tip.visible = !lit;
    if (lit) {
      const fl = 0.85 + 0.35 * Math.sin(t * 61) * Math.sin(t * 37 + 1);
      spark.scale.set(fl * (1 + 0.6 * fz), fl * (1 + 0.6 * fz) / Math.max(0.3, fuseG.scale.y), fl * (1 + 0.6 * fz));
      rays.rotation.set(t * 11, t * 17, t * 7);
      core.scale.setScalar(0.85 + 0.3 * Math.abs(Math.sin(t * 47)));
    }
    // ---- flip onto its back (roll around Z) with a hop
    flip.rotation.z = Math.PI * fk;
    flip.position.y = lerp(PIVOT, 0.3, fk) + Math.sin(Math.PI * fk) * 0.35 + Math.sin(ft * 11) * 0.012 * flailOn;
    flip.rotation.x = Math.sin(ft * 7) * 0.06 * flailOn;
    stars.forEach((st, i) => {
      st.visible = fk > 0.6;
      const a2 = t * 3 + i * Math.PI * 2 / 3;
      st.position.set(Math.cos(a2) * 0.3, 0.75 + Math.sin(a2 * 2) * 0.03, 0.15 + Math.sin(a2) * 0.25);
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
    // 0 = unlit; > 0 = burning (k = progress toward the bang): spark, red blinking, swelling, panic
    setFuse(k) { S.fuse = clamp01(k); apply(); },
    get fuse() { return S.fuse; },
    // dazed on its back; setFlail(t) scrabbles the legs (t in seconds), setFlail(null) stops it
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    // 1 = climbing out (nose up, front legs paddling), 0 = normal
    setRise(k) { S.rise = clamp01(k); apply(); },
    setFlash(k) { flash.set(k); },
    update(dt, t) {
      S.t = t ?? S.t + dt;
      // blink frequency rises from ~2 Hz to ~12 Hz as the fuse burns down
      if (S.fuse > 0) S.blink += (dt || 0) * (2 + 10 * S.fuse * S.fuse); else S.blink = 0;
      apply();
    },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g && g.isBufferGeometry && g.dispose());
  if (M) Object.values(M).flat().forEach(m => m.dispose());
  G = M = null;
}
