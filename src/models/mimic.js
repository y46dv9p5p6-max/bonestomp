// "Mimic": a greedy walking treasure-chest toy (~0.84 tall), cheap glossy plastic. Warm wooden
// chest with gold bands and a gold lock, four stubby peg legs with gold ball feet; the lid is the
// upper jaw (blunt buck teeth), the chest the lower jaw (crimson mouth, a pink tongue, a pile of
// gold coins), two big googly eyes peek out from under the lid's front edge.
// Extras: setChomp(k) (lid open: 0 shut, 1 wide open). setCollapsed(k): it slumps flat, legs
// splayed, the lid hops off and lands upside down behind it, coins spill out in front.
// setHide(k): plays dead as an ordinary chest (legs tucked, eyes and tongue gone, lid shut).
// Geometry and materials are shared by every instance (module-level cache). Wood, teeth, mouth,
// tongue and eyes share ONE vertex-coloured plastic material; the gold parts share another.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 0.84;   // lid shut (wide open the lid edge reaches ~0.95)
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// chest width (x), depth (z), base height, leg height, base top, lid radius / vertical stretch
const W = 0.66, D = 0.47, BH = 0.34, LH = 0.17, TOP = LH + BH, R = D / 2, LY = 1.1;
const BAND_X = 0.215;
const BEV = 0.028, LC = BEV * LY;   // lid bevel; the lid's round part is centred LC above the hinge
const EYE = { x: 0.135, y: 0.1, r: 0.088, pr: 0.042 };
EYE.tilt = lidTilt(EYE.y) * 0.75;
// collapse: lid's dome centre (lid space), its resting place (body space; the body drops by LH), roll
const LID_ROLL = 0.8;
const DOME = new THREE.Vector3(0, LC, R);
const LID_REST = new THREE.Vector3(0.12, LH - 0.012 + R * lerp(LY, 1, Math.sin(LID_ROLL)) - 0.01, -R - 0.3);
const _v = new THREE.Vector3();
const LID_SHUT = 0.1, LID_OPEN = 1.2;

const C = {
  wood: 0xc0702f, woodDark: 0x8e4a1f, legWood: 0x7a3f1d, foot: 0xf4b62c,
  mouth: 0x6e1228, tongue: 0xff5f86, tongueDark: 0xd23a62, teeth: 0xfff4dc,
  eye: 0xffffff, pupil: 0x141414, brow: 0x4a2410, hole: 0x2a1408,
};

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  M = {
    toy: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.4, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    gold: new THREE.MeshPhysicalMaterial({ color: 0xffc634, roughness: 0.25, metalness: 0.6, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  };
  return M;
}

// ------------------------------------------------------------------ shared geometry
const xf = (g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) => g.applyMatrix4(new THREE.Matrix4().compose(
  new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
const rbox = (w, h, d, r, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2) - 1e-4);
const sph = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, cs = 3, rs = 10) => new THREE.CapsuleGeometry(r, len, cs, rs);
const col = (g, hex) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const merge = (list, keepColor = true) => {
  const flat = list.map(g => {
    const f = g.index ? g.toNonIndexed() : g;
    if (f.attributes.uv) f.deleteAttribute('uv');
    if (!keepColor && f.attributes.color) f.deleteAttribute('color');
    return f;
  });
  const out = mergeGeometries(flat);
  list.forEach(g => g.dispose()); flat.forEach(g => g.dispose());
  return out;
};
// lid front surface z (lid space, hinge at origin) at height y
function lidFrontZ(y) { return R + R * Math.sqrt(Math.max(0, 1 - (Math.max(0, y - LC) / (R * LY)) ** 2)); }
// lid surface tilt at height y (for things stuck on it)
function lidTilt(y) { return -Math.asin(Math.min(1, Math.max(0, y - LC) / (R * LY))); }

let G = null;
function geos() {
  if (G) return G;
  G = {};
  // --- base (lower jaw): wooden box, plank grooves, crimson mouth floor, lower teeth, keyhole
  const groove = (y) => col(xf(rbox(W + 0.006, 0.014, D + 0.006, 0.006, 1), [0, y, 0]), C.woodDark);
  G.base = merge([
    col(xf(rbox(W, BH, D, 0.055, 3), [0, LH + BH / 2, 0]), C.wood),
    groove(LH + BH * 0.36),
    col(xf(rbox(W - 0.1, 0.02, D - 0.1, 0.009, 1), [0, TOP - 0.004, 0]), C.mouth),
    ...[-0.245, -0.125, 0.125, 0.245].map(x => col(xf(rbox(0.078, 0.075, 0.045, 0.02, 2), [x, TOP + 0.022, D / 2 - 0.05]), C.teeth)),
    col(xf(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 12), [0, TOP - 0.085, D / 2 + 0.032], [Math.PI / 2, 0, 0]), C.hole),
    col(xf(new THREE.CylinderGeometry(0.008, 0.017, 0.035, 8), [0, TOP - 0.107, D / 2 + 0.032], [0, 0, 0], [1, 1, 0.35]), C.hole),
  ]);
  // gold: two bands, lock plate, the coin pile in the mouth
  const coins = [];
  const pile = [[-0.17, -0.06, 0], [-0.08, -0.1, 0], [0.04, -0.11, 0], [0.15, -0.07, 0], [0.2, 0.03, 0], [-0.21, 0.04, 0],
    [-0.12, -0.05, 1], [0.1, -0.06, 1], [0.0, -0.1, 1], [-0.03, -0.06, 2], [0.18, 0.06, 1]];
  pile.forEach(([x, z, l], i) => coins.push(xf(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 16, 1),
    [x, TOP + 0.015 + l * 0.018, z], [Math.sin(i * 2.3) * 0.25, i, Math.cos(i * 1.7) * 0.25])));
  // two coins standing on edge, peeking up
  coins.push(xf(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 16, 1), [-0.16, TOP + 0.05, -0.1], [Math.PI / 2 - 0.3, 0.3, 0]));
  coins.push(xf(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 16, 1), [0.13, TOP + 0.05, -0.12], [Math.PI / 2 - 0.2, -0.5, 0]));
  G.baseGold = merge([
    ...[-1, 1].map(s => xf(rbox(0.075, BH + 0.016, D + 0.024, 0.02, 2), [s * BAND_X, LH + BH / 2, 0])),
    xf(rbox(0.12, 0.13, 0.03, 0.028, 2), [0, TOP - 0.098, D / 2 + 0.012]),
    ...coins,
  ], false);

  // --- lid (upper jaw), hinge at the origin, front edge at z = D: half-round bevelled lid,
  // crimson underside, two big buck teeth + two side teeth, googly-eye whites
  const bev = BEV;
  const sh = new THREE.Shape();
  sh.absarc(0, 0, R - bev, 0, Math.PI, false);
  sh.closePath();
  const lid = new THREE.ExtrudeGeometry(sh, { depth: W - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 18 });
  lid.translate(0, bev, -(W - 2 * bev) / 2);
  lid.rotateY(Math.PI / 2);
  lid.scale(1, LY, 1);
  lid.translate(0, 0, R);
  const toothPos = [[-0.185, 0.07], [-0.062, 0.088], [0.062, 0.088], [0.185, 0.07]];
  G.lid = merge([
    col(lid, C.wood),
    col(xf(rbox(W - 0.08, 0.02, D - 0.08, 0.009, 1), [0, -0.002, R]), C.mouth),
    ...toothPos.map(([x, h]) => col(xf(rbox(0.088, h + 0.03, 0.05, 0.022, 2), [x, -h / 2 + 0.012, D - 0.05]), C.teeth)),
  ]);
  G.eyes = merge([-1, 1].map(s => col(xf(sph(EYE.r, 18, 12), [s * EYE.x, EYE.y, lidFrontZ(EYE.y) - 0.012], [EYE.tilt, 0, 0], [1, 1, 0.55]), C.eye)));
  const bandR = R + 0.013;
  G.lidGold = merge([-1, 1].map(s => xf(new THREE.CylinderGeometry(bandR, bandR, 0.075, 22, 1, false, 0, Math.PI), [0, 0, 0], [0, 0, Math.PI / 2]))
    .map((g, i) => xf(g, [(i ? 1 : -1) * BAND_X, LC, R], [0, 0, 0], [1, LY, 1])), false);
  G.pupil = col(xf(sph(EYE.pr, 12, 8), [0, 0, 0], [0, 0, 0], [1, 1, 0.45]), C.pupil);
  // angry brows (shown only when angry), stuck on the lid above the eyes
  G.brows = merge([-1, 1].map(s => {
    const y = EYE.y + 0.1;
    return col(xf(rbox(0.15, 0.048, 0.06, 0.022, 2), [s * (EYE.x - 0.01), y, lidFrontZ(y) + 0.004], [lidTilt(y), 0, s * 0.42]), C.brow);
  }));
  // tongue: pivot at the back of the mouth, lies along +Z
  G.tongue = merge([
    col(xf(cap(0.075, 0.2, 4, 12), [0, 0, 0.17], [Math.PI / 2, 0, 0], [1, 1, 0.38]), C.tongue),
    col(xf(rbox(0.012, 0.006, 0.17, 0.003, 1), [0, 0.03, 0.2]), C.tongueDark),
  ]);
  // stubby peg leg (pivot = hip under the chest) with a gold ball foot
  G.leg = merge([
    col(xf(cap(0.055, 0.1, 3, 10), [0, -0.065, 0]), C.legWood),
    col(xf(sph(0.068, 14, 9), [0, -LH + 0.045, 0.015], [0, 0, 0], [1, 0.75, 1.15]), C.foot),
  ]);
  // spilled coins (collapse), on the ground in front of / around the chest
  const spill = [];
  const rs = i => Math.sin(i * 12.9898) * 43758.5453 % 1;
  for (let i = 0; i < 14; i++) {
    const a = -1.3 + i / 13 * 2.6 + rs(i) * 0.2, r = 0.38 + Math.abs(rs(i + 7)) * 0.32;
    spill.push(xf(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 16, 1), [Math.sin(a) * r, 0.01 + (i % 4 === 0 ? 0.016 : 0), Math.cos(a) * r * 0.9 + 0.05],
      [rs(i + 3) * 0.3, i * 1.7, rs(i + 5) * 0.3]));
  }
  spill.push(xf(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 16, 1), [0.12, 0.045, 0.45], [Math.PI / 2 - 0.4, 0.6, 0]));
  G.spill = merge(spill, false);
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
  root.name = 'mimic';
  const body = group(root);
  mesh(g.base, m.toy, body);
  mesh(g.baseGold, m.gold, body);
  const tongue = group(body, [0, TOP + 0.012, -0.08]);
  mesh(g.tongue, m.toy, tongue);
  const lid = group(body, [0, TOP, -R]);
  lid.rotation.order = 'YXZ';   // roll about X first, then spin about the vertical when it lands
  mesh(g.lid, m.toy, lid);
  mesh(g.lidGold, m.gold, lid);
  const eyes = mesh(g.eyes, m.toy, lid);
  const pupils = [-1, 1].map(s => {
    const eye = group(lid, [s * EYE.x, EYE.y, lidFrontZ(EYE.y) - 0.012]);
    eye.rotation.x = EYE.tilt;
    const o = mesh(g.pupil, m.toy, eye, [0, 0, EYE.r * 0.55 - 0.004]);
    o.castShadow = false;
    return { o, s, x: 0, y: -0.02, vx: 0, vy: 0 };
  });
  const brows = mesh(g.brows, m.toy, lid);
  brows.visible = false;
  const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => {
    const hip = group(body, [sx * 0.23, LH + 0.02, sz * 0.14]);
    mesh(g.leg, m.toy, hip);
    return { hip, sx, sz, diag: sx * sz };
  });
  const spill = mesh(g.spill, m.gold, root);
  spill.visible = false;

  const flash = makeFlasher(root);
  const S = { chomp: 0, phase: 0, walk: 0, panic: 0, angry: 0, hide: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, t: 0, prevBob: 0 };

  function apply() {
    const { t, phase: p, walk: a, panic: pk, angry: ak, rise: rk } = S;
    const hd = smooth(S.hide);
    const k = S.collapsed, c = smooth(k / 0.6);
    const sw = Math.sin(p), cw = Math.cos(p);
    const live = (1 - hd) * (1 - c);
    // legs: diagonal pairs trot; tucked away when hiding; splayed flat when collapsed
    const amp = (0.55 + 0.25 * pk) * a * live;
    for (const l of legs) {
      const s = l.diag > 0 ? sw : -sw;
      l.hip.rotation.x = s * amp;
      l.hip.rotation.z = l.sx * (0.08 + 1.25 * c);
      l.hip.position.y = LH + 0.02 + Math.max(0, l.diag > 0 ? cw : -cw) * 0.03 * a * live;
      l.hip.scale.set(1, 1 - 0.85 * hd, 1);
    }
    // body: bob + waddle, panic hop, rise shudder; drops to the ground when hiding / collapsed
    const bob = Math.abs(cw) * 0.045 * a + Math.abs(Math.sin(t * 18)) * 0.05 * pk + Math.sin(t * 2.3) * 0.006 * (1 - a);
    body.position.y = bob * live - (LH - 0.012) * Math.max(hd * 0.97, c);
    body.rotation.z = sw * 0.07 * a * live + Math.sin(t * 27) * 0.05 * rk + 0.05 * c;
    body.rotation.x = (0.05 * a - 0.08 * pk) * live + 0.06 * c;
    body.rotation.y = Math.sin(p * 0.5) * 0.04 * a * live;
    body.scale.set(1 + 0.04 * c, 1 - 0.06 * c, 1 + 0.04 * c);
    S.bob = body.position.y;

    // lid: chomp + walking flap + angry snapping + rise flapping; hops off when collapsed
    let open = lerp(LID_SHUT, LID_OPEN, smooth(S.chomp));
    open += Math.max(0, Math.sin(p * 2)) * 0.12 * a + Math.max(0, Math.sin(t * 16)) * 0.35 * ak + Math.abs(Math.sin(t * 14)) * 0.55 * rk
      + (0.25 + Math.sin(t * 22) * 0.2) * pk;
    open *= 1 - hd;
    const off = smooth((k - 0.1) / 0.75);
    // it lands upside down behind the chest, rocked onto its round back so the crimson inside (and
    // the teeth) face the camera: place it by its dome centre, which rests ~LIFT above the ground
    lid.rotation.set(-lerp(open, Math.PI - LID_ROLL, off), 0.45 * off, 0.06 * off);
    if (off > 0) {
      _v.copy(DOME).applyEuler(lid.rotation);
      lid.position.set(lerp(0, LID_REST.x - _v.x, off), lerp(TOP, LID_REST.y - _v.y, off) + Math.sin(Math.PI * off) * 0.42, lerp(-R, LID_REST.z - _v.z, off));
    } else lid.position.set(0, TOP, -R);
    // tongue lolls out with the chomp; flat over the front when collapsed
    const tk = smooth(S.chomp) * (1 - hd);
    tongue.visible = hd < 0.9;
    tongue.position.z = -0.12 + 0.1 * tk + 0.12 * c;
    tongue.rotation.x = -0.12 * tk + Math.sin(t * 6) * 0.06 * tk + 0.12 * c;
    tongue.rotation.y = Math.sin(t * 4.3) * 0.15 * tk;
    tongue.scale.set(1, 1, 0.75 + 0.35 * tk + 0.2 * c);
    // eyes / brows
    for (const e of pupils) e.o.parent.visible = hd < 0.6;
    eyes.visible = hd < 0.6;
    brows.visible = ak > 0.02 && hd < 0.6;
    brows.position.y = -0.02 * ak;
    // spilled coins
    spill.visible = k > 0.25;
    const sp = smooth((k - 0.25) / 0.6);
    spill.scale.set(0.5 + 0.5 * sp, 1, 0.5 + 0.5 * sp);
    spill.position.y = (1 - sp) * 0.15;
  }

  // googly pupils: a little spring sim (gravity + body bobbing kicks), spinning when panicking
  function googly(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    const bob = S.bob || 0, dv = (bob - S.prevBob) / dt; S.prevBob = bob;
    const lim = EYE.r - EYE.pr - 0.006;
    for (const e of pupils) {
      if (S.panic > 0.3 || S.flail > 0) {
        const sp = S.panic > 0.3 ? 16 : 9, a = S.t * sp * e.s + e.s;
        e.x = Math.cos(a) * lim; e.y = Math.sin(a) * lim; e.vx = e.vy = 0;
      } else {
        e.vy += (-2.2 - dv * 9) * dt * 1.0;
        e.vx += (Math.sin(S.t * 3 + e.s) * 0.5 + Math.cos(S.phase) * S.walk * 1.6 * e.s) * dt;
        e.vx *= Math.exp(-dt * 2.5); e.vy *= Math.exp(-dt * 2.5);
        e.x += e.vx * dt; e.y += e.vy * dt;
        const d = Math.hypot(e.x, e.y);
        if (d > lim) {
          const nx = e.x / d, ny = e.y / d, vn = e.vx * nx + e.vy * ny;
          e.x = nx * lim; e.y = ny * lim;
          if (vn > 0) { e.vx -= 1.5 * vn * nx; e.vy -= 1.5 * vn * ny; }
        }
      }
      e.o.position.x = e.x;
      e.o.position.y = e.y;
      e.o.position.z = EYE.r * 0.55 * Math.sqrt(Math.max(0, 1 - (Math.hypot(e.x, e.y) / EYE.r) ** 2)) - 0.004;
    }
  }
  apply();

  return {
    root,
    height: HEIGHT,
    // lid open amount: 0 shut (teeth interlock), 1 wide open (tongue lolls out)
    setChomp(k) { S.chomp = clamp01(k); apply(); },
    setWalk(phase, amount) { S.phase = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    setAngry(k) { S.angry = clamp01(k); apply(); },        // brows + snapping lid
    setHide(k) { S.hide = clamp01(k); apply(); },          // disguised as a plain chest
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) { S.flail = 0; } else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },          // excited lid flapping + shudder
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); googly(dt); },
    dispose() { flash.dispose(); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(x => x.dispose());
  if (M) Object.values(M).forEach(x => x.dispose());
  G = M = null;
}
