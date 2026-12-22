// Sheet Spook: a cheap toy ghost, like a grumpy kid in a bedsheet costume, moulded in slightly
// translucent milky-white plastic (~1.0 tall). Rounded dome head, a flared sheet with five
// wobbly drips along the hem, two stubby arm bumps, huge painted cartoon eyes with a furious
// scowl and a squiggly angry mouth, a coral bow on top and a yellow patch sewn onto its side.
// It floats: the game moves root.position.y itself. setFade(k) phases it out (see-through,
// cool blue, eyes stay visible) with a shimmer. The hem ripples in a vertex shader driven by a
// per-instance uniform, so the sheet geometry stays shared. Geometry and opaque materials are
// shared module-wide; the fading materials are per instance, setFlash swaps in lazily made clones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HEIGHT = 1.02;   // hem tips to the top of the bow
const lerp = THREE.MathUtils.lerp;
const clamp01 = v => Math.min(1, Math.max(0, v));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };

// sheet profile
const R = 0.36, YC = 0.6, DOME_Y = 1.06, FLARE = 0.09, HEM = 0.16, NDRIP = 5;
const TH0 = 0.0;   // a drip hangs right at the front

// ------------------------------------------------------------------ shared materials
let M = null;
function mats() {
  if (M) return M;
  const plastic = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.32, metalness: 0, clearcoat: 0.75, clearcoatRoughness: 0.16, ...o,
  });
  M = {
    // these four are templates: every ghost clones them (they fade per instance)
    sheet: plastic(0xfbf8ff, { roughness: 0.3, transparent: true, opacity: 0.94, emissive: 0xe9e2ff, emissiveIntensity: 0.1, sheen: 0.5, sheenColor: 0xd9e8ff, sheenRoughness: 0.4 }),
    paint: plastic(0x2a1238, { roughness: 0.45, clearcoat: 0.4, transparent: true }),
    bow: plastic(0xff3f6c, { roughness: 0.28, transparent: true }),
    patch: plastic(0xffc61f, { roughness: 0.4, transparent: true }),
    // shared, never fade
    eye: plastic(0xffffff, { roughness: 0.18, clearcoat: 1 }),
    pupil: plastic(0x1d0b2a, { roughness: 0.25, clearcoat: 1 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xff2a3a, emissive: 0xff1030, emissiveIntensity: 1.4, roughness: 0.3 }),
    shine: plastic(0xffffff, { roughness: 0.15, clearcoat: 1, emissive: 0xffffff, emissiveIntensity: 0.5 }),
    spark: new THREE.MeshStandardMaterial({ color: 0xcff6ff, emissive: 0x7fe0ff, emissiveIntensity: 1.6, roughness: 0.3 }),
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
const withW = (g, w = 0) => { g.setAttribute('aW', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(w), 1)); return g; };

// hem height at angle th (0 = +Z front): five rounded drips, slightly uneven
function hemY(th) {
  const c = smooth(0.5 + 0.5 * Math.cos(NDRIP * (th - TH0)));
  const len = 1 + 0.1 * Math.sin(2 * th + 1.3);
  return Math.max(0, HEM - HEM * Math.pow(c, 0.85) * len);
}
// outer radius of the sheet at height y (ignoring drips); used to stick details onto the surface
function radiusAt(y) {
  if (y >= YC) { const c = Math.min(1, (y - YC) / (R * DOME_Y)); return R * Math.sqrt(1 - c * c); }
  const s = clamp01((YC - y) / (YC - HEM * 0.5));
  return R + FLARE * Math.pow(s, 1.6);
}
// a point on the surface at (x, y) on the front (+Z) side, plus the euler that faces along its normal
function onSurf(x, y, out = 0) {
  const r = radiusAt(y) + out, z = Math.sqrt(Math.max(1e-4, r * r - x * x));
  const ny = y >= YC ? (y - YC) / (DOME_Y * DOME_Y) : -0.15;
  return { p: [x, y, z], r: [-Math.atan2(ny, Math.hypot(x, z)), Math.atan2(x, z), 0] };
}

// The sheet: a closed surface of revolution (dome, flared skirt, rolled hem lip, hollow inside),
// built as an indexed grid so the hem drips can follow hemY(). aW = how much the ripple moves it.
function sheetGeo() {
  const NT = 50, rows = [];
  const ND = 11, NS = 13, NI = 5;
  for (let i = 1; i <= ND; i++) { const f = (i / ND) * Math.PI / 2; rows.push(th => [R * Math.sin(f), YC + R * DOME_Y * Math.cos(f), 0]); }
  for (let j = 1; j <= NS; j++) {
    const s = j / NS;
    rows.push(th => {
      const c = smooth(0.5 + 0.5 * Math.cos(NDRIP * (th - TH0)));
      return [R + FLARE * Math.pow(s, 1.6) + 0.025 * c * s * s * s, lerp(YC, hemY(th), Math.pow(s, 0.92)), s * s];
    });
  }
  const rimR = th => R + FLARE + 0.025 * smooth(0.5 + 0.5 * Math.cos(NDRIP * (th - TH0)));
  rows.push(th => [rimR(th) - 0.018, hemY(th) - 0.012, 1]);
  rows.push(th => [rimR(th) - 0.042, hemY(th) + 0.004, 1]);
  for (let k = 1; k <= NI; k++) {
    const u = k / NI;
    rows.push(th => [(rimR(th) - 0.05) * (1 - Math.pow(u, 1.4)), lerp(hemY(th) + 0.03, 0.42, Math.pow(u, 0.8)), (1 - u) * (1 - u)]);
  }
  const pos = [0, YC + R * DOME_Y, 0], w = [0], idx = [];
  for (const row of rows) {
    for (let a = 0; a < NT; a++) {
      const th = a / NT * Math.PI * 2, [r, y, ww] = row(th);
      pos.push(Math.sin(th) * r, y, Math.cos(th) * r); w.push(ww);
    }
  }
  // the last inner row closes at a centre vertex
  const last = pos.length / 3; pos.push(0, 0.42, 0); w.push(0);
  const at = (ri, a) => 1 + ri * NT + ((a + NT) % NT);
  for (let a = 0; a < NT; a++) idx.push(0, at(0, a), at(0, a + 1));
  for (let ri = 0; ri < rows.length - 1; ri++) {
    for (let a = 0; a < NT; a++) {
      const p = at(ri, a), q = at(ri, a + 1), r2 = at(ri + 1, a), s = at(ri + 1, a + 1);
      idx.push(p, r2, q, q, r2, s);
    }
  }
  const lr = rows.length - 1;
  for (let a = 0; a < NT; a++) idx.push(at(lr, a), last, at(lr, a + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(w, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function starGeo(Rr, r, depth) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : Rr;
    i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: depth * 0.5, bevelSegments: 1 });
  g.translate(0, 0, -depth / 2);
  return g;
}

// face lives in its own group with the pivot at the dome centre (so it can slide onto the
// puddle when collapsed); FACE coordinates below are body coordinates minus [0, FY, 0]
const FY = 0.6;
const EYE = { x: 0.122, y: 0.665 };
let G = null;
function geos() {
  if (G) return G;
  G = {};
  G.sheet = sheetGeo();
  // stubby arm bump, pointing along +X from its shoulder pivot
  G.arm = withW(xf(cap(0.078, 0.11, 4, 12), [0.085, 0, 0], [0, 0, Math.PI / 2], [1, 1, 0.92]));
  // big cartoon eyes: white ellipsoids sitting on the dome (pivot = dome centre)
  const eyeAt = (x, s) => { const o = onSurf(x, EYE.y, -0.012); o.p[1] -= FY; return xf(sph(1, 16, 12), o.p, o.r, [0.104 * s, 0.13 * s, 0.05]); };
  G.eyes = merge([eyeAt(-EYE.x, 1), eyeAt(EYE.x, 1.04)]);
  G.pupil = sph(0.056, 12, 9);
  G.glow = sph(0.03, 8, 6);
  G.shine = merge([xf(sph(0.019, 8, 6), [-0.019, 0.026, 0.032]), xf(sph(0.009, 6, 4), [0.02, -0.02, 0.032])]);
  G.brow = xf(cap(0.033, 0.13, 3, 8), [0, 0, 0], [0, 0, Math.PI / 2]);
  // squiggly frown: a tube that follows the dome
  const pts = [];
  for (let i = 0; i <= 26; i++) {
    const u = i / 26 * 2 - 1, x = u * 0.13;
    const y = 0.475 - 0.055 * u * u + 0.011 * Math.sin(u * Math.PI * 3.2) + 0.012;
    const o = onSurf(x, y, 0.004); pts.push(new THREE.Vector3(o.p[0], o.p[1] - FY, o.p[2]));
  }
  const crv = new THREE.CatmullRomCurve3(pts);
  const e0 = pts[0], e1 = pts[pts.length - 1];
  G.mouth = merge([new THREE.TubeGeometry(crv, 36, 0.023, 6, false), xf(sph(0.023, 8, 6), [e0.x, e0.y, e0.z]), xf(sph(0.023, 8, 6), [e1.x, e1.y, e1.z])]);
  // dizzy spiral eye (flat, in XY)
  const sp = [];
  for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 4.2, r = 0.014 + 0.074 * i / 40; sp.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
  G.spiral = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sp), 44, 0.013, 4, false);
  G.spiralBack = xf(sph(0.1, 14, 8), [0, 0, -0.012], [0, 0, 0], [1, 1.1, 0.35]);
  // coral bow on the crown
  G.bow = merge([
    xf(sph(1, 14, 10), [-0.075, 0, 0], [0, 0, 0.35], [0.085, 0.058, 0.04]),
    xf(sph(1, 14, 10), [0.075, 0, 0], [0, 0, -0.35], [0.085, 0.058, 0.04]),
    xf(cap(0.022, 0.06, 2, 8), [-0.03, -0.06, 0.006], [0, 0, -0.35]),
    xf(cap(0.022, 0.05, 2, 8), [0.035, -0.06, 0.006], [0, 0, 0.45]),
    xf(sph(0.036, 10, 8), [0, 0, 0.012]),
  ]);
  // yellow patch on the skirt + an X stitch over it
  G.patch = rbox(0.17, 0.15, 0.026, 0.022);
  const st = (x, y, a) => xf(new THREE.BoxGeometry(0.014, 0.045, 0.012), [x, y, 0.016], [0, 0, a]);
  G.stitch = merge([
    xf(new THREE.BoxGeometry(0.15, 0.02, 0.012), [0, 0, 0.016], [0, 0, 0.72]), xf(new THREE.BoxGeometry(0.15, 0.02, 0.012), [0, 0, 0.016], [0, 0, -0.72]),
    st(-0.075, 0.03, 0), st(-0.075, -0.03, 0), st(0.075, 0.03, 0), st(0.075, -0.03, 0),
  ]);
  // four-point sparkle for the phase shimmer
  G.spark = merge([xf(new THREE.OctahedronGeometry(1, 0), [0, 0, 0], [0, 0, 0], [0.018, 0.075, 0.018]),
    xf(new THREE.OctahedronGeometry(1, 0), [0, 0, 0], [0, 0, 0], [0.075, 0.018, 0.018])]);
  G.star = starGeo(0.075, 0.034, 0.022);
  return G;
}

// the hem ripple, in the vertex shader; uT/uA are per material instance
function addRipple(mat, u) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uT = u.uT; sh.uniforms.uA = u.uA;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aW;\nuniform float uT;\nuniform float uA;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float th = atan(transformed.x, transformed.z);
          float w = aW * uA;
          float dr = 0.026 * sin(3.0 * th - 2.6 * uT) + 0.013 * sin(7.0 * th + 3.7 * uT);
          vec2 rd = transformed.xz / max(length(transformed.xz), 1e-4);
          transformed.xz += rd * dr * w;
          transformed.y += 0.032 * sin(5.0 * th - 3.1 * uT + 0.5) * w;
        }`);
  };
  mat.customProgramCacheKey = () => 'sheetSpookRipple';
}

// --- per-instance hit flash: lazily cloned materials, swapped in only while flashing.
// Also mirrors opacity (the fading materials change at runtime) and keeps the ripple shader.
const WHITE = new THREE.Color(1, 1, 1);
function makeFlasher(root) {
  const meshes = [];
  root.traverse(o => { if (o.isMesh) meshes.push({ o, base: o.material }); });
  let clones = null, on = false, last = 0;
  const set = k => {
    last = k;
    if (!(k > 0.001)) { if (on) { for (const m of meshes) m.o.material = m.base; on = false; } return; }
    if (!clones) {
      clones = new Map();
      for (const m of meshes) if (!clones.has(m.base)) {
        const c = m.base.clone();
        if (m.base.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) {
          c.onBeforeCompile = m.base.onBeforeCompile; c.customProgramCacheKey = m.base.customProgramCacheKey;
        }
        clones.set(m.base, c);
      }
    }
    for (const [b, c] of clones) {
      c.color.copy(b.color).lerp(WHITE, k);
      c.emissive.copy(b.emissive).lerp(WHITE, k * 0.85);
      c.emissiveIntensity = lerp(b.emissiveIntensity, 1, k);
      c.opacity = b.opacity; c.depthWrite = b.depthWrite;
    }
    if (!on) { for (const m of meshes) m.o.material = clones.get(m.base); on = true; }
  };
  set.refresh = () => { if (on) set(last); };
  set.dispose = () => { set(0); if (clones) clones.forEach(c => c.dispose()); clones = null; };
  return set;
}

const C_SHEET = new THREE.Color(0xfbf8ff), C_PHASE = new THREE.Color(0x6cc4ff);
const E_SHEET = new THREE.Color(0xe9e2ff), E_PHASE = new THREE.Color(0x3d8cff), E_NIGHT = new THREE.Color(0xb7a4ff);

// ------------------------------------------------------------------ build
export function build() {
  const m = mats(), g = geos();
  // per-instance fading materials
  const u = { uT: { value: 0 }, uA: { value: 1 } };
  const F = { sheet: m.sheet.clone(), paint: m.paint.clone(), bow: m.bow.clone(), patch: m.patch.clone() };
  addRipple(F.sheet, u);

  const mesh = (geo, mat, parent, p, r, shadow = true) => {
    const o = new THREE.Mesh(geo, mat);
    o.castShadow = shadow; o.receiveShadow = true;
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    parent.add(o); return o;
  };
  const group = (parent, p = [0, 0, 0]) => { const o = new THREE.Group(); o.position.set(...p); parent.add(o); return o; };

  const root = new THREE.Group();
  root.name = 'ghost';
  const rig = group(root);            // whole-figure lean / wobble, pivot at the hem
  const body = group(rig);            // squash & stretch of the sheet
  mesh(g.sheet, F.sheet, body);
  const arm = side => {
    const a = group(body, [side * 0.3, 0.47, 0.03]);
    const o = mesh(g.arm, F.sheet, a);
    if (side < 0) o.scale.x = -1;
    return a;
  };
  const AL = arm(-1), AR = arm(1);
  const bow = group(rig); bow.scale.setScalar(1.3);   // not in body: it must not squash flat
  mesh(g.bow, F.bow, bow);
  const pth = 0.72, py = 0.34, pr = radiusAt(py) + 0.022;
  const patch = group(body, [Math.sin(pth) * pr, py, Math.cos(pth) * pr]);
  patch.rotation.set(0.12, pth, -0.2);
  mesh(g.patch, F.patch, patch); mesh(g.stitch, F.paint, patch, null, null, false);

  const face = group(rig, [0, FY, 0]);
  const eyes = mesh(g.eyes, m.eye, face, null, null, false);
  const pupils = [-1, 1].map(s => {
    const o = onSurf(s * EYE.x, EYE.y, 0.03);
    const pg = group(face, [o.p[0], o.p[1] - FY, o.p[2]]); pg.rotation.set(...o.r);
    const pu = mesh(g.pupil, m.pupil, pg, null, null, false); pu.scale.set(1, 1.15, 0.6);
    const gl = mesh(g.glow, m.glow, pg, [0, 0, 0.022], null, false);
    const sh = mesh(g.shine, m.shine, pg, null, null, false);
    return { pg, pu, gl, sh, base: new THREE.Vector3(o.p[0], o.p[1] - FY, o.p[2]) };
  });
  const brow = side => {
    const o = onSurf(side * 0.11, 0.79, 0.014);
    const b = group(face, [o.p[0], o.p[1] - FY, o.p[2]]);
    b.rotation.order = 'YXZ';
    mesh(g.brow, F.paint, b, null, null, false);
    return { b, r: o.r, side };
  };
  const BL = brow(-1), BR = brow(1);
  const mouth = group(face, [0, 0.475 - FY, 0.33]);
  mesh(g.mouth, F.paint, mouth, [0, -(0.475 - FY), -0.33], null, false);
  const spirals = [-1, 1].map(s => {
    const o = onSurf(s * EYE.x, EYE.y, 0.03);
    const sg = group(face, [o.p[0], o.p[1] - FY, o.p[2]]); sg.rotation.set(...o.r);
    mesh(g.spiralBack, m.eye, sg, null, null, false);
    const sp = mesh(g.spiral, F.paint, sg, null, null, false);
    sg.visible = false;
    return { sg, sp };
  });

  // shimmer sparkles while phasing, dizzy stars while collapsed
  const sparks = group(root);
  const sparkM = Array.from({ length: 6 }, () => mesh(g.spark, m.spark, sparks, null, null, false));
  const stars = group(root, [0, 0.42, 0]); stars.visible = false;
  const starM = [0, 1, 2].map(() => mesh(g.star, m.star, stars, null, null, false));

  const flash = makeFlasher(root);

  const S = { walkPh: 0, walk: 0, panic: 0, angry: 0, collapsed: 0, flail: 0, flailT: 0, rise: 0, fade: 0,
    t: 0, ft: null, seed: Math.random() * 10 };

  function applyFade() {
    const k = S.fade, sk = smooth(k), night = S.angry;
    F.sheet.color.copy(C_SHEET).lerp(C_PHASE, sk);
    F.sheet.emissive.copy(E_SHEET).lerp(E_NIGHT, night * (1 - sk)).lerp(E_PHASE, sk);
    F.sheet.emissiveIntensity = lerp(0.1 + 0.22 * night, 0.8, sk);
    F.sheet.opacity = lerp(0.94, 0.24, sk);
    F.sheet.depthWrite = sk < 0.5;
    F.paint.opacity = lerp(1, 0.55, sk);
    F.bow.opacity = F.patch.opacity = lerp(1, 0.3, sk);
    F.bow.depthWrite = F.patch.depthWrite = F.paint.depthWrite = sk < 0.5;
    flash.refresh();
  }

  function apply() {
    const t = S.t + S.seed, pk = S.panic, ak = S.angry, rk = S.rise;
    const fk = S.fade, shim = Math.sin(Math.PI * clamp01(fk)) ** 0.7;
    const k = S.collapsed, c = smooth(k / 0.6);
    const fa = S.flail * c, ft = S.flailT;
    const wa = S.walk, wp = S.walkPh;

    // ripple: faster when walking / panicking / rising, calm when puddled
    u.uT.value = (S.ft ?? S.t) * (1 + 0.5 * wa + 1.2 * pk + 1.5 * rk) + S.seed;
    u.uA.value = lerp(1 + 0.4 * pk + 0.6 * rk, 0.35, c);

    // sheet squash & stretch: idle breathing, rise stretch, phase wobble, collapse puddle
    const breathe = Math.sin(t * 2.3);
    let sy = 1 + 0.03 * breathe + 0.03 * Math.sin(wp * 2) * wa;
    sy = lerp(sy, 1.1 + Math.sin(t * 13) * 0.05, rk);
    sy += Math.sin(t * 24) * 0.07 * shim + Math.sin(t * 37) * 0.025 * pk;
    let sxz = 1 / Math.sqrt(Math.max(0.3, sy));
    const puddleY = 0.27 + 0.05 * Math.sin(ft * 18) * fa;
    sy = lerp(sy, puddleY, c); sxz = lerp(sxz, 1.42, c);
    body.scale.set(sxz * (1 + Math.sin(t * 19) * 0.05 * shim), sy, sxz * (1 - Math.sin(t * 19) * 0.05 * shim));

    // whole-figure lean / wobble
    let lean = 0.12 * wa + 0.1 * ak - 0.1 * pk;
    let roll = Math.sin(wp) * 0.07 * wa + Math.sin(t * 1.7) * 0.03;
    roll += Math.sin(t * 29) * 0.1 * pk + Math.sin(t * 15) * 0.13 * rk + Math.sin(t * 31) * 0.05 * shim;
    lean = lerp(lean, -0.18 + Math.sin(t * 9) * 0.05, rk);
    rig.rotation.set(lean * (1 - c), Math.sin(t * 21) * 0.12 * pk, roll * (1 - c) + Math.sin(ft * 13) * 0.04 * fa, 'YXZ');

    // arms: angry "booo" pose, swing while drifting, flail when panicking, raised when rising
    for (const [a, s] of [[AL, -1], [AR, 1]]) {
      let up = 0.35 + 0.12 * Math.sin(wp + (s > 0 ? 0 : Math.PI)) * wa + 0.1 * Math.sin(t * 2.3 + s);
      let fwd = 0.55 + 0.25 * ak;
      up += (0.6 + Math.sin(t * 26 + s * 1.3) * 0.6) * pk; fwd -= 0.3 * pk;
      up = lerp(up, 1.15 + Math.sin(t * 16 + s) * 0.25, rk); fwd = lerp(fwd, 0.15, rk);
      up = lerp(up, -0.15 + Math.sin(ft * 21 + s) * 0.3 * fa, c); fwd = lerp(fwd, 0.25, c);
      a.rotation.set(0, -s * fwd, s * up, 'YZX');
    }

    // face: slides down onto the puddle when collapsed
    // bow rides the crown; slides to the back of the puddle
    bow.position.set(lerp(-0.14 * sxz, -0.24, c), lerp(0.93 * sy, 0.25, c), lerp(0.07 * sxz, -0.2, c));
    bow.rotation.set(lerp(-0.4, -1.1, c), lerp(-0.3, 0.4, c), 0.42 + Math.sin(t * 3) * 0.05);
    const mid = Math.sin(Math.PI * c);   // keep the face out of the sheet mid-squash
    face.position.set(0, lerp(FY + (sy - 1) * 0.5, 0.0, c) + 0.04 * mid, lerp(0, 0.2, c) + 0.13 * mid);
    face.rotation.set(lerp(0, -0.95, c), 0, Math.sin(ft * 15) * 0.08 * fa);
    const fs = lerp(1, 0.86, c);
    face.scale.setScalar(fs);
    const daze = k > 0.35;
    eyes.visible = !daze;
    const es = 1 + 0.22 * pk - 0.05 * ak;
    eyes.scale.set(es, es, 1); eyes.position.set(0, (EYE.y - FY) * (1 - es), 0);
    for (const [i, p] of pupils.entries()) {
      const s = i ? 1 : -1;
      p.pg.visible = !daze;
      // pupils squint toward the nose when angry, jitter when panicking
      p.pg.position.set(p.base.x * es - s * 0.016 * (1 - pk) + Math.sin(t * 33 + i) * 0.012 * pk,
        lerp(p.base.y * es + (EYE.y - FY) * (1 - es) - 0.014, p.base.y + 0.01, pk), p.base.z + 0.002);
      const ps = lerp(1, 0.72, pk);
      p.pu.scale.set(ps, ps * 1.15, 0.6);
      p.gl.visible = ak > 0.02;
      p.gl.scale.setScalar((0.5 + 0.5 * ak + Math.sin(t * 7) * 0.08 * ak) * ps);
    }
    for (const sp of spirals) { sp.sg.visible = daze; sp.sp.rotation.z = -t * 6; }
    // brows: furious V; worried / raised when panicking, flopped when dizzy
    const tilt = 0.5 + 0.12 * ak - 0.95 * pk;
    for (const B of [BL, BR]) {
      B.b.rotation.set(B.r[0], B.r[1], B.side * (daze ? 0.25 : tilt));
      B.b.position.y = 0.79 - FY + 0.045 * pk + (daze ? 0.05 : 0) - 0.012 * ak;
    }
    mouth.scale.set(1 + 0.15 * pk, 1 + 0.5 * pk + Math.sin(t * 40) * 0.2 * pk + (daze ? -0.4 : 0), 1);
    mouth.rotation.z = Math.sin(t * 5) * 0.06 + (daze ? 0.35 : 0);

    // sparkles: orbit and twinkle while phasing in or out
    const sv = shim > 0.02;
    sparks.visible = sv;
    if (sv) sparkM.forEach((s, i) => {
      const a = t * 2.2 + i * Math.PI / 3, h = 0.15 + ((i * 0.37 + t * 0.35) % 1) * 0.85;
      s.position.set(Math.sin(a) * 0.52, h, Math.cos(a) * 0.52);
      s.rotation.set(0, a, t * 3 + i);
      s.scale.setScalar(shim * (0.6 + 0.6 * Math.abs(Math.sin(t * 9 + i * 2))));
    });
    // dizzy stars over the puddle
    stars.visible = k > 0.6;
    if (stars.visible) {
      stars.position.set(0, 0.48, 0.1);
      starM.forEach((s, i) => {
        const ang = t * 3.2 + i * Math.PI * 2 / 3;
        s.position.set(Math.cos(ang) * 0.24, Math.sin(ang * 2) * 0.03, Math.sin(ang) * 0.24);
        s.rotation.set(0, -ang + Math.PI / 2, 0);
        s.scale.setScalar(smooth((k - 0.6) / 0.3) * (0.85 + 0.15 * Math.sin(t * 7 + i)));
      });
    }
  }
  applyFade(); apply();

  return {
    root,
    height: HEIGHT,
    // drifting: sway, arm swing, livelier hem (phase in radians)
    setWalk(phase, amount) { S.walkPh = phase; S.walk = clamp01(amount); apply(); },
    setPanic(k) { S.panic = clamp01(k); apply(); },
    // also the night glow (sheet glows faint lilac, eyes glow red)
    setAngry(k) { const v = clamp01(k); if (v !== S.angry) { S.angry = v; applyFade(); } apply(); },
    setHide() {},
    setCollapsed(k) { S.collapsed = clamp01(k); apply(); },
    setFlail(t) { if (t == null || t === false) S.flail = 0; else { S.flail = 1; S.flailT = t; } apply(); },
    setRise(k) { S.rise = clamp01(k); apply(); },
    // 0 = solid, opaque (stompable) .. 1 = phased: see-through blue, eyes still visible
    setFade(k) { const v = clamp01(k); if (v !== S.fade) { S.fade = v; applyFade(); } apply(); },
    // optional: drive the hem ripple clock explicitly (otherwise update() does it); null = auto
    setFloat(t) { S.ft = t; apply(); },
    setFlash(k) { flash(clamp01(k)); },
    update(dt, t) { S.t = t ?? S.t + dt; apply(); },
    dispose() { flash.dispose(); Object.values(F).forEach(x => x.dispose()); },
  };
}

export function disposeShared() {
  if (G) Object.values(G).forEach(g => g.dispose());
  if (M) Object.values(M).forEach(m => m.dispose());
  G = M = null;
}
