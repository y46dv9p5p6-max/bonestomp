// "Gloop": a wobbly toy jelly blob in glossy see-through bubblegum-pink gel (~0.8 tall at
// size 1), a gumdrop body with a little curled drip on top, huge angry cartoon eyes with heavy
// brows, a grumpy fanged mouth and a tiny bone (or coin) floating inside with a few bubbles.
// build({ size, inside }) : size 1 (~0.8 tall), 0.6, 0.35 ... ; inside 'bone' (default) | 'coin'
// Extras:
//   setSquash(k)     0 normal .. 1 pancake-flat with the eyes popping up out of it
//   setJiggle(phase) bouncy wobble; call every frame while it hops (fades out when not called)
//   setWalk(phase,a) drives a hop cycle (one hop per 2*PI): stretch on take-off, squash on landing
// Geometry and materials are shared module-wide; setFlash clones materials per instance lazily.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const H1 = 0.8;            // height at size 1 (drip tip)
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const WHITE = new THREE.Color(0xffffff);

// ------------------------------------------------------------------ per-instance hit flash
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
    set(v) {
      k = clamp01(v);
      if (!on && k <= 0) return;
      if (!on) { on = true; root.traverse(o => { if (o.isMesh) o.material = inst(o.material); }); }
      own.forEach(tint);
    },
    dispose() { own.forEach(c => c.dispose()); own.clear(); on = false; },
  };
}

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.3, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, ...o,
  });
  M = {
    // fake jelly: translucent, very glossy, a soft pink self-glow + sheen on the rim
    jelly: new THREE.MeshPhysicalMaterial({
      color: 0xff2e9e, roughness: 0.1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
      transparent: true, opacity: 0.74, emissive: 0xff1080, emissiveIntensity: 0.28,
      sheen: 0.35, sheenColor: 0xffb0dc, sheenRoughness: 0.35, specularIntensity: 1, ior: 1.45,
    }),
    bubble: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.1, transparent: true, opacity: 0.55, emissive: 0xffd8f0, emissiveIntensity: 0.3 }),
    shine: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.65, roughness: 0.2 }),
    eye: plastic(0xffffff, { roughness: 0.18, clearcoat: 1 }),
    pupil: plastic(0x1a0b22, { roughness: 0.2, clearcoat: 1 }),
    brow: plastic(0x4a0a34, { roughness: 0.35 }),
    mouth: plastic(0x3a0628, { roughness: 0.35 }),
    teeth: plastic(0xfffbef, { roughness: 0.25 }),
    bone: plastic(0xfff6e0, { roughness: 0.32, emissive: 0xfff0d0, emissiveIntensity: 0.35 }),
    coin: plastic(0xffc21a, { roughness: 0.22, metalness: 0.55, clearcoat: 0.9, emissive: 0x7a4a00, emissiveIntensity: 0.25 }),
  };
  return M;
}

// ------------------------------------------------------------------ helpers
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => g.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const merge = list => {
  const flat = list.map(g => g.index ? g.toNonIndexed() : g);
  flat.forEach(g => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); });
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => { if (!list.includes(g)) g.dispose(); });
  return out;
};

// gumdrop profile (r, y) at size 1
const PROFILE = new THREE.SplineCurve([
  [0.0, 0], [0.37, 0.0], [0.44, 0.018], [0.47, 0.06], [0.47, 0.13], [0.45, 0.22], [0.41, 0.32],
  [0.35, 0.42], [0.27, 0.51], [0.18, 0.58], [0.09, 0.635], [0.0, 0.655],
].map(([r, y]) => new THREE.Vector2(r, y)));
const PROF = PROFILE.getPoints(26);
const TOP = 0.655;
function rAt(y) {
  for (let i = 1; i < PROF.length; i++) {
    const a = PROF[i - 1], b = PROF[i];
    if ((y >= a.y && y <= b.y) || (y <= a.y && y >= b.y)) { if (b.y === a.y) return a.x; return lerp(a.x, b.x, (y - a.y) / (b.y - a.y)); }
  }
  return 0;
}
// a frame on the body surface at azimuth az (0 = front +Z), height y; local +Z = outward normal
function onBody(az, y, lift = 0) {
  const e = 0.005, r = rAt(y), dr = (rAt(y + e) - rAt(y - e)) / (2 * e);
  const radial = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
  const n = radial.clone().add(new THREE.Vector3(0, -dr, 0)).normalize();
  const p = radial.clone().multiplyScalar(r).setY(y).addScaledVector(n, lift);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  return { p, q, n };
}

// ------------------------------------------------------------------ shared geometry
let G = null;
const EYE = { az: 0.37, y: 0.4 };
function geos() {
  if (G) return G;
  G = {};
  const lathe = new THREE.LatheGeometry(PROF.map(v => new THREE.Vector2(Math.max(v.x, 1e-4), v.y)), 30);
  lathe.deleteAttribute('uv');
  G.body = lathe;
  // curled drip on top, pivot at its base (soft-serve style teardrop that leans back)
  {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const r = 0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.05)), 0.8) * (1 - 0.55 * u) + 0.001;
      pts.push(new THREE.Vector2(r, u * 0.17 - 0.03));
    }
    const g = new THREE.LatheGeometry(pts, 14);
    // bend the tip over toward the back-right
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), b = Math.max(0, y) / 0.14; p.setX(i, p.getX(i) + b * b * 0.04); p.setZ(i, p.getZ(i) - b * b * 0.05); }
    g.computeVertexNormals(); g.deleteAttribute('uv');
    G.drip = g;
  }
  // a little drip running down the side (front-left), merged into the shine-less jelly
  {
    const a = onBody(-0.95, 0.47, -0.01), b = onBody(-0.95, 0.3, 0.0);
    const len = a.p.distanceTo(b.p);
    const c = new THREE.CapsuleGeometry(0.03, len, 3, 8);
    const bulb = xf(sph(0.042, 10, 8), [0, -len / 2 - 0.01, 0]);
    const g = merge([c, bulb]);
    const mid = a.p.clone().add(b.p).multiplyScalar(0.5);
    const dir = a.p.clone().sub(b.p).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)).translate(mid.x, mid.y, mid.z);
    G.sideDrip = g;
  }
  // glossy highlights (upper left)
  {
    const big = onBody(-0.55, 0.5, 0.002), small = onBody(-0.25, 0.57, 0.002), low = onBody(0.75, 0.16, 0.002);
    G.shine = merge([
      xf(sph(1, 14, 6), [0, 0, 0], [0, 0, 0.7], [0.075, 0.035, 0.012]).applyQuaternion(big.q).translate(big.p.x, big.p.y, big.p.z),
      xf(sph(0.022, 8, 5), [0, 0, 0], [0, 0, 0], [1, 1, 0.4]).applyQuaternion(small.q).translate(small.p.x, small.p.y, small.p.z),
      xf(sph(1, 12, 5), [0, 0, 0], [0, 0, -0.5], [0.05, 0.016, 0.01]).applyQuaternion(low.q).translate(low.p.x, low.p.y, low.p.z),
    ]);
  }
  G.bubbles = merge([xf(sph(0.022, 8, 6), [0.16, 0.16, 0.12]), xf(sph(0.014, 8, 6), [-0.17, 0.32, 0.08]), xf(sph(0.017, 8, 6), [0.1, 0.45, -0.05]), xf(sph(0.011, 6, 4), [-0.06, 0.1, 0.22])]);
  // tiny bone (centred) / coin
  G.bone = merge([
    new THREE.CapsuleGeometry(0.024, 0.13, 2, 8).rotateZ(Math.PI / 2),
    xf(sph(0.034, 10, 8), [0.09, 0.024, 0]), xf(sph(0.034, 10, 8), [0.09, -0.024, 0]),
    xf(sph(0.034, 10, 8), [-0.09, 0.024, 0]), xf(sph(0.034, 10, 8), [-0.09, -0.024, 0]),
  ]);
  G.coin = merge([
    new THREE.CylinderGeometry(0.075, 0.075, 0.022, 20).rotateX(Math.PI / 2),
    new THREE.TorusGeometry(0.06, 0.008, 4, 20).translate(0, 0, 0.012),
    rbox(0.022, 0.07, 0.012, 0.005, 1).translate(0, 0, 0.012),
  ]);
  // eye parts in eye space (origin at the eyeball centre, +Z outward)
  G.eye = xf(sph(0.105, 18, 12), [0, 0, 0], [0, 0, 0], [0.95, 1.15, 0.62]);
  G.pupil = xf(sph(0.046, 14, 10), [0, 0, 0], [0, 0, 0], [1, 1.15, 0.5]);
  G.glint = xf(sph(0.015, 8, 6), [0, 0, 0], [0, 0, 0], [1, 1, 0.5]);
  G.brow = rbox(0.16, 0.05, 0.05, 0.022, 2);
  G.eyeBase = [-1, 1].map(s => onBody(s * EYE.az, EYE.y, -0.03));
  // grumpy mouth: dark open frown with two little fangs (body space)
  {
    const f = onBody(0, 0.235, -0.012);
    const frown = new THREE.TorusGeometry(0.08, 0.034, 8, 20, Math.PI * 0.8).rotateZ(Math.PI * 0.1);
    const m = new THREE.Matrix4().compose(f.p, f.q, new THREE.Vector3(1, 1, 0.55));
    const local = new THREE.Matrix4().makeTranslation(0, -0.055, 0);
    G.mouth = merge([frown, xf(sph(0.05, 12, 8), [0, 0.055, 0], [0, 0, 0], [1.3, 0.55, 0.7])]).applyMatrix4(local).applyMatrix4(m);
    G.teeth = merge([-1, 1].map(s => new THREE.ConeGeometry(0.018, 0.04, 6, 1).rotateZ(Math.PI).translate(s * 0.045, 0.012, 0.025)))
      .applyMatrix4(local).applyMatrix4(m);
  }
  return G;
}

// ------------------------------------------------------------------ build
export function build(opts = {}) {
  const size = opts.size ?? 1;
  const m = mats(), g = geos();
  const mesh = (geo, mat, parent, p, r, shadow = true) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = shadow; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group(); root.name = 'slime';
  const sized = group(root); sized.scale.setScalar(size);
  const hop = group(sized);
  const body = group(hop);                    // squash & stretch about the ground point
  // opaque insides first (drawn before the transparent jelly)
  const coin = opts.inside === 'coin';
  const trinket = mesh(coin ? g.coin : g.bone, coin ? m.coin : m.bone, body, [0.02, 0.36, -0.1], null, false);
  trinket.scale.setScalar(1.25);
  const bubbles = mesh(g.bubbles, m.bubble, body, null, null, false);
  bubbles.renderOrder = 1;
  const jelly = mesh(g.body, m.jelly, body);
  jelly.renderOrder = 2;
  mesh(g.sideDrip, m.jelly, body, null, null, false).renderOrder = 2;
  const drip = group(body, [0, TOP - 0.01, 0]);
  mesh(g.drip, m.jelly, drip).renderOrder = 2;
  mesh(g.shine, m.shine, body, null, null, false);
  const mouth = group(body);
  mesh(g.mouth, m.mouth, mouth, null, null, false);
  mesh(g.teeth, m.teeth, mouth, null, null, false);
  // eyes ride outside the squash group so they can pop up out of a flattened blob
  const eyes = g.eyeBase.map((b, i) => {
    const s = i ? 1 : -1;
    const e = group(hop);
    const ball = mesh(g.eye, m.eye, e, null, null, false);
    const pupil = mesh(g.pupil, m.pupil, e, [0, 0, 0.055], null, false);
    const glint = mesh(g.glint, m.eye, pupil, [s * 0.012 - 0.006, 0.02, 0.02], null, false);
    const brow = mesh(g.brow, m.brow, e, [0, 0.12, 0.035], null, false);
    return { e, ball, pupil, glint, brow, s, b };
  });

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, squash: 0, jig: 0, jigA: 0, t: 0 };
  const flash = makeFlash(root);
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();

  function apply() {
    const { phase: p, walk: a, angry: ak, panic: pk, rise: rk, t } = S;
    const ck = smooth(S.collapsed);
    const sk = Math.max(smooth(S.squash), ck);
    const flailOn = S.flail * smooth(S.collapsed * 1.5 - 0.3);
    const ft = S.flailT;
    const live = 1 - sk;
    // ---- hop cycle: stretch on the way up, squash on landing
    const u = ((p / (Math.PI * 2)) % 1 + 1) % 1, AIR = 0.6;
    let hy = 0, sy = 1, sxz = 1, tilt = 0;
    if (u < AIR) {
      const s = u / AIR, h = 4 * s * (1 - s);
      hy = h * 0.2 * a;
      const st = 0.16 * 6.75 * s * (1 - s) * (1 - s) * a;
      sy += st; sxz -= st * 0.45;
      tilt = (s - 0.5) * 0.18 * a;
    } else {
      const s = (u - AIR) / (1 - AIR), q = Math.sin(Math.PI * s);
      sy -= 0.26 * q * a; sxz += 0.17 * q * a;
    }
    // ---- jiggle wobble (fades out when setJiggle is no longer called)
    const jA = S.jigA, jp = S.jig;
    const jx = Math.sin(jp * 1.7) * 0.055 * jA, jz = Math.sin(jp * 1.7 + 1.9) * 0.055 * jA;
    // ---- idle breathing, panic shiver, rise stretch
    const br = Math.sin(t * 2.6) * 0.02;
    sy *= 1 + br - Math.abs(jx) * 0.6 + 0.2 * rk + Math.sin(t * 40) * 0.025 * pk;
    sxz *= 1 - br * 0.5 - 0.08 * rk;
    // ---- squash / collapsed pancake
    const sqY = lerp(1, 0.2, sk) * (1 + Math.sin(ft * 13) * 0.08 * flailOn), sqX = lerp(1, 1.42, sk) * lerp(1, 1.08, ck);
    body.scale.set(sxz * (1 + jx) * sqX, Math.max(0.05, sy * sqY), sxz * (1 + jz) * sqX);
    hop.position.y = hy * live;
    body.rotation.set(tilt * live + 0.12 * ak * live - 0.15 * rk + Math.sin(jp * 0.85) * 0.05 * jA,
      0, Math.sin(jp * 0.85 + 0.7) * 0.06 * jA + Math.sin(t * 37) * 0.04 * pk);
    drip.rotation.set(Math.sin(jp * 1.7 + 0.5) * 0.35 * jA + Math.sin(t * 3.3) * 0.08, 0,
      Math.sin(jp * 1.7 + 2.2) * 0.35 * jA + (sy - 1) * -0.8 + Math.sin(t * 2.7) * 0.06);
    drip.scale.set(1, lerp(1, 0.4, sk), 1);
    trinket.rotation.set(Math.sin(t * 0.9) * 0.4 - 0.5, Math.sin(t * 0.5) * 0.8, Math.sin(t * 0.6) * 0.4 + 0.4);
    trinket.position.y = 0.35 + Math.sin(t * 1.3) * 0.025;
    mouth.scale.set(1 - 0.15 * pk, 1 + 0.5 * pk + 0.2 * ak, 1);
    // ---- eyes: on the surface (following the body's deformation), popping up when flat
    const ex = body.scale.x, ey = body.scale.y, ez = body.scale.z;
    for (const E of eyes) {
      const bp = E.b.p;
      // follow the body (including its tilt) approximately
      const fx = bp.x * ex, fy = bp.y * ey, fz = bp.z * ez;
      const popY = 0.66 * ey + 0.06, popZ = 0.33, popX = E.s * 0.15;
      E.e.position.set(lerp(fx, popX, sk), lerp(fy, popY, sk), lerp(fz, popZ, sk));
      E.e.position.applyEuler(_e.set(body.rotation.x * live, 0, body.rotation.z * live));
      _q.copy(E.b.q);
      _q2.setFromEuler(_e.set(-1.0, E.s * 0.15, 0));
      E.e.quaternion.copy(_q).slerp(_q2, sk);
      E.e.quaternion.premultiply(_q2.setFromEuler(_e.set(body.rotation.x * live, 0, body.rotation.z * live)));
      const pop = 1 + 0.4 * sk + 0.2 * pk;
      E.e.scale.set(pop, pop * (1 - 0.12 * ak), pop);
      // pupils: glare toward the middle; tiny in panic/pop; dizzy circles when collapsed
      const dz = ck * (0.5 + 0.5 * flailOn);
      const dizzyA = t * 9 * E.s;
      E.pupil.position.set(lerp(-E.s * 0.018, Math.cos(dizzyA) * 0.035, dz), lerp(-0.012, Math.sin(dizzyA) * 0.04, dz), 0.055);
      E.pupil.scale.setScalar(1 - 0.45 * Math.max(pk, smooth(S.squash) * (1 - ck)) - 0.15 * ck);
      E.glint.visible = pk < 0.5;
      const fury = 0.65 + 0.35 * ak;
      E.brow.rotation.z = E.s * (0.42 * fury) - E.s * 0.85 * pk - E.s * 0.6 * sk;
      E.brow.position.set(E.s * 0.008, lerp(0.112, 0.15, Math.max(pk, sk)) - 0.018 * ak, 0.035);
    }
  }
  apply();

  return {
    root,
    height: H1 * size,
    size,
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    setSquash(k) { S.squash = clamp01(k); apply(); },
    setJiggle(phase) { S.jig = phase || 0; S.jigA = 1; apply(); },
    setFlash(k) { flash.set(k); },
    update(dt, t) {
      S.t = t ?? S.t + (dt || 0);
      S.jigA = Math.max(0, S.jigA - (dt || 0) * 2.5);
      apply();
    },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g && g.isBufferGeometry && g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
