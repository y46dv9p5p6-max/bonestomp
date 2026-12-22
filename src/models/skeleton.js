// The skeleton toy line: cheap, glossy injection-moulded plastic figurines with chunky dog-bone
// limbs, big rounded skulls with sloppily painted sockets and small red glint eyes.
// build({ variant }) makes one of five figures (all share one rig and one pose API):
//   'normal'   skeleton (~1.4), the classic; the game gilds it for the golden skeleton
//   'knight'   Bone Knight (~1.45): dented kettle helmet with a red crest, big round shield.
//              Extras: setArmor(k), makePiece('helmet' | 'shield')
//   'big'      Big Bones (~1.85): hunched bruiser, barrel ribcage, huge shoulders, tiny cracked
//              skull with a band-aid, a bone club resting on its shoulder
//   'boneling' (~0.6): a tiny angry skeleton kid with an oversized skull (6 meshes, swarms)
//   'mage'     Skull Mage (~1.5 with hat): purple robe, floppy pointed hat, crooked staff with a
//              glowing cyan gem. Extra: setCast(k)
// Geometry and materials are shared module-wide (per variant). Most parts are merged into
// vertex-coloured meshes (bone + paint in one draw call). The normal skeleton keeps its painted
// sockets as separate meshes named "socket" (and the glint "eye") so the game's gold material
// swap leaves them dark. setFlash clones materials lazily per instance (only while flashing) and
// picks up whatever material is on a mesh at that moment, so it also works on a gilded skeleton.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// palette (sRGB)
const BONE = 0xf3e8c9, PAINT = 0x2a1c16, RED = 0xd8262b, WOOD = 0x9b5e30, WOOD_D = 0x5e3519,
  ROBE = 0x7c46c4, ROBE_D = 0x5a2f9a, GOLDEN = 0xf2c14e, TAPE = 0xeeb486, TAPE_PAD = 0xfbe2c4, STRAP = 0x7a4626;

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.36, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.2, ...o,
  });
  M = {
    bone: plastic(0xffffff, { roughness: 0.37, vertexColors: true }),      // vertex coloured bone + paint
    paint: plastic(PAINT, { roughness: 0.5, clearcoat: 0.3 }),             // normal skeleton's sockets
    glint: new THREE.MeshStandardMaterial({ color: 0xff1a0a, emissive: 0xff0800, emissiveIntensity: 1.1, roughness: 0.3 }),
    steel: plastic(0xb4bfcc, { metalness: 0.3, roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    cloth: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, clearcoat: 0.15,
      clearcoatRoughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xd9b8ff), sheenRoughness: 0.5 }),
    gem: new THREE.MeshStandardMaterial({ color: 0x40d8ff, emissive: 0x00c4ff, emissiveIntensity: 0.9, roughness: 0.15, toneMapped: false }),
    magic: new THREE.MeshBasicMaterial({ color: 0x38e4ff, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
  };
  return M;
}

// ------------------------------------------------------------------ geometry helpers
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...p),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...(typeof s === 'number' ? [s, s, s] : s)));
  return g.applyMatrix4(m);
};
const rbox = (w, h, d, r, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const sph = (r, ws = 10, hs = 7) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 2, rs = 8) => new THREE.CapsuleGeometry(r, len, cs, rs);
const cyl = (r0, r1, h, s = 10) => new THREE.CylinderGeometry(r1, r0, h, s);   // r0 bottom, r1 top
// paint a geometry with one vertex colour
function col(g, hex) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function merge(list) {
  const flat = list.map(g => g.index ? g.toNonIndexed() : g);
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => g !== out && g.dispose());
  return out;
}
// merge [geometry, colour] pairs into one vertex coloured geometry
const vmerge = pairs => merge(pairs.map(([g, c]) => col(g, c)));
const bone = list => list.map(g => [g, BONE]);
const paint = list => list.map(g => [g, PAINT]);

// A cartoon "dog bone": capsule shaft with twin knobs at both ends. Pivot at the top end, the
// bone hangs down to y = -len (so a limb group can rotate around its joint).
function boneParts(len, r, ws = 8, kr = 1.38, top = true) {
  const k = r * kr, o = r * 0.85;
  const out = [xf(cap(r, len, 2, 8), [0, -len / 2, 0]), xf(sph(k, ws, 6), [-o, -len, 0]), xf(sph(k, ws, 6), [o, -len, 0])];
  if (top) out.push(xf(sph(k, ws, 6), [-o, 0, 0]), xf(sph(k, ws, 6), [o, 0, 0]));
  return out;
}
// Horizontal rib: an open torus arc with the gap at the back (-Z), lying in XZ.
const ribGeo = (R, tube, y, sx = 1.15, sz = 0.8) =>
  xf(xf(new THREE.TorusGeometry(R, tube, 6, 16, Math.PI * 1.5), [0, 0, 0], [0, 0, -Math.PI / 4]),
    [0, y, 0], [Math.PI / 2, 0, 0], [sx, 1, sz]);
const footGeo = (w, h, d, y) => [xf(rbox(w, h, d, h * 0.47), [0, y - h / 2, d * 0.2]), xf(sph(w * 0.38), [0, y - h * 0.15, -d * 0.1])];
// chunky 3-finger hand (pivot at the wrist), mirrored by side
function handParts(s = 1, side = 1, y = 0) {
  return [
    xf(rbox(0.1, 0.08, 0.06, 0.028), [0, -0.04, 0]),
    xf(cap(0.019, 0.06, 2, 6), [-0.03, -0.1, 0.004], [0, 0, 0.12]),
    xf(cap(0.019, 0.07, 2, 6), [0, -0.105, 0.004]),
    xf(cap(0.019, 0.06, 2, 6), [0.03, -0.1, 0.004], [0, 0, -0.12]),
    xf(cap(0.018, 0.045, 2, 6), [0.055, -0.05, 0.01], [0, 0, -0.7]),
  ].map(g => xf(g, [0, y, 0], [0, side * 0.3, 0], s));
}

// The skull (origin = neck). The front of the cranium is a rounded box; decals use onFront(y)
// to sit on its surface. Options: s (scale), round (kid skull), brow (angry moulded brow
// ridges), crack + tape (Big Bones), tusks (underbite), jawS (jaw scale).
const onFront = y => {
  if (y <= 0.29) return { z: 0.19, tilt: 0 };
  const dy = Math.min(0.135, y - 0.29);
  return { z: 0.05 + Math.sqrt(0.14 * 0.14 - dy * dy), tilt: -Math.asin(dy / 0.14) };
};
function skull(o = {}) {
  const s = o.s ?? 1, js = o.jawS ?? 1, sr = o.sockR ?? 1;
  const cr = [
    xf(rbox(0.42, 0.33, 0.38, 0.14, 2), [0, 0.265, 0]),
    o.round ? xf(sph(0.225, 12, 8), [0, 0.31, -0.02], [0, 0, 0], [1.04, 0.95, 1.0])
      : xf(sph(0.2, 12, 8), [0, 0.3, -0.02], [0, 0, 0], [1.02, 0.85, 0.96]),
    xf(rbox(0.33, 0.1, 0.27, 0.045), [0, 0.135, 0.04]),
    xf(rbox(0.25, 0.065, 0.06, 0.022), [0, 0.088, 0.155]),
    xf(cap(0.034, 0.06, 2, 6), [0, 0.06, -0.06]),          // neck vertebra
  ];
  const gap = (x, y, z, h, tilt = 0) => xf(new THREE.BoxGeometry(0.014, h, 0.012), [x, y, z], [0, 0, tilt]);
  const sock = (x, y, r, tilt) => xf(sph(r, 12, 6), [x, y, 0.182], [0, 0, tilt], [1.0, 1.12, 0.32]);
  const sy = o.round ? 0.245 : 0.255;
  const pt = [
    sock(-0.092, sy, 0.074 * sr, 0.25), sock(0.093, sy - 0.005, 0.071 * sr, -0.18),
    xf(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 3), [0.002, 0.168, 0.188], [Math.PI / 2, 0, Math.PI]),
    gap(-0.062, 0.088, 0.186, 0.055, 0.04), gap(-0.003, 0.087, 0.186, 0.055, -0.05), gap(0.06, 0.089, 0.186, 0.055, 0.06),
  ];
  if (o.brow) {        // slanted brow ridges moulded over the sockets: an angry glare
    const b = o.brow;
    for (const sd of [-1, 1]) cr.push(xf(rbox(0.15, 0.05 * b, 0.06, 0.022), [sd * 0.088, sy + 0.083 * sr, 0.19], [0, 0, sd * 0.42]));
  }
  const extra = [];
  if (o.crack) {       // zigzag crack painted across the left of the forehead
    const pts = [[-0.03, 0.43], [-0.07, 0.385], [-0.04, 0.35], [-0.085, 0.315]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], f = onFront((y0 + y1) / 2);
      const len = Math.hypot(x1 - x0, y1 - y0);
      pt.push(xf(new THREE.BoxGeometry(0.016, len + 0.012, 0.012), [(x0 + x1) / 2, (y0 + y1) / 2, f.z + 0.003],
        [f.tilt, 0, Math.atan2(x1 - x0, y0 - y1)]));
    }
  }
  if (o.tape) {        // a band-aid cross on the right of the forehead
    const f = onFront(0.37);
    for (const a of [0.6, -0.6]) extra.push([xf(rbox(0.19, 0.052, 0.014, 0.007), [0.09, 0.37, f.z + 0.004], [f.tilt, 0, a]), TAPE]);
    extra.push([xf(rbox(0.05, 0.05, 0.02, 0.008), [0.09, 0.37, f.z + 0.007], [f.tilt, 0, 0]), TAPE_PAD]);
  }
  const jw = [
    xf(rbox(0.31, 0.085, 0.27, 0.04), [0, -0.01, 0.1]),
    xf(rbox(0.23, 0.05, 0.05, 0.018), [0, 0.03, 0.21]),
  ];
  if (o.tusks) for (const sd of [-1, 1]) jw.push(xf(cap(0.022, 0.05, 2, 6), [sd * 0.085, 0.075, 0.215], [0.15, 0, sd * 0.15]));
  const jp = [gap(-0.05, 0.03, 0.236, 0.045, -0.05), gap(0.008, 0.031, 0.236, 0.045, 0.04), gap(0.062, 0.03, 0.236, 0.045, 0)];
  const gl = [xf(sph(0.034 * sr, 8, 6), [-0.092, sy, 0.198]), xf(sph(0.034 * sr, 8, 6), [0.093, sy - 0.005, 0.198])];
  const S = g => xf(g, [0, 0, 0], [0, 0, 0], s);
  const SJ = g => xf(g, [0, 0, 0], [0, 0, 0], [s * js * (o.jawW ?? 1), s * js, s * js]);
  return { cr: cr.map(S), pt: pt.map(S), extra: extra.map(([g, c]) => [S(g), c]), jw: jw.map(SJ), jp: jp.map(SJ), gl: gl.map(S),
    jawPivot: [0, 0.075 * s, -0.07 * s] };
}
// skull as two vertex coloured meshes (head, jaw)
function skullVC(o) {
  const k = skull(o);
  return { head: vmerge([...bone(k.cr), ...paint(k.pt), ...k.extra]), jaw: vmerge([...bone(k.jw), ...paint(k.jp)]),
    glint: merge(k.gl), jawPivot: k.jawPivot };
}

// ------------------------------------------------------------------ per-variant geometry
const GEO = {};
function shared() {
  if (GEO.shared) return GEO.shared;
  return (GEO.shared = {
    looseBone: vmerge(bone(boneParts(0.3, 0.042)).map(([g, c]) => [xf(g, [0, 0.15, 0]), c])),
    looseRib: col(ribGeo(0.13, 0.032, 0), BONE),
  });
}
// the classic skeleton body (normal, knight and mage share these)
function classicBody() {
  if (GEO.classic) return GEO.classic;
  const torso = [
    xf(cap(0.036, 0.34, 2, 8), [0, 0.76, -0.1]),
    ribGeo(0.135, 0.032, 0.86), ribGeo(0.15, 0.033, 0.785), ribGeo(0.13, 0.031, 0.71),
    xf(rbox(0.06, 0.2, 0.035, 0.016), [0, 0.79, 0.115], [-0.08, 0, 0]),
    xf(cap(0.036, 0.4, 2, 8), [0, 0.915, -0.03], [0, 0, Math.PI / 2]),
    xf(sph(0.06), [-0.235, 0.915, -0.03]), xf(sph(0.06), [0.235, 0.915, -0.03]),
    xf(rbox(0.3, 0.11, 0.16, 0.05), [0, 0.575, -0.01]),
    xf(sph(0.07), [-0.11, 0.6, -0.01], [0, 0, 0], [1.1, 0.9, 1]),
    xf(sph(0.07), [0.11, 0.6, -0.01], [0, 0, 0], [1.1, 0.9, 1]),
    xf(cap(0.036, 0.06, 2, 8), [0, 0.655, -0.09]),
  ];
  const k = skull({});
  return (GEO.classic = {
    torso: vmerge(bone(torso)),
    thigh: vmerge(bone(boneParts(0.24, 0.042))),
    shin: vmerge(bone([...boneParts(0.22, 0.04), ...footGeo(0.13, 0.075, 0.2, -0.235)])),
    upperArm: vmerge(bone(boneParts(0.19, 0.036))),
    foreArm: [-1, 1].map(sd => vmerge(bone([...boneParts(0.17, 0.033), ...handParts(1, sd, -0.18)]))),
    // split skull for the normal skeleton (sockets stay separate meshes for the gold swap)
    cranium: vmerge(bone(k.cr)), paint: merge(k.pt), jaw: vmerge(bone(k.jw)), jawPaint: merge(k.jp), glint: merge(k.gl),
    jawPivot: k.jawPivot,
    vc: skullVC({}),         // knight / mage: one-mesh skull with painted sockets
  });
}

// Bone Knight armour (head-local / wrist-local coordinates)
function knightGeo() {
  if (GEO.knight) return GEO.knight;
  // dented kettle helmet: a squashed dome with a rolled brim, a neck guard and a nose bar
  const dome = new THREE.SphereGeometry(0.255, 20, 9, 0, Math.PI * 2, 0, Math.PI / 2);
  const dents = [[0.55, 0.62, 0.55, 0.045], [-0.7, 0.55, 0.2, 0.035], [0.1, 0.8, -0.6, 0.04]].map(([x, y, z, d]) =>
    ({ v: new THREE.Vector3(x, y, z).normalize(), d }));
  const p = dome.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const n = v.clone().normalize();
    let push = 0; for (const dn of dents) { const a = n.angleTo(dn.v); if (a < 0.45) push += dn.d * (0.5 + 0.5 * Math.cos(a / 0.45 * Math.PI)); }
    v.addScaledVector(n, -push); p.setXYZ(i, v.x, v.y, v.z);
  }
  dome.computeVertexNormals();
  const helmY = 0.335, HD = 0.255 * 0.84;
  const helmet = merge([
    xf(dome, [0, helmY, -0.015], [0, 0, 0], [1.0, 0.84, 1.0]),
    xf(new THREE.TorusGeometry(0.255, 0.03, 6, 22), [0, helmY, -0.015], [Math.PI / 2, 0, 0]),
    // neck guard: a flared skirt around the back
    xf(new THREE.CylinderGeometry(0.262, 0.285, 0.17, 16, 1, true, Math.PI * 0.62, Math.PI * 0.76), [0, helmY - 0.085, -0.015]),
    xf(new THREE.TorusGeometry(0.285, 0.022, 5, 12, Math.PI * 0.76), [0, helmY - 0.17, -0.015], [Math.PI / 2, 0, Math.PI * 0.12]),
    xf(rbox(0.055, 0.17, 0.035, 0.015), [0, helmY - 0.075, 0.262]),                   // nose bar
      ]);
  // red horsehair crest: blobs arcing from the front over the top and down the back
  const crest = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8, a = lerp(-0.85, 1.75, t), r = 0.048 + 0.03 * Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.8);
    crest.push(xf(sph(r, 10, 7), [0, helmY + (HD + 0.015) * Math.cos(a), -0.015 - (0.255 + 0.035) * Math.sin(a)],
      [a, 0, 0], [1.05, 1.1, 1.3]));
  }
  // round shield (faces +Z, origin at its centre)
  const SR = 0.27;
  const wood = [
    [xf(cyl(SR, SR, 0.045, 24), [0, 0, 0], [Math.PI / 2, 0, 0]), WOOD],
    ...[-0.1, 0.1].map(x => [xf(new THREE.BoxGeometry(0.012, 2 * Math.sqrt(SR * SR - x * x) - 0.04, 0.01), [x, 0, 0.024]), WOOD_D]),
  ];
  for (const a of [0.78, -0.78]) {      // crossed-bones emblem, flattened onto the front
    for (const g of boneParts(0.22, 0.021)) wood.push([xf(xf(g, [0, 0.11, 0]), [0, 0, 0.03], [0, 0, a], [1, 1, 0.55]), BONE]);
  }
  const steel = merge([
    xf(new THREE.TorusGeometry(SR, 0.032, 6, 26), [0, 0, 0]),
    xf(sph(0.06, 12, 6), [0, 0, 0.035], [0, 0, 0], [1, 1, 0.65]),
  ]);
  return (GEO.knight = { helmet, crest: vmerge(crest.map(g => [g, RED])), wood: vmerge(wood), steel });
}

// Big Bones: a hunched bruiser (all coordinates absolute, feet at y = 0)
function bigGeo() {
  if (GEO.big) return GEO.big;
  const torso = [
    xf(rbox(0.46, 0.17, 0.27, 0.07), [0, 0.7, -0.01]),                                    // pelvis
    xf(sph(0.1), [-0.15, 0.73, -0.01], [0, 0, 0], [1.15, 0.9, 1.05]), xf(sph(0.1), [0.15, 0.73, -0.01], [0, 0, 0], [1.15, 0.9, 1.05]),
    xf(cap(0.06, 0.5, 2, 8), [0, 1.03, -0.17]),                                           // spine
    ribGeo(0.25, 0.058, 1.29, 1.25, 0.86), ribGeo(0.27, 0.06, 1.17, 1.25, 0.86),
    ribGeo(0.255, 0.058, 1.05, 1.22, 0.86), ribGeo(0.215, 0.054, 0.94, 1.2, 0.86),
    xf(rbox(0.1, 0.36, 0.06, 0.03), [0, 1.13, 0.215], [-0.12, 0, 0]),                    // sternum
    xf(cap(0.075, 0.74, 2, 10), [0, 1.385, -0.05], [0, 0, Math.PI / 2]),                 // collarbone yoke
    xf(sph(0.14, 12, 9), [-0.45, 1.375, -0.05]), xf(sph(0.14, 12, 9), [0.45, 1.375, -0.05]),
    xf(cap(0.05, 0.08, 2, 8), [0, 1.43, -0.06]),
  ];
  // leather belt with an iron buckle
  const belt = [xf(rbox(0.52, 0.085, 0.31, 0.04), [0, 0.765, -0.01])];
  const buckle = [xf(rbox(0.12, 0.1, 0.03, 0.015), [0, 0.765, 0.15])];
  // the bone club (held in the right fist, grip at the origin, pointing +Y)
  const club = merge([
    ...bone([xf(cyl(0.045, 0.08, 0.72, 10), [0, 0.36, 0]), xf(sph(0.065), [-0.05, -0.02, 0]), xf(sph(0.065), [0.05, -0.02, 0]),
      xf(sph(0.115, 12, 8), [-0.09, 0.76, 0]), xf(sph(0.115, 12, 8), [0.09, 0.76, 0])]).map(([g, c]) => col(g, c)),
    col(xf(cyl(0.056, 0.06, 0.09, 10), [0, 0.12, 0]), STRAP),          // leather grip wrap
  ]);
  const IRON = 0x4f545c;
  const cuff = g => [xf(cyl(0.1, 0.095, 0.09, 12), [0, -0.21, 0]), IRON];
  const k = skullVC({ s: 0.8, brow: 1.6, crack: true, tape: true, tusks: true, jawS: 1.12, jawW: 1.1 });
  return (GEO.big = {
    torso: vmerge([...bone(torso), ...belt.map(g => [g, STRAP]), ...buckle.map(g => [g, IRON])]),
    club,
    thigh: vmerge(bone(boneParts(0.25, 0.076, 8, 1.2))),
    shin: vmerge(bone([...boneParts(0.23, 0.072, 8, 1.2), ...footGeo(0.21, 0.12, 0.3, -0.27)])),
    upperArm: vmerge(bone(boneParts(0.3, 0.07, 8, 1.2, false))),
    foreArm: [-1, 1].map(sd => vmerge([...bone([...boneParts(0.27, 0.078, 8, 1.2), ...handParts(1.75, sd, -0.29)]), cuff()])),
    ...k,
  });
}

// Boneling: a skull on legs. Legs and arms are single pieces.
function bonelingGeo() {
  if (GEO.boneling) return GEO.boneling;
  const body = [
    xf(rbox(0.14, 0.06, 0.095, 0.028), [0, 0.15, 0]),
    xf(cap(0.022, 0.08, 2, 6), [0, 0.2, -0.03]),
    ribGeo(0.062, 0.02, 0.225, 1.15, 0.8), ribGeo(0.052, 0.018, 0.19, 1.15, 0.8),
    xf(cap(0.022, 0.15, 2, 6), [0, 0.25, -0.01], [0, 0, Math.PI / 2]),
  ];
  const k = skull({ s: 0.7, round: true, brow: 1.25, sockR: 1.15, jawS: 0.85 });
  const ws = 8;
  return (GEO.boneling = {
    torso: vmerge(bone(body)),
    head: vmerge([...bone(k.cr), ...paint(k.pt), ...bone(k.jw.map(g => xf(g, k.jawPivot))), ...paint(k.jp.map(g => xf(g, k.jawPivot)))]),
    glint: merge(k.gl),
    leg: vmerge(bone([...boneParts(0.065, 0.03, ws), ...footGeo(0.085, 0.055, 0.12, -0.085)])),
    arm: [-1, 1].map(sd => vmerge(bone([...boneParts(0.07, 0.022, ws), xf(sph(0.036, 8, 6), [sd * 0.005, -0.1, 0.005], [0, 0, 0], [1, 1.1, 0.85])]))),
    loose: vmerge(bone([...boneParts(0.13, 0.026, ws).map(g => xf(g, [0.16, 0.032, 0.17], [Math.PI / 2, 0, 0.9])),
      ...boneParts(0.12, 0.024, ws).map(g => xf(g, [-0.22, 0.03, 0.03], [Math.PI / 2, 0, -0.5])),
      ...boneParts(0.1, 0.022, ws).map(g => xf(g, [0.19, 0.028, -0.15], [Math.PI / 2, 0, 2.2])),
      xf(ribGeo(0.06, 0.018, 0), [-0.07, 0.02, -0.18], [0.1, 0.4, 0])])),
  });
}

// Skull Mage: robe, sleeves, floppy hat, crooked staff
function mageGeo() {
  if (GEO.mage) return GEO.mage;
  const c = classicBody();
  // robe: a lathed bell with a wavy hem, collar and rope belt
  const prof = [[0.0, 0.07], [0.31, 0.07], [0.3, 0.16], [0.26, 0.34], [0.215, 0.55], [0.19, 0.74], [0.18, 0.86],
    [0.14, 0.93], [0.07, 0.965], [0.0, 0.97]].map(([r, y]) => new THREE.Vector2(r, y));
  const robe = new THREE.LatheGeometry(prof, 22);
  const p = robe.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z);
    const w = clamp01((0.3 - y) / 0.23);                         // only the lower robe ripples
    const rr = 1 + w * 0.06 * Math.sin(a * 5 + 0.6);
    p.setXYZ(i, x * rr, y + w * 0.035 * Math.sin(a * 5 + 0.6) + (y < 0.1 ? 0 : 0) - w * 0.02 * Math.cos(a), z * rr * 0.92);
  }
  robe.computeVertexNormals();
  const robeG = vmerge([
    [robe, ROBE],
    [xf(new THREE.TorusGeometry(0.115, 0.045, 7, 18), [0, 0.955, -0.01], [Math.PI / 2, 0, 0], [1, 1, 0.8]), ROBE_D],
    [xf(new THREE.TorusGeometry(0.212, 0.022, 6, 22), [0, 0.55, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]), GOLDEN],
    [xf(cap(0.02, 0.13, 2, 6), [0.08, 0.47, 0.19], [0.1, 0, 0.12]), GOLDEN],
    [xf(sph(0.03), [0.085, 0.395, 0.195]), GOLDEN],
  ]);
  // sleeves: wide bells from the shoulder past the elbow (pivot at the shoulder)
  const sleeve = vmerge([
    [xf(cyl(0.115, 0.07, 0.25, 12), [0, -0.12, 0]), ROBE],
    [xf(sph(0.075, 10, 7), [0, 0, 0]), ROBE],
    [xf(new THREE.TorusGeometry(0.11, 0.022, 5, 14), [0, -0.245, 0], [Math.PI / 2, 0, 0]), ROBE_D],
  ]);
  // floppy pointed hat (head-local): wavy brim + bent cone + golden band
  const brim = new THREE.CylinderGeometry(0.34, 0.34, 0.025, 26, 1);
  const bp = brim.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), r = Math.hypot(x, z), a = Math.atan2(x, z);
    if (r > 0.2) bp.setY(i, y - 0.045 * ((r - 0.2) / 0.14) ** 2 * (1 + 0.6 * Math.sin(a * 3 + 1)));
  }
  brim.computeVertexNormals();
  const H = 0.36;
  const coneProf = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; coneProf.push(new THREE.Vector2(0.2 * (1 - t) ** 1.15 + 0.004, t * H)); }
  const cone = new THREE.LatheGeometry(coneProf, 16);
  const cp = cone.attributes.position;
  for (let i = 0; i < cp.count; i++) {        // bend back, then flop the tip over
    const y = cp.getY(i), t = y / H;
    cp.setZ(i, cp.getZ(i) - 0.2 * t * t * t);
    cp.setY(i, y - 0.08 * t ** 4);
    cp.setX(i, cp.getX(i) + 0.04 * t * t);
  }
  cone.computeVertexNormals();
  const hatY = 0.385;
  const hat = vmerge([
    [xf(brim, [0, hatY, -0.01]), ROBE_D],
    [xf(cone, [0, hatY, -0.01]), ROBE_D],
    [xf(new THREE.TorusGeometry(0.19, 0.03, 6, 20), [0, hatY + 0.04, -0.01], [Math.PI / 2, 0, 0]), GOLDEN],
    // a little golden moon on the front
    [xf(new THREE.TorusGeometry(0.04, 0.014, 5, 10, Math.PI * 1.25), [0.0, hatY + 0.14, 0.16], [-0.42, 0, 2.1]), GOLDEN],
  ]);
  // crooked staff: pivot at the grip, gem on top
  const GRIP = 0.74, L = 1.18;
  const pts = [[0, 0], [0.02, 0.25], [-0.015, 0.5], [0.018, 0.78], [-0.01, 1.0], [0.0, L]].map(([x, y], i) =>
    new THREE.Vector3(x, y - GRIP, (i % 2 ? 0.012 : -0.01)));
  const staff = vmerge([
    [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.026, 6), WOOD],
    [xf(sph(0.036), [0, -GRIP, 0]), WOOD_D],
    [xf(new THREE.TorusGeometry(0.075, 0.022, 6, 12, Math.PI * 1.35), [0.0, L - GRIP + 0.085, 0], [0, 0, -0.55]), WOOD],
    [xf(sph(0.03), [-0.07, L - GRIP + 0.08, 0]), WOOD_D],
  ]);
  const gem = xf(new THREE.OctahedronGeometry(0.075, 0), [0, 0, 0], [0, 0.4, 0], [1, 1.45, 1]);
  const gemY = L - GRIP + 0.09;
  // casting swirl: two thin rings + sparkles (additive)
  const sw = [xf(new THREE.TorusGeometry(0.15, 0.008, 4, 28), [0, 0, 0], [Math.PI / 2 + 0.3, 0, 0]),
    xf(new THREE.TorusGeometry(0.2, 0.006, 4, 28, Math.PI * 1.3), [0, 0, 0], [Math.PI / 2 - 0.4, 0.3, 0])];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    sw.push(xf(new THREE.OctahedronGeometry(0.03 - (i % 2) * 0.012, 0), [Math.cos(a) * 0.24, Math.sin(a * 2) * 0.08, Math.sin(a) * 0.24]));
  }
  // feet poking out under the robe (pivot at the hip, y = 0.56)
  const leg = vmerge(bone([xf(cap(0.04, 0.09, 2, 8), [0, -0.43, 0]), ...footGeo(0.13, 0.075, 0.2, -0.485)]));
  // heap: a puddle of robe
  const pud = new THREE.LatheGeometry([[0.4, 0.0], [0.36, 0.035], [0.2, 0.065], [0, 0.07]].map(([r, y]) => new THREE.Vector2(r, y)), 22);
  const pp = pud.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i), z = pp.getZ(i), a = Math.atan2(x, z), rr = 1 + 0.12 * Math.sin(a * 4 + 1) + 0.06 * Math.sin(a * 7);
    pp.setXYZ(i, x * rr, pp.getY(i) * (1 + 0.5 * Math.sin(a * 3)), z * rr);
  }
  pud.computeVertexNormals();
  return (GEO.mage = {
    robe: robeG, sleeve, hat, staff, gem, gemY, swirl: merge(sw), leg, puddle: vmerge([[pud, ROBE]]), foreArm: c.foreArm,
  });
}

// --- per-instance hit flash: lazily cloned materials, swapped in only while flashing. The
// current material of each mesh is captured when the flash starts (so a gilded skeleton works).
const WHITE = new THREE.Color(1, 1, 1);
function makeFlasher(root) {
  const meshes = [];
  root.traverse(o => { if (o.isMesh && !o.userData.noFlash) meshes.push({ o, base: null }); });
  const clones = new Map();
  let on = false;
  const set = k => {
    if (!(k > 0.001)) { if (on) { for (const m of meshes) m.o.material = m.base; on = false; } return; }
    if (!on) {
      for (const m of meshes) {
        m.base = m.o.material;
        if (!clones.has(m.base)) clones.set(m.base, m.base.clone());
        m.o.material = clones.get(m.base);
      }
      on = true;
    }
    for (const [b, c] of clones) {
      c.color.copy(b.color).lerp(WHITE, k);
      if (c.emissive) { c.emissive.copy(b.emissive).lerp(WHITE, k * 0.9); c.emissiveIntensity = lerp(b.emissiveIntensity, 1, k); }
    }
  };
  set.dispose = () => { set(0); clones.forEach(c => c.dispose()); clones.clear(); };
  return set;
}

// ------------------------------------------------------------------ build
const VARIANTS = ['normal', 'knight', 'big', 'boneling', 'mage'];
// standing heights (top of skull / crest / hat at rest)
const HEIGHTS = { normal: 1.42, knight: 1.45, big: 1.84, boneling: 0.61, mage: 1.5 };

export function build(opts = {}) {
  const variant = VARIANTS.includes(opts.variant) ? opts.variant : 'normal';
  const m = mats(), sh = shared();
  const mesh = (geo, mat, parent, p, r, name) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = true; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    if (name) o.name = name;
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group();
  root.name = variant === 'normal' ? 'skeleton' : 'skeleton-' + variant;
  const fig = group(root);               // per-variant overall scale
  const body = group(fig);
  const X = {};                          // variant extras
  let L, R, AL, AR, head, jaw = null, glint;

  // generic limb builders: hip -> knee (or one piece), shoulder -> elbow (or one piece)
  const leg = (side, hipP, thighG, kneeDrop, shinG) => {
    const hip = group(body, hipP);
    if (!shinG) { mesh(thighG, m.bone, hip); return { hip, knee: null }; }
    mesh(thighG, m.bone, hip);
    const knee = group(hip, [0, -kneeDrop, 0]);
    mesh(shinG, m.bone, knee);
    return { hip, knee };
  };
  const arm = (side, shP, upG, elbowDrop, foreG, upMat = m.bone) => {
    const shd = group(body, shP);
    mesh(upG, upMat, shd);
    if (!foreG) return { sh: shd, elbow: null, wrist: shd };
    const elbow = group(shd, [0, -elbowDrop, 0]);
    mesh(foreG, m.bone, elbow);
    return { sh: shd, elbow, wrist: group(elbow, [0, -0.18, 0]) };
  };

  // pose tuning per variant
  const P = { legAmp: 0.55, kneeAmp: 0.75, armAmp: 0.55, bob: 0.045, sway: 0.05, lean: 0.06, splay: 0.14, elbow: 0.25,
    headBob: 0.04, chatter: 1, up: 2.75, upZ: 0.15, upEl: 0.15 };

  if (variant === 'normal' || variant === 'knight') {
    const g = classicBody();
    if (variant === 'knight') fig.scale.setScalar(0.91);
    mesh(g.torso, m.bone, body);
    L = leg(-1, [-0.105, 0.56, -0.01], g.thigh, 0.25, g.shin); R = leg(1, [0.105, 0.56, -0.01], g.thigh, 0.25, g.shin);
    AL = arm(-1, [-0.245, 0.905, -0.03], g.upperArm, 0.2, g.foreArm[0]); AR = arm(1, [0.245, 0.905, -0.03], g.upperArm, 0.2, g.foreArm[1]);
    head = group(body, [0, 0.955, -0.02]);
    if (variant === 'normal') {
      mesh(g.cranium, m.bone, head, null, null, 'skull');
      mesh(g.paint, m.paint, head, null, null, 'socket');
      jaw = group(head, g.jawPivot);
      mesh(g.jaw, m.bone, jaw, null, null, 'jaw');
      mesh(g.jawPaint, m.paint, jaw, null, null, 'socket-teeth');
      glint = mesh(g.glint, m.glint, head, null, null, 'eye-glint');
    } else {
      mesh(g.vc.head, m.bone, head);
      jaw = group(head, g.vc.jawPivot);
      mesh(g.vc.jaw, m.bone, jaw);
      glint = mesh(g.vc.glint, m.glint, head, null, null, 'eye-glint');
      const k = knightGeo();
      X.helmet = group(head);
      mesh(k.helmet, m.steel, X.helmet, null, null, 'helmet');
      mesh(k.crest, m.bone, X.helmet, null, null, 'helmet-crest');
      X.shield = group(AL.wrist, [0.05, -0.02, 0.075]);
      mesh(k.wood, m.bone, X.shield, null, null, 'shield');
      mesh(k.steel, m.steel, X.shield, null, null, 'shield-rim');
      X.armor = 1;
      Object.assign(P, { armAmp: 0.5, lean: 0.08 });
    }
  } else if (variant === 'big') {
    const g = bigGeo();
    fig.scale.setScalar(1.03);
    mesh(g.torso, m.bone, body);
    L = leg(-1, [-0.17, 0.66, -0.01], g.thigh, 0.265, g.shin); R = leg(1, [0.17, 0.66, -0.01], g.thigh, 0.265, g.shin);
    AL = arm(-1, [-0.47, 1.36, -0.05], g.upperArm, 0.31, g.foreArm[0]); AR = arm(1, [0.47, 1.36, -0.05], g.upperArm, 0.31, g.foreArm[1]);
    head = group(body, [0, 1.415, 0.04]);
    mesh(g.head, m.bone, head);
    jaw = group(head, g.jawPivot);
    mesh(g.jaw, m.bone, jaw);
    glint = mesh(g.glint, m.glint, head, null, null, 'eye-glint');
    AR.wrist.position.y = -0.3;
    X.club = group(AR.wrist, [0, 0.05, 0.0]);
    mesh(g.club, m.bone, X.club, null, null, 'club');
    Object.assign(P, { legAmp: 0.36, kneeAmp: 0.5, armAmp: 0.32, bob: 0.06, sway: 0.11, lean: 0.2, splay: 0.22, elbow: 0.4,
      headBob: 0.07, chatter: 0.6, up: 1.25, upZ: 0.85, upEl: 0.5 });
  } else if (variant === 'boneling') {
    const g = bonelingGeo();
    mesh(g.torso, m.bone, body);
    L = leg(-1, [-0.05, 0.14, 0], g.leg); R = leg(1, [0.05, 0.14, 0], g.leg);
    AL = arm(-1, [-0.09, 0.245, -0.01], g.arm[0]); AR = arm(1, [0.09, 0.245, -0.01], g.arm[1]);
    head = group(body, [0, 0.245, 0.0]);
    mesh(g.head, m.bone, head);
    glint = mesh(g.glint, m.glint, head, null, null, 'eye-glint');
    Object.assign(P, { legAmp: 0.85, armAmp: 0.95, bob: 0.03, sway: 0.1, lean: 0.12, splay: 0.35, elbow: 0, headBob: 0.1 });
  } else {   // mage
    const g = mageGeo(), c = classicBody();
    fig.scale.setScalar(0.92);
    mesh(g.robe, m.cloth, body);
    X.robe = body.children[0];
    L = leg(-1, [-0.09, 0.56, -0.01], g.leg); R = leg(1, [0.09, 0.56, -0.01], g.leg);
    AL = arm(-1, [-0.2, 0.89, -0.02], g.sleeve, 0.2, g.foreArm[0], m.cloth);
    AR = arm(1, [0.2, 0.89, -0.02], g.sleeve, 0.2, g.foreArm[1], m.cloth);
    head = group(body, [0, 0.96, -0.01]);
    mesh(c.vc.head, m.bone, head);
    jaw = group(head, c.vc.jawPivot);
    mesh(c.vc.jaw, m.bone, jaw);
    glint = mesh(c.vc.glint, m.glint, head, null, null, 'eye-glint');
    mesh(g.hat, m.cloth, head, null, null, 'hat');
    X.staff = group(AR.wrist, [-0.005, -0.04, 0.02]);
    mesh(g.staff, m.bone, X.staff, null, null, 'staff');
    X.gemMat = m.gem.clone();
    X.gem = mesh(g.gem, X.gemMat, X.staff, [0, g.gemY, 0], null, 'gem');
    X.gem.castShadow = false;
    X.swirl = mesh(g.swirl, m.magic, X.staff, [0, g.gemY, 0], null, 'magic');
    X.swirl.castShadow = false; X.swirl.receiveShadow = false; X.swirl.visible = false; X.swirl.userData.noFlash = true;
    X.cast = 0;
    Object.assign(P, { legAmp: 0.32, kneeAmp: 0, armAmp: 0.4, bob: 0.03, sway: 0.04, lean: 0.03, splay: 0.2, elbow: 0.35 });
  }
  glint.visible = false; glint.castShadow = false;

  // ---- the heap: loose bones + skull lying on the ground (random per instance)
  const pile = group(root); pile.visible = false;
  const loose = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const addLoose = o => { loose.push({ o, base: o.position.clone(), rot: o.rotation.clone(), ph: rnd(0, 6.3) }); return o; };
  const hs = { normal: 1, knight: 0.95, big: 1.45, boneling: 1, mage: 0.92 }[variant];
  let pskull;
  if (variant === 'boneling') {
    const g = bonelingGeo();
    addLoose(mesh(g.loose, m.bone, pile, [0, 0, 0], [0, rnd(0, 6.3), 0]));
    pskull = group(pile, [0.02, 0.0, 0.06]);
    mesh(g.head, m.bone, pskull, [0, -0.03, 0]);
    pskull.rotation.set(-0.35, rnd(-0.6, 0.6), 0.5);
  } else {
    const spots = variant === 'mage' ? [[-0.3, 0.12], [0.3, -0.05], [0.05, -0.32]]
      : [[-0.3, 0.1], [0.28, 0.18], [0.04, -0.28], [-0.24, -0.2], [0.3, -0.12], [-0.05, 0.3]];
    spots.forEach(([x, z], i) => {
      const b = mesh(sh.looseBone, m.bone, pile, [(x + rnd(-0.04, 0.04)) * hs, (0.045 + (i > 3 ? 0.07 : 0)) * hs, (z + rnd(-0.04, 0.04)) * hs]);
      b.rotation.order = 'YXZ';
      b.rotation.set(Math.PI / 2 + rnd(-0.15, 0.15), rnd(0, Math.PI * 2), 0);
      b.scale.setScalar(hs * (variant === 'big' ? 1.15 : 1));
      addLoose(b);
    });
    if (variant !== 'mage') {
      const rib = mesh(sh.looseRib, m.bone, pile, [rnd(-0.08, 0.08) * hs, 0.05 * hs, rnd(-0.05, 0.08) * hs], [0.15, rnd(0, 6.3), 0.1]);
      rib.scale.setScalar(hs * (variant === 'big' ? 1.4 : 1));
      addLoose(rib);
    }
    const sk = variant === 'big' ? 0.8 : 1;       // skull scale (geometry is already scaled for big)
    pskull = group(pile, [0.05 * hs, 0.13 * hs * sk, 0.08 * hs]);
    pskull.scale.setScalar(variant === 'normal' || variant === 'big' ? 1 : hs);
    if (variant === 'normal') {
      const g = classicBody();
      mesh(g.cranium, m.bone, pskull, [0, -0.13, 0], null, 'skull');
      mesh(g.paint, m.paint, pskull, [0, -0.13, 0], null, 'socket');
      const pj = group(pskull, [0, -0.13 + 0.075, -0.07]); pj.rotation.x = 0.35;
      mesh(g.jaw, m.bone, pj, null, null, 'jaw');
      mesh(g.jawPaint, m.paint, pj, null, null, 'socket-teeth');
    } else {
      const g = variant === 'big' ? bigGeo() : classicBody().vc;
      const off = -0.13 * sk;
      mesh(g.head, m.bone, pskull, [0, off, 0]);
      const pj = group(pskull, [g.jawPivot[0], off + g.jawPivot[1], g.jawPivot[2]]); pj.rotation.x = 0.35;
      mesh(g.jaw, m.bone, pj);
      if (variant === 'knight') {          // the helmet, knocked askew next to the skull
        const k = knightGeo();
        X.pileHelmet = group(pile, [-0.27, 0.1, -0.1]);
        X.pileHelmet.rotation.set(0.35, rnd(0, 6.3), 0.55);
        mesh(k.helmet, m.steel, X.pileHelmet, [0, -0.35, 0]);
        mesh(k.crest, m.bone, X.pileHelmet, [0, -0.35, 0]);
      }
      if (variant === 'mage') {            // robe puddle under everything, hat on top, staff across
        const g2 = mageGeo();
        mesh(g2.puddle, m.cloth, pile, [0, 0, 0], [0, rnd(0, 6.3), 0]);
        const hat = group(pile, [0.24, 0.07, -0.2]);
        hat.rotation.set(-0.2, rnd(0, 6.3), -0.75);
        mesh(g2.hat, m.cloth, hat, [0, -0.36, 0]);
        const st = mesh(g2.staff, m.bone, pile, [-0.12, 0.05, 0.12], [Math.PI / 2, 0, rnd(0.6, 1.6)]);
        st.rotation.order = 'ZXY';
        mesh(g2.gem, X.gemMat, st, [0, g2.gemY, 0]);
      }
    }
    pskull.rotation.set(-0.3, rnd(-0.5, 0.5), 0.45);
  }
  const skullBase = { p: pskull.position.clone(), r: pskull.rotation.clone() };
  const flash = makeFlasher(root);

  // ---- pose state; every setter re-applies the whole pose (cheap: a few dozen numbers)
  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, t: 0 };

  function apply() {
    const { phase: p, walk: a, panic: pk, rise: rk, t, angry: an } = S;
    const sw = Math.sin(p), cw = Math.cos(p);
    const breathe = Math.sin(t * 2.2) * (1 - a) * 0.012;
    // legs (walk, plus a high-knee scramble when panicking)
    const legAmp = P.legAmp + 0.25 * pk;
    L.hip.rotation.x = -sw * legAmp * a;
    R.hip.rotation.x = sw * legAmp * a;
    if (L.knee) {
      L.knee.rotation.x = Math.max(0, cw) * P.kneeAmp * a;
      R.knee.rotation.x = Math.max(0, -cw) * P.kneeAmp * a;
    }
    if (variant === 'big') { L.hip.rotation.z = -0.06; R.hip.rotation.z = 0.06; }
    // arms: walk swing -> panic (straight up, flapping) -> rise (reaching up, clawing)
    let alx = sw * P.armAmp * a, arx = -sw * P.armAmp * a, az = 0, el = P.elbow + 0.15 * a;
    if (variant === 'boneling') { alx += -0.35 * an; arx += -0.35 * an; }          // fists up, ready to fight
    const flap = Math.sin(t * 24);
    alx = lerp(alx, -P.up + flap * 0.3, pk); arx = lerp(arx, -P.up - flap * 0.3, pk);
    az = lerp(az, P.upZ + 0.2, pk); el = lerp(el, P.upEl, pk);
    const claw = Math.sin(t * 13);
    alx = lerp(alx, -P.up - 0.1 + claw * 0.35, rk); arx = lerp(arx, -P.up - 0.1 - claw * 0.35, rk);
    az = lerp(az, P.upZ, rk); el = lerp(el, 0.6 + Math.abs(claw) * 0.4, rk);
    let elL = el, elR = el, azL = az, azR = az;
    if (variant === 'knight') {           // shield arm held across the front (blends out without armour)
      const k = X.armor * (1 - pk) * (1 - rk);
      alx = lerp(alx, -0.5 + sw * 0.08 * a, k); elL = lerp(elL, 0.95, k); azL = lerp(azL, -0.5, k);
    }
    if (variant === 'mage') {             // staff hand forward; casting raises it high
      const k = (1 - pk) * (1 - rk), c = X.cast;
      arx = lerp(arx, -0.35 - sw * 0.06 * a, k); elR = lerp(elR, 0.75, k); azR = lerp(azR, -0.1, k);
      arx = lerp(arx, -2.7 + Math.sin(t * 7) * 0.08, c); elR = lerp(elR, 0.25, c); azR = lerp(azR, 0.1, c);
      alx = lerp(alx, -1.1, c); azL = lerp(azL, 0.9, c); elL = lerp(elL, 0.7, c);
    }
    if (variant === 'big') {              // club resting on the right shoulder
      const k = (1 - pk) * (1 - rk);
      arx = lerp(arx, -0.25 + sw * 0.05 * a, k); elR = lerp(elR, 2.05, k); azR = lerp(azR, -0.05, k);
    }
    AL.sh.rotation.x = alx; AR.sh.rotation.x = arx;
    AL.sh.rotation.z = -P.splay - azL; AR.sh.rotation.z = P.splay + azR;
    if (AL.elbow) { AL.elbow.rotation.x = -elL; AR.elbow.rotation.x = -elR; }
    // body bob / sway
    const heavy = variant === 'big' ? Math.abs(sw) : Math.abs(cw);
    body.position.y = heavy * P.bob * a + breathe + Math.abs(Math.sin(t * 20)) * 0.03 * pk;
    body.rotation.z = sw * P.sway * a + Math.sin(t * 26) * 0.08 * rk;
    body.rotation.x = P.lean * a + 0.06 * an * (variant === 'boneling' || variant === 'big' ? 1 : 0) - 0.12 * pk - 0.1 * rk;
    if (variant === 'big') body.rotation.x += 0.08;            // always a bit hunched
    if (variant === 'boneling') body.rotation.y = Math.sin(p) * 0.15 * a;
    // head: counter-bob, tilt back when panicking or climbing
    head.rotation.x = -0.25 * pk - 0.35 * rk + Math.sin(p * 2) * P.headBob * a - (variant === 'big' ? 0.12 : 0);
    head.rotation.z = -sw * 0.06 * a * (variant === 'boneling' ? 2 : 1);
    head.rotation.y = Math.sin(t * 9) * 0.25 * pk;
    if (jaw) {           // idle chatter, wide open when panicking
      const chatter = (Math.max(0, Math.sin(t * 9)) * 0.12 + Math.max(0, Math.sin(t * 31)) * 0.05 * a) * P.chatter;
      jaw.rotation.x = lerp(chatter, 0.55 + Math.sin(t * 30) * 0.08, pk);
    } else {             // boneling: the whole skull hops and wobbles instead
      head.position.y = 0.245 + Math.abs(Math.sin(p)) * 0.025 * a + Math.max(0, Math.sin(t * 9)) * 0.01;
    }
    // anger glint
    glint.visible = an > 0.02;
    glint.scale.setScalar(0.5 + 0.5 * an + Math.sin(t * 8) * 0.08 * an);
    // held items stay upright (counter-rotate the arm chain)
    if (X.shield) {
      X.shield.rotation.x = -(AL.sh.rotation.x + AL.elbow.rotation.x + body.rotation.x);
      X.shield.rotation.z = -AL.sh.rotation.z * Math.cos(AL.sh.rotation.x) * 0.8;
      X.shield.rotation.y = 0.25;
    }
    if (X.club) {
      const up = Math.max(S.panic, S.rise);     // waved out sideways when panicking (stays under 1.9)
      X.club.rotation.x = -(AR.sh.rotation.x + AR.elbow.rotation.x + body.rotation.x) - lerp(1.3, 0.5, up);
      X.club.rotation.z = -AR.sh.rotation.z * Math.cos(AR.sh.rotation.x) + lerp(0.15, -1.75 + Math.sin(t * 24) * 0.12, up);
    }
    if (X.staff) {
      const c = X.cast;
      X.staff.rotation.x = -(AR.sh.rotation.x + AR.elbow.rotation.x + body.rotation.x) + 0.08 * (1 - c);
      X.staff.rotation.z = -AR.sh.rotation.z * Math.cos(AR.sh.rotation.x) - body.rotation.z;
      X.robe.rotation.z = -sw * 0.05 * a;
      X.robe.scale.set(1 + Math.sin(t * 30) * 0.03 * c, 1, 1 + Math.cos(t * 27) * 0.03 * c);
      body.position.y += c * (0.04 + Math.sin(t * 5) * 0.02);
      head.rotation.x -= 0.2 * c;
      X.gemMat.emissiveIntensity = 0.8 + 1.4 * c + Math.sin(t * 6) * 0.12;
      X.gem.scale.setScalar(1 + 0.35 * c);
      X.gem.rotation.y = t * (1 + 6 * c);
      X.swirl.visible = c > 0.02;
      X.swirl.scale.setScalar(0.4 + 0.75 * c);
      X.swirl.rotation.set(Math.sin(t * 3) * 0.3, t * 5, 0);
    }
    // collapse: standing body crumples (0..0.6), heap drops in (0.4..1)
    const k = S.collapsed;
    const c = smooth(k / 0.6);
    body.visible = k < 0.6;
    body.scale.set(1 + 0.35 * c, 1 - 0.7 * c, 1 + 0.35 * c);
    const hp = smooth((k - 0.4) / 0.6);
    pile.visible = k > 0.4;
    pile.position.y = (1 - hp) * 0.45;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    if (X.pileHelmet) X.pileHelmet.visible = X.armor > 0.5;
    // heap twitching (setFlail drives it)
    const ft = S.flailT, fa = S.flail;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.02 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.04 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.02 * j);
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
    pskull.position.set(skullBase.p.x, skullBase.p.y + Math.max(0, Math.sin(ft * 19)) * 0.05 * fa, skullBase.p.z);
    pskull.rotation.set(skullBase.r.x, skullBase.r.y + Math.sin(ft * 17) * 0.25 * fa, skullBase.r.z + Math.sin(ft * 31) * 0.12 * fa);
  }
  apply();

  const api = {
    root,
    variant,
    height: HEIGHTS[variant],
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    // t = time in seconds; the heap twitches while you keep calling it. setFlail(null) stops it.
    setFlail(t) { if (t == null || t === false) { S.flail = 0; } else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    // per-instance white hit flash (k 0..1); materials are cloned lazily on the first flash
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); if (X.gemMat) X.gemMat.dispose(); /* geometry and shared materials are module-wide */ },
  };
  if (variant === 'knight') {
    // 1 = helmet + shield on, 0 = knocked off (the game throws makePiece() copies)
    api.setArmor = k => { X.armor = clamp01(k); X.helmet.visible = X.shield.visible = X.armor > 0.5; apply(); };
    // a NEW standalone copy of 'helmet' or 'shield' (shares geometry/materials: do not dispose them)
    api.makePiece = name => {
      const k = knightGeo(), g = new THREE.Group();
      g.name = 'knight-' + name;
      if (name === 'shield') { mesh(k.wood, m.bone, g, null, null, 'shield'); mesh(k.steel, m.steel, g, null, null, 'shield-rim'); }
      else {   // helmet, origin near its centre
        mesh(k.helmet, m.steel, g, [0, -0.38, 0.015], null, 'helmet');
        mesh(k.crest, m.bone, g, [0, -0.38, 0.015], null, 'helmet-crest');
      }
      g.scale.setScalar(0.91);
      return g;
    };
  }
  if (variant === 'mage') {
    // 0..1: raises the staff, the gem flares and a swirl of sparkles spins up (right before a teleport)
    api.setCast = k => { X.cast = clamp01(k); apply(); };
  }
  return api;
}

// Frees the shared geometry/materials (only call when no skeleton is alive any more).
export function disposeShared() {
  const free = o => { for (const v of Object.values(o)) { if (v && v.isBufferGeometry) v.dispose(); else if (Array.isArray(v)) v.forEach(free1); else if (v && typeof v === 'object' && !v.isMaterial) free(v); } };
  const free1 = v => { if (v && v.isBufferGeometry) v.dispose(); };
  free(GEO);
  for (const k of Object.keys(GEO)) delete GEO[k];
  if (M) Object.values(M).forEach(x => x.dispose());
  M = null;
}
