// "Jack Roller": a glossy orange toy pumpkin (~0.9 tall to the stem tip) in cheap lacquered
// plastic. Eight fat lobes, a carved angry face (slanted triangle eyes and a jagged two-tooth
// grin) glowing warm yellow from inside, a curly green stem with a leaf and a corkscrew tendril,
// stubby green vine legs with leafy feet and little vine arms.
// Extras:
//   setRoll(k)       0 walking .. 1 tucked into a ball (limbs pulled in, body rounder)
//   setRollAngle(a)  spins the tucked pumpkin about its x axis (a grows -> rolls toward +Z;
//                    one turn = 2*PI*ROLL_RADIUS of travel, ROLL_RADIUS exported)
//   setCrack(k)      0..1 cracks spread over the shell; 0.85..1 the shell splits into two halves
//                    that flop open on the ground showing flesh, pulp and seeds (dead look)
//   setCollapsed(k)  squashed flat into a pumpkin pie (crust rim + cream dollop), legs kicking
// Geometry and materials are shared module-wide; setFlash clones materials per instance lazily.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.88;
export const ROLL_RADIUS = 0.31;
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// body: lobed squat ellipsoid around (0, CY, 0)
const CY = 0.38, RX = 0.34, RY = 0.27, RZ = 0.34, LOBE = 0.085;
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

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.34, metalness: 0, clearcoat: 0.75, clearcoatRoughness: 0.15, ...o,
  });
  M = {
    shell: plastic(0xff6400, { roughness: 0.32, clearcoat: 0.85, clearcoatRoughness: 0.12 }),
    flesh: plastic(0xffa030, { roughness: 0.5, clearcoat: 0.3, side: THREE.BackSide }),
    rim: plastic(0xffc860, { roughness: 0.45, clearcoat: 0.4 }),
    cut: plastic(0x5a1f06, { roughness: 0.5, clearcoat: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xffc21e, emissive: 0xff9800, emissiveIntensity: 1.25, roughness: 0.4,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    dead: plastic(0x3a1606, { roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    crack: plastic(0x3d1405, { roughness: 0.55, clearcoat: 0.2 }),
    stem: plastic(0x4f8f2a, { roughness: 0.55, clearcoat: 0.35 }),
    leaf: plastic(0x62c43c, { roughness: 0.4, side: THREE.DoubleSide }),
    vine: plastic(0x3f9a32, { roughness: 0.4 }),
    foot: plastic(0x2c7a28, { roughness: 0.38 }),
    pulp: plastic(0xff8a10, { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05 }),
    seed: plastic(0xfff0c4, { roughness: 0.3 }),
    crust: plastic(0xdc9a48, { roughness: 0.5, clearcoat: 0.35 }),
    cream: plastic(0xfffaf0, { roughness: 0.35, clearcoat: 0.6 }),
  };
  return M;
}

// ------------------------------------------------------------------ helpers
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => g.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 3, rs = 10) => new THREE.CapsuleGeometry(r, len, cs, rs);
const merge = list => {
  const flat = list.map(g => g.index ? g.toNonIndexed() : g);
  flat.forEach(g => { for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); });
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => { if (!list.includes(g)) g.dispose(); });
  return out;
};
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// body surface (relative to body centre) for unit direction d
function surfDir(d, out = new THREE.Vector3()) {
  const th = Math.atan2(d.z, d.x);
  const lobe = 1 - LOBE * (1 - Math.sqrt(Math.abs(Math.cos(4 * th))));
  const rxz = Math.hypot(d.x, d.z);
  const yy = d.y * (1 - 0.3 * Math.exp(-rxz * rxz / 0.05));
  return out.set(d.x * RX * lobe, yy * RY, d.z * RZ * lobe);
}
const dirAE = (az, el) => new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
function surfNormal(az, el) {
  const e = 1e-3;
  const a = surfDir(dirAE(az + e, el)).sub(surfDir(dirAE(az - e, el)));
  const b = surfDir(dirAE(az, el + e)).sub(surfDir(dirAE(az, el - e)));
  const n = a.cross(b).normalize();
  if (!isFinite(n.x) || n.lengthSq() < 0.5) return new THREE.Vector3(0, Math.sign(el) || 1, 0);
  if (n.dot(dirAE(az, el)) < 0) n.negate();
  return n;
}
// surface point (with lift along the normal) for face coords (u = arc right, v = arc up) in metres
function surfUV(u, v, lift) {
  const az = u / RX, el = v / RY;
  const p = surfDir(dirAE(az, el));
  const n = surfNormal(az, el);
  if (n.dot(dirAE(az, el)) < 0) n.negate();
  return p.addScaledVector(n, lift);
}
// subdivide a flat (x, y) geometry so it can bend onto the curved shell
function tessellate(geo, maxEdge) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const a = src.attributes.position.array;
  let tris = [];
  for (let i = 0; i < a.length; i += 9) tris.push([[a[i], a[i + 1]], [a[i + 3], a[i + 4]], [a[i + 6], a[i + 7]]]);
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  for (let it = 0; it < 5; it++) {
    const next = [];
    let split = false;
    for (const [p, q, r] of tris) {
      if (Math.max(d(p, q), d(q, r), d(r, p)) > maxEdge) {
        const pq = mid(p, q), qr = mid(q, r), rp = mid(r, p);
        next.push([p, pq, rp], [pq, q, qr], [rp, qr, r], [pq, qr, rp]); split = true;
      } else next.push([p, q, r]);
    }
    tris = next;
    if (!split) break;
  }
  return tris;
}
// flat shape (face coords) -> shell-hugging geometry; centred on its centroid when `centre`
function shapeOnShell(pts, lift, centre = false) {
  const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const tris = tessellate(new THREE.ShapeGeometry(shape), 0.05);
  const pos = [];
  for (const t of tris) {
    // ShapeGeometry winds CCW seen from +Z: keep that so the front faces outward
    for (const [u, v] of t) { const p = surfUV(u, v, lift); pos.push(p.x, p.y, p.z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  let c = null;
  if (centre) {
    let cu = 0, cv = 0; pts.forEach(p => { cu += p[0]; cv += p[1]; }); cu /= pts.length; cv /= pts.length;
    c = surfUV(cu, cv, lift);
    g.translate(-c.x, -c.y, -c.z);
  }
  return { g, c };
}
// grow a polygon around its centroid by `w` (rough outline for the dark carved rim)
const grow = (pts, w) => {
  let cu = 0, cv = 0; pts.forEach(p => { cu += p[0]; cv += p[1]; }); cu /= pts.length; cv /= pts.length;
  return pts.map(([u, v]) => { const dx = u - cu, dy = v - cv, l = Math.hypot(dx, dy) || 1; return [u + dx / l * w, v + dy / l * w]; });
};

// ------------------------------------------------------------------ shared geometry
let G = null;
function geos() {
  if (G) return G;
  G = {};
  // left half shell (x <= 0); the right half is the same meshes mirrored by a group (scale.x = -1)
  const shell = new THREE.SphereGeometry(1, 22, 22, -Math.PI / 2, Math.PI);  // phi -90..90 -> x <= 0
  {
    const p = shell.attributes.position, n = shell.attributes.normal, d = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      const el = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)), az = Math.atan2(d.x, d.z);
      surfDir(d, q);
      const nn = Math.abs(d.y) > 0.999 ? new THREE.Vector3(0, Math.sign(d.y), 0) : surfNormal(az, el);
      if (nn.dot(d) < 0) nn.negate();
      p.setXYZ(i, q.x, q.y, q.z); n.setXYZ(i, nn.x, nn.y, nn.z);
    }
    shell.deleteAttribute('uv');
  }
  G.shell = shell;
  // cut rim in the x = 0 plane (faces +x for the left half)
  {
    const N = 40, pos = [], o = new THREE.Vector3(), o2 = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
      surfDir(new THREE.Vector3(0, Math.sin(a0), Math.cos(a0)), o);
      surfDir(new THREE.Vector3(0, Math.sin(a1), Math.cos(a1)), o2);
      const i0 = o.clone().multiplyScalar(0.9), i1 = o2.clone().multiplyScalar(0.9);
      // seen from +x: (z, y) plane; winding so the normal points +x
      pos.push(...o.toArray(), ...o2.toArray(), ...i0.toArray(), ...i0.toArray(), ...o2.toArray(), ...i1.toArray());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    if (g.attributes.normal.getX(0) < 0) { // flip winding if needed
      const a = g.attributes.position.array;
      for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
      g.computeVertexNormals();
    }
    G.rim = xf(g, [-0.001, 0, 0]);
  }
  // pulp + seeds inside the left half (sits in the bowl once the half flops open, cut side up)
  {
    const r = rng(7), blobs = [], seeds = [];
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2 + r() * 0.5, rr = 0.06 + r() * 0.09;
      blobs.push(xf(sph(0.08 + r() * 0.03, 9, 6), [-0.17 + r() * 0.03, Math.sin(a) * rr * 0.8, Math.cos(a) * rr], [0, 0, 0], [0.9, 1, 1]));
    }
    blobs.push(xf(sph(0.12, 10, 7), [-0.17, 0, 0]));
    G.pulp = merge(blobs);
    for (let i = 0; i < 11; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 0.17;
      seeds.push(xf(sph(0.03, 6, 4), [-0.075 - r() * 0.03, Math.sin(a) * rr, Math.cos(a) * rr * 1.1], [r() * 6, 0, 0], [0.32, 1, 0.62]));
    }
    G.seeds = merge(seeds);
  }
  // carved face (left half: x <= 0 => u <= 0); eye and grin outlines in face coords
  const eyeL = [[-0.048, 0.118], [-0.135, 0.04], [-0.185, 0.185]].map(([u, v]) => [u, v - 0.02]);
  const mouthL = [[0, -0.005], [-0.04, 0.0], [-0.04, -0.06], [-0.085, -0.055], [-0.088, 0.008], [-0.15, 0.03], [-0.215, 0.09],
    [-0.205, 0.02], [-0.16, -0.05], [-0.09, -0.1], [0, -0.115]].map(([u, v]) => [u, v - 0.06]).reverse();
  const eyeG = shapeOnShell(eyeL, 0.006, true), eyeCut = shapeOnShell(grow(eyeL, 0.022), 0.003);
  G.eye = eyeG.g; G.eyeC = eyeG.c; eyeCut.g.translate(-eyeG.c.x, -eyeG.c.y, -eyeG.c.z); G.eyeCut = eyeCut.g;
  // mouth: build the half outline closed against u = 0
  const mPts = mouthL.slice();
  const mouthG = shapeOnShell(mPts, 0.006, true);
  const mouthCut = shapeOnShell(growMouth(mPts), 0.003);
  G.mouth = mouthG.g; G.mouthC = mouthG.c; mouthCut.g.translate(-mouthG.c.x, -mouthG.c.y, -mouthG.c.z); G.mouthCut = mouthCut.g;
  // cracks: zigzag tubes on the shell, built on the left side; [left stage, ...]
  const crack = (seed, az0, el0, dir0, n, side = -1) => {
    const r = rng(seed), list = [];
    const walk = (az, el, dir, steps, rad) => {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const p = surfDir(dirAE(az, el)); const nn = surfNormal(az, el); if (nn.dot(dirAE(az, el)) < 0) nn.negate();
        pts.push(p.addScaledVector(nn, 0.004));
        const zig = (i % 2 ? 0.75 : -0.75) + (r() - 0.5) * 0.6;
        const L = 0.045 + r() * 0.02;
        az += Math.cos(dir + zig) * L / RX * side * -1; el += Math.sin(dir + zig) * L / RY;
        if (i === Math.floor(steps / 2) && rad > 0.006) list.push([az, el, dir + (r() > 0.5 ? 1 : -1) * 1.1, Math.ceil(steps / 2), rad * 0.75]);
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), pts.length * 3, rad, 4, false);
    };
    const geos = [walk(az0, el0, dir0, n, 0.0085)];
    while (list.length) { const b = list.shift(); geos.push(walk(...b)); }
    return merge(geos);
  };
  G.crackL1 = crack(3, -0.85, 0.55, -0.9, 6);          // left upper side
  G.crackR1 = crack(11, -1.1, -0.1, 0.5, 6);           // (mirrored -> right side)
  G.crackL2 = crack(5, -1.9, 0.2, -1.6, 6);
  G.crackR2 = crack(21, -0.55, 0.85, -1.2, 5);
  // seam crack straight down the front middle (where the halves split), both halves share it
  {
    const r = rng(9), pts = [];
    for (let el = 1.25, i = 0; el > -0.75; el -= 0.13, i++) {
      const az = (i % 2 ? 0.07 : -0.07) + (r() - 0.5) * 0.03;
      const p = surfDir(dirAE(az, el)); const nn = surfNormal(az, el); if (nn.dot(dirAE(az, el)) < 0) nn.negate();
      pts.push(p.addScaledVector(nn, 0.004));
    }
    G.seam = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), pts.length * 3, 0.01, 4, false);
  }
  // stem (origin at the top dimple), tapered, curling over to one side, with a corkscrew tendril
  const topY = surfDir(new THREE.Vector3(0, 1, 0)).y;
  G.topY = topY;
  {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.03, 0), new THREE.Vector3(0.005, 0.08, 0), new THREE.Vector3(0.028, 0.18, -0.01),
      new THREE.Vector3(0.075, 0.25, -0.02), new THREE.Vector3(0.13, 0.265, -0.02)]);
    const TS = 20, RS = 8;
    const tube = new THREE.TubeGeometry(curve, TS, 0.05, RS, false);
    const p = tube.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= TS; i++) {
      const u = i / TS; curve.getPointAt(u, c);
      const s = lerp(1.15, 0.62, u) * (1 + 0.12 * Math.sin(u * 20));
      for (let j = 0; j <= RS; j++) { const k = i * (RS + 1) + j; v.fromBufferAttribute(p, k).sub(c).multiplyScalar(s).add(c); p.setXYZ(k, v.x, v.y, v.z); }
    }
    tube.computeVertexNormals();
    const tip = xf(sph(0.034, 10, 6), curve.getPointAt(1).toArray(), [0, 0, 0], [0.9, 1, 1]);
    const base = xf(sph(0.07, 12, 6), [0, -0.02, 0], [0, 0, 0], [1, 0.45, 1]);
    const tpts = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40, th = u * Math.PI * 5;
      const rr = 0.035 * (1 - 0.5 * u);
      tpts.push(new THREE.Vector3(-0.03 - u * 0.17 + Math.cos(th) * rr * 0.4, 0.02 + Math.sin(th) * rr + u * 0.09, 0.03 + u * 0.1 + Math.sin(th + 1) * rr));
    }
    const tendril = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tpts), 40, 0.011, 4, false);
    G.stem = merge([tube, tip, base, tendril]);
  }
  // leaf: pointed lobed leaf, slightly cupped, pivot at its stalk
  {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.06, 0.02, 0.1, 0.07, 0.09, 0.12);
    s.bezierCurveTo(0.12, 0.15, 0.1, 0.2, 0.07, 0.21);
    s.bezierCurveTo(0.06, 0.25, 0.02, 0.27, 0, 0.3);
    s.bezierCurveTo(-0.02, 0.27, -0.06, 0.25, -0.07, 0.21);
    s.bezierCurveTo(-0.1, 0.2, -0.12, 0.15, -0.09, 0.12);
    s.bezierCurveTo(-0.1, 0.07, -0.06, 0.02, 0, 0);
    const g = new THREE.ShapeGeometry(s, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, x * x * 3.5 - y * y * 0.6); }
    g.computeVertexNormals(); g.deleteAttribute('uv');
    const vein = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.03, 0), new THREE.Vector3(0, 0.15, -0.006), new THREE.Vector3(0, 0.27, -0.04)]), 8, 0.007, 4, false);
    G.leaf = merge([g, vein]);
  }
  // limbs
  G.leg = xf(cap(0.045, 0.07, 3, 10), [0, -0.07, 0]);
  G.foot = merge([xf(sph(0.06, 12, 8), [0, -0.135, 0.02], [0, 0, 0], [1.05, 0.6, 1.3]),
    xf(cap(0.012, 0.05, 2, 5), [0, -0.12, 0.09], [-1.1, 0, 0])]);
  G.arm = xf(cap(0.034, 0.11, 2, 8), [0, -0.08, 0]);
  G.hand = merge([xf(sph(0.056, 10, 7), [0, -0.165, 0], [0, 0, 0], [1, 0.9, 0.75]),
    xf(sph(0.026, 8, 5), [0.045, -0.14, 0.01], [0, 0, 0], [1, 1, 0.8])]);
  // pie: crimped crust ring + cream swirl
  {
    const R = 0.47;
    const tor = new THREE.TorusGeometry(R, 0.06, 7, 54).rotateX(Math.PI / 2);
    const p = tor.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const ph = Math.atan2(v.z, v.x);
      c.set(Math.cos(ph) * R, 0, Math.sin(ph) * R);
      v.sub(c).multiplyScalar(1 + 0.22 * Math.cos(18 * ph)).add(c); p.setXYZ(i, v.x, v.y * 0.8, v.z);
    }
    tor.computeVertexNormals(); tor.deleteAttribute('uv');
    G.crust = tor;
    G.cream = merge([
      xf(new THREE.TorusGeometry(0.075, 0.04, 8, 18), [0, 0.03, 0], [Math.PI / 2, 0, 0]),
      xf(new THREE.TorusGeometry(0.05, 0.034, 8, 16), [0, 0.075, 0], [Math.PI / 2, 0, 0]),
      xf(sph(0.065, 12, 8), [0, 0.03, 0], [0, 0, 0], [1, 0.6, 1]),
      xf(new THREE.ConeGeometry(0.05, 0.1, 12, 1), [0.01, 0.13, 0], [0, 0, -0.25]),
    ]);
  }
  return G;
}
// carved-rim outline for the half grin: push every vertex away from the mouth's centre line
function growMouth(pts) {
  const cu = -0.11, cv = -0.11;
  return pts.map(([u, v]) => {
    const onAxis = u > -0.001;
    const dx = onAxis ? 0 : u - cu, dy = v - cv, l = Math.hypot(dx, dy) || 1;
    return [onAxis ? 0 : u + dx / l * 0.022, v + dy / l * 0.022];
  });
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

  const root = new THREE.Group(); root.name = 'pumpkin';
  const lean = group(root);
  const bodyPos = group(lean, [0, CY, 0]);
  const spin = group(bodyPos);
  const seam = mesh(g.seam, m.crack, spin, null, null, false);
  const halves = [-1, 1].map(s => {
    const h = group(spin);
    if (s > 0) h.scale.x = -1;
    mesh(g.shell, m.shell, h);
    const inside = group(h);           // only drawn once the shell splits
    mesh(g.shell, m.flesh, inside, null, null, false).scale.setScalar(0.96);
    mesh(g.rim, m.rim, inside, null, null, false);
    mesh(g.pulp, m.pulp, inside, null, null, false);
    mesh(g.seeds, m.seed, inside, null, null, false);
    const eye = group(h, g.eyeC.toArray());
    mesh(g.eyeCut, m.cut, eye, null, null, false);
    const eyeGlow = mesh(g.eye, m.glow, eye, null, null, false);
    const mouth = group(h, g.mouthC.toArray());
    mesh(g.mouthCut, m.cut, mouth, null, null, false);
    const mouthGlow = mesh(g.mouth, m.glow, mouth, null, null, false);
    const c1 = mesh(s < 0 ? g.crackL1 : g.crackR1, m.crack, h, null, null, false);
    const c2 = mesh(s < 0 ? g.crackL2 : g.crackR2, m.crack, h, null, null, false);
    return { h, s, eye, mouth, glows: [eyeGlow, mouthGlow], c1, c2, inside };
  });
  // stem + leaf ride on the right half
  const stem = group(halves[1].h, [0, g.topY, 0]);
  stem.scale.x = -1;  // undo the mirror so the curl matches the design
  mesh(g.stem, m.stem, stem);
  const leaf = group(stem, [-0.03, 0.035, 0.03]);
  mesh(g.leaf, m.leaf, leaf, null, null, true);
  leaf.rotation.set(1.45, -0.75, 0, 'YXZ');
  leaf.scale.setScalar(1.15);

  const legs = [-1, 1].map(s => {
    const hip = group(lean, [s * 0.13, 0.16, 0]);
    const k = group(hip);
    mesh(g.leg, m.vine, k); mesh(g.foot, m.foot, k);
    return { hip, k, s };
  });
  const arms = [-1, 1].map(s => {
    const sh = group(lean, [s * 0.31, CY, 0.04]);
    const k = group(sh);
    mesh(g.arm, m.vine, k); mesh(g.hand, m.foot, k);
    return { sh, k, s };
  });
  const pie = group(lean);
  const crust = mesh(g.crust, m.crust, pie, [0, 0.055, 0]);
  const cream = mesh(g.cream, m.cream, pie, [0, 0.14, 0]);

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, roll: 0, rollA: 0, crack: 0, t: 0 };
  const flash = makeFlash(root);

  function apply() {
    const { phase: p, walk: a, angry: ak, panic: pk, rise: rk, t } = S;
    const kr = smooth(S.roll);
    const ck = smooth(S.collapsed);
    const open = smooth((S.crack - 0.85) / 0.15);
    const flailOn = S.flail * smooth(S.collapsed * 1.5 - 0.3);
    const ft = S.flailT;
    const live = (1 - kr) * (1 - open);
    // ---- body: waddle bounce, roll morph, pie squash, split halves
    const bounce = Math.abs(Math.sin(p)) * 0.045 * a * live + Math.abs(Math.sin(t * 26)) * 0.03 * pk * live;
    const sx = 1 + 0.38 * ck, sy = 1 - 0.72 * ck;
    const breathe = 1 + Math.sin(t * 2.2) * 0.012 * live;
    bodyPos.scale.set(sx * (1 + Math.sin(p * 2) * 0.025 * a * live), sy * breathe * (1 - Math.sin(p * 2) * 0.03 * a * live), sx);
    const cy = lerp(lerp(CY, ROLL_RADIUS, kr), RY * sy + 0.008, ck);
    bodyPos.position.y = lerp(cy + bounce, RX + 0.002, open);
    spin.scale.set(lerp(1, 0.92, kr), lerp(1, 1.14, kr), lerp(1, 0.92, kr));
    let ra = S.rollA;
    if (kr < 0.999) ra = Math.atan2(Math.sin(ra), Math.cos(ra)) * kr;
    spin.rotation.x = ra;
    spin.rotation.z = Math.sin(p) * 0.07 * a * live + Math.sin(t * 31) * 0.05 * pk * live;
    lean.rotation.x = (0.1 * ak - 0.32 * rk + Math.cos(p * 2) * 0.03 * a) * live;
    for (const hv of halves) {
      hv.h.rotation.z = -hv.s * open * Math.PI / 2;
      hv.h.position.set(hv.s * open * 0.32, 0, open * 0.02 * hv.s);
      hv.h.rotation.y = hv.s * open * 0.25;
      hv.c1.visible = S.crack > 0.08 && open < 0.3;
      hv.c2.visible = S.crack > 0.4 && open < 0.3;
      hv.inside.visible = open > 0;
      // face: anger narrows the eyes, panic pops them; split = lights out
      const ey = (1 - 0.3 * ak) * (1 + 0.3 * pk) * lerp(1, 0.35, ck), ex = 1 + 0.2 * pk;
      hv.eye.scale.set(ex, ey, 1);
      hv.mouth.scale.set(1 - 0.1 * pk, (1 + 0.6 * pk + 0.15 * Math.sin(t * 9) * pk) * lerp(1, 0.5, ck), 1);
      const glowMat = open > 0.4 ? m.dead : m.glow;
      hv.glows.forEach(o => { o.material = flash.inst(glowMat); });
    }
    seam.visible = S.crack > 0.62 && open <= 0;
    // ---- stem: wobbles; tucked while rolling; gone under the cream on the pie
    const ss = lerp(1, 0.55, kr) * (1 - smooth(ck * 1.6 - 0.4)) + 1e-3;
    stem.scale.set(-ss, ss, ss);
    stem.rotation.set(Math.sin(t * 3.1) * 0.06 + Math.sin(p * 2) * 0.1 * a, 0, Math.sin(t * 2.3) * 0.08 - 0.25 * open);
    leaf.rotation.x = 1.45 + Math.sin(t * 4.3) * 0.07 + Math.sin(p * 2) * 0.12 * a;
    // ---- legs: stompy waddle; kick under the pie; hidden when rolled or split
    const limbS = Math.max(1e-3, (1 - kr) * (1 - open));
    for (const l of legs) {
      const ph = l.s < 0 ? 0 : Math.PI;
      let rx = Math.sin(p + ph) * 0.75 * a + Math.sin(t * 30 + ph) * 0.6 * pk;
      let rz = l.s * 0.08;
      rx = lerp(rx, -1.0 + Math.sin(t * 12 + ph) * 0.4, rk);
      // pie: legs stick out sideways, kicking
      rz = lerp(rz, l.s * 1.35, ck);
      rx = lerp(rx, Math.sin(ft * 18 + ph) * 0.7, flailOn) * lerp(1, 0.4, ck * (1 - flailOn));
      l.hip.rotation.set(rx, 0, rz);
      l.hip.position.set(l.s * lerp(0.13, 0.36, ck), lerp(0.16 + bounce * 0.6, 0.05, ck), lerp(0, 0.06, ck));
      l.k.position.y = (1 - limbS) * 0.12;
      l.hip.scale.setScalar(limbS);
    }
    for (const r of arms) {
      const ph = r.s < 0 ? Math.PI : 0;
      let rx = Math.sin(p + ph) * 0.6 * a, rz = r.s * 0.35;
      rx = lerp(rx, -2.4 + Math.sin(t * 20 + ph) * 0.5, Math.max(pk, rk * 0.8));
      rz = lerp(rz, r.s * (0.6 + Math.sin(t * 17 + ph) * 0.3), pk);
      rx = lerp(rx, -0.9 + Math.sin(t * 22 + ph) * 0.25, ak * (1 - pk) * 0.6);
      rz = lerp(rz, r.s * 1.45, ck);
      rx = lerp(rx, Math.sin(ft * 15 + ph) * 0.6, flailOn);
      r.sh.rotation.set(rx, 0, rz);
      r.sh.position.set(r.s * lerp(0.31, 0.44, ck), lerp(bodyPos.position.y, 0.07, ck), 0.04);
      r.sh.scale.setScalar(limbS);
    }
    // ---- pie dressing
    const pk2 = smooth((S.collapsed - 0.45) / 0.55);
    pie.visible = pk2 > 0.001;
    crust.scale.setScalar(Math.max(1e-3, lerp(0.7, 1, pk2)));
    crust.position.y = 0.055;
    cream.scale.setScalar(Math.max(1e-3, pk2 * (1 + Math.sin(ft * 14) * 0.05 * flailOn)));
    cream.position.y = RY * sy * 2 * 0.95 + 0.0;
    cream.rotation.y = t * 0.6;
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
    setRoll(k) { S.roll = clamp01(k); apply(); },
    setRollAngle(a) { S.rollA = a || 0; apply(); },
    setCrack(k) { S.crack = clamp01(k); apply(); },
    get crack() { return S.crack; },
    setFlash(k) { flash.set(k); },
    update(dt, t) {
      S.t = t ?? S.t + (dt || 0);
      // shared candle flicker (all pumpkins together; cheap)
      m.glow.emissiveIntensity = 1.15 + 0.2 * Math.sin(S.t * 13) * Math.sin(S.t * 7.3 + 1);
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
