// The skeleton toy line: cheap, glossy injection-moulded plastic figurines with chunky dog-bone
// limbs, big rounded skulls with sloppily painted sockets and small red glint eyes.
// build({ variant }) makes one of nine figures (all share one rig and one pose API):
//   'normal'   skeleton (~1.4), the classic; the game gilds it for the golden skeleton
//   'knight'   Bone Knight (~1.45): dented kettle helmet with a red crest, big round shield.
//              Extras: setArmor(k), makePiece('helmet' | 'shield')
//   'big'      Big Bones (~1.85): hunched bruiser, barrel ribcage, huge shoulders, tiny cracked
//              skull with a band-aid, a bone club resting on its shoulder
//   'boneling' (~0.6): a tiny angry skeleton kid with an oversized skull (6 meshes, swarms)
//   'mage'     Skull Mage (~1.5 with hat): purple robe, floppy pointed hat, crooked staff with a
//              glowing cyan gem. Extra: setCast(k)
//   'archer'   Bone Archer (~1.55 with hood + quiver): blue hood + dagged mantle, red-wrapped recurve bow,
//              quiver of red-fletched arrows. Extras: setDraw(k, nocked = true), setAim(pitch) or
//              setAim(yaw, pitch); module export makeArrow() (projectile, 0.62 long, tip +Z)
//   'bomber'   Bone Bomber (~1.45): orange bandana, hugging a big round black bomb with a
//              burning fuse. Extras: setFuse(k), setBomb(on); module export makeBomb()
//   'digger'   Bone Digger (~1.55 with hat): yellow hard hat with a headlamp, blue neckerchief,
//              shovel. Extras: setDig(phase, amount = 1) (setDig(null) stops), setBurrow(k)
//   'rider'    Bone Rider (~1.0 standing, ~0.62 above the seat when seated): a little jockey
//              skeleton with a red jockey cap, a red cape and a striped toy lance. Extra: setSeated(k) (default 1).
//              When seated its origin is the SEAT (bottom of the pelvis), not the feet.
//              dog.js build({ rider: true }) mounts one on a saddled Bone Hound.
// Geometry and materials are shared module-wide (per variant). Most parts are merged into
// vertex-coloured meshes (bone + paint in one draw call). The normal skeleton and the four newer
// variants keep their painted sockets as separate meshes named "socket" (and the glint "eye") so
// the game's gold material swap leaves them dark. setFlash clones materials lazily per instance
// (only while flashing) and picks up whatever material is on a mesh at that moment, so it also
// works on a gilded skeleton.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// palette (sRGB)
const BONE = 0xf3e8c9, PAINT = 0x2a1c16, RED = 0xd8262b, WOOD = 0x9b5e30, WOOD_D = 0x5e3519,
  ROBE = 0x7c46c4, ROBE_D = 0x5a2f9a, GOLDEN = 0xf2c14e, TAPE = 0xeeb486, TAPE_PAD = 0xfbe2c4, STRAP = 0x7a4626;
const HOOD = 0x2f6fd0, HOOD_D = 0x1d4c9c, LEATHER = 0x8c4f24, LEATHER_D = 0x5a3016, SHAFT = 0xe2b678, FLETCH = 0xe8262b,
  BOW = 0xb8692c, STEEL = 0xb3bdc9, STEEL_D = 0x6c7480, HAT = 0xffc21a, HAT_D = 0xe39a0a, DIRT = 0x8f5a2c, DIRT_D = 0x6a4020,
  DIRT_L = 0xa8703c, BANDANA = 0xff7417, BANDANA_D = 0xd9520a, BOMB = 0x26262e, BRASS = 0xd9a62e, ROPE = 0xd6b27a, SCARF = 0x2f78e0, CAPE = 0xe0262b, WHITE_P = 0xfff8ee;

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
    // newer variants
    clothD: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.66, clearcoat: 0.12,
      clearcoatRoughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color(0xfff0d8), sheenRoughness: 0.5, side: THREE.DoubleSide }),
    matte: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }),   // dirt, rope
    string: new THREE.MeshBasicMaterial({ color: 0xfff4dc }),
    bomb: plastic(BOMB, { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, emissive: 0xff1a00, emissiveIntensity: 0 }),
    spark: new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    lens: new THREE.MeshStandardMaterial({ color: 0xfff6c0, emissive: 0xffe680, emissiveIntensity: 1.6, roughness: 0.2, toneMapped: false }),
    beam: new THREE.MeshBasicMaterial({ color: 0xfff0a0, vertexColors: true, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
    sweat: plastic(0x8fdcff, { roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.9 }),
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
function classicTorsoParts() {
  return [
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
}
function classicBody() {
  if (GEO.classic) return GEO.classic;
  const torso = classicTorsoParts();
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

// ------------------------------------------------------------------ newer variants (archer, bomber, digger, rider)
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// an open-front lathe/sphere helper: sphere slice centred on c (theta from the top, phi gap at the front)
const sphSlice = (r, c, s, t0, t1, gap = 0, ws = 22, hs = 6) =>
  xf(new THREE.SphereGeometry(r, ws, hs, Math.PI / 2 + gap / 2, Math.PI * 2 - gap, t0, t1 - t0), c, [0, 0, 0], s);
// lumpy dirt mound (root-local, on the ground): a crater ring with clods around it
function moundGeo() {
  const prof = [[0.0, 0.18], [0.12, 0.17], [0.24, 0.14], [0.36, 0.09], [0.46, 0.04], [0.55, 0.0]].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(prof.reverse(), 26);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z), r = Math.hypot(x, z);
    const n = 1 + 0.1 * Math.sin(a * 5 + 1.3) + 0.06 * Math.sin(a * 9 + 0.4);
    p.setXYZ(i, x * n, y * (1 + 0.35 * Math.sin(a * 4 + r * 9)) , z * n);
  }
  g.computeVertexNormals();
  const parts = [[g, DIRT]];
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * Math.PI * 2 + 0.3 * Math.sin(i * 7), r = 0.5 + 0.14 * ((i * 37) % 5) / 5;
    parts.push([xf(sph(0.035 + 0.02 * (i % 3), 7, 5), [Math.sin(a) * r, 0.02, Math.cos(a) * r], [i, i * 2, 0], [1, 0.7, 1]), i % 2 ? DIRT_D : DIRT_L]);
  }
  for (let i = 0; i < 5; i++) {      // lumps on the slope
    const a = i / 5 * Math.PI * 2 + 0.6;
    parts.push([xf(sph(0.06, 8, 5), [Math.sin(a) * 0.3, 0.115, Math.cos(a) * 0.3], [0, 0, 0], [1, 0.6, 1]), i % 2 ? DIRT_L : DIRT_D]);
  }
  return vmerge(parts);
}

// one arrow, centred at the origin, tip toward +Z (~0.62 long), as [geometry, colour] pairs
function arrowParts() {
  const out = [
    [xf(cyl(0.013, 0.013, 0.5, 6), [0, 0, -0.03], [Math.PI / 2, 0, 0]), SHAFT],
    [xf(new THREE.ConeGeometry(0.036, 0.1, 8), [0, 0, 0.27], [Math.PI / 2, 0, 0]), STEEL],
    [xf(cyl(0.02, 0.02, 0.03, 8), [0, 0, 0.215], [Math.PI / 2, 0, 0]), STEEL_D],
    [xf(sph(0.018, 7, 5), [0, 0, -0.29]), LEATHER_D],
  ];
  for (let i = 0; i < 3; i++) {       // three fat red vanes
    const vane = xf(rbox(0.012, 0.06, 0.14, 0.006), [0, 0.034, -0.205], [0.12, 0, 0]);
    out.push([xf(vane, [0, 0, 0], [0, 0, i * Math.PI * 2 / 3]), FLETCH]);
  }
  return out;
}
// recurve bow (bow-local: grip at the origin, limbs along +-Y, the back faces +Z, the string side -Z)
const BOW_TIP = [0.445, -0.105];       // tip (y, z); the string runs between the two tips
function bowParts() {
  const half = [[0, 0], [0.1, -0.025], [0.2, -0.07], [0.29, -0.12], [0.36, -0.145], [0.41, -0.14], [0.445, -0.105]];
  const pts = [...half.slice(1).reverse().map(([y, z]) => V3(0, -y, z)), ...half.map(([y, z]) => V3(0, y, z))];
  const curve = new THREE.CatmullRomCurve3(pts);
  const TS = 30, RS = 7;
  const tube = new THREE.TubeGeometry(curve, TS, 1, RS);
  const p = tube.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const u = i / TS, r = lerp(0.04, 0.02, Math.abs(u - 0.5) * 2);
    curve.getPointAt(u, c);
    for (let j = 0; j <= RS; j++) {
      const idx = i * (RS + 1) + j;
      v.fromBufferAttribute(p, idx).sub(c).multiplyScalar(r);
      v.x *= 1.3;
      p.setXYZ(idx, c.x + v.x, c.y + v.y, c.z + v.z);
    }
  }
  tube.computeVertexNormals();
  return [
    [tube, BOW],
    [xf(cyl(0.048, 0.048, 0.15, 10), [0, 0, -0.004]), FLETCH],                // red grip wrap
    [xf(new THREE.TorusGeometry(0.048, 0.012, 5, 10), [0, 0.075, -0.004], [Math.PI / 2, 0, 0]), LEATHER_D],
    [xf(new THREE.TorusGeometry(0.048, 0.012, 5, 10), [0, -0.075, -0.004], [Math.PI / 2, 0, 0]), LEATHER_D],
    [xf(sph(0.03, 8, 6), [0, BOW_TIP[0], BOW_TIP[1]]), BONE], [xf(sph(0.03, 8, 6), [0, -BOW_TIP[0], BOW_TIP[1]]), BONE],
  ];
}
// the bow string: a thin 3-ring tube (top tip, nock, bottom tip), one per bow (positions are updated)
function stringGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
  const idx = [];
  for (let r = 0; r < 2; r++) for (let j = 0; j < 4; j++) {
    const a = r * 4 + j, b = r * 4 + (j + 1) % 4, c = a + 4, d = b + 4;
    idx.push(a, c, b, b, c, d);
  }
  g.setIndex(idx);
  return g;
}
function setString(g, nz, sway = 0) {
  const p = g.attributes.position, R = 0.008;
  const ring = (k, y, z, x = 0) => { for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2 + 0.785; p.setXYZ(k * 4 + j, x + Math.cos(a) * R, y, z + Math.sin(a) * R); } };
  ring(0, BOW_TIP[0], BOW_TIP[1]); ring(1, 0, nz, sway); ring(2, -BOW_TIP[0], BOW_TIP[1]);
  p.needsUpdate = true;
  g.computeBoundingSphere();
}

function archerGeo() {
  if (GEO.archer) return GEO.archer;
  // hood (head-local): a puffy dome with a face opening, a brim over the eyes and a floppy peak
  const hc = [0, 0.27, -0.025], hs = [1.12, 1.0, 1.07], HR = 0.262;
  const hoodParts = [
    [sphSlice(HR, hc, hs, 0, Math.PI * 0.41), HOOD],
    [sphSlice(HR, hc, hs, Math.PI * 0.41, Math.PI * 0.76, 1.95), HOOD],
    // rolled rim along the brim (front arc)
    [xf(new THREE.TorusGeometry(HR * Math.sin(Math.PI * 0.41), 0.026, 6, 14, 1.95 + 0.2), [hc[0], hc[1] + HR * Math.cos(Math.PI * 0.41), hc[2]],
      [Math.PI / 2, 0, Math.PI / 2 - (1.95 + 0.2) / 2], [hs[0], hs[2], 1]), HOOD_D],
    // floppy peak at the back
    [xf(new THREE.ConeGeometry(0.11, 0.26, 12, 3), [0, 0.47, -0.2], [-1.15, 0, 0]), HOOD],
    [xf(sph(0.035, 8, 6), [0, 0.54, -0.33]), HOOD_D],
  ];
  // the rim's side edges (vertical) down the face opening
  for (const sd of [-1, 1]) {
    const a = Math.PI / 2 + sd * (1.95 / 2), x = -Math.cos(a), z = Math.sin(a);
    const pts = [];
    for (let i = 0; i <= 5; i++) {
      const th = lerp(Math.PI * 0.41, Math.PI * 0.76, i / 5);
      pts.push(V3(hc[0] + x * HR * Math.sin(th) * hs[0], hc[1] + HR * Math.cos(th), hc[2] + z * HR * Math.sin(th) * hs[2]));
    }
    hoodParts.push([new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.024, 5), HOOD_D]);
  }
  // mantle with a dagged (zig-zag) hem over the shoulders (body space)
  const prof = [[0.1, 1.0], [0.21, 0.99], [0.335, 0.94], [0.38, 0.87], [0.39, 0.8]].map(([r, y]) => new THREE.Vector2(r, y));
  const mantle = new THREE.LatheGeometry(prof, 40);
  const mp = mantle.attributes.position;
  for (let i = 0; i < mp.count; i++) {
    const x = mp.getX(i), y = mp.getY(i), z = mp.getZ(i), a = Math.atan2(x, z);
    const tri = Math.abs(((a / (Math.PI * 2) * 10 + 10.25) % 1) - 0.5) * 2;
    const w = clamp01((0.84 - y) / 0.04);
    mp.setXYZ(i, x, y - 0.075 * tri * w, z * 0.92 - 0.025);
  }
  mantle.computeVertexNormals();
  const cloak = vmerge([[mantle, HOOD], [xf(new THREE.TorusGeometry(0.11, 0.03, 6, 16), [0, 0.995, -0.02], [Math.PI / 2, 0, 0], [1, 0.86, 1]), HOOD_D]]);
  // quiver on the back (built along +Y, then tilted so the arrows poke over the right shoulder)
  const q = [
    [xf(cyl(0.075, 0.09, 0.42, 12), [0, 0.21, 0]), LEATHER],
    [xf(new THREE.TorusGeometry(0.09, 0.017, 6, 14), [0, 0.42, 0], [Math.PI / 2, 0, 0]), LEATHER_D],
    [xf(new THREE.TorusGeometry(0.078, 0.014, 6, 14), [0, 0.05, 0], [Math.PI / 2, 0, 0]), LEATHER_D],
    [xf(sph(0.075, 10, 6), [0, 0.0, 0], [0, 0, 0], [1, 0.45, 1]), LEATHER_D],
  ];
  [[-0.03, 0.02, 0.0], [0.03, 0.025, 0.1], [0.0, -0.03, -0.12], [0.035, -0.025, 0.2], [-0.035, -0.02, -0.25]].forEach(([x, z, r], i) => {
    for (const [g, c] of arrowParts()) {
      if (c === STEEL || c === STEEL_D) { g.dispose(); continue; }
      q.push([xf(xf(g, [0, 0, 0], [-Math.PI / 2, 0, 0]), [x, 0.68 + (i % 2) * 0.04, z], [0, r * 3, r]), c]);
    }
  });
  const torso = [...bone(classicTorsoParts()),
    ...q.map(([g, c]) => [xf(g, [0.07, 0.62, -0.2], [-0.3, 0, -0.42]), c]),
    [xf(rbox(0.055, 0.5, 0.026, 0.012), [0.0, 0.77, 0.16], [-0.12, 0, 0.78]), LEATHER_D],   // quiver strap
    [xf(rbox(0.05, 0.05, 0.03, 0.012), [0.0, 0.77, 0.178], [-0.12, 0, 0.78]), BRASS],
  ];
  return (GEO.archer = {
    hood: vmerge(hoodParts), cloak, torso: vmerge(torso), bow: vmerge(bowParts()), arrow: vmerge(arrowParts()),
  });
}

// a puffed-up copy of the cranium, cut flat below the brow (the cut faces hide inside the skull)
// (stretched up enough to cover the round top of the cranium too)
const skullShell = (sc, y0, y1) => [xf(rbox(0.42, 0.33, 0.38, 0.14, 4), [0, 0.265, 0])].map(g => {
  g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, p.getX(i) * sc[0], Math.min(y1, Math.max(y0, 0.28 + (p.getY(i) - 0.28) * sc[1])), (p.getZ(i) + 0.005) * sc[2] - 0.005);
  }
  return g;      // the original normals still fit (the scale is nearly uniform)
});

function bomberGeo() {
  if (GEO.bomber) return GEO.bomber;
  // bandana (head-local): a tight orange wrap over the top of the skull, knot + tails at the back
  const band = [
    ...skullShell([1.075, 1.33, 1.09], 0.325, 9).map(g => [g, BANDANA]),
    [xf(sph(0.06, 9, 7), [0, 0.37, -0.24], [0, 0, 0], [1.15, 0.9, 0.8]), BANDANA_D],
    [xf(cap(0.045, 0.15, 2, 6), [-0.07, 0.28, -0.26], [0.5, 0, 0.55], [1.3, 1, 0.55]), BANDANA],
    [xf(cap(0.045, 0.13, 2, 6), [0.075, 0.29, -0.26], [0.45, 0, -0.65], [1.3, 1, 0.55]), BANDANA],
  ];
  // the bomb (bomb-local, centred): black ball on its own material; brass neck + painted shine
  const ball = sph(0.2, 20, 14);
  const cap2 = vmerge([
    [xf(cyl(0.07, 0.065, 0.07, 12), [0, 0.205, 0]), BRASS],
    [xf(new THREE.TorusGeometry(0.068, 0.014, 6, 14), [0, 0.18, 0], [Math.PI / 2, 0, 0]), BRASS],
    [xf(sph(0.06, 10, 6), [-0.085, 0.1, 0.14], [0.5, 0, 0.6], [1.1, 0.45, 0.3]), WHITE_P],     // cartoon shine
    [xf(sph(0.022, 6, 4), [-0.035, 0.155, 0.12], [0, 0, 0], [1, 1, 0.4]), WHITE_P],
  ]);
  // curly fuse (separate, non-indexed so drawRange can burn it down); keep the curve for the spark
  const fusePts = [[0, 0.23, 0], [0.01, 0.29, 0.0], [0.05, 0.34, -0.015], [0.105, 0.35, -0.02], [0.14, 0.32, -0.01], [0.13, 0.28, 0.01], [0.1, 0.29, 0.03], [0.1, 0.33, 0.04]]
    .map(([x, y, z]) => V3(x, y, z));
  const fuseCurve = new THREE.CatmullRomCurve3(fusePts);
  const FS = 24, FR = 5;
  const fuse = col(new THREE.TubeGeometry(fuseCurve, FS, 0.016, FR).toNonIndexed(), ROPE);
  const fuseTips = Array.from({ length: FS + 1 }, (_, i) => fuseCurve.getPointAt(i / FS));
  // spark burst: a hot core and eight star spikes (additive)
  const sp = [xf(sph(0.045, 8, 6), [0, 0, 0])];
  for (let i = 0; i < 8; i++) {
    const d = V3(Math.cos(i * 2.4) * Math.sin(1 + i), Math.cos(1 + i) * 0.8 + 0.3, Math.sin(i * 2.4) * Math.sin(1 + i)).normalize();
    const o = xf(new THREE.OctahedronGeometry(0.03, 0), [0, 0, 0], [0, 0, 0], [0.5, 2.8 - (i % 3) * 0.6, 0.5]);
    o.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d)).translate(d.x * 0.08, d.y * 0.08, d.z * 0.08);
    sp.push(o);
  }
  // sweat drops (head-local) for the panicked bomber
  const drop = (p, s) => [xf(sph(0.03, 8, 6), p, [0, 0, 0], [s, s, s * 0.7]), xf(new THREE.ConeGeometry(0.028 * s, 0.05 * s, 8), [p[0], p[1] + 0.035 * s, p[2]], [0, 0, 0], [1, 1, 0.7])];
  const sweat = merge([...drop([0.235, 0.27, 0.07], 1.5), ...drop([-0.23, 0.23, 0.09], 1.25)]);
  return (GEO.bomber = { band: vmerge(band), ball, cap: cap2, fuse, fuseSegs: FS, fuseRad: FR, fuseTips, spark: merge(sp), sweat });
}

function diggerGeo() {
  if (GEO.digger) return GEO.digger;
  // hard hat (head-local): dome + ridge + wide brim with a longer front, headlamp on the front
  const HY = 0.36;
  const dome = new THREE.SphereGeometry(0.25, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const brim = new THREE.CylinderGeometry(0.31, 0.32, 0.03, 26);
  const bp = brim.attributes.position;
  for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i); if (z > 0) bp.setZ(i, z * 1.1); }
  brim.computeVertexNormals();
  const hat = [
    [xf(dome, [0, HY, -0.01], [0, 0, 0], [1.04, 0.8, 1.06]), HAT],
    [xf(brim, [0, HY, 0.0]), HAT_D],
    [xf(new THREE.TorusGeometry(0.25, 0.034, 6, 18, Math.PI), [0, HY, -0.01], [0, Math.PI / 2, 0], [1.06, 0.8, 1]), HAT],
    // headlamp housing + strap clip
    [xf(cyl(0.06, 0.068, 0.07, 14), [0, HY + 0.12, 0.235], [Math.PI / 2 - 0.25, 0, 0]), 0x3a3f48],
    [xf(new THREE.TorusGeometry(0.06, 0.014, 6, 14), [0, HY + 0.128, 0.268], [-0.25, 0, 0]), STEEL],
    [xf(rbox(0.1, 0.06, 0.04, 0.015), [0, HY + 0.1, 0.205], [-0.25, 0, 0]), 0x3a3f48],
    // mud smudges
    [xf(sph(0.03, 6, 4), [0.15, HY + 0.13, 0.14], [0, 0, 0], [1.3, 0.6, 0.5]), DIRT],
    [xf(sph(0.025, 6, 4), [-0.17, HY + 0.07, 0.12], [0, 0, 0], [1.2, 0.6, 0.5]), DIRT],
  ];
  const lens = xf(cyl(0.048, 0.048, 0.02, 14), [0, HY + 0.13, 0.272], [Math.PI / 2 - 0.25, 0, 0]);
  // beam: a soft cone of light shining forward-down from the lamp (additive)
  const beam = xf(new THREE.CylinderGeometry(0.04, 0.2, 0.75, 14, 4, true), [0, -0.375, 0]);
  {                // fades out along its length (vertex alpha)
    const bp2 = beam.attributes.position, ca = new Float32Array(bp2.count * 4);
    for (let i = 0; i < bp2.count; i++) { const f = clamp01(-bp2.getY(i) / 0.75); ca.set([1, 1, 1, (1 - f) ** 1.6], i * 4); }
    beam.setAttribute('color', new THREE.BufferAttribute(ca, 4));
  }
  // neckerchief (body space): a blue triangle on the chest + a knot
  const scarf = vmerge([
    [xf(new THREE.TorusGeometry(0.1, 0.035, 6, 16), [0, 0.965, -0.02], [Math.PI / 2 + 0.1, 0, 0], [1, 0.86, 1]), SCARF],
    [xf(new THREE.ConeGeometry(0.1, 0.17, 3), [0, 0.88, 0.1], [Math.PI + 0.25, 0, 0], [1.2, 1, 0.35]), SCARF],
    [xf(sph(0.035, 8, 6), [0, 0.955, 0.1]), SCARF],
    // tool belt
    [xf(new THREE.TorusGeometry(0.155, 0.03, 6, 18), [0, 0.615, -0.01], [Math.PI / 2, 0, 0], [1.05, 0.62, 1]), LEATHER],
    [xf(rbox(0.06, 0.05, 0.03, 0.01), [0, 0.615, 0.1]), BRASS],
    [xf(rbox(0.09, 0.1, 0.07, 0.025), [0.16, 0.57, 0.02], [0, 0, 0.1]), LEATHER_D],
  ]);
  // shovel (shovel-local: the blade hangs below the origin, the handle runs up +Y to a D-grip)
  const blade = new THREE.Shape();
  blade.moveTo(-0.11, 0); blade.lineTo(0.11, 0);
  blade.bezierCurveTo(0.125, -0.12, 0.09, -0.21, 0, -0.27);
  blade.bezierCurveTo(-0.09, -0.21, -0.125, -0.12, -0.11, 0);
  const bg = new THREE.ExtrudeGeometry(blade, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1, curveSegments: 8 });
  bg.translate(0, -0.015, -0.006);
  const bpp = bg.attributes.position;
  for (let i = 0; i < bpp.count; i++) { const x = bpp.getX(i); bpp.setZ(i, bpp.getZ(i) - 2.2 * x * x); }   // scoop
  bg.computeVertexNormals();
  const shovel = vmerge([
    [bg, STEEL],
    [xf(cyl(0.032, 0.026, 0.12, 10), [0, 0.03, -0.01]), STEEL_D],
    [xf(cyl(0.023, 0.023, 0.8, 8), [0, 0.42, -0.01]), WOOD],
    [xf(cyl(0.026, 0.026, 0.06, 8), [0, 0.8, -0.01]), WOOD_D],
    [xf(new THREE.TorusGeometry(0.06, 0.018, 6, 12, Math.PI * 1.3), [0, 0.875, -0.01], [0, 0, -Math.PI * 0.15]), WOOD_D],
    [xf(cap(0.019, 0.1, 2, 6), [0, 0.925, -0.01], [0, 0, Math.PI / 2]), WOOD],
  ]);
  const dirt = vmerge([[xf(sph(0.085, 9, 6), [0, -0.12, 0.05], [0, 0, 0], [1.1, 0.9, 0.7]), DIRT],
    [xf(sph(0.05, 7, 5), [0.05, -0.08, 0.08]), DIRT_L], [xf(sph(0.045, 7, 5), [-0.05, -0.1, 0.07]), DIRT_D]]);
  return (GEO.digger = { hat: vmerge(hat), lens, beam, scarf, shovel, dirt, mound: moundGeo() });
}

function riderGeo() {
  if (GEO.rider) return GEO.rider;
  // tiny cape (cape-local: hangs from the neck pivot down the back), open at the front
  const capeG = new THREE.CylinderGeometry(0.17, 0.3, 0.42, 18, 3, true, Math.PI * 0.58, Math.PI * 0.84);
  const cp = capeG.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(x, z);
    const w = clamp01((0.0 - y) / 0.18);
    const r = 1 + 0.07 * Math.sin(a * 6) * w;
    cp.setXYZ(i, x * r, y - 0.21 + 0.03 * Math.sin(a * 6 + 1) * w, z * r);
  }
  capeG.computeVertexNormals();
  const cape = vmerge([[capeG, CAPE],
    [xf(new THREE.TorusGeometry(0.12, 0.028, 6, 16), [0, 0.0, -0.005], [Math.PI / 2, 0, 0], [1.05, 0.9, 1]), CAPE],
    [xf(sph(0.035, 8, 6), [0, -0.005, 0.11], [0, 0, 0], [1, 1, 0.6]), GOLDEN]]);
  // striped toy jousting lance (lance-local: grip at the origin, pointing +Y), vamplate cone, pennant
  const lance = [];
  const L0 = -0.16, L1 = 0.78;
  for (let i = 0; i < 6; i++) {
    const y0 = lerp(0.07, L1 - 0.12, i / 6), y1 = lerp(0.07, L1 - 0.12, (i + 1) / 6), r0 = lerp(0.05, 0.02, i / 6), r1 = lerp(0.05, 0.02, (i + 1) / 6);
    lance.push([xf(cyl(r0, r1, y1 - y0, 10), [0, (y0 + y1) / 2, 0]), i % 2 ? WHITE_P : RED]);
  }
  lance.push([xf(new THREE.ConeGeometry(0.03, 0.14, 10), [0, L1 - 0.05, 0]), STEEL],
    [xf(cyl(0.024, 0.024, 0.24, 8), [0, (L0 + 0.07) / 2, 0]), WOOD],
    [xf(sph(0.032, 8, 6), [0, L0, 0]), WOOD_D],
    [xf(new THREE.ConeGeometry(0.1, 0.11, 14, 1, true), [0, 0.075, 0], [Math.PI, 0, 0]), STEEL],
    [xf(new THREE.TorusGeometry(0.1, 0.012, 5, 14), [0, 0.13, 0], [Math.PI / 2, 0, 0]), STEEL_D]);
  const pen = new THREE.Shape(); pen.moveTo(0, 0); pen.lineTo(0, 0.12); pen.lineTo(0.2, 0.08); pen.lineTo(0.13, 0.06); pen.lineTo(0.2, 0.03); pen.lineTo(0, 0);
  lance.push([xf(new THREE.ExtrudeGeometry(pen, { depth: 0.01, bevelEnabled: false }), [0.01, L1 - 0.32, -0.005]), HAT]);
  // cape puddle for the heap
  const pud = new THREE.LatheGeometry([[0.3, 0.0], [0.26, 0.03], [0.14, 0.05], [0, 0.055]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
  const pp = pud.attributes.position;
  for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getZ(i), a = Math.atan2(x, z), rr = 1 + 0.14 * Math.sin(a * 3 + 1); pp.setXYZ(i, x * rr, pp.getY(i), z * rr * 0.8); }
  pud.computeVertexNormals();
  // red jockey cap with a yellow stripe, a visor and a pompom (head-local)
  const visor = new THREE.CylinderGeometry(0.2, 0.2, 0.025, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
  const capG = vmerge([
    ...skullShell([1.08, 1.34, 1.1], 0.33, 9).map(g => [g, CAPE]),
    ...skullShell([1.1, 1.36, 1.12], 0.35, 0.385).map(g => [g, HAT]),
    [xf(visor, [0, 0.335, 0.08], [0.18, 0, 0], [1.05, 1, 1.0]), CAPE],
    [xf(sph(0.05, 10, 7), [0, 0.505, -0.02]), HAT],
  ]);
  return (GEO.rider = { cape, cap: capG, lance: vmerge(lance), puddle: vmerge([[pud, CAPE]]) });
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

// --- two-bone arm IK (body space) used by the newer variants to put hands on held props.
// A = { sh, elbow } groups (bones hang along -Y). T = target for the grip point, pole = the side the
// elbow bends toward. Blends from the current (Euler) pose by w.
const _ik = { u: new THREE.Vector3(), v: new THREE.Vector3(), e: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(),
  qi: new THREE.Quaternion(), qt: new THREE.Quaternion() };
const NEG_Y = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
function solveArm(A, T, pole, w, l1 = 0.2, l2 = 0.23, twist = 0) {
  if (!(w > 0.001)) return;
  const { u, v, e, d, q, qi, qt } = _ik, S = A.sh.position;
  u.subVectors(T, S);
  const dist = Math.min(Math.max(u.length(), Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.002);
  u.normalize();
  v.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
  const a = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist))));
  e.copy(u).multiplyScalar(Math.cos(a) * l1).addScaledVector(v, Math.sin(a) * l1);      // elbow offset from S
  q.setFromUnitVectors(NEG_Y, d.copy(e).normalize());
  d.copy(u).multiplyScalar(dist).sub(e).normalize();                                     // forearm direction
  qi.copy(q).invert();
  qt.setFromUnitVectors(NEG_Y, d.applyQuaternion(qi));
  if (twist) qt.multiply(qi.setFromAxisAngle(UP, twist));
  A.sh.quaternion.slerp(q, Math.min(1, w));
  A.elbow.quaternion.slerp(qt, Math.min(1, w));
}
// orient a prop that hangs off A.wrist so it has body-space rotation Qb (blend w from its rest qRest)
function holdProp(item, A, Qb, w, qRest) {
  const q = _ik.q.copy(A.sh.quaternion).multiply(A.elbow.quaternion).invert().multiply(Qb);
  item.quaternion.copy(qRest).slerp(q, clamp01(w));
}
const _eu = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _va = new THREE.Vector3(),
  _vb = new THREE.Vector3(), _vc = new THREE.Vector3(), _vd = new THREE.Vector3(), _m4 = new THREE.Matrix4();
const qE = (x, y, z, out = _qa) => out.setFromEuler(_eu.set(x, y, z));

// ------------------------------------------------------------------ build
const NEWV = ['archer', 'bomber', 'digger', 'rider'];
const VARIANTS = ['normal', 'knight', 'big', 'boneling', 'mage', ...NEWV];
// the rider is a little jockey: its whole figure is scaled by RIDER_SCALE. When seated (the default)
// its origin is the seat, i.e. the bottom of the pelvis; standing up (setSeated(0)) it is the feet.
export const RIDER_SCALE = 0.66;
export const RIDER_SEAT_DROP = 0.52 * RIDER_SCALE;   // how far the seat is above the feet when standing
// standing heights (top of skull / crest / hat at rest)
const HEIGHTS = { normal: 1.42, knight: 1.45, big: 1.84, boneling: 0.61, mage: 1.5, archer: 1.55, bomber: 1.45, digger: 1.55, rider: 1.0 };
// dig cycle keys (body space): blade joint B, handle direction D, body lean, body twist, dirt on the blade
const DIGK = [
  [0.07, 0.34, 0.5, 0.0, 0.78, -0.62, 0.1, 0.0],     // raised, ready to stab
  [0.07, -0.07, 0.5, 0.0, 0.95, -0.3, 0.3, 0.0],     // stab into the ground
  [0.07, 0.0, 0.46, 0.0, 0.48, -0.88, 0.18, 0.0],    // lever back (scoop)
  [0.02, 0.44, 0.42, 0.12, 0.62, -0.78, 0.04, 0.15], // lift the dirt
  [-0.42, 0.56, 0.14, 0.62, 0.5, -0.6, 0.0, 0.5],    // toss it to the left
];
const DIGT = [0, 0.22, 0.34, 0.56, 0.78, 1];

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
  const fx = o => { o.castShadow = false; o.receiveShadow = false; o.userData.noFlash = true; return o; };

  const root = new THREE.Group();
  root.name = variant === 'normal' ? 'skeleton' : 'skeleton-' + variant;
  // v9: yaw first, then pitch: the game tips the root back/forward with rotation.x (attack wind-up, knock-back),
  // which should happen relative to the way the skeleton faces, not around the world X axis
  root.rotation.order = 'YXZ';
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
  } else if (NEWV.includes(variant)) {
    const g = classicBody();
    if (variant === 'rider') fig.scale.setScalar(RIDER_SCALE);
    mesh(variant === 'archer' ? archerGeo().torso : g.torso, m.bone, body);
    L = leg(-1, [-0.105, 0.56, -0.01], g.thigh, 0.25, g.shin); R = leg(1, [0.105, 0.56, -0.01], g.thigh, 0.25, g.shin);
    AL = arm(-1, [-0.245, 0.905, -0.03], g.upperArm, 0.2, g.foreArm[0]); AR = arm(1, [0.245, 0.905, -0.03], g.upperArm, 0.2, g.foreArm[1]);
    head = group(body, [0, 0.955, -0.02]);
    mesh(g.cranium, m.bone, head, null, null, 'skull');
    mesh(g.paint, m.paint, head, null, null, 'socket');
    jaw = group(head, g.jawPivot);
    mesh(g.jaw, m.bone, jaw, null, null, 'jaw');
    mesh(g.jawPaint, m.paint, jaw, null, null, 'socket-teeth');
    glint = mesh(g.glint, m.glint, head, null, null, 'eye-glint');
    if (variant === 'archer') {
      const a = archerGeo();
      mesh(a.hood, m.clothD, head, null, null, 'hood');
      mesh(a.cloak, m.clothD, body, null, null, 'mantle');
      X.bow = group(AL.wrist, [0, -0.05, 0]);
      mesh(a.bow, m.bone, X.bow, null, null, 'bow');
      X.strGeo = stringGeo(); setString(X.strGeo, BOW_TIP[1]);
      X.str = mesh(X.strGeo, m.string, X.bow, null, null, 'bowstring'); X.str.castShadow = false;
      X.arrow = mesh(a.arrow, m.bone, X.bow, [0.035, 0, 0], null, 'arrow');
      Object.assign(X, { draw: 0, nocked: true, aimP: 0, aimY: 0, twang: 0, qRest: qE(Math.PI / 2, 0, 0, new THREE.Quaternion()) });
    } else if (variant === 'bomber') {
      const b = bomberGeo();
      mesh(b.band, m.bone, head, null, null, 'bandana');
      X.sweat = fx(mesh(b.sweat, m.sweat, head, null, null, 'sweat-glint'));
      X.bomb = group(body, [0, 0.79, 0.31]);
      X.bombMat = m.bomb.clone();
      mesh(b.ball, X.bombMat, X.bomb, null, null, 'bomb');
      mesh(b.cap, m.bone, X.bomb, null, null, 'bomb-cap');
      X.fuseGeo = b.fuse.clone();
      X.fuse = mesh(X.fuseGeo, m.matte, X.bomb, null, null, 'fuse');
      X.spark = fx(mesh(b.spark, m.spark, X.bomb, null, null, 'fuse-glint'));
      Object.assign(X, { fuseK: 0, bombOn: true, fuseSegs: b.fuseSegs, fuseRad: b.fuseRad, fuseTips: b.fuseTips });
      Object.assign(P, { legAmp: 0.6, lean: 0.1 });
    } else if (variant === 'digger') {
      const d = diggerGeo();
      mesh(d.hat, m.bone, head, null, null, 'hardhat');
      fx(mesh(d.lens, m.lens, head, null, null, 'lamp-glint'));
      X.beam = fx(mesh(d.beam, m.beam, head, [0, 0.36 + 0.13, 0.28], [-1.3, 0, 0], 'lamp-glint-beam'));
      mesh(d.scarf, m.bone, body, null, null, 'scarf');
      X.shovel = group(body);
      mesh(d.shovel, m.bone, X.shovel, null, null, 'shovel');
      X.dirt = mesh(d.dirt, m.matte, X.shovel, null, null, 'dirt');
      X.mound = mesh(d.mound, m.matte, root, null, null, 'mound');
      X.mound.castShadow = false;
      Object.assign(X, { dig: 0, digPh: 0, digAge: 0, burrow: 0 });
      Object.assign(P, { lean: 0.08 });
    } else {     // rider
      const r = riderGeo();
      mesh(r.cap, m.bone, head, null, null, 'jockey-cap');
      X.cape = group(body, [0, 0.955, -0.045]);
      mesh(r.cape, m.clothD, X.cape, null, null, 'cape');
      X.lance = group(AR.wrist, [0, -0.05, 0]);
      mesh(r.lance, m.bone, X.lance, null, null, 'lance');
      Object.assign(X, { seated: 1, qRest: qE(Math.PI / 2, 0, 0, new THREE.Quaternion()) });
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
  const hs = { normal: 1, knight: 0.95, big: 1.45, boneling: 1, mage: 0.92, archer: 1, bomber: 1, digger: 1, rider: RIDER_SCALE }[variant];
  const split = variant === 'normal' || NEWV.includes(variant);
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
    if (split) {
      const g = classicBody();
      mesh(g.cranium, m.bone, pskull, [0, -0.13, 0], null, 'skull');
      mesh(g.paint, m.paint, pskull, [0, -0.13, 0], null, 'socket');
      const pj = group(pskull, [0, -0.13 + 0.075, -0.07]); pj.rotation.x = 0.35;
      mesh(g.jaw, m.bone, pj, null, null, 'jaw');
      mesh(g.jawPaint, m.paint, pj, null, null, 'socket-teeth');
      const prop = (geo, mat, p, r, name, order) => {       // a prop lying in the heap
        const o = mesh(geo, mat, pile, p.map(v => v * hs), null, name);
        if (order) o.rotation.order = order;
        o.rotation.set(...r); o.scale.setScalar(hs); return o;
      };
      if (variant === 'archer') {
        const a = archerGeo();
        mesh(a.hood, m.clothD, pskull, [0, -0.13, 0], null, 'hood');
        prop(a.bow, m.bone, [-0.05, 0.045, -0.12], [0, rnd(0, 6.3), Math.PI / 2], 'bow');
        prop(a.arrow, m.bone, [0.22, 0.03, 0.12], [0, rnd(0, 6.3), 0], 'arrow');
        prop(a.arrow, m.bone, [-0.2, 0.03, 0.2], [0, rnd(0, 6.3), 0.2], 'arrow');
      } else if (variant === 'bomber') {
        const b = bomberGeo();
        mesh(b.band, m.bone, pskull, [0, -0.13, 0], null, 'bandana');
        X.pileBomb = group(pile, [-0.3, 0.2, 0.12]);
        X.pileBomb.rotation.set(0.3, rnd(0, 6.3), 0.5);
        mesh(b.ball, X.bombMat, X.pileBomb, null, null, 'bomb');
        mesh(b.cap, m.bone, X.pileBomb, null, null, 'bomb-cap');
        mesh(X.fuseGeo, m.matte, X.pileBomb, null, null, 'fuse');
      } else if (variant === 'digger') {
        const d = diggerGeo();
        mesh(d.hat, m.bone, pskull, [0, -0.13, 0], null, 'hardhat');
        fx(mesh(d.lens, m.lens, pskull, [0, -0.13, 0], null, 'lamp-glint'));
        prop(d.shovel, m.bone, [0.02, 0.04, -0.05], [Math.PI / 2, rnd(0, 6.3), 0], 'shovel', 'YXZ');
      } else if (variant === 'rider') {
        const r = riderGeo();
        prop(r.puddle, m.clothD, [0, 0, 0], [0, rnd(0, 6.3), 0], 'cape');
        mesh(r.cap, m.bone, pskull, [0, -0.13, 0], null, 'jockey-cap');
        prop(r.lance, m.bone, [0.0, 0.05, 0.0], [Math.PI / 2, rnd(0, 6.3), 0], 'lance', 'YXZ');
      }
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
  // v9: every skeleton gets its own gait (stride, bounce, arm swing, posture, a cocked head, the odd glance around)
  // so a crowd never marches in lockstep
  const GAIT = { twist: 0.7 + Math.random() * 0.6, limp: variant === 'normal' && Math.random() < 0.25, clack: 0.06 + Math.random() * 0.06,
    stride: rnd(0.9, 1.18), bounce: rnd(0.95, 1.6), arm: rnd(0.9, 1.35), lean: rnd(-0.02, 0.07), sway: rnd(0.7, 1.4),
    tilt: rnd(-0.12, 0.12), strut: rnd(-0.1, 0.12), bow: rnd(0, 0.07), seed: rnd(0, 6.3), gf: rnd(0.25, 0.5), side: Math.random() < 0.5 ? -1 : 1 };
  // v9 animation state: measured cadence (-> run), airborne amount, and timers for the one-shot reactions
  // (hit, landing, shake-off after the climb, boing after reassembling). Timers start "long ago" (9 s).
  const S = { phase: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, t: 0,
    rate: 0, run: 0, lastPh: 0, air: 0, peakY: 0, hitT: 9, hitA: 0, lastFlash: 0, landT: 9, landA: 0, shakeT: 9, boingT: 9, colDir: 0 };

  // ---- newer variants: props in the hands (IK) and their special poses. Runs after the base pose.
  const QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), QC = new THREE.Quaternion();
  const VA = new THREE.Vector3(), VB = new THREE.Vector3(), POLE = new THREE.Vector3(), MI = new THREE.Matrix4();
  const toBody = v => { body.updateMatrix(); return v.applyMatrix4(MI.copy(body.matrix).invert()); };   // fig -> body space
  const qToBody = (q, out) => { body.updateMatrix(); return out.copy(body.quaternion).invert().multiply(q); };
  function applyNew(pk) {
    const { phase: p, walk: a, rise: rk, t, angry: an } = S;
    const sw = Math.sin(p);
    const calm = (1 - pk) * (1 - rk);
    if (variant === 'archer') {
      const k = X.draw, raise = smooth(k / 0.4), pull = smooth((k - 0.3) / 0.7), tw = X.twang;
      const w = raise * calm;
      body.rotation.y += 0.38 * w;                            // side-on stance (aim stays along +Z)
      head.rotation.y -= 0.42 * w;
      head.rotation.x -= X.aimP * 0.6 * w;
      const trem = Math.sin(t * 47) * 0.006 * smooth((k - 0.85) / 0.15);
      const qAim = qE(-X.aimP, X.aimY, 0, QA);
      // bow hand: out in front at eye height (fig space, pitched/yawed round the shoulders), then body space
      VA.set(-0.15, 0.99 + trem, 0.48 + 0.04 * tw).sub(VB.set(0, 0.95, 0)).applyQuaternion(qAim).add(VB);
      solveArm(AL, toBody(VA), POLE.set(-1, -0.7, -0.3), w);
      // bow: carried upright at the side (back facing out) -> held up, slightly canted, along the aim
      const qAimBody = qToBody(QB.copy(qAim).multiply(qE(0, 0, 0.3, QC)), QB);
      const qCarry = qE(0.1, -Math.PI / 2, 0.05, QC);
      holdProp(X.bow, AL, qCarry.slerp(qAimBody, raise), calm, X.qRest);
      // the string hand pinches the nock and pulls it back to the chin
      const nz = BOW_TIP[1] - 0.26 * pull;
      X.bow.updateWorldMatrix(true, false);
      VB.set(0, 0, nz).applyMatrix4(X.bow.matrixWorld);
      body.worldToLocal(VB);
      solveArm(AR, VB, POLE.set(1, 0.35, -0.7), smooth(k / 0.3) * calm);
      setString(X.strGeo, nz + Math.sin(t * 95) * 0.035 * tw * tw, Math.cos(t * 83) * 0.012 * tw);
      X.arrow.visible = X.nocked && k > 0.03;
      X.arrow.position.set(0.035, 0, nz + 0.3);
    } else if (variant === 'bomber') {
      const f = X.fuseK, on = X.bombOn;
      const blink = f > 0.005 ? (Math.sin(t * (5 + 32 * f * f)) > 0.35 - 0.6 * f ? 1 : 0) : 0;
      const sc = 1 + 0.26 * smooth(f) + 0.06 * f * blink;
      X.bomb.visible = on;
      X.bomb.scale.setScalar(sc);
      X.bomb.position.set(Math.sin(t * 41) * 0.01 * f, 0.79 + Math.abs(sw) * 0.015 * a + 0.04 * (sc - 1), 0.31 + 0.12 * (sc - 1));
      X.bombMat.emissiveIntensity = blink * (0.3 + 1.2 * f);
      const segs = Math.max(2, Math.round(X.fuseSegs * (1 - 0.82 * f)));
      X.fuseGeo.setDrawRange(0, segs * X.fuseRad * 6);
      X.spark.visible = f > 0.005;
      if (X.spark.visible) {
        X.spark.position.copy(X.fuseTips[segs]);
        const fl = 0.75 + 0.35 * Math.abs(Math.sin(t * 61) * Math.sin(t * 37));
        X.spark.scale.setScalar((0.8 + 0.9 * f) * fl);
        X.spark.rotation.set(t * 17, t * 11, t * 23);
      }
      // hug the bomb: hands on its sides (they get pushed out as it swells)
      const r = 0.2 * sc + 0.025, bp = X.bomb.position;
      solveArm(AL, VA.set(bp.x - r, bp.y - 0.01, bp.z + 0.04), POLE.set(-1, -0.8, -0.4), on ? 1 : 0, 0.2, 0.23, -0.6);
      solveArm(AR, VA.set(bp.x + r, bp.y + 0.01, bp.z + 0.05), POLE.set(1, -0.8, -0.4), on ? 1 : 0, 0.2, 0.23, 0.6);
      head.rotation.y += Math.sin(t * 19) * 0.3 * f;          // frantic looking around
      head.rotation.x -= 0.1 * f;
      X.sweat.visible = pk > 0.2;
      if (X.sweat.visible) { const c = (t * 1.4) % 1; X.sweat.position.set(0, -c * 0.09, 0); X.sweat.scale.setScalar(Math.min(1, pk * 1.5) * (1 - c * 0.4)); }
    } else if (variant === 'digger') {
      // shovel pose (body space): carried over the shoulder -> dig cycle -> held up overhead (panic) -> planted (rise)
      const dg = X.dig * (1 - smooth((X.digAge - 0.15) / 0.3)) * (1 - pk) * (1 - rk);   // fades if setDig stops
      const B = VA.set(0.25, 1.22 + Math.abs(sw) * 0.01 * a, -0.36), D = VB.set(0, -0.55, 0.84);
      let uR = 0.62, uL = 0.4, wL = 0, dirt = 0, lean = 0, twist = 0;
      if (dg > 0) {
        const u = ((X.digPh / (Math.PI * 2)) % 1 + 1) % 1;
        let i = 0; while (u >= DIGT[i + 1]) i++;
        const s = smooth((u - DIGT[i]) / (DIGT[i + 1] - DIGT[i])), k0 = DIGK[i], k1 = DIGK[(i + 1) % DIGK.length];
        const kv = j => lerp(k0[j], k1[j], s);
        B.lerp(POLE.set(kv(0), kv(1), kv(2)), dg); D.lerp(POLE.set(kv(3), kv(4), kv(5)).normalize(), dg);
        lean = kv(6) * dg; twist = kv(7) * dg;
        dirt = (i === 2 && s > 0.5) || i === 3 || (i === 4 && s < 0.35) ? 1 : 0;
        uR = lerp(uR, 0.84, dg); uL = lerp(uL, 0.42, dg); wL = dg;
      }
      if (pk > 0) {    // hiding behind the (much too small) blade, shaking
        B.lerp(POLE.set(Math.sin(t * 25) * 0.025, 1.1 + Math.sin(t * 19) * 0.015, 0.36), pk); D.lerp(POLE.set(0.02, -1, 0.06), pk);
        uR = lerp(uR, 0.3, pk); uL = lerp(uL, 0.5, pk); wL = Math.max(wL, pk);
      }
      if (rk > 0) {    // climbing out: both hands haul on the planted shovel
        B.lerp(POLE.set(0.0, 0.05 + Math.sin(t * 13) * 0.03, 0.36), rk); D.lerp(POLE.set(0, 1, -0.15), rk);
        uR = lerp(uR, 0.72, rk); uL = lerp(uL, 0.48, rk); wL = Math.max(wL, rk);
      }
      D.normalize();
      X.shovel.position.copy(B);
      X.shovel.quaternion.setFromUnitVectors(UP, D);
      X.dirt.visible = dirt > 0;
      body.rotation.x += lean; body.rotation.y += twist;
      head.rotation.x -= lean * 0.6;
      if (dg > 0) {    // wide stance, knees bend into the stab
        L.hip.rotation.z -= 0.14 * dg; R.hip.rotation.z += 0.14 * dg;
        L.knee.rotation.x += lean * 0.9; R.knee.rotation.x += lean * 0.9;
        L.hip.rotation.x -= lean * 0.6; R.hip.rotation.x -= lean * 0.6;
      }
      solveArm(AR, POLE.copy(D).multiplyScalar(uR).add(B), VA.set(1, -0.5, -0.5), 1);
      solveArm(AL, POLE.copy(D).multiplyScalar(uL).add(B), VA.set(-1, -0.6, -0.3), wL);
      // burrowing: sink with a wriggle, a dirt mound grows round the hole
      const bu = X.burrow, sink = smooth(bu) * 1.27;
      body.position.y -= sink;
      body.rotation.z += Math.sin(t * 27) * 0.07 * Math.sin(Math.PI * bu);
      X.mound.visible = bu > 0.01 && S.collapsed < 0.5;
      if (X.mound.visible) {
        const mg = smooth(bu / 0.3), jig = (Math.sin(p * 2) * a + Math.sin(X.digPh * 1.3) * dg) * smooth((bu - 0.8) / 0.2);
        X.mound.scale.set(0.85 * mg * (1 - 0.06 * jig), mg * (1 + 0.16 * jig + Math.sin(t * 30) * 0.04 * Math.sin(Math.PI * bu)), 0.85 * mg * (1 - 0.06 * jig));
        X.mound.rotation.y = Math.sin(p) * 0.12 * a;
      }
      X.beam.visible = bu < 0.5;
      X.shovel.visible = bu < 0.88;
      X.beam.scale.set(1, 0.9 + 0.1 * Math.sin(t * 3), 1);
    } else if (variant === 'rider') {
      const se = X.seated, cw = Math.cos(p);
      // seated: thighs forward and splayed round the mount, shins hanging, bouncing in the saddle
      if (se > 0) {
        const kick = Math.sin(t * 21) * 0.35 * pk, bounce = Math.sin(p) * 0.08 * a;
        L.hip.rotation.set(lerp(L.hip.rotation.x, -1.3 + bounce + kick, se), 0, lerp(L.hip.rotation.z, -0.62, se));
        R.hip.rotation.set(lerp(R.hip.rotation.x, -1.3 + bounce - kick, se), 0, lerp(R.hip.rotation.z, 0.62, se));
        L.knee.rotation.x = lerp(L.knee.rotation.x, 1.55 - bounce * 2 - kick, se);
        R.knee.rotation.x = lerp(R.knee.rotation.x, 1.55 - bounce * 2 + kick, se);
        body.position.y = lerp(body.position.y, -0.52 + Math.abs(cw) * 0.035 * a + Math.abs(Math.sin(t * 20)) * 0.02 * pk, se);
        body.rotation.x = lerp(body.rotation.x, 0.2 + Math.sin(p) * 0.05 * a - 0.15 * pk, se);
        body.rotation.z = lerp(body.rotation.z, Math.sin(p * 0.5) * 0.04 * a, se);
        head.rotation.x = lerp(head.rotation.x, -0.22 - 0.25 * pk + Math.sin(p) * 0.06 * a, se);
      }
      // lance: couched under the arm when riding, carried tilted forward when on foot
      const ld = VA.set(-0.13, 0.22 + Math.sin(p) * 0.05 * a, 1).normalize().lerp(VB.set(0, 1, 0.4).normalize(), 1 - se).normalize();
      solveArm(AR, toBody(VB.set(0.16, 0.72 - 0.52 + Math.sin(p) * 0.02 * a, 0.17)), POLE.set(1, -0.7, -0.4), se * calm);
      holdProp(X.lance, AR, qToBody(QA.setFromUnitVectors(UP, ld), QB), calm, X.qRest);
      // reins hand forward, or a fist shaken in the air when angry
      VB.set(lerp(-0.1, -0.2, an), lerp(0.68, 1.12 + Math.sin(t * 15) * 0.05, an) - 0.52, lerp(0.3, 0.16, an));
      solveArm(AL, toBody(VB), POLE.set(-1, -0.5, 0), se * calm);
      X.cape.rotation.x = 0.1 + (0.55 * a + 0.3 * pk) * (0.6 + 0.4 * se) + Math.sin(t * 15 + p) * 0.08 * a;
      X.cape.rotation.z = Math.sin(t * 9) * 0.05 * a;
    }
  }

  // v8 grave climb, driven by setRise(k) with S.climb on (progress p = 1 - k): the left hand breaks out clawing,
  // then the right; both grab the edge and the skeleton heaves itself up (the shoulders stretch up while it is
  // still deep in the ground, so the arms reach the surface), then it swings a leg over and steps out.
  // The game moves the figure up and down to match (enemies.js climbY).
  const ss = x => smooth(clamp01(x));
  const pop = x => 1 + 0.45 * Math.sin(Math.PI * clamp01(x / 0.16)) * (x > 0 ? 1 : 0);   // v9: brief swell
  const back = x => { if (x <= 0) return 0; if (x >= 1) return 1; const u = x - 1; return 1 + 2.7 * u * u * u + 1.7 * u * u; };   // easeOutBack
  // v8f: Half-Bones, split in two. 'legs' = just the hips and legs walking on; 'torso' = the top half lying on its
  // belly and dragging itself along on its arms
  function halfPose() {
    const legs = S.half === 'legs';
    for (const c of body.children) if (c.isMesh) c.visible = !legs;
    head.visible = !legs;
    if (AL.sh) AL.sh.visible = !legs && S.dmg < 1; if (AR.sh) AR.sh.visible = !legs;
    if (L.hip) L.hip.visible = legs; if (R.hip) R.hip.visible = legs;
    if (legs) return;
    const p = S.phase, w = S.walk;
    body.rotation.set(1.32, 0, Math.sin(p) * 0.08 * w);
    body.position.set(Math.sin(p) * 0.02 * w, -0.06 + Math.abs(Math.sin(p)) * 0.03 * w, -0.62);
    const reach = Math.sin(p) * 0.55 * w;
    if (AL.sh) { AL.sh.rotation.set(Math.PI - 0.35 + reach, 0, -0.25); if (AL.elbow) AL.elbow.rotation.set(-0.5 - Math.max(0, -reach), 0, 0); }
    if (AR.sh) { AR.sh.rotation.set(Math.PI - 0.35 - reach, 0, 0.25); if (AR.elbow) AR.elbow.rotation.set(-0.5 - Math.max(0, reach), 0, 0); }
    head.rotation.set(-1.15 + Math.sin(p * 2) * 0.05, Math.sin(p) * 0.15, head.rotation.z);
  }
  function climbPose() {
    const p = 1 - S.rise, t = S.t;
    if (AL.sh.userData.y0 === undefined) { AL.sh.userData.y0 = AL.sh.position.y; AR.sh.userData.y0 = AR.sh.position.y; }
    if (S.rise <= 0) { AL.sh.position.y = AL.sh.userData.y0; AR.sh.position.y = AR.sh.userData.y0; if (AL.elbow) { AL.elbow.scale.setScalar(1); AR.elbow.scale.setScalar(1); } return; }
    // v9: each hand bursts out with an overshoot (easeOutBack) and waves about, the grab is a quick slap
    const upL = back((p - 0.02) / 0.12), upR = back((p - 0.18) / 0.12), grab = ss((p - 0.34) / 0.05);
    const heave = ss((p - 0.42) / 0.38), step = clamp01((p - 0.78) / 0.22), bump = Math.sin(heave * Math.PI);
    const reachX = c => -2.95 + Math.sin(t * 15 + c) * 0.22;           // clawing at the air
    if (AL.elbow) {      // the forearm + hand swell for a moment as they burst out (cartoon pop)
      AL.elbow.scale.setScalar(pop(p - 0.02)); AR.elbow.scale.setScalar(pop(p - 0.18));
    }
    const plant = lerp(-2.7, -0.3, ss(heave * 1.15));                  // hands on the grave's rim, pushing down as it rises
    const armX = (up, c) => lerp(lerp(-0.15, reachX(c), up), plant, grab);
    AL.sh.rotation.x = armX(upL, 0); AR.sh.rotation.x = armX(upR, 1.9);
    AL.sh.rotation.z = -lerp(0.05 + 0.25 * upL, 0.45 - 0.3 * heave, grab); AR.sh.rotation.z = lerp(0.05 + 0.25 * upR, 0.45 - 0.3 * heave, grab);
    const stretch = 0.5 * (1 - grab * 0.35) * (1 - ss(heave * 1.4));
    AL.sh.position.y = AL.sh.userData.y0 + stretch * upL; AR.sh.position.y = AR.sh.userData.y0 + stretch * upR;
    if (AL.elbow) {
      AL.elbow.rotation.x = -lerp(lerp(0.2, 0.35 + Math.abs(Math.sin(t * 15)) * 0.5, upL * (1 - grab)), 0.35 + (1 - heave) * 0.9 + bump * 0.6, grab);
      AR.elbow.rotation.x = -lerp(lerp(0.2, 0.35 + Math.abs(Math.sin(t * 15 + 1.9)) * 0.5, upR * (1 - grab)), 0.35 + (1 - heave) * 0.9 + bump * 0.6, grab);
    }
    // legs dangle and kick while it heaves, then one leg swings up over the edge
    const kick = Math.sin(t * 11) * 0.35 * heave * (1 - step), sw = Math.sin(step * Math.PI);
    L.hip.rotation.x = kick - 1.35 * sw; R.hip.rotation.x = -kick + 0.25 * sw;
    if (L.knee) { L.knee.rotation.x = 1.7 * sw + 0.3 * heave * (1 - step); R.knee.rotation.x = 0.4 * heave * (1 - step); }
    body.rotation.x = 0.1 * (1 - grab) + 0.5 * bump + 0.25 * sw;
    body.rotation.z = Math.sin(t * 9) * 0.07 * (1 - heave) + Math.sin(t * 7) * 0.05 * bump;
    body.position.y = 0;
    head.rotation.x = -0.45 * (1 - heave) * upL + 0.25 * bump;          // looks up at the sky, then strains forward
    head.rotation.z = Math.sin(t * 4) * 0.12 * (1 - heave);
    if (jaw) jaw.rotation.x = 0.15 + 0.4 * bump * (0.7 + 0.3 * Math.sin(t * 18));
    // v9 extras: waving hands before the grab, a jolt when the hands slap down on the rim, a strained tremble
    // while heaving, and a teeter on the edge (arms windmilling for balance) as it steps out
    const wave = 1 - grab;
    AL.sh.rotation.z -= Math.sin(t * 9) * 0.3 * Math.min(1, upL) * wave; AR.sh.rotation.z -= Math.sin(t * 9 + 2) * 0.3 * Math.min(1, upR) * wave;
    const sl = p - 0.37, slap = sl > 0 ? Math.exp(-sl * 35) * Math.sin(sl * 110) : 0;
    body.rotation.x += 0.18 * slap; head.rotation.x += 0.3 * slap;
    const strain = bump * (1 - step);
    body.rotation.z += Math.sin(t * 38) * 0.035 * strain; head.rotation.z += Math.sin(t * 31) * 0.06 * strain;
    const teeter = Math.sin(step * Math.PI);
    body.rotation.z += Math.sin(step * Math.PI * 3) * 0.2 * (1 - step) * Math.min(1, step * 4);
    AL.sh.rotation.x += Math.sin(t * 14) * 0.7 * teeter; AR.sh.rotation.x += Math.sin(t * 14 + Math.PI) * 0.7 * teeter;
    AL.sh.rotation.z -= 0.8 * teeter; AR.sh.rotation.z += 0.8 * teeter;
    head.rotation.z -= Math.sin(step * Math.PI * 3) * 0.15 * (1 - step);
  }
  // v9 one-shot reactions and in-air flailing, layered on the base pose (before the variant props / IK run).
  // Returns the extra squash (-) / stretch (+) for the figure. All scalar maths: no allocations.
  const attackArm = (A, s, w, hit, trem) => {     // both fists up over the head, then down like a hammer
    A.sh.rotation.x = lerp(lerp(A.sh.rotation.x, -2.8 + trem, w), -0.55, hit);
    A.sh.rotation.z = lerp(lerp(A.sh.rotation.z, -s * 0.12, w), -s * 0.05, hit);
    if (A.elbow) A.elbow.rotation.x = lerp(lerp(A.elbow.rotation.x, -1.25, w), -0.12, hit);
  };
  function reactions() {
    const { rise: rk, t, angry: an } = S;
    if (S.half) return 0;
    const live = (1 - rk) * (1 - smooth(S.collapsed / 0.25));
    let dY = 0;
    // crumpling / pulling back together: arms fly out, the skull lolls
    const cc = smooth(S.collapsed / 0.6);
    if (cc > 0) {
      AL.sh.rotation.z -= 1.2 * cc; AR.sh.rotation.z += 1.2 * cc;
      head.rotation.z += 0.7 * cc * (S.colDir < 0 ? -1 : 1);
      if (jaw) jaw.rotation.x += 0.5 * cc;
    }
    if (live <= 0) return dY;
    // airborne (knocked back, hopping in fright): arms windmill, legs bicycle, skull wobbles, jaw hangs open
    const fa = S.air * live;
    if (fa > 0.001) {
      const ft = t * 21, lk = t * 19;
      AL.sh.rotation.x = lerp(AL.sh.rotation.x, -1.9 + Math.sin(ft) * 1.15, fa);
      AR.sh.rotation.x = lerp(AR.sh.rotation.x, -1.9 + Math.sin(ft + 2.6) * 1.15, fa);
      AL.sh.rotation.z = lerp(AL.sh.rotation.z, -1.25 - 0.35 * Math.sin(t * 17), fa);
      AR.sh.rotation.z = lerp(AR.sh.rotation.z, 1.25 + 0.35 * Math.sin(t * 17 + 1), fa);
      if (AL.elbow) {
        AL.elbow.rotation.x = lerp(AL.elbow.rotation.x, -0.3 - 0.6 * Math.max(0, Math.sin(ft + 1)), fa);
        AR.elbow.rotation.x = lerp(AR.elbow.rotation.x, -0.3 - 0.6 * Math.max(0, Math.sin(ft + 3.6)), fa);
      }
      L.hip.rotation.x = lerp(L.hip.rotation.x, -0.35 + Math.sin(lk) * 0.85, fa);
      R.hip.rotation.x = lerp(R.hip.rotation.x, -0.35 - Math.sin(lk) * 0.85, fa);
      L.hip.rotation.z -= 0.32 * fa; R.hip.rotation.z += 0.32 * fa;
      if (L.knee) {
        L.knee.rotation.x = lerp(L.knee.rotation.x, 0.45 + 0.8 * Math.max(0, Math.sin(lk + 1.3)), fa);
        R.knee.rotation.x = lerp(R.knee.rotation.x, 0.45 + 0.8 * Math.max(0, -Math.sin(lk + 1.3)), fa);
      }
      head.rotation.z += Math.sin(t * 16) * 0.3 * fa;
      head.rotation.x -= 0.25 * fa;
      if (jaw) jaw.rotation.x = lerp(jaw.rotation.x, 0.6 + Math.sin(t * 34) * 0.1, fa);
      dY += 0.1 * fa;
    }
    // hit: squashed flat by the foot, then springs back with an overshoot; skull snaps back and wobbles,
    // arms thrown out
    const hT = S.hitT;
    if (hT < 0.7) {
      const e = Math.exp(-hT * 7) * S.hitA * live, o = Math.cos(hT * 26), s2 = Math.sin(hT * 26);
      head.rotation.x -= 0.6 * e * o; head.rotation.z += 0.38 * e * s2;
      body.rotation.x -= 0.3 * e * o; body.rotation.z += 0.12 * e * s2;
      AL.sh.rotation.z -= 1.2 * e; AR.sh.rotation.z += 1.2 * e;
      AL.sh.rotation.x -= 0.7 * e; AR.sh.rotation.x -= 0.7 * e;
      if (AL.elbow) { AL.elbow.rotation.x *= 1 - 0.8 * e; AR.elbow.rotation.x *= 1 - 0.8 * e; }
      if (jaw) jaw.rotation.x += 0.45 * e;
      dY -= 0.26 * e * o;
    }
    // landing: a bouncy plop (squash, crouch, arms flop out, skull nods), then a stretch back up
    const lT = S.landT;
    if (lT < 0.6) {
      const e = Math.exp(-lT * 8) * S.landA * live, o = Math.cos(lT * 24), cr = e * Math.max(0, o);
      dY -= 0.26 * e * o;
      L.hip.rotation.x -= 0.45 * cr; R.hip.rotation.x -= 0.45 * cr;
      if (L.knee) { L.knee.rotation.x += 0.9 * cr; R.knee.rotation.x += 0.9 * cr; }
      body.position.y -= 0.08 * cr;
      body.rotation.x += 0.2 * cr;
      AL.sh.rotation.z -= 0.6 * e; AR.sh.rotation.z += 0.6 * e;
      head.rotation.x += 0.35 * e * o;
    }
    // shake-off after climbing out of the grave: a quick dog shake, the skull and arms flopping a beat behind
    const sT = S.shakeT;
    if (sT < 0.7) {
      const e = Math.pow(1 - sT / 0.7, 1.4) * smooth(sT / 0.06) * live, w = sT * 40, o = Math.sin(w);
      body.rotation.y += 0.6 * e * o;
      body.rotation.z += 0.12 * e * Math.sin(w - 0.6);
      head.rotation.y -= 0.8 * e * Math.sin(w - 0.9);
      head.rotation.z += 0.3 * e * Math.sin(w - 1.8);
      AL.sh.rotation.z -= 0.9 * e * (0.6 + 0.4 * o); AR.sh.rotation.z += 0.9 * e * (0.6 - 0.4 * o);
      AL.sh.rotation.x -= 0.5 * e * Math.sin(w - 1.4); AR.sh.rotation.x += 0.5 * e * Math.sin(w - 1.4);
      if (AL.elbow) { AL.elbow.rotation.x -= 0.5 * e * Math.abs(Math.sin(w - 1.2)); AR.elbow.rotation.x -= 0.5 * e * Math.abs(Math.sin(w - 2.2)); }
      if (jaw) jaw.rotation.x += 0.3 * e * Math.abs(o);
      dY += 0.07 * e * Math.sin(w * 2);
    }
    // back together after lying in a heap: boing up with a stretch, arms up ("ta-da!"), skull wobbles
    const bT = S.boingT;
    if (bT < 0.7) {
      const e = Math.exp(-bT * 5.5) * live, up = e * smooth(bT / 0.05);
      dY += 0.26 * e * Math.sin(bT * 20);
      AL.sh.rotation.x = lerp(AL.sh.rotation.x, -0.25, up); AR.sh.rotation.x = lerp(AR.sh.rotation.x, -0.25, up);
      AL.sh.rotation.z = lerp(AL.sh.rotation.z, -2.4, up); AR.sh.rotation.z = lerp(AR.sh.rotation.z, 2.4, up);
      if (AL.elbow) { AL.elbow.rotation.x *= 1 - up; AR.elbow.rotation.x *= 1 - up; }
      head.rotation.z += 0.3 * e * Math.sin(bT * 14);
      if (jaw) jaw.rotation.x += 0.4 * e;
    }
    // bashing the castle: the game tips the whole figure back (root.rotation.x, 0 .. -0.4) during the wind-up and
    // removes it on the blow. Read the progress from that tilt: a little crouch, fists rise high over the skull
    // with a roar and a tremble, then (last ~15%) a hammer blow down onto the wall.
    const rx = root.rotation.x;
    if (S.walk === 0 && S.panic === 0 && an >= 1 && rx < -0.002 && S.collapsed === 0 && rk === 0) {
      const k = Math.asin(Math.min(1, -rx / 0.4)) / (Math.PI / 2);
      const w = smooth(k / 0.72), hit = smooth((k - 0.84) / 0.16), dip = Math.sin(Math.PI * clamp01(k / 0.2)), raise = w * (1 - hit);
      const trem = Math.sin(t * 46) * 0.05 * smooth((k - 0.5) / 0.25) * (1 - hit);
      attackArm(AL, -1, w, hit, trem); attackArm(AR, 1, w, hit, -trem);
      body.rotation.x += -0.1 * raise + 0.9 * hit;
      body.rotation.z += trem * 0.5;
      body.position.y -= 0.07 * dip;
      L.hip.rotation.x -= 0.3 * dip + 0.15 * hit; R.hip.rotation.x -= 0.3 * dip + 0.15 * hit;
      if (L.knee) { L.knee.rotation.x += 0.6 * dip + 0.3 * hit; R.knee.rotation.x += 0.6 * dip + 0.3 * hit; }
      head.rotation.x += -0.15 * raise + 0.3 * hit;
      if (jaw) jaw.rotation.x = lerp(jaw.rotation.x, 0.6 + Math.sin(t * 30) * 0.08, raise);
      dY += 0.1 * raise - 0.14 * hit - 0.08 * dip;
    }
    return dY;
  }
  function apply() {
    const { phase: p, walk: a, rise: rk, t, angry: an } = S;
    const pk = variant === 'bomber' ? Math.max(S.panic, smooth(X.fuseK) * 0.9) : S.panic;
    for (const o of [L.hip, R.hip, AL.sh, AR.sh]) o.rotation.set(0, 0, 0);
    if (L.knee) { L.knee.rotation.set(0, 0, 0); R.knee.rotation.set(0, 0, 0); }
    if (AL.elbow) { AL.elbow.rotation.set(0, 0, 0); AR.elbow.rotation.set(0, 0, 0); }
    body.rotation.y = 0;
    const sw = Math.sin(p), cw = Math.cos(p);
    const breathe = Math.sin(t * 2.2) * (1 - a) * 0.012;
    // v9: run = how fast the legs are actually going (measured in update); fast skeletons lean in, stride long,
    // pump their arms and bounce higher
    const run = S.run * a;
    const leanW = (P.lean + GAIT.lean + 0.2 * run + 0.06 * an) * a;
    let dY = 0;                          // squash (-) / stretch (+) of the whole figure, applied with the collapse scale
    // legs (walk, plus a high-knee scramble when panicking); the thighs lean back against the body lean
    const legAmp = (P.legAmp + 0.25 * pk) * GAIT.stride * (1 + 0.35 * run);
    L.hip.rotation.x = -sw * legAmp * a - leanW * 0.7;
    R.hip.rotation.x = sw * legAmp * a - leanW * 0.7;
    if (L.knee) {
      const ka = P.kneeAmp * (1 + 0.8 * run) * a;
      L.knee.rotation.x = Math.max(0, cw) * ka + Math.max(0, -sw) * 0.55 * run;     // + heel kick-up when running
      R.knee.rotation.x = Math.max(0, -cw) * ka + Math.max(0, sw) * 0.55 * run;
    }
    L.hip.rotation.z = -GAIT.bow * a - (variant === 'big' ? 0.06 : 0); R.hip.rotation.z = GAIT.bow * a + (variant === 'big' ? 0.06 : 0);
    // arms: walk swing -> panic (straight up, flapping) -> rise (reaching up, clawing)
    const armAmp = P.armAmp * GAIT.arm * (1 + 0.5 * run);
    let alx = sw * armAmp * a, arx = -sw * armAmp * a, az = 0, el = P.elbow + 0.15 * a + (0.9 * run + 0.35 * an) * a;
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
    // v9: a bouncier bob (high as the legs pass, low on the footfall), with a squash on every footfall and a
    // little stretch on the way up; the amount varies per skeleton and grows when running
    const heavy = variant === 'big' ? Math.abs(sw) : Math.abs(cw), fall = Math.abs(variant === 'big' ? cw : sw);
    const bnc = GAIT.bounce * (1 + 1.1 * run);
    body.position.y = Math.pow(heavy, 0.7) * P.bob * bnc * a + breathe + Math.abs(Math.sin(t * 20)) * 0.03 * pk;
    dY += (-0.08 * Math.pow(fall, 6) + 0.045 * heavy * heavy * heavy) * bnc * a * (variant === 'boneling' ? 1.4 : 1);
    body.rotation.z = sw * P.sway * GAIT.sway * a + Math.sin(t * 26) * 0.08 * rk;
    body.rotation.x = leanW + 0.04 * an * (variant === 'boneling' || variant === 'big' ? 1 : 0) - 0.12 * pk - 0.1 * rk;
    if (variant === 'big') body.rotation.x += 0.08;            // always a bit hunched
    if (variant === 'boneling') body.rotation.y = Math.sin(p) * 0.15 * a;
    // head: counter-bob, tilt back when panicking or climbing; keeps looking ahead against the lean, is cocked a
    // little to one side (per skeleton) and now and then glances round
    const glance = smooth(Math.sin(t * GAIT.gf + GAIT.seed) * 5 - 4) * GAIT.side * 0.55 * (1 - pk) * (1 - rk);
    head.rotation.x = -0.25 * pk - 0.35 * rk + Math.sin(p * 2) * P.headBob * a * (0.8 + 0.4 * GAIT.bounce) - (variant === 'big' ? 0.12 : 0)
      - leanW * 0.6 + GAIT.strut * a * (1 - pk);
    head.rotation.z = -sw * 0.06 * a * (variant === 'boneling' ? 2 : 1) + GAIT.tilt * (1 - pk) * (1 - rk);
    head.rotation.y = Math.sin(t * 9) * 0.25 * pk + glance;
    // v8 livelier walk: hips twist against the shoulders, the skull bobs a beat late and keeps looking ahead,
    // forearms lag behind the swing, the jaw clacks on each footfall; some skeletons limp (per-instance gait)
    body.rotation.y += Math.sin(p) * 0.13 * a * GAIT.twist;
    body.position.x = Math.sin(p) * 0.022 * a;
    head.rotation.x += Math.sin(p * 2 - 0.9) * 0.05 * a;
    head.rotation.y -= Math.sin(p) * 0.11 * a * GAIT.twist;
    if (AL.elbow) { AL.elbow.rotation.x -= Math.max(0, Math.sin(p + 0.7)) * 0.3 * a; AR.elbow.rotation.x -= Math.max(0, -Math.sin(p + 0.7)) * 0.3 * a; }
    if (GAIT.limp) {
      R.hip.rotation.x *= 0.55; if (R.knee) R.knee.rotation.x *= 0.3;
      const dip = Math.max(0, -Math.sin(p)) * a;
      body.rotation.z += dip * 0.13; body.position.y -= dip * 0.035;
    }
    if (jaw) {           // idle chatter, wide open when panicking
      const chatter = (Math.max(0, Math.sin(t * 9)) * 0.12 + Math.max(0, Math.sin(t * 31)) * 0.05 * a) * P.chatter;
      jaw.rotation.x = lerp(chatter + Math.max(0, Math.sin(p * 2)) * GAIT.clack * a, 0.55 + Math.sin(t * 30) * 0.08, pk);
    } else {             // boneling: the whole skull hops and wobbles instead
      head.position.y = 0.245 + Math.abs(Math.sin(p)) * 0.025 * a + Math.max(0, Math.sin(t * 9)) * 0.01;
    }
    dY += reactions();
    if (NEWV.includes(variant)) applyNew(pk);
    if (S.climb) climbPose();
    if (S.half) halfPose();
    if (S.dmg >= 1) head.rotation.z += S.dmg >= 2 ? 0.34 : 0.28;   // knocked crooked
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
    // v9: squash & stretch on top of the crumple (footfalls, hits, landings, wind-up, boing)
    dY = Math.max(-0.34, Math.min(0.3, dY * (S.half ? 0.3 : 1)));
    const sxz = 1 - 0.45 * dY;
    body.scale.set((1 + 0.35 * c) * sxz, (1 - 0.7 * c) * (1 + dY), (1 + 0.35 * c) * sxz);
    const hp = smooth((k - 0.4) / 0.6);
    pile.visible = k > 0.4;
    pile.position.y = (1 - hp) * 0.45;
    pile.scale.setScalar(0.7 + 0.3 * hp);
    if (X.pileHelmet) X.pileHelmet.visible = X.armor > 0.5;
    if (X.pileBomb) X.pileBomb.visible = X.bombOn;
    // heap twitching (setFlail drives it); v9: while it pulls itself back together the bones fly in to the middle
    const ft = S.flailT, fa = S.flail, conv = S.colDir < 0 ? (1 - hp) * 0.85 : 0, convY = 0.4 * hs;
    for (const l of loose) {
      const j = fa * (Math.sin(ft * 37 + l.ph * 5) > 0.55 ? 1 : 0.25);
      l.o.position.set(l.base.x + Math.sin(ft * 41 + l.ph) * 0.02 * j, l.base.y + Math.max(0, Math.sin(ft * 29 + l.ph)) * 0.04 * j,
        l.base.z + Math.cos(ft * 33 + l.ph) * 0.02 * j);
      if (conv > 0) { l.o.position.x *= 1 - conv; l.o.position.z *= 1 - conv; l.o.position.y = lerp(l.o.position.y, convY, conv); }
      l.o.rotation.set(l.rot.x, l.rot.y + Math.sin(ft * 23 + l.ph) * 0.2 * j, l.rot.z);
    }
    pskull.position.set(skullBase.p.x, skullBase.p.y + Math.max(0, Math.sin(ft * 19)) * 0.05 * fa, skullBase.p.z);
    if (conv > 0) { pskull.position.x *= 1 - conv; pskull.position.z *= 1 - conv; pskull.position.y = lerp(pskull.position.y, convY * 1.6, conv); }
    pskull.rotation.set(skullBase.r.x, skullBase.r.y + Math.sin(ft * 17) * 0.25 * fa, skullBase.r.z + Math.sin(ft * 31) * 0.12 * fa);
  }
  apply();
  const NAME0 = root.name;

  const api = {
    root,
    variant,
    // v7: read-only access for composite models (crewA/crewB attach props to these and re-pose after each call)
    joints: { fig, body, head, jaw, L, R, AL, AR },
    state: S,
    height: HEIGHTS[variant],
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },
    setHide() {},
    setCollapsed(k) {
      k = clamp01(k);
      if (k !== S.collapsed) S.colDir = k > S.collapsed ? 1 : -1;
      if (S.collapsed > 0.02 && k <= 0.02 && S.colDir < 0) S.boingT = 0;      // v9: pulled itself back together: boing!
      S.collapsed = k; apply();
    },
    setHalf(h) { S.half = h || null; apply(); },
    // t = time in seconds; the heap twitches while you keep calling it. setFlail(null) stops it.
    setFlail(t) { if (t == null || t === false) { S.flail = 0; } else { S.flail = 1; S.flailT = t; } apply(); },
    // v8: knocked about: 1 = lost its left forearm, 2 = lost its jaw too (and the skull sits crooked)
    // v8d: visible damage. 1st hit: the whole left arm is knocked off and the skull cracks and tilts; 2nd: the jaw goes too
    setDamage(n) {
      S.dmg = n;
      if (AL.sh) AL.sh.visible = n < 1; else if (AL.elbow) AL.elbow.visible = n < 1;
      if (jaw) jaw.visible = n < 2;
      if (n >= 1 && !head.userData.crack) {
        const sk = head.children.find(c => c.isMesh && c.geometry);
        if (sk) {
          sk.geometry.computeBoundingBox(); const bb = sk.geometry.boundingBox, c0 = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
          const crack = new THREE.Group(), mat = m.paint, t = Math.max(0.012, sz.x * 0.07);
          // a jagged crack from the crown down toward the eye socket, lying on the skull's (ellipsoid) surface
          const pts = [[-0.08, 0.5], [0.1, 0.36], [-0.04, 0.22], [0.14, 0.08], [0.06, -0.04]].map(([x, y]) => {
            const px = c0.x + sz.x * x, py = c0.y + sz.y * y, u = (px - c0.x) / (sz.x / 2), v = (py - c0.y) / (sz.y / 2);
            return new THREE.Vector3(px, py, c0.z + (sz.z / 2) * Math.sqrt(Math.max(0.05, 1 - u * u - v * v)) * 0.97);
          });
          for (let i = 0; i < pts.length - 1; i++) {
            const a2 = pts[i], b2 = pts[i + 1], L2 = a2.distanceTo(b2);
            const seg = new THREE.Mesh(new THREE.BoxGeometry(t, L2 + t * 0.8, t * 1.6), mat);
            seg.position.copy(a2).add(b2).multiplyScalar(0.5);
            seg.lookAt(seg.position.clone().add(new THREE.Vector3(0, 0, 1)));
            seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b2.clone().sub(a2).normalize());
            crack.add(seg);
          }
          head.add(crack); head.userData.crack = crack;
        }
      }
      if (head.userData.crack) head.userData.crack.visible = n >= 1;
      apply();
    },
    setRise(k, climb) {
      const was = S.rise;
      S.rise = clamp01(k); if (climb !== undefined) S.climb = climb;
      if (was > 0 && S.rise === 0) {                       // v9: out of the ground: shake the dirt off
        S.shakeT = 0;
        if (AL.elbow) { AL.elbow.scale.setScalar(1); AR.elbow.scale.setScalar(1); }
      }
      apply();
    },
    // per-instance white hit flash (k 0..1); materials are cloned lazily on the first flash.
    // v9: a sudden jump in the flash means it just got hit: that starts the hit reaction.
    setFlash(k) {
      k = clamp01(k);
      if (k - S.lastFlash > 0.4) { S.hitT = 0; S.hitA = Math.min(1, 0.4 + 0.6 * k); S.shakeT = 9; }
      S.lastFlash = k; flash(k);
    },
    update(dt, t) {
      S.t = t ?? S.t + dt;
      // v9: clocks for the reactions, the cadence of the legs (-> run blend) and whether it is in the air (from the
      // height the game gave the root last frame; off for composite models that reuse this rig, e.g. the crew)
      const d = dt || 0;
      if (d > 0) {
        S.hitT += d; S.landT += d; S.shakeT += d; S.boingT += d;
        const dp = S.phase - S.lastPh;
        if (Math.abs(dp) < 2.5) S.rate += (dp / d - S.rate) * Math.min(1, d * 6);
        S.run = smooth((S.rate - 9) / 5);
        if (root.name === NAME0) {
          const y = root.position.y, up = y > 0.045 && S.rise === 0 && S.collapsed === 0;
          S.air += ((up ? 1 : 0) - S.air) * Math.min(1, d * (up ? 22 : 14));
          if (up) S.peakY = Math.max(S.peakY, y);
          else if (y < 0.02) {
            if (S.peakY > 0.08) { S.landT = 0; S.landA = Math.min(1, 0.35 + S.peakY * 1.2); }
            S.peakY = 0;
          }
        }
      }
      S.lastPh = S.phase;
      if (X.twang) X.twang = Math.max(0, X.twang - (dt || 0) * 2.2);
      if (X.digAge !== undefined) X.digAge += dt || 0;
      apply();
    },
    dispose() {
      flash.dispose();
      for (const o of [X.gemMat, X.bombMat, X.strGeo, X.fuseGeo]) if (o) o.dispose();   // per-instance bits
      /* other geometry and shared materials are module-wide */
    },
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
  if (variant === 'archer') {
    // 0 = bow lowered at the side, 0.4 = bow up with an arrow on the string, 1 = fully drawn (trembling).
    // nocked = false hides the arrow (e.g. right after a shot). Dropping k by more than 0.35 in one
    // call (a release) twangs the string for ~0.4 s; spawn makeArrow() at the bow when you do that.
    api.setDraw = (k, nocked = true) => { k = clamp01(k); if (X.draw - k > 0.35) X.twang = 1; X.draw = k; X.nocked = nocked; apply(); };
    // setAim(pitch) or setAim(yaw, pitch): radians, pitch > 0 aims up (clamped +-0.8), yaw twists the aim (+-0.6)
    api.setAim = (y, pt) => {
      if (pt === undefined) { pt = y; y = X.aimY; }
      X.aimY = Math.max(-0.6, Math.min(0.6, y || 0)); X.aimP = Math.max(-0.8, Math.min(0.8, pt || 0)); apply();
    };
    // where a fired arrow should start (root-local, at draw 1, aim 0): about (-0.04, 0.99, 0.55)
    api.arrowStart = new THREE.Vector3(-0.15, 0.99, 0.55);
  }
  if (variant === 'bomber') {
    // 0..1: the fuse is lit and burns down (sparking), the bomb blinks red faster and swells, the
    // skeleton panics (sweats, shakes, legs scramble). 0 = unlit.
    api.setFuse = k => { X.fuseK = clamp01(k); apply(); };
    // false = the bomb is gone (exploded or thrown): the arms go free, the heap has no bomb
    api.setBomb = on => { X.bombOn = !!on; apply(); };
    api.bombPos = new THREE.Vector3(0, 0.79, 0.31);      // root-local bomb centre (radius 0.2) at fuse 0
  }
  if (variant === 'digger') {
    // shovel digging cycle (phase in radians, one dig per 2*PI); amount blends from the carry pose
    // (shovel over the shoulder). Call it every frame while digging: when the calls stop the digger
    // eases back to carrying within ~0.4 s (setDig(null) or amount 0 stops at once).
    api.setDig = (phase, amount = 1) => { if (phase == null) X.dig = 0; else { X.digPh = phase; X.dig = clamp01(amount); X.digAge = 0; } apply(); };
    // 0..1: sinks into a growing dirt mound; at 1 only the mound and the hat tip show. While burrowed,
    // setWalk(phase, 1) or setDig(phase) makes the mound bulge and wobble as it travels.
    api.setBurrow = k => { X.burrow = clamp01(k); apply(); };
  }
  if (variant === 'rider') {
    // 1 = seated riding pose (origin = seat), 0 = standing on its own feet (origin = feet)
    api.setSeated = k => { X.seated = clamp01(k); apply(); };
  }
  if (variant === 'mage') {
    // 0..1: raises the staff, the gem flares and a swirl of sparkles spins up (right before a teleport)
    api.setCast = k => { X.cast = clamp01(k); apply(); };
  }
  return api;
}

// A NEW standalone arrow for the archer to shoot: ~0.62 long, centred on its origin, tip toward +Z.
// Shares geometry and material (do not dispose them; just remove the group).
export function makeArrow() {
  const g = new THREE.Group(); g.name = 'arrow';
  const o = new THREE.Mesh(archerGeo().arrow, mats().bone);
  o.name = 'arrow'; o.castShadow = true; g.add(o);
  return g;
}
// A NEW standalone bomb (radius 0.2, centred, fuse on top, unlit). Shares geometry/material.
export function makeBomb() {
  const b = bomberGeo(), m = mats(), g = new THREE.Group(); g.name = 'bomb';
  for (const [geo, mat, n] of [[b.ball, m.bomb, 'bomb'], [b.cap, m.bone, 'bomb-cap'], [b.fuse, m.matte, 'fuse']]) {
    const o = new THREE.Mesh(geo, mat); o.name = n; o.castShadow = true; g.add(o);
  }
  return g;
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
