// Skeleton King: the wave boss of the Bonestomp toy line (~1.85 tall incl. crown). A big, proud,
// chest-out toy skeleton in the same glossy off-white bone plastic as skeleton.js, with a chunky
// gold crown with red gems over a purple velvet cap, a white ermine fur mantle and a royal purple
// cape (crimson lining, painted black ermine spots on the white trim), a gold belt with a ruby
// buckle, gold rings and cuffs, and a short golden scepter topped with a purple crystal skull orb.
// Extras like brute.js: setDamage(0..3) loses crown (1), cape (2), scepter (3); makePiece(name)
// returns a fresh standalone copy of 'crown' | 'cape' | 'scepter' (or a 'bone'); setHurt(k) recoil;
// setSummon(k) raises the scepter, the orb glows purple, a ring with sparkles spins round it and a
// magic circle opens on the ground. Shared geometry/materials; per instance only the orb material
// (it glows) and the lazily cloned flash materials.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 1.86;
const SC = 1.12;
const BODY_Y = -0.065;  // short royal legs: the torso sits lower than the skeleton's          // body scale (geometry is authored in skeleton.js units)
const HS = 1.12;          // extra head scale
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
    bone: plastic(0xf4e9ca, { roughness: 0.37 }),
    paint: plastic(0x2a1c16, { roughness: 0.5, clearcoat: 0.3 }),
    gold: plastic(0xffbd2a, { roughness: 0.26, metalness: 0.5, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    ruby: plastic(0xff1636, { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x700010, emissiveIntensity: 0.35 }),
    velvet: plastic(0x6c22b8, { roughness: 0.55, clearcoat: 0.25, sheen: 0.6, sheenColor: 0xc89cff, sheenRoughness: 0.5 }),
    cape: plastic(0x7428c9, { roughness: 0.42, clearcoat: 0.45, sheen: 0.5, sheenColor: 0xd4b0ff, sheenRoughness: 0.5, side: THREE.FrontSide }),
    lining: plastic(0xc81f3c, { roughness: 0.4, clearcoat: 0.4, side: THREE.BackSide }),
    fur: plastic(0xfffaf0, { roughness: 0.55, clearcoat: 0.2, sheen: 0.8, sheenColor: 0xffffff, sheenRoughness: 0.6 }),
    spot: plastic(0x1c1620, { roughness: 0.4, clearcoat: 0.5 }),
    orb: plastic(0xa040ff, { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x8a2cff, emissiveIntensity: 0.25, transmission: 0 }),
    orbPaint: plastic(0x2a0a3a, { roughness: 0.3, clearcoat: 0.8 }),
    glint: new THREE.MeshStandardMaterial({ color: 0xff1a0a, emissive: 0xff0800, emissiveIntensity: 1.1, roughness: 0.3 }),
    magic: new THREE.MeshStandardMaterial({ color: 0xe6b8ff, emissive: 0xb050ff, emissiveIntensity: 2.0, roughness: 0.3 }),
    circle: new THREE.MeshBasicMaterial({ color: 0xc070ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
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
function boneGeo(len, r, lo = false) {
  const k = r * 1.38, o = r * 0.85, ws = lo ? 8 : 10, hs = lo ? 6 : 7;
  return merge([
    xf(cap(r, len, 2, lo ? 7 : 9), [0, -len / 2, 0]),
    xf(sph(k, ws, hs), [-o, 0, 0]), xf(sph(k, ws, hs), [o, 0, 0]),
    xf(sph(k, ws, hs), [-o, -len, 0]), xf(sph(k, ws, hs), [o, -len, 0]),
  ]);
}
const ribGeo = (R, tube, y, sx = 1.15, sz = 0.8, z = 0) =>
  xf(xf(new THREE.TorusGeometry(R, tube, 7, 18, Math.PI * 1.5), [0, 0, 0], [0, 0, -Math.PI / 4]),
    [0, y, z], [Math.PI / 2, 0, 0], [sx, 1, sz]);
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
const spotGeo = (p, r = [0, 0, 0], s = 1) => xf(sph(0.017 * s, 7, 5), p, r, [0.75, 1.35, 0.5]);

// cape surface (origin at the shoulder line centre, hangs down -Y, wraps round the back -Z)
const CAPE = { L: 0.8, r0: 0.25, r1: 0.52, phi: 1.9, NU: 24, NV: 9 };
const capePt = (u, v) => {
  const phi = (u * 2 - 1) * CAPE.phi * lerp(0.95, 1, v);
  const fold = Math.sin(phi * 6.5) * 0.028 * v * v;
  const r = lerp(CAPE.r0, CAPE.r1, Math.pow(v, 0.9)) + fold;
  const hem = 0.025 * Math.cos(phi * 6.5) * v;
  return new THREE.Vector3(Math.sin(phi) * r * lerp(1.12, 1.42, v), -v * CAPE.L - hem, -Math.cos(phi) * r * 0.72 + 0.03 * (1 - v));
};
function capeGeo() {
  const { NU, NV } = CAPE, pos = [], idx = [];
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { const p = capePt(i / NU, j / NV); pos.push(p.x, p.y, p.z); }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const EYE = { x: 0.092, y: 0.255 };
let G = null;
function geos() {
  if (G) return G;
  G = {};
  // proud torso: puffed barrel chest pushed forward, spine, collarbone, wide pelvis
  G.torso = merge([
    xf(cap(0.046, 0.34, 3, 8), [0, 0.76, -0.12]),
    ribGeo(0.155, 0.042, 0.875, 1.3, 0.92, 0.02), ribGeo(0.178, 0.044, 0.79, 1.28, 0.95, 0.025), ribGeo(0.152, 0.042, 0.705, 1.22, 0.9, 0.015),
    xf(rbox(0.075, 0.22, 0.045, 0.02), [0, 0.8, 0.165], [-0.12, 0, 0]),
    xf(cap(0.048, 0.52, 3, 8), [0, 0.935, -0.03], [0, 0, Math.PI / 2]),
    xf(sph(0.08), [-0.305, 0.93, -0.03]), xf(sph(0.08), [0.305, 0.93, -0.03]),
    xf(rbox(0.36, 0.13, 0.19, 0.06), [0, 0.57, -0.01]),
    xf(sph(0.085), [-0.13, 0.595, -0.01], [0, 0, 0], [1.1, 0.9, 1]),
    xf(sph(0.085), [0.13, 0.595, -0.01], [0, 0, 0], [1.1, 0.9, 1]),
    xf(cap(0.045, 0.06, 3, 8), [0, 0.66, -0.1]),
  ]);
  G.belt = xf(rbox(0.44, 0.075, 0.24, 0.03), [0, 0.615, -0.01]);
  G.buckle = xf(sph(0.045, 12, 8), [0, 0.615, 0.12], [0, 0, 0], [1.2, 1, 0.55]);
  G.thigh = boneGeo(0.2, 0.056);
  G.shin = boneGeo(0.18, 0.053);
  G.foot = merge([xf(rbox(0.17, 0.09, 0.25, 0.042), [0, -0.045, 0.045]), xf(sph(0.06), [0, -0.01, -0.03])]);
  G.upperArm = boneGeo(0.19, 0.045);
  G.foreArm = boneGeo(0.17, 0.042);
  G.hand = merge([
    xf(rbox(0.12, 0.095, 0.075, 0.032), [0, -0.045, 0]),
    xf(cap(0.023, 0.065, 2, 6), [-0.036, -0.115, 0.004], [0, 0, 0.12]),
    xf(cap(0.023, 0.075, 2, 6), [0, -0.12, 0.004]),
    xf(cap(0.023, 0.065, 2, 6), [0.036, -0.115, 0.004], [0, 0, -0.12]),
    xf(cap(0.022, 0.05, 2, 6), [0.066, -0.055, 0.012], [0, 0, -0.7]),
  ]);
  // gold rings (one on two fingers) + a gold cuff at the wrist
  G.rings = merge([
    xf(new THREE.TorusGeometry(0.027, 0.011, 6, 12), [-0.037, -0.115, 0.004], [Math.PI / 2, 0, 0.12]),
    xf(new THREE.TorusGeometry(0.027, 0.011, 6, 12), [0, -0.125, 0.004], [Math.PI / 2, 0, 0]),
    xf(new THREE.CylinderGeometry(0.068, 0.072, 0.05, 14), [0, 0.02, 0]),
  ]);
  G.ringGems = merge([xf(sph(0.016, 8, 6), [0, -0.125, 0.034]), xf(sph(0.014, 8, 6), [-0.037, -0.115, 0.032])]);
  // skull (origin = neck): big cranium, cheekbones, upper teeth; jaw has a proud jutting chin
  G.cranium = merge([
    xf(rbox(0.43, 0.33, 0.39, 0.14, 3), [0, 0.265, 0]),
    xf(sph(0.205, 14, 10), [0, 0.3, -0.02], [0, 0, 0], [1.02, 0.85, 0.96]),
    xf(rbox(0.35, 0.1, 0.28, 0.045), [0, 0.135, 0.04]),
    xf(rbox(0.26, 0.065, 0.06, 0.022), [0, 0.088, 0.16]),
    xf(cap(0.04, 0.06, 2, 6), [0, 0.06, -0.06]),
  ]);
  const gap = (x, y, z, h, tilt = 0) => xf(new THREE.BoxGeometry(0.014, h, 0.012), [x, y, z], [0, 0, tilt]);
  // sockets: slightly heavy-lidded (flat tops) for a haughty look
  const sock = (x, tilt) => xf(sph(0.075, 14, 8), [x, EYE.y - 0.005, 0.186], [0, 0, tilt], [1.08, 0.95, 0.32]);
  G.paint = merge([
    sock(-EYE.x, 0.2), sock(EYE.x, -0.2),
    xf(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 3), [0, 0.168, 0.192], [Math.PI / 2, 0, Math.PI]),
    gap(-0.062, 0.088, 0.191, 0.055, 0.04), gap(0, 0.087, 0.191, 0.055, -0.04), gap(0.062, 0.089, 0.191, 0.055, 0.05),
  ]);
  G.lids = merge([-1, 1].map(s => xf(rbox(0.16, 0.035, 0.05, 0.016), [s * EYE.x, EYE.y + 0.05, 0.19], [0.2, 0, s * -0.12])));
  G.crack = merge([
    xf(new THREE.BoxGeometry(0.018, 0.11, 0.014), [0.11, 0.42, 0.08], [-0.9, 0, 0.6]),
    xf(new THREE.BoxGeometry(0.018, 0.09, 0.014), [0.075, 0.39, 0.15], [-1.1, 0, -0.5]),
    xf(new THREE.BoxGeometry(0.018, 0.08, 0.014), [0.12, 0.34, 0.195], [0, 0, 0.5]),
    xf(new THREE.BoxGeometry(0.018, 0.07, 0.014), [-0.15, 0.33, 0.195], [0, 0, -0.4]),
  ]);
  G.jaw = merge([
    xf(rbox(0.32, 0.09, 0.28, 0.04), [0, -0.012, 0.1]),
    xf(rbox(0.24, 0.05, 0.05, 0.018), [0, 0.03, 0.215]),
    xf(sph(0.07, 12, 8), [0, -0.035, 0.225], [0, 0, 0], [1.3, 0.85, 0.8]),     // proud chin
  ]);
  G.jawPaint = merge([gap(-0.05, 0.03, 0.241, 0.045, -0.05), gap(0.008, 0.031, 0.241, 0.045, 0.04), gap(0.062, 0.03, 0.241, 0.045, 0)]);
  G.glint = merge([xf(sph(0.034, 8, 6), [-EYE.x, EYE.y - 0.01, 0.2]), xf(sph(0.034, 8, 6), [EYE.x, EYE.y - 0.01, 0.2])]);
  // crown (origin = bottom centre of the band): chunky band, five points with balls, rims, velvet cap
  const CR = 0.185;
  const pts = [];
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    pts.push(xf(new THREE.ConeGeometry(0.055, 0.09, 4), [Math.sin(a) * CR * 0.98, 0.14, Math.cos(a) * CR * 0.98], [0, a + Math.PI / 4, 0], [1, 1, 0.6]));
    pts.push(xf(sph(0.032, 10, 7), [Math.sin(a) * CR * 0.98, 0.19, Math.cos(a) * CR * 0.98]));
  }
  G.crownGold = merge([
    xf(new THREE.CylinderGeometry(CR, CR * 0.96, 0.1, 24, 1, true), [0, 0.05, 0]),
    xf(new THREE.TorusGeometry(CR * 0.97, 0.026, 7, 24), [0, 0.005, 0], [Math.PI / 2, 0, 0]),
    xf(new THREE.TorusGeometry(CR, 0.02, 7, 24), [0, 0.1, 0], [Math.PI / 2, 0, 0]),
    ...pts,
    xf(sph(0.036, 10, 8), [0, 0.215, 0]),
  ]);
  G.crownVelvet = xf(new THREE.SphereGeometry(CR * 0.94, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.04, 0], [0, 0, 0], [1, 0.95, 1]);
  G.crownGems = merge([0, 1, 2, 3, 4].map(i => {
    const a = (i + 0.5) / 5 * Math.PI * 2;
    return xf(sph(0.03, 10, 7), [Math.sin(a) * CR * 1.03, 0.052, Math.cos(a) * CR * 1.03], [0, a, 0], [1, 1.2, 0.55]);
  }).concat([xf(sph(0.036, 10, 7), [0, 0.055, CR * 1.04], [0, 0, 0], [1, 1.25, 0.55])]));
  // fur mantle around the shoulders (+ painted ermine spots)
  G.mantle = xf(new THREE.TorusGeometry(0.205, 0.064, 9, 22), [0, 0, 0], [Math.PI / 2, 0, 0], [1.32, 1.05, 0.75]);
  const mspots = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    const x = Math.sin(a) * 0.205 * 1.32, z = Math.cos(a) * 0.205 * 1.05;
    const nx = Math.sin(a), nz = Math.cos(a);
    mspots.push(spotGeo([x + nx * 0.06 * 1.2, 0.035, z + nz * 0.06], [-0.9, a, 0]));
  }
  G.mantleSpots = merge(mspots);
  // cape: outer purple + crimson lining share one surface; white fur trim along the hem and edges
  G.cape = capeGeo();
  const hem = [], edgeL = [], edgeR = [];
  for (let i = 0; i <= 24; i++) hem.push(capePt(i / 24, 1).add(new THREE.Vector3(0, 0.01, 0)));
  for (let j = 0; j <= 8; j++) { edgeL.push(capePt(0, j / 8)); edgeR.push(capePt(1, 1 - j / 8)); }
  const tube = (pts, r, seg) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 7, false);
  G.capeTrim = merge([tube(hem, 0.04, 40), tube(edgeL, 0.034, 14), tube(edgeR, 0.034, 14),
    xf(sph(0.04, 8, 6), hem[0].toArray()), xf(sph(0.04, 8, 6), hem[24].toArray())]);
  const cspots = [];
  for (let i = 1; i < 24; i += 2) {
    const p = capePt(i / 24, 1);
    const n = new THREE.Vector3(p.x, 0, p.z).normalize();
    cspots.push(spotGeo([p.x + n.x * 0.038, p.y + 0.012, p.z + n.z * 0.038], [0, Math.atan2(n.x, n.z), 0], 1.05));
  }
  for (const u of [0, 1]) for (let j = 2; j < 8; j += 2) {
    const p = capePt(u, j / 8), n = new THREE.Vector3(p.x, 0, p.z).normalize();
    cspots.push(spotGeo([p.x + n.x * 0.03, p.y, p.z + n.z * 0.03], [0, Math.atan2(n.x, n.z), 0], 0.9));
  }
  G.capeSpots = merge(cspots);
  // royal sash across the chest (in mantle space: origin at the mantle centre) + gold medallion
  G.sash = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    [0.25, 0.02, -0.02], [0.2, -0.06, 0.15], [0.08, -0.15, 0.235], [-0.06, -0.24, 0.235], [-0.17, -0.32, 0.17], [-0.23, -0.37, 0.04],
  ].map(p => new THREE.Vector3(...p))), 24, 0.042, 8, false);
  G.sashGold = merge([
    xf(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 16), [0.02, -0.19, 0.265], [Math.PI / 2 - 0.25, 0, 0.5]),
  ]);
  G.sashGem = xf(sph(0.03, 10, 7), [0.022, -0.188, 0.28], [0, 0, 0], [1, 1, 0.55]);
  G.clasp = merge([-1, 1].map(s => xf(sph(0.04, 10, 7), [s * 0.18, 0, 0.11], [0, 0, 0], [1, 1, 0.6])));
  // crumpled cape for the heap
  const blob = new THREE.SphereGeometry(0.5, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  { const p = blob.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = Math.atan2(v.x, v.z);
      const w = 1 + 0.12 * Math.sin(a * 5) + 0.06 * Math.sin(a * 9 + 1); p.setXYZ(i, v.x * w, v.y * 0.16 * (1 + 0.6 * Math.sin(a * 3 + v.x * 6)), v.z * w * 0.85); }
    blob.computeVertexNormals(); }
  G.capeHeap = blob;
  G.capeHeapTrim = (() => {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2, w = 1 + 0.12 * Math.sin(a * 5) + 0.06 * Math.sin(a * 9 + 1);
      pts.push(new THREE.Vector3(Math.sin(a) * 0.5 * w, 0.02, Math.cos(a) * 0.5 * w * 0.85)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 60, 0.045, 7, true);
  })();
  // scepter (origin = grip, along +Y): gold rod with bands, knob, claw cup, crystal skull orb
  G.scepterGold = merge([
    xf(new THREE.CylinderGeometry(0.022, 0.026, 0.62, 10), [0, 0.15, 0]),
    xf(sph(0.042, 10, 8), [0, -0.17, 0]),
    xf(new THREE.TorusGeometry(0.03, 0.013, 6, 12), [0, -0.06, 0], [Math.PI / 2, 0, 0]),
    xf(new THREE.TorusGeometry(0.03, 0.013, 6, 12), [0, 0.06, 0], [Math.PI / 2, 0, 0]),
    xf(new THREE.TorusGeometry(0.03, 0.013, 6, 12), [0, 0.3, 0], [Math.PI / 2, 0, 0]),
    xf(new THREE.CylinderGeometry(0.075, 0.025, 0.07, 12, 1), [0, 0.47, 0]),
    ...[0, 1, 2, 3].map(i => xf(new THREE.ConeGeometry(0.02, 0.07, 5), [Math.sin(i * Math.PI / 2 + 0.78) * 0.07, 0.525, Math.cos(i * Math.PI / 2 + 0.78) * 0.07],
      [Math.cos(i * Math.PI / 2 + 0.78) * 0.35, 0, -Math.sin(i * Math.PI / 2 + 0.78) * 0.35])),
    xf(new THREE.ConeGeometry(0.024, 0.07, 6), [0, 0.7, 0]),
  ]);
  G.orb = merge([
    xf(sph(0.085, 16, 12), [0, 0.585, 0], [0, 0, 0], [1, 0.95, 1]),
    xf(rbox(0.105, 0.05, 0.08, 0.022), [0, 0.52, 0.03]),
  ]);
  G.orbPaint = merge([
    xf(sph(0.026, 10, 6), [-0.032, 0.59, 0.076], [0, -0.35, 0], [1, 1.1, 0.4]),
    xf(sph(0.026, 10, 6), [0.032, 0.59, 0.076], [0, 0.35, 0], [1, 1.1, 0.4]),
    xf(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 3), [0, 0.555, 0.083], [Math.PI / 2, 0, Math.PI]),
    xf(new THREE.BoxGeometry(0.006, 0.025, 0.006), [-0.016, 0.525, 0.071]), xf(new THREE.BoxGeometry(0.006, 0.025, 0.006), [0.016, 0.525, 0.071]),
  ]);
  // summon magic: halo ring round the orb, sparkles, ground circle with runes
  G.halo = xf(new THREE.TorusGeometry(0.15, 0.013, 6, 28), [0, 0, 0], [Math.PI / 2, 0, 0]);
  G.spark = new THREE.OctahedronGeometry(0.035, 0);
  G.circle = merge([
    xf(new THREE.RingGeometry(0.78, 0.86, 40), [0, 0, 0], [-Math.PI / 2, 0, 0]),
    xf(new THREE.RingGeometry(0.58, 0.62, 40), [0, 0, 0], [-Math.PI / 2, 0, 0]),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = i / 8 * Math.PI * 2;
      return xf(new THREE.CircleGeometry(0.05, 4), [Math.sin(a) * 0.7, 0, Math.cos(a) * 0.7], [-Math.PI / 2, 0, a]);
    }),
  ]);
  G.looseBone = xf(boneGeo(0.36, 0.052, true), [0, 0.18, 0]);
  G.looseRib = ribGeo(0.16, 0.04, 0, 1.2, 0.92);
  G.star = starGeo(0.1, 0.045, 0.026);
  return G;
}

// --- per-instance hit flash: lazily cloned materials, swapped in only while flashing
const WHITE = new THREE.Color(1, 1, 1);
function makeFlasher(root) {
  const meshes = [];
  root.traverse(o => { if (o.isMesh && !o.userData.noFlash) meshes.push({ o, base: o.material }); });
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
function meshIn(parent, geo, mat, p, r, shadow = true) {
  const o = new THREE.Mesh(geo, mat);
  o.castShadow = shadow; o.receiveShadow = true;
  if (p) o.position.set(...p);
  if (r) o.rotation.set(...r);
  parent.add(o); return o;
}
function fillCrown(grp, y = 0) {
  const m = mats(), g = geos();
  meshIn(grp, g.crownVelvet, m.velvet, [0, y, 0]);
  meshIn(grp, g.crownGold, m.gold, [0, y, 0]);
  meshIn(grp, g.crownGems, m.ruby, [0, y, 0], null, false);
  return grp;
}
function fillCape(grp, y = 0) {
  const m = mats(), g = geos();
  const cape = meshIn(grp, g.cape, m.cape, [0, y, 0]);
  meshIn(grp, g.cape, m.lining, [0, y, 0], null, false);
  meshIn(grp, g.capeTrim, m.fur, [0, y, 0]);
  meshIn(grp, g.capeSpots, m.spot, [0, y, 0], null, false);
  return cape;
}
function fillMantle(grp) {
  const m = mats(), g = geos();
  meshIn(grp, g.mantle, m.fur); meshIn(grp, g.mantleSpots, m.spot, null, null, false);
  meshIn(grp, g.clasp, m.gold, null, null, false);
  meshIn(grp, g.sash, m.velvet); meshIn(grp, g.sashGold, m.gold, null, null, false); meshIn(grp, g.sashGem, m.ruby, null, null, false);
}
function fillScepter(grp, orbMat, y = 0) {
  const m = mats(), g = geos();
  meshIn(grp, g.scepterGold, m.gold, [0, y, 0]);
  const orb = meshIn(grp, g.orb, orbMat || m.orb, [0, y, 0]);
  meshIn(grp, g.orbPaint, m.orbPaint, [0, y, 0], null, false);
  return orb;
}

// Fresh throwable copy of a piece ('crown' | 'cape' | 'scepter' | 'bone'), origin near its centre,
// in world scale. Shares geometry/materials: remove it from the scene, don't dispose its geometry.
export function makePiece(name) {
  const grp = new THREE.Group(); grp.name = 'king-' + name;
  const inner = new THREE.Group(); grp.add(inner);
  const m = mats(), g = geos();
  if (name === 'crown') { fillCrown(inner, -0.12); inner.scale.setScalar(SC * HS); }
  else if (name === 'cape') {
    const c = new THREE.Group(); c.position.y = 0.42; inner.add(c);
    fillCape(c); const mt = new THREE.Group(); mt.position.set(0, 0.42, -0.03); inner.add(mt); fillMantle(mt);
    inner.scale.setScalar(SC);
  } else if (name === 'scepter') { fillScepter(inner, null, -0.25); inner.scale.setScalar(SC); }
  else { meshIn(inner, g.looseBone, m.bone, [0, -0.18, 0]); inner.scale.setScalar(SC); }
  return grp;
}

const _e = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();

// ------------------------------------------------------------------ build
export function build() {
  const m = mats(), g = geos();
  const mesh = (geo, mat, parent, p, r, shadow = true) => meshIn(parent, geo, mat, p, r, shadow);
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const orbMat = m.orb.clone();       // per instance: glows when summoning

  const root = new THREE.Group();
  root.name = 'king';
  const scaler = group(root); scaler.scale.setScalar(SC);
  const body = group(scaler);
  mesh(g.torso, m.bone, body);
  const beltG = group(body, [0, 0.615, 0]);
  mesh(g.belt, m.gold, beltG, [0, -0.615, 0]);
  mesh(g.buckle, m.ruby, beltG, [0, -0.615, 0], null, false);

  const leg = side => {
    const hip = group(body, [side * 0.14, 0.56, -0.01]);
    mesh(g.thigh, m.bone, hip);
    const knee = group(hip, [0, -0.21, 0]);
    mesh(g.shin, m.bone, knee);
    const ankle = group(knee, [0, -0.195, 0]);
    mesh(g.foot, m.bone, ankle);
    return { hip, knee, ankle };
  };
  const arm = side => {
    const sh = group(body, [side * 0.31, 0.92, -0.03]);
    mesh(g.upperArm, m.bone, sh);
    const elbow = group(sh, [0, -0.2, 0]);
    const fore = group(elbow);
    mesh(g.foreArm, m.bone, fore);
    const wrist = group(fore, [0, -0.18, 0]);
    const hand = group(wrist);
    hand.rotation.y = side * 0.3;
    mesh(g.hand, m.bone, hand);
    mesh(g.rings, m.gold, hand);
    mesh(g.ringGems, m.ruby, hand, null, null, false);
    return { sh, elbow, fore, wrist };
  };
  const L = leg(1), R = leg(-1);
  const AL = arm(1), AR = arm(-1);     // AL (+X, screen right from the front) holds the scepter

  const scepter = group(AL.wrist, [0, -0.08, 0.02]);
  const orb = fillScepter(scepter, orbMat);
  const halo = group(scepter, [0, 0.585, 0]); halo.visible = false;
  const haloRing = mesh(g.halo, m.magic, halo, null, null, false);
  const sparks = [0, 1, 2, 3].map(() => mesh(g.spark, m.magic, halo, null, null, false));

  const mantle = group(body, [0, 0.935, -0.035]);
  fillMantle(mantle);
  const capeG = group(body, [0, 0.95, -0.05]);
  fillCape(capeG);

  const head = group(body, [0, 0.99, -0.005]);
  head.scale.setScalar(HS);
  mesh(g.cranium, m.bone, head);
  mesh(g.paint, m.paint, head, null, null, false);
  mesh(g.lids, m.bone, head, null, null, false);
  const crack = mesh(g.crack, m.paint, head, null, null, false); crack.visible = false;
  const jaw = group(head, [0, 0.075, -0.07]);
  mesh(g.jaw, m.bone, jaw);
  mesh(g.jawPaint, m.paint, jaw, null, null, false);
  const glint = mesh(g.glint, m.glint, head, null, null, false);
  glint.visible = false;
  const crown = group(head, [0.01, 0.345, -0.015]);
  fillCrown(crown);

  // magic circle on the ground (summon)
  const circle = mesh(g.circle, m.circle, root, [0, 0.025, 0], null, false);
  circle.receiveShadow = false; circle.visible = false; circle.renderOrder = 1; circle.userData.noFlash = true;

  // ---- the heap: crumpled cape at the bottom, bones, scepter beside, skull on top wearing the crown
  const pile = group(root); pile.visible = false;
  const pscale = group(pile); pscale.scale.setScalar(SC);
  const loose = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pcape = group(pscale, [0, 0.0, -0.05]);
  mesh(g.capeHeap, m.cape, pcape); mesh(g.capeHeapTrim, m.fur, pcape);
  const spots = [[-0.36, 0.12], [0.33, 0.2], [0.05, -0.34], [-0.28, -0.24], [0.36, -0.14], [-0.06, 0.36], [0.16, 0.04]];
  spots.forEach(([x, z], i) => {
    const b = mesh(g.looseBone, m.bone, pscale, [x + rnd(-0.04, 0.04), 0.1 + (i > 4 ? 0.08 : 0), z + rnd(-0.04, 0.04)]);
    b.rotation.order = 'YXZ';
    b.rotation.set(Math.PI / 2 + rnd(-0.15, 0.15), rnd(0, Math.PI * 2), 0);
    loose.push({ o: b, base: b.position.clone(), rot: b.rotation.clone(), ph: rnd(0, 6.3) });
  });
  [[0.08, 0.12, 0.15], [-0.1, 0.18, -0.12]].forEach(([x, y, r]) => {
    const rib = mesh(g.looseRib, m.bone, pscale, [x, y, rnd(-0.05, 0.08)], [r, rnd(0, 6.3), 0.1]);
    loose.push({ o: rib, base: rib.position.clone(), rot: rib.rotation.clone(), ph: rnd(0, 6.3) });
  });
  const pscep = group(pscale, [0.55, 0.06, 0.25]);
  pscep.rotation.set(Math.PI / 2, 0, rnd(0.9, 1.4));
  fillScepter(pscep, orbMat, -0.2);
  loose.push({ o: pscep, base: pscep.position.clone(), rot: pscep.rotation.clone(), ph: rnd(0, 6.3) });
  const pskull = group(pscale, [0.02, 0.28, 0.08]);
  pskull.rotation.set(-0.25, rnd(-0.4, 0.4), 0.3);
  const ph = group(pskull, [0, -0.2, 0]); ph.scale.setScalar(HS);
  mesh(g.cranium, m.bone, ph);
  mesh(g.paint, m.paint, ph, null, null, false);
  mesh(g.lids, m.bone, ph, null, null, false);
  const pcrack = mesh(g.crack, m.paint, ph, null, null, false);
  const pjaw = group(ph, [0, 0.075, -0.07]);
  pjaw.rotation.set(0.45, 0, 0.12);
  mesh(g.jaw, m.bone, pjaw);
  const pcrown = group(ph, [0.04, 0.37, -0.02]);
  pcrown.rotation.set(-0.15, 0, -0.45);
  fillCrown(pcrown);
  const skullBase = { p: pskull.position.clone(), r: pskull.rotation.clone() };
  const stars = group(root, [0.05, 1.05, 0.12]); stars.visible = false;
  const starM = [0, 1, 2, 3].map(() => mesh(g.star, m.star, stars, null, null, false));

  const flash = makeFlasher(root);

  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, hurt: 0, summon: 0, damage: 0, t: 0, seed: Math.random() * 10 };

  function apply() {
    const { phase: p, walk: a, panic: pk, rise: rk, hurt: hk, angry: ak, summon: sk } = S;
    const t = S.t + S.seed;
    const dmg = S.damage;
    const sw = Math.sin(p), cw = Math.cos(p);
    const idle = 1 - a;
    const breathe = Math.sin(t * 1.6) * idle * 0.012;
    // stately march: knees high-ish, pompous strut
    const legAmp = 0.5 + 0.25 * pk;
    L.hip.rotation.x = -sw * legAmp * a;
    R.hip.rotation.x = sw * legAmp * a;
    L.knee.rotation.x = Math.max(0, cw) * 0.85 * a;
    R.knee.rotation.x = Math.max(0, -cw) * 0.85 * a;
    L.ankle.rotation.x = -L.hip.rotation.x * 0.4 - L.knee.rotation.x * 0.55;
    R.ankle.rotation.x = -R.hip.rotation.x * 0.4 - R.knee.rotation.x * 0.55;
    L.hip.rotation.z = 0.04; R.hip.rotation.z = -0.04;
    // arms. AL = scepter arm, AR = free arm (hand on hip when idle / proud swing when walking)
    let lx = -0.35 + sw * 0.18 * a, lz = 0.18, le = 0.95;         // scepter carried in front
    let rx = -sw * 0.5 * a + 0.05 * idle, rz = 0.3 + 0.25 * idle, re = 0.35 + 0.9 * idle;
    // angry: thrust the scepter forward, free fist shaking
    lx = lerp(lx, -1.35 + Math.sin(t * 7) * 0.08, ak); le = lerp(le, 0.25, ak); lz = lerp(lz, 0.12, ak);
    rx = lerp(rx, -0.55 + Math.sin(t * 14) * 0.15, ak); re = lerp(re, 1.4, ak); rz = lerp(rz, 0.4, ak);
    // summon: scepter raised high and forward, free arm sweeping out
    const wob = Math.sin(t * 9) * 0.05;
    lx = lerp(lx, -1.38 + wob, sk); lz = lerp(lz, 0.45, sk); le = lerp(le, 0.1, sk);
    rx = lerp(rx, -1.1, sk); rz = lerp(rz, 1.05, sk); re = lerp(re, 0.2, sk);
    // panic: arms up flapping
    const flap = Math.sin(t * 22);
    lx = lerp(lx, -2.0 + flap * 0.3, pk); rx = lerp(rx, -2.0 - flap * 0.3, pk);
    lz = lerp(lz, 0.9, pk); rz = lerp(rz, 0.9, pk); le = lerp(le, 0.2, pk); re = lerp(re, 0.2, pk);
    // rise: clawing out of the grave
    const claw = Math.sin(t * 12);
    lx = lerp(lx, -2.3 + claw * 0.3, rk); rx = lerp(rx, -2.3 - claw * 0.3, rk);
    lz = lerp(lz, 0.45, rk); rz = lerp(rz, 0.45, rk); le = lerp(le, 0.55 + Math.abs(claw) * 0.3, rk); re = lerp(re, 0.55 + Math.abs(claw) * 0.3, rk);
    // hurt: flung back
    lx = lerp(lx, -1.6, hk); rx = lerp(rx, -1.5, hk); lz = lerp(lz, 0.95, hk); rz = lerp(rz, 1.0, hk);
    le = lerp(le, 0.4, hk); re = lerp(re, 0.5, hk);
    if (dmg >= 3) { rx = lerp(rx, 0.15 + Math.sin(t * 3) * 0.15, 0.7); rz = lerp(rz, 0.12, 0.7); re = lerp(re, 0.1, 0.7); }
    AL.sh.rotation.set(lx, 0, lz); AR.sh.rotation.set(rx, 0, -rz);
    AL.elbow.rotation.x = -le; AR.elbow.rotation.x = -re;
    AL.wrist.rotation.set(0, 0, 0); AR.wrist.rotation.set(0, 0, 0);
    // scepter: aimed in body space (upright, tilting forward with the arm)
    const up = Math.max(pk, rk, hk);
    _e.set(lerp(lerp(0.12 + sw * 0.06 * a, 0.95, ak), 0.5 + wob, sk) - 0.3 * up, 0, lerp(lerp(-0.12, -0.05, ak), -0.2, sk) - 1.1 * up);
    _qa.setFromEuler(_e);
    _qb.setFromEuler(AL.sh.rotation).multiply(_qc.setFromEuler(AL.elbow.rotation)).multiply(_qc.setFromEuler(AL.wrist.rotation));
    scepter.quaternion.copy(_qb.invert().multiply(_qa));
    // body: proud chest-out sway
    body.position.y = BODY_Y + Math.abs(cw) * 0.03 * a + breathe + Math.abs(Math.sin(t * 20)) * 0.025 * pk + 0.03 * hk;
    body.position.z = -0.08 * hk;
    body.rotation.z = sw * 0.06 * a + Math.sin(t * 24) * 0.06 * rk;
    body.rotation.y = sw * 0.08 * a;
    body.rotation.x = -0.06 + 0.06 * a + 0.06 * ak - 0.12 * pk - 0.1 * rk - 0.32 * hk - 0.08 * sk;
    if (dmg >= 3) body.rotation.z += Math.sin(t * 2.4) * 0.06 + 0.05;
    // head: chin up (haughty), looks down at you when angry
    head.rotation.x = -0.08 + 0.14 * ak - 0.08 * pk - 0.3 * rk - 0.3 * hk - 0.2 * sk + Math.sin(p * 2) * 0.03 * a + (dmg >= 3 ? 0.1 : 0);
    head.rotation.z = -sw * 0.05 * a + Math.sin(t * 0.8) * 0.04 * idle + (dmg >= 3 ? 0.15 + Math.sin(t * 3.1) * 0.07 : 0);
    head.rotation.y = Math.sin(t * 0.6) * 0.18 * idle * (1 - sk) + Math.sin(t * 8) * 0.22 * pk - body.rotation.y * 0.5;
    // jaw: haughty "hmph" chatter, laugh when summoning, gasp when hurt / panicking
    let jo = Math.max(0, Math.sin(t * 5)) * 0.07;
    jo = lerp(jo, 0.04, ak);
    jo = lerp(jo, 0.3 + Math.max(0, Math.sin(t * 16)) * 0.22, sk);
    jo = lerp(jo, 0.55 + Math.sin(t * 28) * 0.08, pk);
    jo = lerp(jo, 0.5, hk);
    jo = lerp(jo, 0.3 + Math.max(0, Math.sin(t * 9)) * 0.2, rk);
    jaw.rotation.set(jo, 0, dmg >= 3 ? 0.12 : 0);
    // crown hops on a hurt, wobbles in panic
    crown.position.y = 0.345 + hk * 0.05 + Math.abs(Math.sin(t * 20)) * 0.012 * pk;
    crown.rotation.set(-0.06 - 0.25 * hk, 0, 0.08 + Math.sin(t * 18) * 0.08 * pk + 0.15 * hk);
    // cape: sways with the stride, flutters in panic, billows when summoning
    capeG.rotation.x = 0.04 + Math.abs(sw) * 0.12 * a + (Math.sin(t * 15) * 0.05 + 0.25) * pk + (0.2 + Math.sin(t * 6) * 0.05) * sk + 0.35 * hk;
    capeG.rotation.z = -sw * 0.05 * a;
    // anger glint
    glint.visible = ak > 0.02 || sk > 0.3;
    glint.scale.setScalar(0.5 + 0.5 * Math.max(ak, sk) + Math.sin(t * 8) * 0.08);
    // summon magic
    orbMat.emissiveIntensity = 0.25 + sk * (2.2 + Math.sin(t * 12) * 0.4);
    halo.visible = sk > 0.02 && dmg < 3;
    if (halo.visible) {
      const s = smooth(sk);
      halo.scale.setScalar(s * (1 + Math.sin(t * 10) * 0.06));
      haloRing.rotation.set(Math.sin(t * 2) * 0.4, t * 3, 0);
      sparks.forEach((o, i) => {
        const ang = t * 4 + i * Math.PI / 2;
        o.position.set(Math.cos(ang) * 0.22, Math.sin(ang * 2 + i) * 0.06 + 0.02, Math.sin(ang) * 0.22);
        o.rotation.set(t * 5, t * 3 + i, 0);
        o.scale.setScalar(0.8 + 0.4 * Math.sin(t * 13 + i * 2));
      });
    }
    circle.visible = sk > 0.02;
    if (circle.visible) { circle.scale.setScalar(smooth(sk) * (1 + Math.sin(t * 7) * 0.03)); circle.rotation.y = t * 0.8; }
    // damage
    crown.visible = dmg < 1;
    capeG.visible = mantle.visible = dmg < 2;
    scepter.visible = dmg < 3;
    crack.visible = dmg >= 3;
    beltG.rotation.set(dmg >= 3 ? 0.12 : 0, 0, dmg >= 3 ? 0.22 : 0);
    beltG.position.y = dmg >= 3 ? 0.59 : 0.615;
    // collapse: crumple (0..0.6), heap drops in (0.4..1)
    const k = S.collapsed, c = smooth(k / 0.6);
    body.visible = k < 0.6;
    body.scale.set(1 + 0.3 * c, 1 - 0.65 * c, 1 + 0.3 * c);
    const hp = smooth((k - 0.4) / 0.6);
    pile.visible = k > 0.4;
    pile.position.y = (1 - hp) * 0.7;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    pcrown.visible = dmg < 1; pcape.visible = dmg < 2; pscep.visible = dmg < 3; pcrack.visible = dmg >= 1;
    if (k > 0.4) circle.visible = false;
    const ft = S.flailT, fa = S.flail;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.025 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.05 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.025 * j);
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
    pskull.position.set(skullBase.p.x, skullBase.p.y + Math.max(0, Math.sin(ft * 19)) * 0.06 * fa, skullBase.p.z);
    pskull.rotation.set(skullBase.r.x, skullBase.r.y + Math.sin(ft * 17) * 0.25 * fa, skullBase.r.z + Math.sin(ft * 31) * 0.12 * fa);
    pcrown.rotation.z = -0.45 + Math.sin(t * 4) * 0.1 * hp;
    stars.visible = k > 0.7;
    if (stars.visible) {
      stars.position.y = dmg < 1 ? 1.0 : 0.78;
      starM.forEach((s, i) => {
        const ang = t * 2.6 + i * Math.PI / 2;
        s.position.set(Math.cos(ang) * 0.36, Math.sin(ang * 2) * 0.04, Math.sin(ang) * 0.36);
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
    // scepter raised, orb glows purple, halo + sparkles, magic circle on the ground
    setSummon(k) { S.summon = clamp01(k); apply(); },
    // 0 full regalia, 1 crown gone, 2 cape gone too, 3 scepter gone + cracked skull + limp arm
    setDamage(level) { S.damage = Math.max(0, Math.min(3, Math.round(level || 0))); apply(); },
    // live Object3Ds (getWorldPosition / getWorldQuaternion to spawn a flying copy there)
    pieces() { return { crown, cape: capeG, scepter }; },
    makePiece,
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); orbMat.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
