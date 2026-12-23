// v7 skeleton crew: ten new toy skeletons, each with its own silhouette.
// They are built on the classic toy skeleton from skeleton.js (same bone plastic, same walk and collapse)
// with chunky props attached to its joints. Every variant keeps the standard model API
// (root, height, setWalk, setPanic, setAngry, setCollapsed, setFlail, setRise, setFlash, update, dispose)
// and adds its own extras:
//   balloon  setBalloons(n 0..3), balloonPos(i) -> world Vector3
//   viking   setShield(hp 0..2), makePiece('shield' | 'helmet')
//   priest   setCast(k 0..1)
//   barrel   setRoll(angle), setBarrel(on), makePiece('barrel')
//   pogo     setPogo(c 0..1)   (1 = spring squashed on landing)
//   ninja    setDodge(k 0..1)  (cartwheel progress)
//   drummer  setDrum(phase)
//   totem    setStack(n 1..3), setWobble(t)
//   cannon   setAim(k 0..1), setFire(), muzzlePos (root-local); module export makeCannonball()
//   frost    setFrost(k 0..1)
import * as THREE from 'three';
import { build as buildSkeleton } from './skeleton.js';

// ---------- shared materials and geometry (module-wide, created on first use) ----------
let M = null;
const toy = (color, o = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: o.r ?? 0.38, metalness: o.m ?? 0, clearcoat: o.cc ?? 0.7, clearcoatRoughness: 0.28,
  emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1, transparent: !!o.op, opacity: o.op ?? 1,
});
function mats() {
  if (M) return M;
  M = {
    red: toy(0xff4a5a), yellow: toy(0xffd23f), blue: toy(0x47a6ff), white: toy(0xfff8ec),
    string: new THREE.MeshBasicMaterial({ color: 0xf6f0e6 }),
    steel: toy(0xb9c4d6, { m: 0.65, r: 0.28 }), steelD: toy(0x6d7891, { m: 0.6, r: 0.35 }),
    horn: toy(0xfff3d6, { r: 0.3 }), beard: toy(0xff8a2a, { r: 0.6, cc: 0.2 }), fur: toy(0x8a5a36, { r: 0.8, cc: 0.1 }),
    shieldA: toy(0xd8323c), shieldB: toy(0xf3e3c3), wood: toy(0xa8652f, { r: 0.55 }), woodD: toy(0x6b3c1a, { r: 0.6 }),
    crack: new THREE.MeshBasicMaterial({ color: 0x2a1408 }),
    robe: toy(0x157a7a, { r: 0.55, cc: 0.3 }), robeD: toy(0x0d5656, { r: 0.6, cc: 0.2 }), gold: toy(0xffc93a, { m: 0.7, r: 0.25 }),
    lantern: toy(0x8dff7a, { e: 0x5cff4a, ei: 1.6, r: 0.2 }), dark: toy(0x241f2c, { r: 0.5 }),
    iron: toy(0x3b3f4a, { m: 0.5, r: 0.4 }), hollow: new THREE.MeshBasicMaterial({ color: 0x1a0f08 }),
    helmetO: toy(0xff7a1f), glass: toy(0x9fe6ff, { r: 0.05, m: 0.2, e: 0x2a6a88, ei: 0.4 }), rubber: toy(0x2b2b33, { r: 0.7, cc: 0.1 }),
    spring: toy(0xd7dee8, { m: 0.8, r: 0.22 }),
    ninja: toy(0x26232e, { r: 0.6, cc: 0.25 }), ninjaB: toy(0x3a3646, { r: 0.6, cc: 0.25 }), scarf: toy(0xe8262b, { r: 0.5 }),
    blade: toy(0xe9eef6, { m: 0.85, r: 0.15 }),
    shako: toy(0x2747a8), plume: toy(0xff3d55, { r: 0.6 }), drumShell: toy(0xe8262b), drumHead: toy(0xfdf6e6, { r: 0.5, cc: 0.3 }),
    cap: toy(0x26355f, { r: 0.7, cc: 0.15 }), cannon: toy(0x1d1d26, { m: 0.55, r: 0.25 }), brass: toy(0xe0a93a, { m: 0.8, r: 0.25 }),
    smoke: new THREE.MeshBasicMaterial({ color: 0xf1eee8, transparent: true, opacity: 0.8, depthWrite: false }),
    ice: toy(0xbfeeff, { r: 0.08, cc: 1, e: 0x3fb8ff, ei: 0.25 }), crystal: toy(0x8fe0ff, { r: 0.05, m: 0.1, cc: 1, e: 0x4fd0ff, ei: 0.6 }),
  };
  return M;
}
let G = null;
function geos() {
  if (G) return G;
  const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const helix = (r, h, turns, tube) => {
    const pts = []; for (let i = 0; i <= turns * 16; i++) { const a = i / 16 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, i / (turns * 16) * h, Math.sin(a) * r)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, tube, 6, false);
  };
  G = {
    balloon: new THREE.SphereGeometry(0.26, 22, 16).scale(1, 1.18, 1),
    knot: new THREE.ConeGeometry(0.05, 0.07, 10).translate(0, -0.32, 0),
    string: new THREE.CylinderGeometry(0.006, 0.006, 1, 4).translate(0, 0.5, 0),
    dome: new THREE.SphereGeometry(0.235, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    band: new THREE.TorusGeometry(0.228, 0.03, 8, 28).rotateX(Math.PI / 2),
    horn: (() => { const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, 0.04, 0), new THREE.Vector3(0.2, 0.16, 0), new THREE.Vector3(0.22, 0.3, 0)]);
      const g = new THREE.TubeGeometry(c, 16, 0.045, 10, false); const p = g.attributes.position, v = new THREE.Vector3();
      // taper toward the tip
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const t = Math.min(1, v.y / 0.3); const k = 1 - 0.75 * t; const ax = THREE.MathUtils.lerp(0, 0.22, t); p.setX(i, ax + (v.x - ax) * k); p.setZ(i, v.z * k); }
      g.computeVertexNormals(); return g; })(),
    braid: new THREE.CapsuleGeometry(0.045, 0.1, 4, 10),
    shield: new THREE.CylinderGeometry(0.3, 0.3, 0.05, 32).rotateX(Math.PI / 2),
    shieldRim: new THREE.TorusGeometry(0.3, 0.025, 8, 36),
    boss: new THREE.SphereGeometry(0.08, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2),
    stripe: new THREE.BoxGeometry(0.1, 0.58, 0.056),
    crackA: new THREE.BoxGeometry(0.02, 0.26, 0.06), cape: new THREE.CylinderGeometry(0.26, 0.34, 0.55, 18, 1, true, Math.PI * 0.6, Math.PI * 0.8),
    robe: lathe([[0, 0.9], [0.2, 0.88], [0.24, 0.7], [0.3, 0.35], [0.36, 0.05], [0.34, 0.0], [0, 0]]),
    trim: new THREE.TorusGeometry(0.35, 0.025, 8, 28).rotateX(Math.PI / 2),
    hood: new THREE.SphereGeometry(0.26, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hoodTip: new THREE.ConeGeometry(0.1, 0.22, 12),
    staff: new THREE.CylinderGeometry(0.025, 0.03, 1.45, 8),
    cage: new THREE.CylinderGeometry(0.085, 0.085, 0.16, 6, 1, true), cageCap: new THREE.ConeGeometry(0.1, 0.08, 6),
    orb: new THREE.SphereGeometry(0.065, 14, 10),
    barrel: lathe([[0.25, -0.34], [0.3, -0.2], [0.32, 0], [0.3, 0.2], [0.25, 0.34]], 22),
    barrelEnd: new THREE.CircleGeometry(0.25, 22), hoop: new THREE.TorusGeometry(0.31, 0.022, 8, 26),
    stick: new THREE.CylinderGeometry(0.022, 0.022, 1.05, 8), bar: new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8).rotateZ(Math.PI / 2),
    grip: new THREE.CylinderGeometry(0.032, 0.032, 0.1, 10).rotateZ(Math.PI / 2), peg: new THREE.BoxGeometry(0.34, 0.03, 0.08),
    spring: helix(0.06, 0.26, 6, 0.014), tip: new THREE.SphereGeometry(0.05, 12, 8),
    goggle: new THREE.TorusGeometry(0.055, 0.018, 8, 18), lens: new THREE.CircleGeometry(0.05, 16),
    wrap: new THREE.CylinderGeometry(0.17, 0.15, 0.36, 16), hoodTop: new THREE.SphereGeometry(0.228, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.4),
    hoodLow: new THREE.SphereGeometry(0.228, 22, 12, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.44),
    scarf: new THREE.BoxGeometry(0.09, 0.02, 0.36).translate(0, 0, -0.18), knotB: new THREE.SphereGeometry(0.06, 10, 8),
    katana: new THREE.BoxGeometry(0.03, 0.62, 0.012), hilt: new THREE.CylinderGeometry(0.02, 0.02, 0.18, 8), guard: new THREE.CylinderGeometry(0.05, 0.05, 0.015, 12),
    shako: new THREE.CylinderGeometry(0.17, 0.15, 0.32, 20), visor: new THREE.CylinderGeometry(0.17, 0.17, 0.02, 20, 1, false, -Math.PI * 0.35, Math.PI * 0.7),
    plume: new THREE.SphereGeometry(0.07, 12, 10).scale(1, 1.7, 1),
    drum: new THREE.CylinderGeometry(0.28, 0.28, 0.24, 26, 1, true).rotateZ(Math.PI / 2), drumHead: new THREE.CircleGeometry(0.28, 26),
    drumRim: new THREE.TorusGeometry(0.28, 0.022, 8, 28).rotateY(Math.PI / 2),
    mallet: new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6), malletHead: new THREE.SphereGeometry(0.045, 10, 8),
    beanie: new THREE.SphereGeometry(0.235, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), pom: new THREE.SphereGeometry(0.07, 10, 8),
    cBarrel: lathe([[0, -0.32], [0.09, -0.32], [0.1, -0.26], [0.085, 0.18], [0.1, 0.26], [0.09, 0.32], [0.05, 0.32], [0.05, -0.2], [0, -0.2]], 20).rotateX(Math.PI / 2),
    cRing: new THREE.TorusGeometry(0.098, 0.016, 8, 20), carriage: new THREE.BoxGeometry(0.24, 0.12, 0.46),
    wheel: new THREE.CylinderGeometry(0.15, 0.15, 0.05, 18).rotateZ(Math.PI / 2), hub: new THREE.CylinderGeometry(0.04, 0.04, 0.07, 10).rotateZ(Math.PI / 2),
    puff: new THREE.SphereGeometry(0.09, 10, 8), ball: new THREE.SphereGeometry(0.11, 18, 12),
    shard: new THREE.OctahedronGeometry(0.1, 0).scale(0.55, 1.6, 0.55),
  };
  return G;
}
const mesh = (geo, mat, parent, p, r, s, name) => {
  const o = new THREE.Mesh(geo, mat); o.castShadow = true; o.receiveShadow = true;
  if (p) o.position.set(...p); if (r) o.rotation.set(...r); if (s !== undefined && s !== null) (typeof s === 'number' ? o.scale.setScalar(s) : o.scale.set(...s));
  if (name) o.name = name; parent.add(o); return o;
};
const grp = (parent, p) => { const g = new THREE.Group(); if (p) g.position.set(...p); parent.add(g); return g; };
const clamp01 = k => Math.max(0, Math.min(1, k));
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
const HEAD_C = [0, 0.24, -0.01];   // skull centre inside the head group (skull radius ~0.21)

// wrap a base skeleton model so `post()` re-poses the props after every call that re-applies the pose
function wrap(base, post) {
  const api = { ...base };
  for (const k of ['setWalk', 'setPanic', 'setAngry', 'setCollapsed', 'setFlail', 'setRise', 'update']) {
    const f = base[k]; api[k] = (...a) => { f(...a); post(a, k); };
  }
  return api;
}

export function build(opts = {}) {
  const v = opts.variant;
  if (v === 'totem') return buildTotem();
  const m = mats(), g = geos();
  const base = buildSkeleton({ variant: 'normal' });
  const { body, head, jaw, L, R, AL, AR, fig } = base.joints, S = base.state, root = base.root;
  root.name = 'skeleton-' + v;
  const X = { t: 0 };
  let post = () => {};
  const api = wrap(base, (a, k) => { if (k === 'update') X.t = a[1] ?? X.t + (a[0] || 0); post(); });
  api.variant = v;

  if (v === 'balloon') {
    api.height = 2.5;
    const cols = [m.red, m.yellow, m.blue], P = [[-0.26, 2.05, 0.04], [0.3, 2.15, -0.06], [0.03, 2.42, 0.1]];
    X.n = 3; X.balls = []; X.strings = [];
    const cluster = grp(root);
    P.forEach((p, i) => {
      const b = grp(cluster, p); mesh(g.balloon, cols[i], b, null, null, null, 'balloon'); mesh(g.knot, cols[i], b);
      const hl = mesh(new THREE.SphereGeometry(0.045, 8, 6), m.white, b, [-0.07, 0.1, 0.15]); hl.castShadow = false; hl.userData.noFlash = true;
      X.balls.push(b);
      const s = mesh(g.string, m.string, root); s.castShadow = false; s.userData.noFlash = true; X.strings.push(s);
    });
    post = () => {
      const t = X.t, col = S.collapsed;
      // right hand up holding the strings, legs kick, left arm waves
      AR.sh.rotation.x = -2.85; AR.sh.rotation.z = 0.15;
      if (AR.elbow) AR.elbow.rotation.x = 0.15;
      AL.sh.rotation.x = -0.6 + Math.sin(t * 5) * 0.4; AL.sh.rotation.z = -0.5;
      L.hip.rotation.x = Math.sin(t * 7) * 0.45; R.hip.rotation.x = -Math.sin(t * 7) * 0.45;
      cluster.rotation.z = Math.sin(t * 1.3) * 0.06; cluster.position.y = Math.sin(t * 1.9) * 0.04;
      root.updateMatrixWorld(true);
      AR.wrist.getWorldPosition(V); root.worldToLocal(V);
      X.balls.forEach((b, i) => {
        const show = i < X.n && col < 0.05;
        b.visible = show; X.strings[i].visible = show;
        if (!show) return;
        b.rotation.z = Math.sin(t * 2.1 + i) * 0.12;
        b.getWorldPosition(V2); root.worldToLocal(V2); V2.y -= 0.32;
        const s = X.strings[i], d = V2.clone().sub(V);
        s.position.copy(V); s.scale.set(1, d.length(), 1); s.quaternion.setFromUnitVectors(UPV, d.normalize());
      });
    };
    api.setBalloons = n => { X.n = Math.max(0, Math.min(3, n | 0)); post(); };
    api.balloonPos = i => { const b = X.balls[Math.max(0, Math.min(2, i))]; return b.getWorldPosition(new THREE.Vector3()); };
  }

  else if (v === 'viking') {
    api.height = 1.62;
    const helm = grp(head, HEAD_C);
    const makeHelmet = parent => {
      mesh(g.dome, m.steel, parent, [0, 0.02, 0], null, [1.04, 1, 1.04], 'helmet');
      mesh(g.band, m.steelD, parent, [0, 0.02, 0], null, [1.05, 1, 1.05], 'helmet-band');
      mesh(g.horn, m.horn, parent, [0.19, 0.06, 0], null, null, 'horn');
      mesh(g.horn, m.horn, parent, [-0.19, 0.06, 0], [0, Math.PI, 0], null, 'horn');
    };
    makeHelmet(helm);
    // a big orange beard in three braids under the jaw
    const beard = grp(jaw || head, [0, -0.04, 0.12]);
    mesh(new THREE.SphereGeometry(0.13, 16, 12).scale(1.25, 0.7, 0.8), m.beard, beard, [0, 0.02, -0.02]);
    [-0.07, 0, 0.07].forEach((x, i) => mesh(g.braid, m.beard, beard, [x, -0.1 - (i === 1 ? 0.03 : 0), 0.02], [0.2, 0, x * 1.5]));
    // fur cape over the shoulders
    mesh(g.cape, m.fur, body, [0, 0.66, -0.02], [0, Math.PI, 0], null, 'cape');
    mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 18).rotateX(Math.PI / 2), m.fur, body, [0, 0.9, -0.02], null, [1.2, 1, 1], 'collar');
    // round shield on the left arm
    const shield = grp(AL.wrist, [0.06, 0.02, 0.12]);
    const makeShield = parent => {
      mesh(g.shield, m.shieldA, parent, null, null, null, 'shield');
      const st = mesh(g.stripe, m.shieldB, parent, null, null, null, 'shield-stripe'); st.rotation.z = 0.0;
      mesh(g.stripe, m.shieldB, parent, null, [0, 0, Math.PI / 2], null, 'shield-stripe');
      mesh(g.shieldRim, m.steelD, parent, null, null, null, 'shield-rim');
      mesh(g.boss, m.steel, parent, [0, 0, 0.03], null, null, 'shield-boss');
    };
    makeShield(shield);
    const cracks = grp(shield, [0, 0, 0.032]);
    [[0.08, 0.06, 0.5], [-0.1, -0.05, -0.6], [0.02, -0.15, 0.2]].forEach(([x, y, r]) => { const c = mesh(g.crackA, m.crack, cracks, [x, y, 0], [0, 0, r]); c.castShadow = false; c.userData.noFlash = true; });
    cracks.visible = false; X.hp = 2;
    post = () => {
      // shield held up in front
      AL.sh.rotation.x = -1.05 + (S.panic > 0 ? 0.3 : 0); AL.sh.rotation.z = 0.25;
      if (AL.elbow) AL.elbow.rotation.x = -0.9;
      shield.rotation.set(-(AL.sh.rotation.x + (AL.elbow?.rotation.x || 0)) - 0.05, -0.35, 0);
      shield.visible = X.hp > 0 && S.collapsed < 0.6; cracks.visible = X.hp === 1;
    };
    api.setShield = hp => { X.hp = Math.max(0, Math.min(2, hp | 0)); post(); };
    api.makePiece = name => { const p = new THREE.Group(); if (name === 'helmet') makeHelmet(p); else makeShield(p); return p; };
  }

  else if (v === 'priest') {
    api.height = 1.85;
    mesh(g.robe, m.robe, body, [0, 0, 0], null, null, 'robe');
    mesh(g.trim, m.gold, body, [0, 0.05, 0], null, [1.02, 1, 1.02], 'robe-trim');
    mesh(new THREE.TorusGeometry(0.21, 0.02, 8, 24).rotateX(Math.PI / 2), m.gold, body, [0, 0.66, 0], null, null, 'belt');
    const hood = grp(head, HEAD_C);
    mesh(g.hood, m.robeD, hood, [0, 0.0, -0.03], [-0.35, 0, 0], [1.08, 1.1, 1.12], 'hood');
    mesh(g.hoodTip, m.robeD, hood, [0, 0.27, -0.12], [-0.6, 0, 0], null, 'hood-tip');
    // staff with a glowing lantern
    const staff = grp(AR.wrist, [0, -0.02, 0.02]);
    mesh(g.staff, m.wood, staff, [0, 0.35, 0], null, null, 'staff');
    const lan = grp(staff, [0, 1.12, 0]);
    mesh(g.cage, m.gold, lan, null, null, null, 'lantern-cage');
    mesh(g.cageCap, m.gold, lan, [0, 0.12, 0]);
    const orb = mesh(g.orb, m.lantern, lan, null, null, null, 'lantern-glint'); orb.userData.noFlash = true;
    const glow = new THREE.PointLight(0x66ff55, 0.6, 2.2); lan.add(glow);
    X.cast = 0; X.orb = orb; X.glow = glow; X.lanMat = null;
    post = () => {
      const c = X.cast, t = X.t;
      AR.sh.rotation.x = -0.45 - 2.2 * c; AR.sh.rotation.z = 0.2;
      if (AR.elbow) AR.elbow.rotation.x = -0.5 * (1 - c);
      staff.rotation.x = -(AR.sh.rotation.x + (AR.elbow?.rotation.x || 0)) - 0.05;
      AL.sh.rotation.x = -0.9 * c; AL.sh.rotation.z = -0.3 - 0.9 * c;
      L.hip.rotation.x *= 0.4; R.hip.rotation.x *= 0.4;   // shuffles under the robe
      const k = 0.8 + 0.2 * Math.sin(t * 4) + 1.6 * c;
      orb.scale.setScalar(1 + 0.35 * c + 0.06 * Math.sin(t * 6)); glow.intensity = 0.5 * k;
    };
    api.setCast = k => { X.cast = clamp01(k); post(); };
  }

  else if (v === 'barrel') {
    api.height = 0.95;
    const roll = grp(root, [0, 0.33, 0]);
    const brl = grp(roll);
    const makeBarrel = parent => {
      mesh(g.barrel, m.wood, parent, null, [0, 0, Math.PI / 2], null, 'barrel');
      for (const x of [-0.24, 0.24]) mesh(g.hoop, m.iron, parent, [x, 0, 0], [0, Math.PI / 2, 0], [0.86, 0.86, 1], 'hoop');
      for (const x of [-0.08, 0.08]) mesh(g.hoop, m.iron, parent, [x, 0, 0], [0, Math.PI / 2, 0], [1.03, 1.03, 1], 'hoop');
      mesh(g.barrelEnd, m.woodD, parent, [-0.34, 0, 0], [0, -Math.PI / 2, 0], null, 'barrel-end');
      const hole = mesh(g.barrelEnd, m.hollow, parent, [0.335, 0, 0], [0, Math.PI / 2, 0], [0.9, 0.9, 1], 'socket'); hole.castShadow = false;
    };
    makeBarrel(brl);
    // the skull peeking out of the open end, staying upright while the barrel rolls
    const peek = grp(root, [0.34, 0.3, 0]);
    const sk = base.joints.head.clone(true); sk.position.set(0, -0.2, 0); sk.scale.setScalar(0.78); sk.rotation.set(0, Math.PI / 2, 0); peek.add(sk);
    const handG = new THREE.SphereGeometry(0.055, 10, 8);
    for (const z of [-0.2, 0.2]) mesh(handG, base.joints.body.children[0].material, peek, [0.02, -0.12, z]);
    // v8h: once the barrel is smashed it still wears what's left of it: jagged staves round its hips on one hoop
    const wreck = grp(body, [0, 0.5, 0]);
    {
      const N = 14, R0 = 0.215;
      for (let i = 0; i < N; i++) {
        if (i === 5) continue;                                     // a stave is missing
        const a = i / N * Math.PI * 2, h = 0.2 + ((i * 7) % 5) * 0.04;   // jagged broken tops
        const st = mesh(new THREE.BoxGeometry(0.1, h, 0.035), i % 3 ? m.wood : m.woodD, wreck,
          [Math.sin(a) * R0, h / 2 - 0.14, Math.cos(a) * R0], [0, a, 0], null, 'wreck');
        st.rotation.order = 'YXZ'; st.rotation.x = 0.14 + ((i * 3) % 4) * 0.03;   // flaring out a little
      }
      for (const y of [-0.1, 0.0]) mesh(g.hoop, m.iron, wreck, [0, y, 0], [Math.PI / 2, 0, 0], [0.74 + y * 0.6, 0.74 + y * 0.6, 1], 'wreck-hoop');
      const dang = mesh(new THREE.BoxGeometry(0.08, 0.24, 0.03), m.woodD, wreck, [0.2, -0.12, 0.1], [0.1, 0.9, 0.5], null, 'wreck');   // a cracked stave hanging off
      X.dang = dang;
    }
    X.on = true; X.roll = 0;
    post = () => {
      wreck.visible = !X.on;
      if (X.dang) X.dang.rotation.z = 0.5 + Math.sin(X.t * 9) * 0.25;
      roll.visible = peek.visible = X.on && S.collapsed < 0.3;
      fig.visible = !X.on || S.collapsed >= 0.3;
      brl.rotation.x = X.roll;
      peek.position.y = 0.3 + Math.abs(Math.sin(X.roll * 2)) * 0.03;
      if (!X.on) { head.rotation.z += Math.sin(X.t * 7) * 0.18; head.rotation.y += Math.cos(X.t * 7) * 0.18; }   // dizzy
    };
    api.setRoll = a => { X.roll = a; post(); };
    api.setBarrel = on => { X.on = !!on; api.height = X.on ? 0.95 : 1.42; post(); };
    api.makePiece = () => { const p = new THREE.Group(); makeBarrel(p); return p; };
  }

  else if (v === 'pogo') {
    api.height = 1.75;
    const pogo = grp(root);
    const springG = grp(pogo, [0, 0.06, 0]);
    mesh(g.spring, m.spring, springG, null, null, null, 'spring');
    mesh(g.tip, m.rubber, pogo, [0, 0.04, 0], null, [1, 0.8, 1], 'tip');
    const upper = grp(pogo, [0, 0.3, 0]);
    mesh(g.stick, m.red, upper, [0, 0.5, 0], null, null, 'pogo-stick');
    mesh(g.peg, m.iron, upper, [0, 0.02, 0.0], null, null, 'pegs');
    mesh(g.bar, m.iron, upper, [0, 0.98, 0], null, null, 'handlebar');
    for (const x of [-0.2, 0.2]) mesh(g.grip, m.rubber, upper, [x, 0.98, 0]);
    const helm = grp(head, HEAD_C);
    mesh(g.dome, m.helmetO, helm, [0, 0.02, 0], null, [1.05, 1.05, 1.05], 'helmet');
    for (const x of [-0.08, 0.08]) { mesh(g.goggle, m.iron, helm, [x, 0.1, 0.2], [-0.4, 0, 0], null, 'goggle'); const l = mesh(g.lens, m.glass, helm, [x, 0.1, 0.205], [-0.4, 0, 0], null, 'goggle-glint'); l.castShadow = false; }
    mesh(new THREE.TorusGeometry(0.23, 0.015, 6, 26).rotateX(Math.PI / 2), m.iron, helm, [0, 0.1, 0], [-0.4, 0, 0], [1.02, 1, 1.02], 'strap');
    X.c = 0;
    post = () => {
      const c = X.c;
      springG.scale.y = 1 - 0.55 * c;
      upper.position.y = 0.3 - 0.13 * c;
      fig.position.y = 0.3 - 0.13 * c - 0.03;
      // feet together on the pegs, knees bend on landing, hands on the handlebar
      L.hip.rotation.set(-0.35 - 0.5 * c, 0, 0.04); R.hip.rotation.set(-0.35 - 0.5 * c, 0, -0.04);
      if (L.knee) { L.knee.rotation.x = 0.7 + 0.9 * c; R.knee.rotation.x = 0.7 + 0.9 * c; }
      AL.sh.rotation.set(-1.35, 0, -0.1); AR.sh.rotation.set(-1.35, 0, 0.1);
      if (AL.elbow) { AL.elbow.rotation.x = -0.5; AR.elbow.rotation.x = -0.5; }
      pogo.visible = S.collapsed < 0.5;
      if (S.collapsed >= 0.5) fig.position.y = 0;
    };
    api.setPogo = c => { X.c = clamp01(c); post(); };
  }

  else if (v === 'ninja') {
    api.height = 1.4;
    for (const mm of [body.children[0]]) mm.material = m.ninja;   // torso wrapped in black
    mesh(g.wrap, m.ninjaB, body, [0, 0.74, -0.01], null, [1.05, 1, 0.85], 'wrap');
    const hd = grp(head, HEAD_C);
    mesh(g.hoodTop, m.ninja, hd, [0, 0.0, 0], null, [1.07, 1.07, 1.07], 'mask');
    mesh(g.hoodLow, m.ninja, hd, [0, 0.0, 0], null, [1.07, 1.07, 1.07], 'mask');
    if (jaw) jaw.visible = false;
    const knot = grp(hd, [0, 0.08, -0.22]);
    mesh(g.knotB, m.ninja, knot);
    const tails = [mesh(g.scarf, m.scarf, knot, [0.04, 0, 0], null, null, 'scarf'), mesh(g.scarf, m.scarf, knot, [-0.04, -0.03, 0], null, [1, 1, 0.8], 'scarf')];
    mesh(new THREE.TorusGeometry(0.15, 0.04, 8, 20).rotateX(Math.PI / 2), m.scarf, body, [0, 0.93, -0.01], null, null, 'scarf-neck');
    const kat = grp(body, [0, 0.72, -0.2]); kat.rotation.set(0.1, 0, 0.75);
    mesh(g.katana, m.blade, kat, [0, 0.12, 0], null, null, 'katana');
    mesh(g.hilt, m.scarf, kat, [0, -0.28, 0]); mesh(g.guard, m.gold, kat, [0, -0.19, 0]);
    X.d = 0;
    post = () => {
      const t = X.t, d = X.d;
      // low sneaky crouch-run
      body.rotation.x += 0.35; head.rotation.x -= 0.3;
      if (L.knee) { L.knee.rotation.x += 0.45; R.knee.rotation.x += 0.45; }
      fig.position.y = -0.08;
      AL.sh.rotation.x = 0.9; AR.sh.rotation.x = 0.9; AL.sh.rotation.z = -0.3; AR.sh.rotation.z = 0.3;
      tails.forEach((s, i) => { s.rotation.x = 0.35 + Math.sin(t * 12 + i) * 0.25; s.rotation.y = Math.sin(t * 8 + i * 2) * 0.35; });
      // cartwheel dodge
      fig.rotation.z = d * Math.PI * 2 * (X.dir || 1);
      if (d > 0) { fig.position.y = 0.5 * Math.sin(d * Math.PI); }
    };
    api.setDodge = k => { X.d = clamp01(k); if (k === 0) X.dir = Math.random() < 0.5 ? -1 : 1; post(); };
  }

  else if (v === 'drummer') {
    api.height = 1.95;
    const hat = grp(head, HEAD_C);
    mesh(g.shako, m.shako, hat, [0, 0.33, -0.01], [-0.12, 0, 0], null, 'shako');
    mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 24).rotateX(Math.PI / 2), m.gold, hat, [0, 0.2, 0.0], [-0.12, 0, 0], null, 'shako-band');
    mesh(g.visor, m.dark, hat, [0, 0.18, 0.02], [-0.12, 0, 0], null, 'visor');
    mesh(g.plume, m.plume, hat, [0, 0.58, -0.04], null, null, 'plume');
    const drum = grp(body, [0, 0.62, 0.27]);
    mesh(g.drum, m.drumShell, drum, null, null, null, 'drum');
    const heads = [-0.12, 0.12].map(x => mesh(g.drumHead, m.drumHead, drum, [x, 0, 0], [0, x > 0 ? Math.PI / 2 : -Math.PI / 2, 0], null, 'drum-head'));
    for (const x of [-0.12, 0.12]) mesh(g.drumRim, m.gold, drum, [x, 0, 0], null, null, 'drum-rim');
    mesh(new THREE.TorusGeometry(0.3, 0.012, 6, 30).rotateY(Math.PI / 2), m.white, drum, [0, 0, 0], [0.5, 0, 0], [1, 1, 1], 'drum-rope');
    mesh(new THREE.TorusGeometry(0.3, 0.012, 6, 30).rotateY(Math.PI / 2), m.white, drum, [0, 0, 0], [-0.5, 0, 0], [1, 1, 1], 'drum-rope');
    const mallets = [AL, AR].map(A => { const mm = grp(A.wrist, [0, -0.03, 0.03]); mesh(g.mallet, m.wood, mm, [0, -0.12, 0]); mesh(g.malletHead, m.white, mm, [0, -0.27, 0]); return mm; });
    X.ph = 0;
    post = () => {
      const p = X.ph, hl = Math.max(0, Math.sin(p)), hr = Math.max(0, -Math.sin(p));
      AL.sh.rotation.set(-0.7 - 0.5 * hl, 0, -0.55); AR.sh.rotation.set(-0.7 - 0.5 * hr, 0, 0.55);
      if (AL.elbow) { AL.elbow.rotation.x = -0.7 + 0.4 * hl; AR.elbow.rotation.x = -0.7 + 0.4 * hr; }
      mallets[0].rotation.set(1.2, 0, 0.9 + 0.5 * hl); mallets[1].rotation.set(1.2, 0, -0.9 - 0.5 * hr);
      heads[0].scale.setScalar(1 + 0.06 * Math.pow(1 - hl, 8)); heads[1].scale.setScalar(1 + 0.06 * Math.pow(1 - hr, 8));
      drum.visible = S.collapsed < 0.6;
    };
    api.setDrum = p => { X.ph = p; post(); };
  }

  else if (v === 'cannon') {
    api.height = 1.42;
    const hat = grp(head, HEAD_C);
    mesh(g.beanie, m.cap, hat, [0, 0.03, -0.01], [-0.15, 0, 0], [1.06, 1.0, 1.06], 'cap');
    mesh(g.pom, m.yellow, hat, [0, 0.26, -0.06]);
    mesh(new THREE.TorusGeometry(0.235, 0.035, 8, 26).rotateX(Math.PI / 2), m.cap, hat, [0, 0.04, 0], [-0.15, 0, 0], [1.06, 1, 1.06], 'cap-rim');
    const cart = grp(root, [0, 0, 0.62]);
    mesh(g.carriage, m.wood, cart, [0, 0.2, -0.02], null, null, 'carriage');
    for (const x of [-0.16, 0.16]) { const w = mesh(g.wheel, m.woodD, cart, [x, 0.15, 0.06], null, null, 'wheel'); mesh(g.hub, m.brass, cart, [x * 1.25, 0.15, 0.06]); }
    const pitch = grp(cart, [0, 0.33, 0.0]);
    const brl = grp(pitch);
    mesh(g.cBarrel, m.cannon, brl, null, null, null, 'cannon');
    for (const z of [-0.22, 0.05, 0.27]) mesh(g.cRing, m.brass, brl, [0, 0, z], null, null, 'cannon-band');
    const puffs = []; for (let i = 0; i < 5; i++) { const pf = mesh(g.puff, m.smoke, pitch, [0, 0, 0.36], null, 0.01); pf.castShadow = false; pf.userData.noFlash = true; puffs.push(pf); }
    api.muzzlePos = new THREE.Vector3(0, 0.33, 0.62 + 0.34);
    X.aim = 0; X.fire = 9; X.wheel = 0;
    post = () => {
      const t = X.t;
      // pushing the cart
      AL.sh.rotation.set(-1.25, 0, -0.08); AR.sh.rotation.set(-1.25, 0, 0.08);
      if (AL.elbow) { AL.elbow.rotation.x = -0.35; AR.elbow.rotation.x = -0.35; }
      body.rotation.x += 0.18;
      pitch.rotation.x = -0.65 * X.aim;
      const rk = X.fire < 0.35 ? Math.sin(X.fire / 0.35 * Math.PI) : 0;
      brl.position.z = -0.08 * rk;
      puffs.forEach((pf, i) => {
        const f = X.fire - i * 0.03;
        if (f < 0 || f > 0.9) { pf.visible = false; return; }
        pf.visible = true; const k = f / 0.9;
        pf.position.set(Math.sin(i * 2.1) * 0.08 * k, 0.05 * i * k, 0.36 + 0.5 * k + i * 0.04); pf.scale.setScalar(0.6 + 1.6 * k); pf.material = m.smoke;
      });
      cart.visible = true;
    };
    const baseUpdate = api.update;
    api.update = (dt, t) => { X.fire += dt || 0; baseUpdate(dt, t); };
    api.setAim = k => { X.aim = clamp01(k); post(); };
    api.setFire = () => { X.fire = 0; X.aim = 0; post(); };
  }

  else if (v === 'frost') {
    api.height = 1.75;
    // icy bones: swap the bone plastic for translucent-looking ice (sockets stay dark)
    root.traverse(o => { if (o.isMesh && !/socket|glint/.test(o.name) && o.material && o.material.color && o.material.color.r > 0.8) o.material = m.ice; });
    const crown = grp(head, HEAD_C);
    [[0, 0.24, 0, 0, 1.1], [0.11, 0.2, 0.02, -0.4, 0.8], [-0.11, 0.2, 0.02, 0.4, 0.8], [0.18, 0.12, -0.04, -0.8, 0.6], [-0.18, 0.12, -0.04, 0.8, 0.6]]
      .forEach(([x, y, z, r, s]) => mesh(g.shard, m.crystal, crown, [x, y, z], [0, 0, r], s, 'crystal'));
    for (const sx of [-1, 1]) {
      const sh = grp(body, [0.24 * sx, 0.95, -0.04]);
      [[0, 0.06, 0, -0.3, 0.9], [0.05, 0.02, -0.05, -0.8, 0.7], [-0.03, 0.03, 0.05, 0.2, 0.6]].forEach(([x, y, z, r, s]) => mesh(g.shard, m.crystal, sh, [x * sx, y, z], [0.2, 0, r * sx], s, 'crystal'));
    }
    [[0.75, 0.9], [0.6, 0.75], [0.45, 0.6]].forEach(([y, s], i) => mesh(g.shard, m.crystal, body, [0, y, -0.16], [-0.7, 0, (i - 1) * 0.3], s, 'crystal'));
    X.f = 0.5;
    post = () => { m.crystal.emissiveIntensity = 0.4 + 0.8 * X.f; };
    api.setFrost = k => { X.f = clamp01(k); post(); };
  }

  post();
  return api;
}

// Bone Tower: three skeletons standing on each other's shoulders
function buildTotem() {
  const root = new THREE.Group(); root.name = 'skeleton-totem';
  const parts = [0, 1, 2].map(i => buildSkeleton({ variant: 'normal' }));
  const sc = [0.62, 0.56, 0.5];
  let y = 0;
  parts.forEach((p, i) => {
    const holder = new THREE.Group(); holder.position.y = y; root.add(holder); holder.add(p.root);
    p.root.scale.setScalar(sc[i]); p.holder = holder; p.baseY = y;
    y += 0.93 * sc[i];   // stand on the shoulders of the one below
  });
  const X = { n: 3, t: 0, w: 0 };
  const pose = () => {
    const col = parts[0].state.collapsed;
    parts.forEach((p, i) => {
      if (i > 0) p.holder.position.set(col > 0.2 ? (i === 1 ? 0.45 : -0.4) : 0, col > 0.2 ? 0 : p.baseY, col > 0.2 ? 0.2 * i : 0);
      if (i === 0) return;
      const J = p.joints;
      // standing on shoulders: legs straight and apart, arms out for balance; the top one waves
      J.L.hip.rotation.set(0, 0, -0.18); J.R.hip.rotation.set(0, 0, 0.18);
      if (J.L.knee) { J.L.knee.rotation.x = 0; J.R.knee.rotation.x = 0; }
      J.AL.sh.rotation.set(0, 0, -1.2 + Math.sin(X.t * 3 + i) * 0.2);
      J.AR.sh.rotation.set(i === X.n - 1 ? -2.7 + Math.sin(X.t * 9) * 0.4 : 0, 0, 1.2 + Math.sin(X.t * 3 + i) * 0.2);
      p.holder.rotation.z = Math.sin(X.w * 2.3 + i * 1.3) * 0.07 * i;
      p.holder.rotation.x = Math.sin(X.w * 1.7 + i) * 0.04 * i;
      p.holder.visible = i < X.n;
    });
    // the bottom one holds the ankles of the middle one
    const J0 = parts[0].joints;
    J0.AL.sh.rotation.x = -2.6; J0.AR.sh.rotation.x = -2.6; J0.AL.sh.rotation.z = 0.25; J0.AR.sh.rotation.z = -0.25;
    if (X.n === 1) { J0.AL.sh.rotation.set(-0.3, 0, -0.4); J0.AR.sh.rotation.set(-0.3, 0, 0.4); }
  };
  const all = (k, a) => parts.forEach((p, i) => { if (k !== 'setWalk' || i === 0) p[k](...a); });
  const api = { root, variant: 'totem', joints: parts[0].joints, state: parts[0].state };
  Object.defineProperty(api, 'height', { get: () => [0.88, 1.65, 2.35][X.n - 1] });
  for (const k of ['setWalk', 'setPanic', 'setAngry', 'setCollapsed', 'setFlail', 'setRise']) api[k] = (...a) => { all(k, a); pose(); };
  api.setFlash = k => parts.forEach(p => p.setFlash(k));
  api.update = (dt, t) => { X.t = t ?? X.t + dt; parts.forEach(p => p.update(dt, t)); pose(); };
  api.dispose = () => parts.forEach(p => p.dispose());
  api.setStack = n => { X.n = Math.max(1, Math.min(3, n | 0)); pose(); };
  api.setWobble = t => { X.w = t; pose(); };
  api.makePiece = () => { const p = buildSkeleton({ variant: 'normal' }); p.root.scale.setScalar(0.5); return p.root; };
  pose();
  return api;
}

export function makeCannonball() {
  const g = geos(), m = mats();
  const b = new THREE.Group();
  mesh(g.ball, m.cannon, b);
  const hl = mesh(new THREE.SphereGeometry(0.03, 8, 6), m.white, b, [-0.04, 0.05, 0.07]); hl.castShadow = false;
  return b;
}
