// Enemy brains. Models come from ./models/*.js and share one pose API
// (setWalk, setPanic, setAngry, setCollapsed, setFlail, setRise, setFlash, update + extras).
// Enemies climb out of graves (protected while they rise, so camping the graves doesn't work),
// sneak up to the treasure hoard, grab some loot and run off the edge of the table with it.
// Stomp a thief and the loot flies back. They react to stomps in their own ways.
import * as THREE from 'three';
import * as WORLD from './world.js';
const { LINE_Z, W } = WORLD;
const HOARD = () => WORLD.HOARD || { x: 0, z: 3.7, r: 0.95 };
// v8: the field grew; everything clamps to the world's play area (PLAY = { x0, x1, z0, z1 })
const PL = () => WORLD.PLAY || { x0: -6.6, x1: 6.6, z0: -5, z1: 3.6 };
const cx = (x, m = 0) => clamp(x, PL().x0 - m, PL().x1 + m), cz = (z, m = 0) => clamp(z, PL().z0 - m, PL().z1 + m);

const rnd = (a, b) => a + Math.random() * (b - a);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clamp = THREE.MathUtils.clamp;
const smooth = t => t * t * (3 - 2 * t);

// Models load one by one, so a missing or broken model falls back to the skeleton instead of
// breaking the whole game. Literal import paths keep this bundle-friendly.
const LOADERS = {
  skeleton: () => import('./models/skeleton.js'),
  hopper: () => import('./models/hopper.js'),
  shroom: () => import('./models/shroom.js'),
  brute: () => import('./models/brute.js'),
  ghost: () => import('./models/ghost.js'),
  bat: () => import('./models/bat.js'),
  mole: () => import('./models/mole.js'),
  beetle: () => import('./models/beetle.js'),
  dog: () => import('./models/dog.js'),
  king: () => import('./models/king.js'),
  pumpkin: () => import('./models/pumpkin.js'),
  slime: () => import('./models/slime.js'),
  hand: () => import('./models/hand.js'),
  mimic: () => import('./models/mimic.js'),
  crew: () => import('./models/crew.js'),     // v7: balloon, viking, priest, barrel, pogo, ninja, drummer, totem, cannon, frost
};
const MODELS = {};
export async function loadModels() {
  await Promise.all(Object.entries(LOADERS).map(async ([n, load]) => {
    try { MODELS[n] = await load(); } catch (err) { console.warn(`model ${n} missing`, err); }
  }));
  if (!MODELS.skeleton) throw new Error('skeleton model failed to load');
}
const build = (name, opts) => (MODELS[name] || MODELS.skeleton).build(opts);

// h = how deep it starts underground, size = hit radius, cross = energy multiplier at the line
export const TYPES = {
  skeleton: { hp: 2, speed: [0.6, 0.8], coins: 2, size: 0.3, rise: 1.1, h: 1.3, cross: 1, bones: true },
  // v8f: Bone Buddies come in pairs on a magic tether: squash one and the other brings it back, unless you get both quickly
  twin: { hp: 1, speed: [0.55, 0.66], coins: 4, size: 0.3, rise: 1.1, h: 1.3, cross: 1, model: 'skeleton', bones: true },
  // v8f: Magma Bones: glows hot on a rhythm; stomping it hot burns your foot. Wait for it to cool to dark rock.
  magma: { hp: 1, speed: [0.5, 0.6], coins: 6, size: 0.32, rise: 1.1, h: 1.3, cross: 1, model: 'skeleton', bones: true, magma: true },
  // v8f: Half-Bones: the first stomp snaps it in two; the legs run on, the top half crawls. Squash both.
  halfbones: { hp: 1, speed: [0.6, 0.72], coins: 3, size: 0.32, rise: 1.1, h: 1.3, cross: 1, model: 'skeleton', bones: true },
  hlegs: { hp: 1, speed: [0.95, 1.1], coins: 2, size: 0.3, rise: 0.3, h: 0.7, cross: 0.5, model: 'skeleton', bones: true },
  htorso: { hp: 1, speed: [0.32, 0.4], coins: 2, size: 0.34, rise: 0.3, h: 0.5, cross: 0.5, model: 'skeleton', bones: true },
  golden: { hp: 3, speed: [1.15, 1.3], coins: 30, size: 0.3, rise: 0.6, h: 1.3, cross: 0, model: 'skeleton', golden: true, bones: true },
  // v8h: rare gem skeletons: they run for the castle like the golden one (and get away, never bash it) and each has a trick
  ruby: { hp: 1, speed: [1.55, 1.75], coins: 22, size: 0.3, rise: 0.5, h: 1.3, cross: 0, model: 'skeleton', gem: 'ruby', bones: true },
  emerald: { hp: 2, speed: [1.1, 1.25], coins: 26, size: 0.3, rise: 0.6, h: 1.3, cross: 0, model: 'skeleton', gem: 'emerald', bones: true },
  sapphire: { hp: 2, speed: [1.1, 1.25], coins: 26, size: 0.3, rise: 0.6, h: 1.3, cross: 0, model: 'skeleton', gem: 'sapphire', bones: true },
  amethyst: { hp: 2, speed: [1.05, 1.2], coins: 16, size: 0.3, rise: 0.6, h: 1.3, cross: 0, model: 'skeleton', gem: 'amethyst', bones: true },
  shard: { hp: 1, speed: [1.5, 1.8], coins: 8, size: 0.2, rise: 0.3, h: 0.6, cross: 0, model: 'skeleton', opts: { mini: true }, gem: 'amethyst', bones: true },
  diamond: { hp: 4, speed: [1.2, 1.35], coins: 70, size: 0.32, rise: 0.7, h: 1.3, cross: 0, model: 'skeleton', gem: 'diamond', bones: true },
  knight: { hp: 2, speed: [0.5, 0.6], coins: 5, size: 0.38, rise: 1.2, h: 1.45, cross: 1, model: 'skeleton', opts: { variant: 'knight' }, bones: true, armor: true },
  big: { hp: 4, speed: [0.32, 0.38], coins: 10, size: 0.6, rise: 1.6, h: 1.85, cross: 2, model: 'skeleton', opts: { variant: 'big' }, bones: true, heavy: true },
  boneling: { hp: 1, speed: [0.7, 0.85], coins: 1, size: 0.36, rise: 0.5, h: 0.6, cross: 0.4, model: 'skeleton', opts: { variant: 'boneling' }, bones: true },
  mage: { hp: 1, speed: [0.45, 0.55], coins: 7, size: 0.34, rise: 1.1, h: 1.5, cross: 1, model: 'skeleton', opts: { variant: 'mage' }, bones: true },
  hound: { hp: 1, speed: [1.5, 1.8], coins: 4, size: 0.4, rise: 0.8, h: 0.7, cross: 0.8, model: 'dog', bones: true },
  hopper: { hp: 1, speed: [1.25, 1.5], coins: 3, size: 0.3, rise: 0.8, h: 0.6, cross: 0.8, bones: true },
  shroom: { hp: 1, speed: [0.5, 0.62], coins: 3, size: 0.45, rise: 1.0, h: 1.0, cross: 1, split: 'mini' },
  mini: { hp: 1, speed: [0.85, 1.0], coins: 2, size: 0.28, rise: 0.3, h: 0.5, cross: 0.6, model: 'shroom', opts: { mini: true } },
  ghost: { hp: 1, speed: [0.5, 0.62], coins: 5, size: 0.4, rise: 1.0, h: 1.0, cross: 1, flies: true },
  bat: { hp: 1, speed: [0.75, 0.9], coins: 4, size: 0.45, rise: 0.8, h: 0.5, cross: 0.8, flies: true },
  mole: { hp: 2, speed: [0.7, 0.85], coins: 6, size: 0.42, rise: 0.8, h: 0.7, cross: 1.2 },
  beetle: { hp: 1, speed: [0.55, 0.7], coins: 4, size: 0.42, rise: 0.9, h: 0.6, cross: 2 },
  pumpkin: { hp: 2, speed: [0.55, 0.65], coins: 5, size: 0.45, rise: 1.0, h: 0.9, cross: 1 },
  slime: { hp: 1, speed: [0.55, 0.65], coins: 2, size: 0.46, rise: 0.9, h: 0.8, cross: 1, opts: { size: 1 }, split: 'slime2' },
  slime2: { hp: 1, speed: [0.75, 0.85], coins: 2, size: 0.32, rise: 0.3, h: 0.5, cross: 0.6, model: 'slime', opts: { size: 0.6 }, split: 'slime3' },
  slime3: { hp: 1, speed: [0.95, 1.1], coins: 2, size: 0.22, rise: 0.3, h: 0.3, cross: 0.3, model: 'slime', opts: { size: 0.35 } },
  hand: { hp: 1, speed: [0, 0], coins: 4, size: 0.42, rise: 0, h: 0, cross: 0, still: true },
  // v6 skeleton crew
  archer: { hp: 1, speed: [0.42, 0.5], coins: 4, size: 0.36, rise: 1.1, h: 1.5, cross: 1, model: 'skeleton', opts: { variant: 'archer' }, bones: true, ranged: true },
  bomber: { hp: 1, speed: [0.5, 0.6], coins: 4, size: 0.4, rise: 1.0, h: 1.4, cross: 2, model: 'skeleton', opts: { variant: 'bomber' }, bones: true, bomb: true },
  digger: { hp: 1, speed: [0.55, 0.65], coins: 5, size: 0.36, rise: 1.0, h: 1.45, cross: 1, model: 'skeleton', opts: { variant: 'digger' }, bones: true, digger: true },
  rider: { hp: 1, speed: [1.25, 1.45], coins: 7, size: 0.45, rise: 0.9, h: 1.2, cross: 1, model: 'dog', opts: { rider: true }, bones: true },
  // v7: ten more skeletons, each with its own trick
  balloon: { hp: 1, speed: [0.6, 0.7], coins: 6, size: 0.42, rise: 1.0, h: 2.2, cross: 1, model: 'crew', opts: { variant: 'balloon' }, bones: true },
  viking: { hp: 1, speed: [0.55, 0.65], coins: 6, size: 0.42, rise: 1.1, h: 1.6, cross: 1, model: 'crew', opts: { variant: 'viking' }, bones: true },
  priest: { hp: 1, speed: [0.45, 0.52], coins: 8, size: 0.4, rise: 1.2, h: 1.8, cross: 1, model: 'crew', opts: { variant: 'priest' }, bones: true },
  barrel: { hp: 1, speed: [1.05, 1.25], coins: 5, size: 0.45, rise: 0.8, h: 0.9, cross: 1, model: 'crew', opts: { variant: 'barrel' }, bones: true },
  pogo: { hp: 1, speed: [0.95, 1.1], coins: 6, size: 0.38, rise: 1.0, h: 1.7, cross: 1, model: 'crew', opts: { variant: 'pogo' }, bones: true },
  ninja: { hp: 1, speed: [1.0, 1.15], coins: 7, size: 0.36, rise: 0.9, h: 1.4, cross: 1, model: 'crew', opts: { variant: 'ninja' }, bones: true },
  drummer: { hp: 1, speed: [0.48, 0.56], coins: 7, size: 0.42, rise: 1.1, h: 1.8, cross: 1, model: 'crew', opts: { variant: 'drummer' }, bones: true },
  totem: { hp: 1, speed: [0.5, 0.6], coins: 9, size: 0.42, rise: 1.3, h: 2.4, cross: 1, model: 'crew', opts: { variant: 'totem' }, bones: true, heavy: true },
  cannon: { hp: 1, speed: [0.4, 0.48], coins: 8, size: 0.5, rise: 1.1, h: 1.4, cross: 1, model: 'crew', opts: { variant: 'cannon' }, bones: true },
  frost: { hp: 1, speed: [0.6, 0.7], coins: 7, size: 0.4, rise: 1.0, h: 1.7, cross: 1, model: 'crew', opts: { variant: 'frost' }, bones: true },
  // v8g: three new skeletons
  spook: { hp: 1, speed: [0.55, 0.65], coins: 6, size: 0.34, rise: 1.1, h: 1.4, cross: 1, model: 'skeleton', bones: true },
  umbrella: { hp: 1, speed: [0.5, 0.58], coins: 6, size: 0.38, rise: 1.0, h: 1.5, cross: 1, model: 'skeleton', bones: true },     // v8h
  rocket: { hp: 1, speed: [0.42, 0.5], coins: 7, size: 0.38, rise: 1.0, h: 1.45, cross: 1, model: 'skeleton', bones: true },       // v8h
  shadow: { hp: 1, speed: [0.55, 0.62], coins: 8, size: 0.36, rise: 1.0, h: 1.35, cross: 1, model: 'skeleton', bones: true },      // v8h
  shrinker: { hp: 1, speed: [0.42, 0.5], coins: 8, size: 0.36, rise: 1.0, h: 1.5, cross: 1, model: 'skeleton', bones: true },      // v8h
  lodestone: { hp: 1, speed: [0.45, 0.52], coins: 8, size: 0.38, rise: 1.0, h: 1.45, cross: 1, model: 'skeleton', bones: true },   // v8h
  grappler: { hp: 1, speed: [0.7, 0.8], coins: 7, size: 0.36, rise: 1.0, h: 1.4, cross: 1, model: 'skeleton', bones: true },   // v8h: hooks onto the shoe
  stilts: { hp: 1, speed: [0.9, 1.05], coins: 6, size: 0.4, rise: 1.0, h: 2.1, cross: 1, model: 'skeleton', bones: true },
  trick: { hp: 1, speed: [0.58, 0.68], coins: 9, size: 0.36, rise: 1.0, h: 1.5, cross: 1, model: 'skeleton', bones: true },
  decoy: { hp: 1, speed: [0.58, 0.68], coins: 0, size: 0.36, rise: 0.3, h: 1.5, cross: 0, model: 'skeleton', bones: true },
  mimic: { hp: 3, speed: [0.5, 0.6], coins: 20, size: 0.46, rise: 0.9, h: 0.8, cross: 1.5 },
  brute: { hp: 6, speed: [0.3, 0.34], coins: 40, size: 0.75, rise: 1.8, h: 1.9, cross: 3, boss: true, pieces: ['', 'helmet', 'shield', 'bone'] },
  // v8f boss: the Magma Titan, a giant Magma Bones. Only hurts when cooled; when it heats up, lava geysers burst around your foot
  titan: { hp: 12, speed: [0.26, 0.3], coins: 100, size: 0.8, rise: 2.0, h: 2.2, cross: 4, boss: true, bones: true, model: 'skeleton', opts: { variant: 'big' }, pieces: ['', '', '', ''] },
  // v8h: MEGA boss every 15 waves: only hurt by stomping its fist while it lies on the ground after a slam
  tyrant: { hp: 14, speed: [0.2, 0.23], coins: 260, size: 1.0, rise: 2.4, h: 4.3, cross: 6, boss: true, mega: true, bones: true, model: 'skeleton', opts: { variant: 'big' }, pieces: ['', '', '', ''] },
  // v8h: more mini bosses with their own trick
  warden: { hp: 6, speed: [0.3, 0.34], coins: 60, size: 0.6, rise: 1.8, h: 2.4, cross: 4, boss: true, bones: true, model: 'skeleton', opts: { variant: 'knight' }, pieces: ['', '', '', ''] },
  ringer: { hp: 5, speed: [0.28, 0.32], coins: 60, size: 0.6, rise: 1.8, h: 2.4, cross: 4, boss: true, bones: true, model: 'skeleton', pieces: ['', '', '', ''] },
  king: { hp: 10, speed: [0.28, 0.32], coins: 80, size: 0.75, rise: 2.0, h: 1.9, cross: 4, boss: true, bones: true, pieces: ['', 'crown', 'cape', 'scepter'] },
};
// v8: these climb out of their grave hand over hand (skeleton.js climbPose); a stomp while they climb
// whacks them back down into the grave, and three whacks there smash them for good
const CLIMB = new Set(['skeleton', 'knight', 'big', 'mage', 'archer', 'bomber', 'digger', 'viking', 'priest', 'ninja', 'drummer', 'frost', 'pogo', 'golden', 'halfbones', 'magma', 'twin', 'spook', 'trick']);
const CLIMB_T = 2.0;
const ss01 = v => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); };
function climbY(p, H0) {          // how deep the figure is at climb progress p (matches climbPose)
  if (p < 0.34) return -H0 + 0.025 * Math.sin(p * 90);
  if (p < 0.42) return -H0 + 0.08 * ss01((p - 0.34) / 0.08);
  if (p < 0.8) { const q = (p - 0.42) / 0.38, v = 0.55 * ss01(q * 2) + 0.45 * ss01(q * 2 - 1); return (-H0 + 0.08) * (1 - v); }
  return 0.13 * Math.sin((p - 0.8) / 0.2 * Math.PI);
}
const BOSS_VARIANTS = {   // v8h
  giant: { name: 'Giant', desc: 'Even bigger and tougher, but slower.', scale: 1.2, hp: 2, speed: 0.85 },
  swift: { name: 'Swift', desc: 'Fast on its feet, a little less tough.', hp: -1, speed: 1.4, tint: 0xff7a3a, mix: 0.35, glow: 0xff3a00, glowK: 0.25 },
  iron: { name: 'Iron', desc: 'Plated in iron: takes three extra stomps.', hp: 3, tint: 0x8a96a8, mix: 0.6, metal: 0.7 },
  gilded: { name: 'Gilded', desc: 'Covered in gold: pays triple coins!', coins: 3, speed: 1.1, tint: 0xffc61a, mix: 0.7, metal: 0.55, glow: 0x8a5a00, glowK: 0.25 },
  haunted: { name: 'Haunted', desc: 'Calls little bonelings out of the ground.', tint: 0xa070ff, mix: 0.4, glow: 0x5a1aa8, glowK: 0.4 },
};
const TYR_R = 1.35;   // v8h: Tyrant slam radius
let CFG = {};   // v8h: skill-tree stats the skeletons react to (set by configure())
let KNOCK = 1;   // v8h: Big kick multiplier, taken from the stats on every stomp
const GOLD_STAG = 0.42, GOLD_DASH = 1.3;   // v8h: golden skeleton: stagger time, then eased dash time
const SKEL_HITS = 2;       // v8c: stomp 1 knocks a plain skeleton back, stomp 2 knocks it flat, stomp 3 smashes it (damage upgrades skip steps)
const DOWN_TIME = 3.0;     // skeleton heap before it pulls itself back together
const STUN_TIME = 2.4;     // mole knocked out of its tunnel
const GHOST_CYCLE = 4.4, GHOST_SOLID = 2.3;
const FUSE = 1.2;
const D2 = Math.max(5.6, WORLD.D / 2 - 0.4);            // how far forward/back anything may walk
const HAND_WAIT = 3.4;     // seconds a Grabby Hand waits before it snatches a coin

// a golden toy skeleton for the gold rush event: same model, shiny gold plastic
const GOLD = new THREE.MeshPhysicalMaterial({ color: 0xffcc33, metalness: 0.85, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0x6a4300, emissiveIntensity: 0.35 });
// v8f: Magma Bones swap between glowing-hot and cooled-rock plastic
const MAGMA = {
  hot: new THREE.MeshPhysicalMaterial({ color: 0xffa020, roughness: 0.35, clearcoat: 0.6, emissive: 0xff6a00, emissiveIntensity: 0.9 }),
  warm: new THREE.MeshPhysicalMaterial({ color: 0xa8502a, roughness: 0.5, emissive: 0xff3a00, emissiveIntensity: 0.45 }),
  cool: new THREE.MeshPhysicalMaterial({ color: 0x77706a, roughness: 0.85, emissive: 0x3a1200, emissiveIntensity: 0.3, flatShading: true }),
};
// v8f: plain skeletons sometimes wear a toy accessory (knocked off by the first stomp)
const HAT = (() => {
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
  const mat = { red: M(0xe8433a), blue: M(0x3d8bff), yellow: M(0xffd23f), pink: M(0xff7ab8), white: M(0xfff6e6), black: M(0x262230, { roughness: 0.35 }), metal: M(0x9aa0aa, { metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide }), green: M(0x4cbf4a) };
  const make = {
    party() { const g = new THREE.Group(), c = [mat.blue, mat.pink, mat.yellow][Math.random() * 3 | 0];
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 14), c); cone.position.y = 0.15;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.05, 14), mat.white); band.position.y = 0.1;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat.white); pom.position.y = 0.31;
      g.add(cone, band, pom); g.position.set(0.05, 0.4, 0); g.rotation.z = -0.25; return g; },
    pot() { const g = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.17, 0.14, 18, 1, true), mat.metal); pot.position.y = 0.06;
      const top = new THREE.Mesh(new THREE.CircleGeometry(0.19, 18).rotateX(-Math.PI / 2), mat.metal); top.position.y = 0.13;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.03), mat.black); handle.position.set(0.24, 0.08, 0);
      g.add(pot, top, handle); g.position.set(0, 0.38, -0.01); g.rotation.z = 0.12; return g; },
    tophat() { const g = new THREE.Group();
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.22, 16), mat.black); crown.position.y = 0.12;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 20), mat.black); brim.position.y = 0.01;
      const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.122, 0.04, 16), mat.red); ribbon.position.y = 0.04;
      g.add(crown, brim, ribbon); g.position.set(-0.02, 0.43, 0); g.rotation.z = 0.18; return g; },
    flower() { const g = new THREE.Group(), pet = Math.random() < 0.5 ? mat.pink : mat.white;
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat.yellow));
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, q = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), pet); q.position.set(Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.01); q.scale.set(1, 1, 0.5); g.add(q); }
      g.position.set(0.17, 0.36, 0.06); g.rotation.y = 0.9; return g; },
    bucket() { const g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.2, 16), [mat.red, mat.blue, mat.green][Math.random() * 3 | 0]); b.position.y = 0.1;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 6, 20).rotateX(Math.PI / 2), mat.white);
      g.add(b, rim); g.position.set(0, 0.36, 0); g.rotation.z = -0.15; return g; },
  };
  return { kinds: Object.keys(make), make };
})();
// v8g: Ghost Bones fade between solid and see-through; Stilt Bones totter on wooden stilts; the Trickster wears a jester hat
const SPOOK = {
  solid: new THREE.MeshPhysicalMaterial({ color: 0xdff2ff, roughness: 0.4, clearcoat: 0.6, emissive: 0x3a8cff, emissiveIntensity: 0.3 }),
  ghost: new THREE.MeshPhysicalMaterial({ color: 0xbfe4ff, roughness: 0.3, emissive: 0x5aaaff, emissiveIntensity: 0.7, transparent: true, opacity: 0.22, depthWrite: false }),
};
const SPOOK_CYCLE = 3.6, SPOOK_SOLID = 1.9;
const TINY_WIND = new Set(['boneling', 'mini', 'hlegs', 'htorso', 'bat', 'hopper', 'decoy']);
const STILT_H = 0.62;
const STILT = (() => {
  const wood = new THREE.MeshStandardMaterial({ color: 0xc98a4b, roughness: 0.6 }), strap = new THREE.MeshStandardMaterial({ color: 0xe8433a, roughness: 0.5 });
  const pole = new THREE.CylinderGeometry(0.03, 0.026, STILT_H + 0.1, 8).translate(0, -(STILT_H + 0.1) / 2 - 0.21, 0);
  const foot = new THREE.CylinderGeometry(0.06, 0.07, 0.035, 10).translate(0, -STILT_H - 0.3, 0);
  const band = new THREE.CylinderGeometry(0.05, 0.05, 0.045, 10).translate(0, -0.24, 0);
  return { wood, strap, pole, foot, band };
})();
function jesterHat() {
  const g = new THREE.Group(), M = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 });
  const purple = M(0x8a3cff), green = M(0x2fc46a), gold = M(0xffd23f);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.07, 16), gold); band.position.y = 0.03; g.add(band);
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.32, 12), s < 0 ? purple : green);
    horn.position.set(s * 0.12, 0.17, 0); horn.rotation.z = -s * 0.95; g.add(horn);
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), gold); bell.position.set(s * 0.26, 0.25, 0); g.add(bell);
  }
  g.position.set(0, 0.4, 0); g.scale.setScalar(1.25); return g;
}
const skinAll = (m, mat) => m.root.traverse(o => { if (o.isMesh && !/eye|pupil|socket|glint/i.test(o.name) && !o.userData.keep) o.material = mat; });
// apply a type's look to a freshly built model (also used by tools/enemy-icons.js)
export function dress(type, m) {
  const X = {};
  if (TYPES[type]?.gem) {   // v8h: gem skin and a little crown of crystals growing out of the skull
    const gm = GEM[TYPES[type].gem]; skinAll(m, gm);
    if (m.joints?.head) {
      const crown = new THREE.Group(); CRYSTAL.geo ||= new THREE.OctahedronGeometry(0.06, 0);
      for (const [x, y, s, rz] of [[-0.08, 0.04, 0.8, 0.5], [0, 0.08, 1.15, 0], [0.08, 0.04, 0.8, -0.5]]) {
        const c = new THREE.Mesh(CRYSTAL.geo, gm); c.position.set(x, y, 0); c.scale.set(s, s * 2, s); c.rotation.z = rz; c.userData.keep = 1; crown.add(c);
      }
      crown.position.y = 0.38; crown.scale.setScalar(1.3); m.joints.head.add(crown); X.crown = crown;
    }
  }
  if (type === 'spook') skinAll(m, SPOOK.solid);
  if (type === 'stilts' && m.joints?.L?.knee) {
    X.stilts = [];
    for (const leg of [m.joints.L, m.joints.R]) {
      const g = new THREE.Group();
      for (const [geo, mat] of [[STILT.pole, STILT.wood], [STILT.foot, STILT.wood], [STILT.band, STILT.strap]]) { const o = new THREE.Mesh(geo, mat); o.castShadow = true; o.userData.keep = 1; g.add(o); }
      leg.knee.add(g); X.stilts.push(g);
    }
    m.joints.fig.position.y = STILT_H;
  }
  const P = (g, mt, par, p, r, sc) => { const o = new THREE.Mesh(g, mt); o.position.set(...p); if (r) o.rotation.set(...r); if (sc) o.scale.set(...sc); o.castShadow = true; o.userData.keep = 1; par.add(o); return o; };
  const STD = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
  if (type === 'umbrella' && m.joints?.body) {   // v8h: a striped umbrella held up high: it folds shut now and then
    const u = new THREE.Group(); u.position.set(0.1, 1.05, 0.05); m.joints.body.add(u); X.umb = u;
    P(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 6), STD(0x5a3a22), u, [0, 0.2, 0]);
    const can = new THREE.Group(); can.position.y = 0.58; u.add(can); X.canopy = can;
    for (let i = 0; i < 8; i++) P(new THREE.ConeGeometry(0.55, 0.26, 3, 1, true, i / 8 * Math.PI * 2, Math.PI / 4), STD(i % 2 ? 0xffffff : 0xe8384a, { side: THREE.DoubleSide }), can, [0, 0, 0]);
    P(new THREE.SphereGeometry(0.035, 8, 6), STD(0x5a3a22), can, [0, 0.15, 0]);
  }
  if (type === 'rocket' && m.joints?.body) {     // v8h: a home-made rocket pack strapped to its back
    const r = new THREE.Group(); r.position.set(0, 0.86, -0.22); r.scale.setScalar(1.45); r.rotation.z = 0.25; m.joints.body.add(r); X.pack = r;
    for (const sx of [-0.09, 0.09]) {
      P(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 12), STD(0xd8dde4, { metalness: 0.5 }), r, [sx, 0, 0]);
      P(new THREE.ConeGeometry(0.075, 0.16, 12), STD(0xe8384a), r, [sx, 0.29, 0]);
      P(new THREE.CylinderGeometry(0.06, 0.08, 0.06, 10), STD(0x3a3a44), r, [sx, -0.24, 0]);
    }
    const fl = P(new THREE.ConeGeometry(0.07, 0.35, 10), new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.9 }), r, [0, -0.44, 0], [Math.PI, 0, 0]); fl.visible = false; X.flame = fl; fl.castShadow = false;
  }
  if (type === 'shadow') {                        // v8h: nearly see-through, but its shadow shows where it is
    skinAll(m, SHADOW_MAT); m.root.traverse(o => { if (o.isMesh) o.castShadow = false; });
    const b = new THREE.Mesh(SHADOW_BLOB.geo, SHADOW_BLOB.mat); b.position.y = 0.03; b.renderOrder = 2; b.userData.keep = 1; m.root.add(b); X.blob = b;
  }
  if (type === 'shrinker' && m.joints?.body) {   // v8h: a ray gun with a purple crystal
    const w = m.joints.AR?.wrist || m.joints.body, g = new THREE.Group(); g.position.set(0, -0.1, 0.06); g.rotation.x = -Math.PI / 2; w.add(g);
    P(new THREE.CylinderGeometry(0.035, 0.05, 0.28, 10), STD(0x8a92a0, { metalness: 0.7 }), g, [0, 0.1, 0]);
    for (let i = 0; i < 3; i++) P(new THREE.TorusGeometry(0.055, 0.012, 6, 14), STD(0xffd23f, { metalness: 0.6 }), g, [0, 0.02 + i * 0.07, 0], [Math.PI / 2, 0, 0]);
    X.gem = P(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshStandardMaterial({ color: 0xc070ff, emissive: 0x8a2ae0, emissiveIntensity: 0.8 }), g, [0, 0.28, 0]);
    P(new THREE.CylinderGeometry(0.24, 0.24, 0.035, 18), STD(0x6a2aa8), m.joints.head || m.joints.body, [0, 0.42, 0]);   // a wizard-ish hat
    P(new THREE.ConeGeometry(0.16, 0.42, 16), STD(0x8a3cff), m.joints.head || m.joints.body, [0, 0.64, 0], [0.15, 0, 0]);
    P(new THREE.OctahedronGeometry(0.045, 0), STD(0xffd23f), m.joints.head || m.joints.body, [0, 0.64, 0.12]);
  }
  if (type === 'lodestone' && m.joints?.body) {  // v8h: a big horseshoe magnet held overhead
    const g = new THREE.Group(); g.position.set(0, 1.25, 0.05); m.joints.body.add(g); X.mag = g;
    const red = STD(0xe8384a), blue = STD(0x3a7bff), tip = STD(0xd8dde4, { metalness: 0.7 });
    X.magArc = P(new THREE.TorusGeometry(0.2, 0.07, 10, 20, Math.PI), red, g, [0, 0.1, 0]);
    for (const sx of [-1, 1]) { P(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 12), sx < 0 ? red : blue, g, [sx * 0.2, 0.0, 0]); P(new THREE.CylinderGeometry(0.072, 0.072, 0.08, 12), tip, g, [sx * 0.2, -0.13, 0]); }
    X.magMats = { red, blue };
  }
  if (type === 'warden' && m.joints?.body) {   // v8h: a tall tower shield with an iron rim and a skull boss, carried in front
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.7 }), iron = new THREE.MeshStandardMaterial({ color: 0x9aa2ae, roughness: 0.3, metalness: 0.8 }), red = new THREE.MeshStandardMaterial({ color: 0xc8322a, roughness: 0.5 });
    const sh = new THREE.Group(); sh.position.set(0, 0.62, 0.32); m.joints.body.add(sh); X.shield = sh;
    const add = (g, mt, p, r) => { const o = new THREE.Mesh(g, mt); o.position.set(...p); if (r) o.rotation.set(...r); o.castShadow = true; o.userData.keep = 1; sh.add(o); return o; };
    add(new THREE.BoxGeometry(0.62, 0.95, 0.07), wood, [0, 0, 0]);
    add(new THREE.BoxGeometry(0.66, 0.06, 0.09), iron, [0, 0.47, 0]); add(new THREE.BoxGeometry(0.66, 0.06, 0.09), iron, [0, -0.47, 0]);
    add(new THREE.BoxGeometry(0.06, 0.98, 0.09), iron, [0.31, 0, 0]); add(new THREE.BoxGeometry(0.06, 0.98, 0.09), iron, [-0.31, 0, 0]);
    add(new THREE.BoxGeometry(0.5, 0.12, 0.08), red, [0, 0.16, 0.01]); add(new THREE.BoxGeometry(0.12, 0.6, 0.08), red, [0, 0.05, 0.012]);
    add(new THREE.SphereGeometry(0.11, 14, 10), iron, [0, 0.05, 0.06]);
  }
  if (type === 'ringer' && m.joints?.body) {   // v8h: a big brass bell hung from a yoke on its back
    const brass = new THREE.MeshPhysicalMaterial({ color: 0xe0a83a, roughness: 0.25, metalness: 0.8, clearcoat: 0.6 }), wood = new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.7 });
    const yk = new THREE.Group(); yk.position.set(0, 1.0, -0.12); m.joints.body.add(yk);
    const add = (g, mt, par, p, r) => { const o = new THREE.Mesh(g, mt); o.position.set(...p); if (r) o.rotation.set(...r); o.castShadow = true; o.userData.keep = 1; par.add(o); return o; };
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 8), wood, yk, [0, 0.35, 0]); add(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), wood, yk, [0, 0.7, 0], [0, 0, Math.PI / 2]);
    const bell = new THREE.Group(); bell.position.set(0, 0.68, 0); yk.add(bell); X.bell = bell;
    const prof = [[0.02, 0], [0.09, -0.02], [0.13, -0.1], [0.15, -0.22], [0.2, -0.32], [0.21, -0.35], [0.0, -0.35]].map(([x, y]) => new THREE.Vector2(x, y));
    add(new THREE.LatheGeometry(prof, 20), brass, bell, [0, 0, 0]); add(new THREE.SphereGeometry(0.05, 10, 8), brass, bell, [0, -0.36, 0]);
  }
  if (type === 'tyrant') {   // v8h: obsidian bones glowing red from inside, curling horns, a spiked iron crown, spiked pauldrons
    skinAll(m, TYRANT.bone);
    const mk = (g, mat, par, p, r, sc) => { const o = new THREE.Mesh(g, mat); o.position.set(...p); if (r) o.rotation.set(...r); if (sc) o.scale.set(...sc); o.userData.keep = 1; o.castShadow = true; par.add(o); return o; };
    if (m.joints?.head) {
      const H = new THREE.Group(); H.position.set(0, 0.2, -0.03); H.scale.setScalar(0.68); m.joints.head.add(H); X.crown = H;
      m.root.traverse(o => { if (o.isMesh && /eye|socket|pupil/i.test(o.name)) o.material = TYRANT.glow; });   // glowing red eyes
      mk(new THREE.CylinderGeometry(0.3, 0.33, 0.12, 20, 1, true), TYRANT.iron, H, [0, 0.0, 0]);
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; mk(new THREE.ConeGeometry(0.05, 0.2 + (i === 0 ? 0.1 : 0), 6), i === 0 ? TYRANT.glow : TYRANT.iron, H, [Math.sin(a) * 0.3, 0.13, Math.cos(a) * 0.3]); }
      for (const sd of [-1, 1]) {   // curling horns, three segments each
        let px = sd * 0.34, py = -0.02, rz = -sd * 1.1;
        for (let k = 0; k < 4; k++) { mk(new THREE.CylinderGeometry(0.075 - k * 0.018, 0.09 - k * 0.018, 0.18, 8), TYRANT.horn, H, [px, py, -0.02], [0, 0, rz]); px += sd * 0.11 * Math.cos(k * 0.5); py += 0.1 + k * 0.025; rz += sd * 0.42; }
        mk(new THREE.ConeGeometry(0.02, 0.12, 6), TYRANT.horn, H, [px, py + 0.02, -0.02], [0, 0, rz]);
      }
    }
    if (m.joints?.body) for (const sd of [-1, 1]) {
      const pd = mk(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), TYRANT.iron, m.joints.body, [sd * 0.5, 1.4, -0.04], [0, 0, -sd * 0.45], [1.2, 0.8, 1.1]);
      for (let i = 0; i < 3; i++) mk(new THREE.ConeGeometry(0.045, 0.2, 6), TYRANT.glow, pd, [(i - 1) * 0.1, 0.2, 0], [0, 0, (i - 1) * -0.3]);
    }
  }
  if (type === 'grappler' && m.joints?.body) {   // v8h: a coil of rope over the shoulder and a big iron hook in hand
    const rope = new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 0.8 }), iron = new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.3, metalness: 0.8 });
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 22), rope); coil.position.set(0, 0.82, 0.02); coil.rotation.set(0.2, 0, 0.9); coil.userData.keep = 1; m.joints.body.add(coil);
    const coil2 = coil.clone(); coil2.scale.setScalar(0.9); coil2.position.x += 0.02; m.joints.body.add(coil2);
    const hk = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8), iron); shaft.position.y = -0.1; hk.add(shaft);
    for (const s2 of [-1, 1]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 12, Math.PI), iron); b.position.set(s2 * 0.07, -0.2, 0); b.rotation.z = s2 < 0 ? Math.PI : 0; b.rotation.x = Math.PI; hk.add(b); }
    hk.traverse(o => { if (o.isMesh) o.userData.keep = 1; });
    const w = m.joints.AR?.wrist || m.joints.body; hk.position.set(0, -0.08, 0.03); w.add(hk); X.hook = hk;
  }
  if ((type === 'trick' || type === 'decoy') && m.joints?.head) { X.hat = jesterHat(); X.hat.traverse(o => { if (o.isMesh) o.userData.keep = 1; }); m.joints.head.add(X.hat); }
  return X;
}
// v8h: x-ray: a skeleton hidden behind the castle shows as a glowing outline with a faint fill. Every mesh gets a twin
// child with this material; it only draws where something is in front of it (depthFunc: greater), so it moves with
// every animation for free and costs nothing while switched off.
const XRAY = new THREE.ShaderMaterial({
  uniforms: { uCol: { value: new THREE.Color(0xffffff) }, uRim: { value: new THREE.Color(0xffffff) } },
  vertexShader: `varying vec3 vN; varying vec3 vV;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uCol; uniform vec3 uRim; varying vec3 vN; varying vec3 vV;
void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); float e = smoothstep(0.55, 0.85, rim);
  gl_FragColor = vec4(mix(uCol, uRim, e), 0.06 + 0.9 * e); }`,   // v8h: just a white outline
  transparent: true, depthWrite: false, depthTest: true, depthFunc: THREE.GreaterDepth,
});
// v8h: outlines (inverted hull): a slightly grown copy of every mesh, drawn from the back, in one flat colour.
// Thin red while a skeleton winds up to bash the castle, dark blue while it is frozen solid.
const outlineMat = (hex, w) => new THREE.ShaderMaterial({
  uniforms: { uCol: { value: new THREE.Color(hex) }, uW: { value: w } },
  vertexShader: `uniform float uW; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * normal); mv.xyz += n * uW * (-mv.z) * 0.06; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uCol; void main() { gl_FragColor = vec4(uCol, 1.0); }`,
  side: THREE.BackSide,
});
const OUTLINE = { attack: outlineMat(0xff2a1a, 0.028), frozen: outlineMat(0x0b3f7a, 0.05) };
function setOutline(e, kind) {
  if ((e.olKind || null) === (kind || null)) return;
  e.olKind = kind || null;
  if (kind && !e.ol) {
    e.ol = [];
    const meshes = []; e.m.root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !o.userData.xr && !o.userData.ol && o !== e.ice && o.geometry?.attributes?.normal && !o.material?.transparent) meshes.push(o); });
    for (const o of meshes) { const x = new THREE.Mesh(o.geometry, OUTLINE.attack); x.userData.ol = 1; x.castShadow = x.receiveShadow = false; x.raycast = () => {}; o.add(x); e.ol.push(x); }
  }
  if (e.ol) for (const x of e.ol) { x.visible = !!kind; if (kind) x.material = OUTLINE[kind]; }
}
function setXray(e, on) {
  if (!!e.xrayOn === on) return;
  e.xrayOn = on;
  if (on && !e.xr) {
    e.xr = [];
    const meshes = []; e.m.root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !o.userData.ol && !o.userData.xr && o !== e.ice && o.geometry?.attributes?.normal) meshes.push(o); });
    for (const o of meshes) { const x = new THREE.Mesh(o.geometry, XRAY); x.userData.xr = 1; x.renderOrder = 20; x.castShadow = x.receiveShadow = false; x.raycast = () => {}; o.add(x); e.xr.push(x); }
  }
  if (e.xr) for (const x of e.xr) x.visible = on;
}
const TETHER_GEO = new THREE.CylinderGeometry(0.05, 0.05, 1, 8, 1, true).translate(0, 0.5, 0);
const TETHER_MAT = new THREE.MeshBasicMaterial({ color: 0xc07bff, transparent: true, opacity: 0.75, depthWrite: false });
const TWIN_MAT = new THREE.MeshPhysicalMaterial({ color: 0xe9dcff, roughness: 0.45, clearcoat: 0.5, emissive: 0x6a2aa8, emissiveIntensity: 0.28 });
const TWIN_REVIVE = 2.5, UP = new THREE.Vector3(0, 1, 0);
const MAGMA_HOT = 2.3, MAGMA_CYCLE = 4.2;   // hot for 2.3 s, then cool for 1.9 s
function magmaSkin(e, k) { if (e.skin === k) return; e.skin = k; e.m.root.traverse(o => { if (o.isMesh && !/eye|pupil|socket|glint/i.test(o.name)) o.material = MAGMA[k]; }); }
// v8h: faceted, glassy gem plastic for the gem skeletons
const CRYSTAL = {};
const SHADOW_MAT = new THREE.MeshBasicMaterial({ color: 0x140a1e, transparent: true, opacity: 0.16, depthWrite: false });
const SHADOW_BLOB = { geo: new THREE.CircleGeometry(0.38, 20).rotateX(-Math.PI / 2), mat: new THREE.MeshBasicMaterial({ color: 0x0a0410, transparent: true, opacity: 0.55, depthWrite: false }) };
const TYRANT = {
  bone: new THREE.MeshPhysicalMaterial({ color: 0xa89a8e, roughness: 0.4, clearcoat: 0.5, emissive: 0x6a1408, emissiveIntensity: 0.22 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x8a92a0, roughness: 0.3, metalness: 0.75 }),
  horn: new THREE.MeshPhysicalMaterial({ color: 0xe8dcc0, roughness: 0.4, clearcoat: 0.5 }),
  glow: new THREE.MeshStandardMaterial({ color: 0xff4a1a, emissive: 0xff2a00, emissiveIntensity: 1.4 }),
};
const GEM = {
  ruby: new THREE.MeshPhysicalMaterial({ color: 0xff2347, roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x7a0016, emissiveIntensity: 0.45, flatShading: true, sheen: 1, sheenColor: 0xffa0b0 }),
  emerald: new THREE.MeshPhysicalMaterial({ color: 0x19d36a, roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x00622a, emissiveIntensity: 0.45, flatShading: true, sheen: 1, sheenColor: 0xa8ffcc }),
  sapphire: new THREE.MeshPhysicalMaterial({ color: 0x2a6bff, roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x0a2a8a, emissiveIntensity: 0.5, flatShading: true, sheen: 1, sheenColor: 0xa8c8ff }),
  amethyst: new THREE.MeshPhysicalMaterial({ color: 0xb04bff, roughness: 0.08, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x4a0a8a, emissiveIntensity: 0.5, flatShading: true, sheen: 1, sheenColor: 0xe0b0ff }),
  diamond: new THREE.MeshPhysicalMaterial({ color: 0xc8f2ff, roughness: 0.03, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, emissive: 0x4aa0d0, emissiveIntensity: 0.45, flatShading: true, iridescence: 1, iridescenceIOR: 1.6, sheen: 1, sheenColor: 0xffffff }),
};
export const GEM_COL = { ruby: 0xff2347, emerald: 0x19d36a, sapphire: 0x3a7bff, amethyst: 0xb04bff, diamond: 0xd8f6ff };
function gild(root) { root.traverse(o => { if (o.isMesh && !/eye|pupil|socket|glint/i.test(o.name)) o.material = GOLD; }); }
// loot a thief carries over its head: a fat gold coin, a gem or (for big ones) a bulging sack
const LOOT = {
  coin: new THREE.CylinderGeometry(0.15, 0.15, 0.05, 28).rotateX(Math.PI / 2),
  rim: new THREE.TorusGeometry(0.15, 0.022, 8, 28),
  gem: new THREE.OctahedronGeometry(0.13, 0),
  sack: new THREE.SphereGeometry(0.22, 18, 14),
};
const LOOT_MAT = {
  gold: new THREE.MeshPhysicalMaterial({ color: 0xffc928, metalness: 0.8, roughness: 0.2, clearcoat: 1, emissive: 0x6a4300, emissiveIntensity: 0.45 }),
  gems: [0xff2d55, 0x2ee87a, 0x3d8bff, 0xc05bff].map(c => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, clearcoat: 1, emissive: c, emissiveIntensity: 0.35, flatShading: true })),
  sack: new THREE.MeshPhysicalMaterial({ color: 0xc9925a, roughness: 0.7, sheen: 0.5 }),
};
function lootMesh(n) {
  const g = new THREE.Group();
  if (n >= 2) {
    const s = new THREE.Mesh(LOOT.sack, LOOT_MAT.sack); s.scale.set(1, 0.9, 1); g.add(s);
    for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(LOOT.coin, LOOT_MAT.gold); c.scale.setScalar(0.55); c.position.set(Math.cos(i * 1.7) * 0.1, 0.2 + i * 0.02, Math.sin(i * 1.7) * 0.1); c.rotation.set(rnd(-1, 1), rnd(-1, 1), 0); g.add(c); }
    g.scale.setScalar(n >= 3 ? 1.5 : 1.1);
  } else if (Math.random() < 0.35) {
    const m = new THREE.Mesh(LOOT.gem, LOOT_MAT.gems[(Math.random() * 4) | 0]); m.scale.set(1, 1.3, 1); g.add(m);
  } else {
    g.add(new THREE.Mesh(LOOT.coin, LOOT_MAT.gold), new THREE.Mesh(LOOT.rim, LOOT_MAT.gold));
  }
  return g;
}
// frozen enemies sit in a block of ice
const ICE_GEO = new THREE.IcosahedronGeometry(1, 1);
const ICE_MAT = new THREE.MeshPhysicalMaterial({ color: 0x8fd6ff, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.3, emissive: 0x1d6da0, emissiveIntensity: 0.35, flatShading: true, depthWrite: false });   // v8h: clearer, so the skeleton inside stays readable

// v8f performance: with full detail every part casts a shadow; on reduced detail only the skull and the ribcage do
// (each shadow-casting part is one more draw call per frame in the shadow pass)
let SHADOW_FULL = true;
function shadowify(m) {
  const body = m.joints?.body;
  m.root.traverse(o => { if (o.isMesh) o.castShadow = SHADOW_FULL || o.name === 'skull' || o.parent === body || !body; });
}
export function createEnemies({ scene, world, sfx, fx, hooks, isNight = () => false, stats = () => ({}), holes = () => [], slowAt = () => 1, mods = () => ({}) }) {
  const list = [];
  const pan = (x, fn) => (sfx.withPan ? sfx.withPan(clamp(x / 8, -1, 1), fn) : fn());
  const say = (x, name, ...a) => pan(x, () => sfx[name]?.(...a));

  // v8h: random boss flavours (the first Bone Brute on wave 8 is always the plain one)
  function bossVariant(e, wave) {
    const opts = Object.keys(BOSS_VARIANTS).filter(k => !(k === 'haunted' && e.type === 'king'));
    if (Math.random() < 0.2) return;                      // sometimes the plain one
    const k = opts[Math.random() * opts.length | 0], V = BOSS_VARIANTS[k];
    e.variant = k; e.vname = V.name; e.coinMul = V.coins || 1;
    e.hp = Math.max(2, e.hp + (V.hp || 0)); e.maxHp = e.hp; e.speed *= V.speed || 1;
    if (V.scale) e.m.root.scale.multiplyScalar(V.scale);
    if (V.tint) e.m.root.traverse(o => {
      if (!o.isMesh || !o.material || /eye|pupil|socket|glint/i.test(o.name) || o.userData.xr || o.userData.ol) return;
      o.material = o.material.clone();
      o.material.color?.lerp(new THREE.Color(V.tint), V.mix ?? 0.5);
      if ('metalness' in o.material && V.metal != null) { o.material.metalness = V.metal; o.material.roughness = Math.min(o.material.roughness ?? 0.5, 0.35); }
      if (o.material.emissive && V.glow) { o.material.emissive.setHex(V.glow); o.material.emissiveIntensity = V.glowK ?? 0.3; }
    });
    if (k === 'haunted') e.hauntT = 5;
    hooks.onBossVariant?.(e);
  }
  function make(type, x, z, wave, mode) {
    const T = TYPES[type], m = build(T.model || type, T.opts);
    if (T.golden) gild(m.root);
    scene.add(m.root);
    shadowify(m);
    let hp = T.hp;
    if (type === 'brute') hp += 2 * Math.floor((wave - 1) / 5);
    if (type === 'king') hp += 3 * Math.floor(Math.max(0, wave - 10) / 10);
    if (type === 'titan') hp += 4 * Math.floor(Math.max(0, wave - 24) / 24);
    const md = mods();
    const e = {
      type, T, m, x, z, y: 0, vy: 0, mode, mt: 0, hp, maxHp: hp,
      speed: rnd(...T.speed) * 1.12 * (1 + 0.04 * (wave - 1)) * (md.speed || 1), phase: rnd(0, 6), wob: rnd(0, 6), wobF: rnd(0.4, 0.8),
      tx: cx(x + rnd(-3, 3)), side: Math.random() < 0.5 ? -1 : 1, panic: 0, angry: 0, slow: 0, flash: 0, hurt: 0, dmgLevel: 0,
      hop: rnd(0, 0.3), airborne: false, frozen: 0, ice: null,
      ft: rnd(0, GHOST_CYCLE), fade: 0, dv: rnd(0.5, 2), dive: 0, flap: rnd(0, 6),
      burrow: 0, under: false, ut: 0, digT: 0, fuseT: 0,
      armor: T.armor ? 1 : 0, ct: rnd(2.5, 4.5), cast: 0, rt: rnd(3, 5), roll: 0, rollA: 0, bark: rnd(2, 5), barkK: 0,
      ht: 0, summonT: 5, summon: 0, stepT: 0,
      loot: 0, lootM: null, ox: rnd(-0.75, 0.75), exitX: 0, exitZ: 0, hd: 99, fenceCD: 0,
    };
    if (type === 'hound' || type === 'rider') e.wobF = rnd(1.4, 2.1);
    if (type === 'archer') { e.shootT = rnd(2, 4); e.draw = 0; }
    if (type === 'balloon') e.balloons = 3;
    if (type === 'viking') e.shield = 2;
    if (type === 'barrel') e.barrel = true;
    if (type === 'totem') e.stack = 3;
    if (type === 'cannon') { e.shootT = rnd(2.5, 4); e.aim = 0; }
    if (type === 'priest') e.summonT = rnd(3, 5);
    if (type === 'twin') m.root.traverse(o => { if (o.isMesh && !/eye|pupil|socket|glint/i.test(o.name)) o.material = TWIN_MAT; });
    if (type === 'magma') { e.heat = rnd(0, 1.2); e.hotT = MAGMA_HOT; e.cyc = MAGMA_CYCLE; magmaSkin(e, 'hot'); }
    if (type === 'titan') { e.heat = 0; e.hotT = 3.0; e.cyc = 5.6; magmaSkin(e, 'hot'); m.root.scale.setScalar(1.45); }
    if (type === 'spook' || type === 'stilts' || type === 'trick' || type === 'decoy' || type === 'grappler' || type === 'tyrant' || type === 'warden' || type === 'ringer' || ['umbrella', 'rocket', 'shadow', 'shrinker', 'lodestone'].includes(type) || T.gem) e.dress = dress(type, m);
    if (type === 'umbrella') { e.umbT = rnd(0, 2); e.umbOpen = true; }
    if (type === 'rocket') { e.rk = 'walk'; e.rkT = rnd(3, 5); }
    if (type === 'shrinker') e.shootT = rnd(3, 5);
    if (type === 'lodestone') { e.polT = rnd(0, 3); e.pol = 1; }
    if (type === 'warden') { m.root.scale.setScalar(1.6); e.wa = m.root.rotation.y; }
    if (type === 'ringer') { m.root.scale.setScalar(1.55); e.bellT = 4; }
    if (type === 'tyrant') { m.root.scale.setScalar(2.3); e.hp += 3 * Math.max(0, Math.floor(wave / 15) - 1); e.maxHp = e.hp; e.tp = 'walk'; e.atkT = 4; e.tt = 0; e.speed = 0.17; }   // slow and steady, whatever the wave
    if (type === 'spook') { e.ft = rnd(0, SPOOK_SOLID * 0.6); e.fade = 0; }
    if (type === 'stilts') e.stilt = !!e.dress.stilts;
    if (type === 'decoy') e.life = 9;
    if (type === 'hlegs') m.setHalf?.('legs');
    if (type === 'htorso') m.setHalf?.('torso');
    e.dodgeCD = 0; e.drumBuff = 0;
    m.root.position.set(x, 0, z);
    e.gx = x; e.gz = z; e.knocks = 0; e.whacks = 0;
    // v8 randomness: plain skeletons come in sizes, and now and then a big tough elite one (one extra knock, triple coins)
    if (type === 'skeleton') {
      if (wave >= 3 && Math.random() < 0.1) { e.elite = true; e.knocks = -1; e.speed *= 0.88; m.root.scale.setScalar(1.25); m.setAngry?.(1); }
      else m.root.scale.setScalar(rnd(0.9, 1.1));
      if (!e.elite && Math.random() < 0.3 && m.joints?.head) { const k = HAT.kinds[Math.random() * HAT.kinds.length | 0]; e.hat = HAT.make[k](); if (k !== 'flower') e.hat.scale.setScalar(1.3); e.hat.traverse(o => { if (o.isMesh) o.castShadow = SHADOW_FULL; }); m.joints.head.add(e.hat); }
    }
    if (mode === 'rise') {
      e.climb = CLIMB.has(type) && !!m.setRise;
      e.riseT = e.climb ? CLIMB_T * (type === 'big' ? 1.2 : type === 'golden' ? 0.6 : 1) : T.rise;
      e.H0 = type === 'big' ? 2.15 : type === 'knight' ? 1.45 : T.model === 'crew' ? 1.62 : 1.56;   // deep enough to hide the skull
      m.setRise?.(1, e.climb); e.y = e.climb ? -e.H0 : -T.h;
      const H = HOARD(); m.root.rotation.y = Math.atan2(H.x - x, H.z - z) + rnd(-0.4, 0.4);
    }
    if (T.boss && !T.mega && wave > 8 && mode !== 'summoned') bossVariant(e, wave);   // v8h: later bosses come in random flavours
    list.push(e);
    return e;
  }
  // v8h: a conga line dances out of one grave: a skeleton in a party hat leads, bonelings follow
  function conga(grave, wave, n = 6) {
    const lead = spawn('skeleton', grave, wave); lead.conga = true;
    if (lead.hat) { lead.hat.removeFromParent(); lead.hat = null; }
    if (lead.m.joints?.head) { lead.hat = HAT.make.party(); lead.hat.scale.setScalar(1.3); lead.m.joints.head.add(lead.hat); }
    const line = [lead];
    for (let i = 1; i < n; i++) {
      const c = make('boneling', grave.x, grave.z, wave, 'rise');
      c.follow = line[i - 1]; c.conga = true; c.mt = -i * 0.4;   // they climb out one after another
      line.push(c);
    }
    return line;
  }
  function spawn(type, grave, wave) {
    if (TYPES[type].still) {   // a Grabby Hand bursts out of the lawn right next to the hoard
      const H = HOARD(), a = rnd(0, Math.PI * 2), rr = rnd(2.5, 3.1);
      const e = make(type, cx(H.x + Math.cos(a) * rr * 1.3), cz(H.z + Math.sin(a) * rr), wave, 'walk');
      e.m.setEmerge?.(0);
      fx.dirt(e.x, e.z, 10);
      say(e.x, 'playHandEmerge');
      return e;
    }
    const e = make(type, grave.x + rnd(-0.12, 0.12), grave.z, wave, 'rise');
    if (type === 'twin') {   // its buddy climbs out right next to it
      const b = make('twin', cx(grave.x + 1.05), cz(grave.z + 0.3), wave, 'rise');
      e.buddy = b; b.buddy = e; e.lead = true;
    }
    world.shakeGrave?.(grave);
    sfx.playGraveRumble?.();
    if (type === 'golden') sfx.playGoldShimmer?.();
    else if (e.T.bones) sfx.playReassemble?.();
    if (type === 'ghost') sfx.playGhostWoo?.();
    else if (type === 'bat') sfx.playBatScreech?.();
    else if (type === 'hound') sfx.playBark?.();
    if (type === 'brute') { sfx.playBruteRoar?.(); hooks.onBoss?.(e); }
    if (type === 'king') { if (sfx.playKingRoar) sfx.playKingRoar(); else sfx.playBruteRoar?.(); hooks.onBoss?.(e); }
    fx.dirt(e.x, e.z, e.T.boss || e.T.heavy ? 24 : 12);
    return e;
  }
  // straight out of the ground somewhere (bone pit, the king's summons, splits)
  function spawnAt(type, x, z, wave, mode = 'rise') {
    const e = make(type, cx(x), cz(z), wave, mode);
    if (mode === 'rise') fx.dirt(e.x, e.z, 8);
    return e;
  }
  // a thief made it to the hoard: grab something shiny and run for the nearest edge of the table
  function grab(e) {
    const H = HOARD();
    e.loot = e.T.boss ? 3 : e.T.heavy || e.type === 'mimic' ? 2 : 1;
    e.lootM = lootMesh(e.loot);
    e.lootM.position.y = (e.m.height || e.T.h || 1) + 0.28;
    e.m.root.add(e.lootM);
    const sx = e.x - H.x > 0.15 ? 1 : e.x - H.x < -0.15 ? -1 : (Math.random() < 0.5 ? -1 : 1);
    e.exitX = sx * (W / 2 + 0.8); e.exitZ = cz(e.z + rnd(-2, 2));
    e.panic = 0; e.flash = 0.5; if (!e.T.flies && !e.under) e.vy = 4.5;
    say(e.x, 'playLootGrab');
    hooks.onGrab?.(e, at(e, 1.2));
  }
  // stomped while carrying: the loot flies back home
  function dropLoot(e) {
    if (!e.loot) return;
    const n = e.loot, p = at(e, (e.m.height || e.T.h || 1) + 0.3);
    e.loot = 0;
    if (e.lootM) { e.m.root.remove(e.lootM); e.lootM = null; }
    hooks.onLootSaved?.(e, p, n);
  }
  function remove(e) {
    scene.remove(e.m.root); e.m.dispose?.();
    if (e.tether) { scene.remove(e.tether); e.tether = null; }
    const i = list.indexOf(e); if (i >= 0) list.splice(i, 1);
  }
  const at = (e, up) => new THREE.Vector3(e.x, Math.max(0, e.y) + up, e.z);
  const alive = e => !['crossed', 'dead', 'squash', 'bossdown', 'fall', 'boom', 'gone', 'bigdown', 'pancake'].includes(e.mode);
  const hittable = e => alive(e) && e.mode !== 'crossing';

  function freeze(e, s) {
    if (!alive(e) || e.mode === 'rise' || e.T.mega) return;
    e.frozen = Math.max(e.frozen, s);
    if (!e.ice) {
      e.ice = new THREE.Mesh(ICE_GEO, ICE_MAT);
      const r = Math.max(0.35, e.T.size * 1.3), h = Math.min(1.9, e.T.h || 1) * 0.55 + 0.2;
      e.ice.scale.set(r, h, r); e.ice.position.y = h * 0.8; e.ice.rotation.y = rnd(0, 6);
      e.m.root.add(e.ice);
    }
  }
  function thaw(e) { if (e.ice) { e.m.root.remove(e.ice); e.ice = null; } e.frozen = 0; e.m.setFlash?.(0); }

  // A stomp landed at (x,z) with radius r. opts.quake knocks everything in range down.
  // Returns { hits, clinks, air, phased, armor, shattered } for the game's juice.
  function stomp(x, z, r, st, opts = {}) {
    const res = { hits: 0, clinks: 0, air: 0, phased: 0, armor: 0, shattered: 0, spiked: false };
    KNOCK = st.knock || 1; CFG = st;
    for (const e of [...list]) {
      if (!hittable(e)) continue;
      if (e.type === 'umbrella' && e.umbOpen && e.mode === 'walk' && !opts.quake && !opts.blast && Math.hypot(e.x - x, e.z - z) < r + e.T.size) {   // v8h: boing off the umbrella
        res.clinks++; e.flash = 0.3; e.vy = 2; hooks.onHit(e, at(e, 1.8), 'umbrella');
        if (CFG.umbBreak) { e.umbOpen = false; e.umbBroken = true; e.umbT = 99; fx.puff(at(e, 1.8), 4); if (e.dress?.canopy) e.dress.canopy.rotation.z = 0.6; }
        continue;
      }
      if (e.type === 'warden' && e.mode === 'walk' && Math.hypot(e.x - x, e.z - z) < r + e.T.size * 1.6) {   // v8h: the shield blocks everything from the front
        const toS = Math.atan2(x - e.x, z - e.z), fa = e.m.root.rotation.y, diff = Math.abs(Math.atan2(Math.sin(toS - fa), Math.cos(toS - fa)));
        if (diff < 1.45 && !opts.quake) { res.clinks++; e.flash = 0.3; hooks.onHit(e, at(e, 1.6), 'shieldblock'); continue; }
      }
      if (e.T.mega && e.mode !== 'rise') {   // v8h: the Tyrant: only its fist on the ground can be hurt
        if (e.tp === 'down' && Math.hypot(e.fistX - x, e.fistZ - z) < r + 0.75) { res.hits++; e.flash = 1; hit(e, st, opts); }
        else if (Math.hypot(e.x - x, e.z - z) < r + e.T.size * 2.3) { res.clinks++; e.flash = 0.3; hooks.onHit(e, at(e, 2.5), 'tyrantblock'); }
        continue;
      }
      const d = Math.hypot(e.x - x, e.z - z);
      if (d > r + e.T.size) {
        const scare = st.shock ? 2.8 : 1.5;
        if (d < r + scare && e.mode === 'walk' && !e.T.boss && !e.T.still && !e.frozen) {
          e.panic = 1.3; if (!['hopper', 'bat', 'ghost'].includes(e.type) && !e.under) e.vy = 3; e.side = Math.sign(e.x - x) || 1;
          if (st.shock) { e.slow = 2.5; e.z -= 0.3; }
          if (e.type === 'mage' && e.ct > 1.2 && Math.random() < 0.5) blink(e, 'dodge');
        }
        continue;
      }
      // v8d: stomped while climbing out: it is popped straight out of the grave in a burst of dirt and takes the hit
      if (e.mode === 'rise' && e.climb && e.mt > e.riseT * 0.06) {
        res.hits++; e.flash = 1;
        e.mode = 'walk'; e.mt = 0; e.y = 0; e.m.setRise(0, false); e.climb = false;
        fx.dirt(e.x, e.z, 18); fx.dust?.(e.x, e.z, 0.5); say(e.x, 'playDig');
        if (hit(e, st, opts) === 'armor') res.armor++;
        if (e.mode === 'flung') { e.vy *= 1.8; e.fvx *= 0.55; e.fvz *= 0.55; }   // a higher hop up out of the hole
        else if (e.mode === 'walk' && list.includes(e)) e.vy = 4;
        hooks.onHit(e, at(e, 0.6), 'popout');
        continue;
      }
      if (e.mode === 'rise' && e.mt < (e.riseT || e.T.rise) * 0.85) {
        res.clinks++; e.flash = 0.6;
        hooks.onHit(e, at(e, 0.4), 'clink');
        continue;
      }
      // frozen solid: shatter it
      if (e.frozen > 0) {
        res.hits++; res.shattered++;
        if (e.T.boss) { thaw(e); hit(e, st, { blast: true }); continue; }
        thaw(e); kill(e, 'shatter');
        continue;
      }
      if (!opts.quake) {
        // skull hopper mid-air, bat cruising high: the stomp passes under it
        if ((e.type === 'hopper' && e.airborne) || (e.type === 'bat' && e.y > 0.75) || (e.type === 'pogo' && e.y > 0.45)) { res.air++; continue; }
        // ghost phased out: the foot goes right through
        if (e.type === 'ghost' && e.fade > 0.5 && !st.goggles) { res.phased++; hooks.onHit(e, at(e, 0.6), 'phased'); continue; }
        if (e.type === 'spook' && e.fade > 0.5 && !CFG.ghostNet) { res.phased++; hooks.onHit(e, at(e, 0.8), 'phased'); continue; }
        // Magma Bones glowing hot: the foot gets burned and the skeleton shrugs it off (water boots ignore the heat)
        if ((e.type === 'magma' || e.type === 'titan') && e.heat % e.cyc < e.hotT && !st.mitts) { if (opts.blast) continue; res.burned = (res.burned || 0) + 1; hooks.onHit(e, at(e, 0.6), 'burn'); hooks.onBurn?.(at(e, 0.5)); continue; }
        // a digger tunnelling under the lawn: the foot just hits dirt
        if (e.T.digger && e.under) { res.clinks++; hooks.onHit(e, at(e, 0.3), 'dirt'); continue; }
        // Grabby Hand still under the dirt
        if (e.type === 'hand' && e.ht < 0.2) { res.clinks++; continue; }
      }
      res.hits++;
      e.flash = 1;
      if (hit(e, st, opts) === 'armor') res.armor++;
    }
    return res;
  }

  function hit(e, st, opts = {}) {
    const dmg = st.damage + (e.T.boss ? st.bossDmg || 0 : 0);
    dropLoot(e);
    // v7: stomped mid-swing at the castle: the attack is cancelled and it staggers back
    if (e.mode === 'attack') { e.mode = 'walk'; e.mt = 0; e.m.root.rotation.x = 0; pushFromHome(e, 0.7); }
    switch (e.type) {
      case 'balloon':
        if (e.balloons > 0 && !opts.blast) {
          const bp = e.m.balloonPos?.(e.balloons - 1) || at(e, 2);
          e.balloons--; e.m.setBalloons?.(e.balloons); fx.puff(bp, 5); say(e.x, 'playBalloonPop');
          if (e.balloons === 0) { e.mode = 'down'; e.mt = 0; e.vy = 0; fx.bones(at(e, 0.4), 4, false); sfx.playBoneCollapse(); }
          hooks.onHit(e, bp, 'balloon');
          return;
        }
        kill(e, 'smash'); return;
      case 'viking':
        if (e.shield > 0 && !opts.blast) {
          e.shield = Math.max(0, e.shield - (dmg >= 2 ? 2 : 1)); e.m.setShield?.(e.shield); e.flash = 0.8;
          say(e.x, 'playShieldBlock', e.shield); pushFromHome(e, 0.35);
          if (e.shield === 0) hooks.onArmor?.(e, 'shield', at(e, 0.9));
          hooks.onHit(e, at(e, 0.9), 'shield');
          return;
        }
        break;
      case 'barrel':
        if (e.barrel && !opts.blast) {
          // v8g: weaker: smashing the barrel knocks the skeleton back and it walks on at normal skeleton speed (no more sprinting)
          e.barrel = false; e.m.setBarrel?.(false); e.speed = rnd(0.5, 0.6); e.panic = 0; fling(e);
          hooks.onArmor?.(e, 'barrel', at(e, 0.5)); fx.puff(at(e, 0.4), 6); say(e.x, 'playBarrelBreak');
          hooks.onHit(e, at(e, 0.8), 'barrel');
          return;
        }
        break;
      case 'ninja':
        if (e.dodgeCD <= 0 && !opts.blast && !opts.quake && Math.random() < 0.6) {
          e.dodgeCD = 2.6; e.dodgeT = 0.35; e.dodgeDir = Math.random() < 0.5 ? -1 : 1;
          fx.puff(at(e, 0.6), 7); say(e.x, 'playNinjaDodge');
          hooks.onHit(e, at(e, 1), 'dodge');
          return;
        }
        break;
      case 'totem':
        if (e.stack > 1 && !opts.blast) {
          e.stack--; e.m.setStack?.(e.stack); e.flash = 0.6; say(e.x, 'playTotemTopple');
          const c = spawnAt('boneling', e.x + e.side * 0.5, e.z - 0.2, 1, 'walk'); c.vy = 6; c.panic = 0.8; c.side = e.side; e.side = -e.side;
          hooks.onHit(e, at(e, 1.6), 'totem');
          return;
        }
        break;
      case 'frost':
        frostBurst(e, st); return;
    }
    switch (e.type) {
      case 'ruby': case 'emerald': case 'sapphire': case 'amethyst': case 'diamond': case 'shard':
      case 'golden':
        // takes three stomps; every hit shakes coins loose and makes it run faster (v8h: gems too)
        e.hp -= opts.blast || opts.crit ? 2 : 1;
        if (e.hp <= 0) { kill(e, 'smash'); return; }
        // v8h: no more random sideways shove and big jump: a smooth stagger back (leaning, wobbling, flashing gold),
        // then an eased sprint straight on toward the castle
        { const H = HOARD(); let ax = e.x - H.x, az = e.z - H.z; const al = Math.hypot(ax, az) || 1; e.gax = ax / al; e.gaz = az / al; }
        e.gstag = GOLD_STAG; e.gdash = 0; e.vy = 2.2; e.speed *= 1.08; e.flash = 0.8; e.panic = 0;
        fx.bones(at(e, 0.6), 2, false, true);
        if (e.T.gem) { fx.gems?.(at(e, 0.8), GEM_COL[e.T.gem], 6); say(e.x, 'playClink'); hooks.onHit(e, at(e, 1.1), 'gem'); return; }
        say(e.x, sfx.playGoldenHit ? 'playGoldenHit' : 'playCoinPop', e.maxHp - e.hp);
        hooks.onHit(e, at(e, 1.1), 'golden');
        return;
      case 'knight':
        // the first proper stomp only knocks off helmet and shield
        if (e.armor && !opts.quake && !opts.blast && !opts.crit && !st.armored) {
          e.armor = 0; e.m.setArmor?.(0); e.z -= 0.3; e.angry++; e.vy = 3;
          say(e.x, sfx.playKnightClang ? 'playKnightClang' : 'playArmorClang', 1);
          hooks.onArmor?.(e, 'helmet', at(e, 1.4)); hooks.onArmor?.(e, 'shield', at(e, 0.7));
          hooks.onHit(e, at(e, 1), 'armor');
          return 'armor';
        }
        if (e.armor) { e.armor = 0; e.m.setArmor?.(0); hooks.onArmor?.(e, 'helmet', at(e, 1.4)); }
      // falls through: an unarmoured knight is a skeleton
      case 'archer': case 'digger': case 'grappler': case 'umbrella': case 'rocket': case 'shadow': case 'shrinker': case 'lodestone':
      case 'viking': case 'barrel': case 'ninja': case 'totem': case 'priest': case 'drummer': case 'cannon': case 'pogo':
      case 'skeleton': {
        const fresh = e.mode !== 'down' && !e.knocks && !opts.blast;   // v8h: one stomp from full health: the juicy pancake kill
        if (e.mode === 'down' || Math.random() < st.oneShot || (opts.crit && Math.random() < 0.5) || opts.blast) { if (fresh) pancake(e); else kill(e, 'smash'); return; }
        // v8: the first stomps send it flying back toward its grave, shedding bones; then it falls apart
        // damage (boots + Bone crusher) counts toward that: 1 = 3 stomps, 2 = flat at once (2 stomps), 3+ = one stomp
        if (e.type === 'skeleton') {
          e.knocks += dmg + (st.crush | 0);
          dropHat(e);
          if (e.knocks > SKEL_HITS) { if (fresh) pancake(e); else kill(e, 'smash'); return; }
          if (e.knocks < SKEL_HITS) {
            fling(e); e.m.setDamage?.(Math.max(0, e.knocks));
            fx.bones(at(e, 0.6), 3, false); sfx.playBoneCollapse();
            hooks.onHit(e, at(e, 0.8), 'fling');
            return;
          }
        }
        e.knocks = SKEL_HITS; e.m.root.rotation.x = 0;
        e.mode = 'down'; e.mt = 0; e.y = 0; e.vy = 0;
        fx.bones(at(e, 0.4), 4, false);
        sfx.playBoneCollapse();
        hooks.onHit(e, at(e, 0.8), 'knock');
        return;
      }
      case 'halfbones': {
        if (opts.blast || (opts.crit && Math.random() < 0.5)) { kill(e, 'smash'); return; }
        // snap! the legs run on and the top half drops and crawls
        const H = HOARD(), d = Math.hypot(e.x - H.x, e.z - H.z) || 1, ox = -(e.z - H.z) / d * 0.35, oz = (e.x - H.x) / d * 0.35;
        // v8h: the legs no longer run off on their own: they buckle and crumble into a heap of bones; only the top half crawls on
        const to = make('htorso', cx(e.x - ox), cz(e.z - oz), 1, 'walk');
        to.vy = 2.5; to.y = 0.05; to.side = -1; to.m.root.rotation.y = e.m.root.rotation.y;
        const lp = new THREE.Vector3(cx(e.x + ox), 0.3, cz(e.z + oz));
        fx.bones(lp, 9, true); fx.puff(lp, 6); fx.dirt?.(lp.x, lp.z, 6); say(e.x, 'playBoneCollapse');
        fx.bones(at(e, 0.6), 4, false); sfx.playBoneCollapse?.();
        hooks.onHit(e, at(e, 0.8), 'snap');
        remove(e);
        return;
      }
      case 'stilts':
        if (e.stilt && !opts.blast) {          // the stilts get knocked out from under it: it crashes down flat
          e.stilt = false;
          for (const g of e.dress.stilts) g.visible = false;
          e.m.joints.fig.position.y = 0; e.speed = rnd(0.5, 0.6);
          e.mode = 'down'; e.mt = 0; e.vy = 0; e.y = 0;
          fx.bones(at(e, 0.3), 3, false); fx.puff(at(e, 0.3), 6); fx.dirt?.(e.x, e.z, 6); say(e.x, 'playBarrelBreak');
          hooks.onHit(e, at(e, 1.6), 'stilts');
          return;
        }
        kill(e, 'smash'); return;
      case 'trick':
        if (!e.split && !opts.blast) {         // poof! three of them now, and only one is real
          e.split = true;
          const H = HOARD(), d = Math.hypot(e.x - H.x, e.z - H.z) || 1, ox = -(e.z - H.z) / d, oz = (e.x - H.x) / d;
          const spots = shuffle([0, -1.1, 1.1].map(k => [cx(e.x + ox * k), cz(e.z + oz * k)]));
          e.x = spots[0][0]; e.z = spots[0][1];
          for (let i = 1; i < 3; i++) { const c = make('decoy', spots[i][0], spots[i][1], 1, 'walk'); c.speed = e.speed; c.m.root.rotation.y = e.m.root.rotation.y; fx.puff(at(c, 0.7), 8); }
          fx.puff(at(e, 0.7), 8); e.flash = 0; say(e.x, 'playTeleport');
          hooks.onHit(e, at(e, 1.6), 'trick');
          return;
        }
        kill(e, 'smash'); return;
      case 'decoy':
        fx.puff(at(e, 0.7), 12); say(e.x, 'playPoof');
        hooks.onHit(e, at(e, 1.2), 'decoy');
        remove(e); return;
      case 'hlegs': case 'htorso': kill(e, 'smash'); return;
      case 'spook': kill(e, 'ghost'); return;
      case 'magma': kill(e, 'magma'); return;
      case 'twin': kill(e, 'smash'); return;
      case 'boneling': kill(e, 'tiny'); return;
      case 'hound': kill(e, 'hound'); return;
      case 'mage': kill(e, 'mage'); return;
      case 'hopper': kill(e, 'crack'); return;
      case 'ghost': kill(e, 'ghost'); return;
      case 'bat': kill(e, 'bat'); return;
      case 'hand': kill(e, 'hand'); return;
      case 'shroom': case 'slime': case 'slime2':
        e.mode = 'squash'; e.mt = 0; e.y = 0;
        if (e.type === 'shroom') sfx.playShroomSquish?.(); else say(e.x, 'playSlimeSquelch', e.T.opts.size);
        hooks.onHit(e, at(e, 0.6), 'squash');
        return;
      case 'mini': kill(e, 'splat'); return;
      case 'slime3': kill(e, 'slime'); return;
      case 'big': {
        e.hp -= (opts.blast ? 2 : dmg) + (st.whack ? 1 : 0);
        e.hurt = 1; e.z -= 0.25; e.angry = Math.min(3, e.angry + 1);
        if (e.hp <= 0) { e.mode = 'bigdown'; e.mt = 0; say(e.x, sfx.playBigFall ? 'playBigFall' : 'playBruteFall'); hooks.onHit(e, at(e, 1), 'bigdown'); return; }
        sfx.playBoneCollapse();
        hooks.onHit(e, at(e, 1.2), 'big');
        return;
      }
      case 'pumpkin':
        if (e.roll > 0.5 || opts.blast) { kill(e, 'pumpkin', e.roll > 0.5 ? 'strike' : null); return; }
        e.hp -= dmg;
        if (e.hp <= 0) { kill(e, 'pumpkin'); return; }
        e.m.setCrack?.(0.5); e.angry++;
        say(e.x, 'playPumpkinCrack');
        hooks.onHit(e, at(e, 0.6), 'pumpkin');
        return;
      case 'mimic':
        e.hp -= opts.blast ? 2 : dmg; e.z -= 0.2; e.angry++;
        hooks.onMimic?.(e, at(e, 0.6), e.hp <= 0);
        if (e.hp <= 0) { e.mode = 'dead'; e.mt = 0; say(e.x, 'playMimicBurst'); return; }
        say(e.x, 'playMimicChomp');
        hooks.onHit(e, at(e, 0.6), 'mimic');
        return;
      case 'mole':
        if (e.mode === 'stun' || opts.blast || (e.burrow > 0.5 && st.whack)) { kill(e, 'mole'); return; }
        e.mode = 'stun'; e.mt = 0; e.under = false; e.burrow = 0; e.m.setBurrow?.(0);
        sfx.playMolePop?.();
        fx.dirt(e.x, e.z, 10);
        hooks.onHit(e, at(e, 0.6), 'mole');
        return;
      case 'beetle': case 'bomber':
        if (e.fuseT > 0 || opts.blast) { explode(e, st); return; }
        e.fuseT = FUSE; e.panic = 2; e.side = Math.random() < 0.5 ? -1 : 1;
        if (e.type === 'bomber' && sfx.playKegFuse) say(e.x, 'playKegFuse'); else sfx.playFuse?.();
        hooks.onHit(e, at(e, 0.6), 'fuse');
        return;
      case 'rider': {
        // the first stomp knocks the rider off; the hound keeps running on its own
        e.m.setRider?.(false);
        const r = spawnAt('skeleton', e.x + 0.35, e.z - 0.2, 1, 'walk'); r.mode = 'down'; r.mt = 0;
        fx.bones(at(e, 0.9), 4, false);
        say(e.x, sfx.playRiderKnockoff ? 'playRiderKnockoff' : 'playBoneCollapse');
        e.type = 'hound'; e.T = TYPES.hound; e.panic = 1.2;
        hooks.onHit(e, at(e, 1.1), 'knockoff');
        return;
      }
      case 'tyrant': {
        if (e.tp !== 'down') { hooks.onHit(e, at(e, 2.5), 'tyrantblock'); return; }
        e.hp -= 1 + (st.whack ? 1 : 0); e.hurt = 1; e.flash = 1;
        sfx.playArmorClang?.(2); fx.bones(at(e, 1.2), 6, false);
        if (e.hp <= 0) { e.mode = 'bossdown'; e.mt = 0; sfx.playBruteFall?.(); hooks.onHit(e, at(e, 2), 'bossdown'); return; }
        hooks.onHit(e, at(e, 2.4), 'tyrant');
        return;
      }
      case 'brute': case 'king': case 'titan': case 'warden': case 'ringer': {
        e.hp -= (opts.blast ? 2 : dmg) + (st.whack ? 1 : 0);

        e.hurt = 1; e.z -= 0.35; e.angry = Math.min(3, e.angry + 1);
        const lvl = Math.min(3, Math.floor((1 - Math.max(0, e.hp) / e.maxHp) * 4));
        while (e.dmgLevel < lvl) {
          e.dmgLevel++;
          e.m.setDamage?.(e.dmgLevel);
          sfx.playArmorClang?.(e.dmgLevel);
          const piece = e.T.pieces[e.dmgLevel];
          if (piece) hooks.onArmor?.(e, piece, at(e, e.dmgLevel === 1 ? 1.7 : 1.0));
        }
        if (e.hp <= 0) { e.mode = 'bossdown'; e.mt = 0; sfx.playBruteFall?.(); hooks.onHit(e, at(e, 1), 'bossdown'); return; }
        sfx.playBoneCollapse();
        hooks.onHit(e, at(e, 1.2), 'brute');
      }
    }
  }

  // ---------- v7: the castle ----------
  // v8b: a short stagger back toward its grave (or away from the castle): a little hop and a lean, no wild backflip,
  // so it stays right under the foot for the next stomp
  const FLING_T = 0.32;
  function fling(e, knock = KNOCK) {
    let dx = e.gx - e.x, dz = e.gz - e.z, d = Math.hypot(dx, dz);
    if (d < 0.6) { const H = HOARD(); dx = e.x - H.x; dz = e.z - H.z; d = Math.hypot(dx, dz) || 1; }
    // v8h: a bit farther (was 0.6-0.95) and Big kick adds 30% per rank; then one little bounce and a skid
    const dist = Math.min(1.0, Math.max(0.7, d * 0.32)) * knock, T = FLING_T;
    e.fvx = dx / d * dist / T; e.fvz = dz / d * dist / T; e.vy = 18 * T / 2 * Math.min(1.35, 0.85 + 0.25 * knock); e.y = Math.max(e.y, 0.01);
    e.mode = 'flung'; e.mt = 0; e.panic = 0; e.bounced = false; e.tumble = knock >= 1.7 ? (Math.random() < 0.5 ? -1 : 1) : 0;
    e.m.root.rotation.y = Math.atan2(-dx, -dz);       // facing the foot that kicked it
  }
  function pushFromHome(e, d) {
    const H = HOARD(), hd = Math.hypot(e.x - H.x, e.z - H.z) || 1;
    e.x += (e.x - H.x) / hd * d; e.z += (e.z - H.z) / hd * d;
  }
  function startAttack(e) {
    if (e.type === 'decoy') { fx.puff(at(e, 0.7), 12); say(e.x, 'playPoof'); remove(e); return; }
    e.mode = 'attack'; e.mt = 0;
    const H = HOARD(); e.m.root.rotation.y = Math.atan2(H.x - e.x, H.z - e.z);
    say(e.x, 'playAttackWindup');
    hooks.onAttack?.(e, at(e, (e.m.height || e.T.h || 1.2) + 0.3));
  }
  // Frost Bones bursts into ice and freezes every skeleton around it (stomp them to shatter!)
  function frostBurst(e, st) {
    if (!alive(e)) return;
    const p = at(e, 0.8); let n = 0;
    for (const o of list) if (o !== e && hittable(o) && o.mode !== 'rise' && !o.T.boss && Math.hypot(o.x - e.x, o.z - e.z) < 2.6) { freeze(o, 4); n++; }
    say(e.x, 'playFrostBurst'); if (n) setTimeout(() => sfx.playFreezeNearby?.(), 120);
    fx.ice?.(p, 0.9); fx.ring?.(e.x, e.z, 2.6, 0x9fe6ff);
    hooks.onHit(e, p, n ? 'frostburst' : 'frost');
    kill(e, 'shatter');
  }
  // Cannoneer: lobs a cannonball at the foot. A red marker shows where it lands. It flattens skeletons there too.
  const balls = [];
  const BALL_GEO = new THREE.SphereGeometry(0.12, 16, 12), BALL_MAT = new THREE.MeshStandardMaterial({ color: 0x1b1b22, metalness: 0.5, roughness: 0.3 });
  const MARK_GEO = new THREE.RingGeometry(0.62, 0.8, 40).rotateX(-Math.PI / 2), MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xff3d3d, transparent: true, opacity: 0.8, depthWrite: false });
  function lob(e, fp) {
    let b; try { b = MODELS.crew?.makeCannonball?.(); } catch { b = null; }
    if (!b) b = new THREE.Mesh(BALL_GEO, BALL_MAT);
    const from = e.m.muzzlePos ? (e.m.root.updateMatrixWorld(true), e.m.root.localToWorld(e.m.muzzlePos.clone())) : at(e, 0.6);
    const to = new THREE.Vector3(fp.x, 0.1, fp.z);
    const mark = new THREE.Mesh(MARK_GEO, MARK_MAT.clone()); mark.position.set(to.x, 0.04, to.z); scene.add(mark);
    b.position.copy(from); scene.add(b);
    balls.push({ b, mark, from, to, t: 0, T: 1.35 });
    say(e.x, 'playCannonFire'); setTimeout(() => say(to.x, 'playCannonWhistle'), 300);
    fx.puff(from, 5);
  }
  function updateBalls(dt, st) {
    for (let i = balls.length - 1; i >= 0; i--) {
      const B = balls[i]; B.t += dt;
      const k = Math.min(1, B.t / B.T);
      B.b.position.lerpVectors(B.from, B.to, k); B.b.position.y = THREE.MathUtils.lerp(B.from.y, B.to.y, k) + Math.sin(Math.PI * k) * 3.2;
      const pulse = 0.8 + 0.25 * Math.sin(B.t * 18); B.mark.scale.setScalar(pulse * (1.3 - 0.3 * k)); B.mark.material.opacity = 0.5 + 0.4 * k;
      if (k >= 1) {
        const { x, z } = B.to;
        scene.remove(B.b); scene.remove(B.mark); B.mark.material.dispose(); balls.splice(i, 1);
        fx.dirt(x, z, 14); fx.ring?.(x, z, 1.1, 0xffb35c); say(x, 'playCannonImpact');
        for (const o of [...list]) if (hittable(o) && o.mode !== 'rise' && o.type !== 'cannon' && Math.hypot(o.x - x, o.z - z) < 1.0 + o.T.size) hit(o, st, { blast: true });
        const fp = hooks.footPos?.();
        hooks.onCannon?.(x, z, !!(fp && Math.hypot(fp.x - x, fp.z - z) < 0.95));
      }
    }
  }
  function clearBalls() { for (const B of balls) { scene.remove(B.b); scene.remove(B.mark); } balls.length = 0; }

  // Archer arrows: aimed at where the foot is when the string is released, so moving the foot dodges them
  const arrows = [];
  const ARROW_FALLBACK = { shaft: new THREE.CylinderGeometry(0.015, 0.015, 0.6, 6).rotateX(Math.PI / 2), tip: new THREE.ConeGeometry(0.04, 0.1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.33) };
  const ARROW_MAT = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.6 }), TIP_MAT = new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 0.6, roughness: 0.3 });
  function arrowMesh() {
    const mk = MODELS.skeleton?.makeArrow;
    if (mk) { try { return mk(); } catch { /* fall back */ } }
    const g = new THREE.Group(); g.add(new THREE.Mesh(ARROW_FALLBACK.shaft, ARROW_MAT), new THREE.Mesh(ARROW_FALLBACK.tip, TIP_MAT)); return g;
  }
  function shoot(e, fp) {
    const m = arrowMesh();
    const from = e.m.arrowStart ? (e.m.root.updateMatrixWorld(true), e.m.root.localToWorld(e.m.arrowStart.clone())) : new THREE.Vector3(e.x, Math.max(0, e.y) + 1.15, e.z), to = new THREE.Vector3(fp.x, fp.y + 0.3, fp.z);
    m.position.copy(from); scene.add(m);
    arrows.push({ m, from, to, t: 0, T: 0.55 + from.distanceTo(to) * 0.035, stuck: -1 });
    say(e.x, 'playArrowShoot');
  }
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  function arrowAt(a, k, out) { return out.lerpVectors(a.from, a.to, k).setY(THREE.MathUtils.lerp(a.from.y, a.to.y, k) + Math.sin(Math.PI * k) * 0.9); }
  function updateArrows(dt) {
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      if (a.stuck >= 0) { a.stuck += dt; if (a.stuck > 1.6) { a.m.scale.multiplyScalar(Math.max(0, 1 - dt * 8)); } if (a.stuck > 2) { scene.remove(a.m); arrows.splice(i, 1); } continue; }
      a.t += dt;
      const k = Math.min(1, a.t / a.T);
      arrowAt(a, k, tmpA); arrowAt(a, Math.min(1.02, k + 0.02), tmpB);
      a.m.position.copy(tmpA); a.m.lookAt(tmpB);
      if (k >= 1) {
        const fp = hooks.footPos?.();
        if (fp && Math.hypot(fp.x - a.to.x, fp.y + 0.3 - a.to.y, fp.z - a.to.z) < 0.95) {
          hooks.onArrowHit?.(a.m.position.clone());
          scene.remove(a.m); arrows.splice(i, 1);
        } else {
          // missed: it drops into the lawn and sticks there for a moment
          a.m.position.set(a.to.x, 0.18, a.to.z); a.m.rotation.set(-1.1, a.m.rotation.y, 0); a.stuck = 0;
          fx.dirt(a.to.x, a.to.z, 3); say(a.to.x, 'playArrowMiss');
        }
      }
    }
  }
  function clearArrows() { for (const a of arrows) scene.remove(a.m); arrows.length = 0; }

  // Skull Mage: vanish in a puff and pop up a bit further along
  function blink(e, why) {
    fx.puff(at(e, 0.6), 8);
    if (why === 'dodge') { e.x += e.side * rnd(1.4, 2.2); e.z += rnd(-0.4, 0.6); }
    else {
      const H = HOARD(), gx = e.loot ? e.exitX : H.x, gz = e.loot ? e.exitZ : H.z;
      const vx = gx - e.x, vz = gz - e.z, d = Math.hypot(vx, vz) || 1;
      const step = e.loot ? rnd(1.2, 2.2) : Math.min(rnd(1.2, 2.2), Math.max(0, d - H.r - 1.1));
      e.x += vx / d * step + rnd(-0.6, 0.6); e.z += vz / d * step;
    }
    e.x = cx(e.x, 0.3); e.z = cz(e.z, 0.3);
    e.ct = rnd(3.2, 4.8); e.cast = 0; e.m.setCast?.(0);
    e.m.root.position.set(e.x, e.y, e.z);
    fx.puff(at(e, 0.6), 8);
    say(e.x, 'playTeleport');
    hooks.onHit?.(e, at(e, 1.2), 'blink');
  }

  // Boom beetle goes off: everything nearby gets hit, other beetles light up (chain reactions)
  function explode(e, st) {
    if (e.mode === 'boom') return;
    const r = 2.2 * (st.blast || 1);
    e.mode = 'boom';
    let caught = 0;
    for (const o of [...list]) {
      if (o === e || !hittable(o) || o.mode === 'rise') continue;
      if (Math.hypot(o.x - e.x, o.z - e.z) > r + o.T.size) continue;
      if (o.T.bomb || o.type === 'beetle') { if (o.fuseT <= 0 || o.fuseT > 0.3) { o.fuseT = 0.25; sfx.playChain?.(); } continue; }
      o.flash = 1; caught++;
      if (o.frozen) thaw(o);
      hit(o, st, { blast: true });
    }
    if (e.T.bomb && sfx.playKegBoom) say(e.x, 'playKegBoom', 1 + Math.min(0.6, caught * 0.1));
    hooks.onExplode?.(e.x, e.z, r, caught);
    kill(e, 'boom');
  }

  // an event hits an area: kind 'hit' damages, 'push' throws enemies outward, 'freeze' ices them
  function area(x, z, r, kind, st, arg) {
    let n = 0;
    for (const e of [...list]) {
      if (!hittable(e) || (e.mode === 'rise' && kind !== 'push')) continue;
      const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
      if (d > r + e.T.size) continue;
      n++;
      if (kind === 'hit') { e.flash = 1; if (e.frozen) { thaw(e); if (!e.T.boss) { kill(e, 'shatter'); continue; } } hit(e, st, { blast: true }); }
      else if (kind === 'freeze') freeze(e, arg || 5);
      else if (e.mode === 'walk' && !e.T.still) {
        const k = 2.6 * (1 - d / (r + 0.5)) * (e.T.boss ? 0.3 : 1), ux = d ? dx / d : 0, uz = d ? dz / d : -1;
        e.x = cx(e.x + ux * k); e.z = cz(e.z + uz * k);
        if (!e.T.flies && !e.under) e.vy = 6;
        e.panic = 1.4; e.slow = 2; e.side = Math.sign(dx) || 1; e.flash = 0.6;
      }
    }
    return n;
  }

  // the accessory flies off
  function dropHat(e) { if (!e.hat) return; const h = e.hat; e.hat = null; h.traverse(o => { if (o.userData.xr || o.userData.ol) o.visible = false; }); h.updateMatrixWorld(); const p = new THREE.Vector3().setFromMatrixPosition(h.matrixWorld); h.removeFromParent(); hooks.onHatOff?.(h, p); }
  // v8h: a one-stomp kill: a freeze-frame, the skeleton squashes flat in a tenth of a second, then bursts (see 'pancake' in update)
  function pancake(e) {
    dropHat(e);
    e.mode = 'pancake'; e.mt = 0; e.y = 0; e.vy = 0; e.flash = 1; e.m.root.rotation.x = 0;
    say(e.x, 'playCrunch'); hooks.onHit(e, at(e, 0.6), 'oneshot');
  }
  // v8h: what each gem does when it shatters
  function gemTrick(e) {
    if (e.type === 'sapphire') {          // an ice burst freezes everything around it
      for (const o of list) if (o !== e && alive(o) && !o.T.boss && Math.hypot(o.x - e.x, o.z - e.z) < 2.6) freeze(o, 3.5);
      fx.ice?.(at(e, 0.4), 0.8); hooks.onHit(e, at(e, 1), 'sapphire');
    } else if (e.type === 'amethyst') {   // shatters into three little crystal runners, each one pays
      for (let i = 0; i < 3; i++) {
        const a = i / 3 * Math.PI * 2 + rnd(-0.3, 0.3), c = make('shard', cx(e.x + Math.cos(a) * 0.5), cz(e.z + Math.sin(a) * 0.5), 1, 'walk');
        c.vy = 3.2; c.y = 0.05; c.panic = 0.5; c.side = Math.sign(Math.cos(a)) || 1; c.m.root.rotation.y = e.m.root.rotation.y + a;
      }
      hooks.onHit(e, at(e, 1), 'amethyst');
    } else if (e.type === 'emerald') hooks.onHit(e, at(e, 1), 'emerald');
    else if (e.type === 'diamond') hooks.onHit(e, at(e, 1), 'diamond');
  }
  function kill(e, how, tag) {
    e.dead = true; e.hook = false;
    dropLoot(e); dropHat(e);
    if (e.type === 'twin' && e.buddy && list.includes(e.buddy) && alive(e.buddy)) {
      const b = e.buddy;
      if (b.revive) { b.revive = null; hooks.onHit(b, at(b, 0.9), 'pair'); }   // got the second one in time
      else { b.revive = { t: TWIN_REVIVE, x: e.x, z: e.z }; b.buddy = null; hooks.onTwin?.(e.x, e.z, TWIN_REVIVE); }
    } else if (e.type === 'twin' && e.revive) hooks.onHit(e, at(e, 0.9), 'pair');
    if (e.T.gem && how !== 'cross') gemTrick(e);   // v8h
    const p = at(e, 0.3);
    pan(e.x, () => killSound(how, e));
    switch (how) {
      case 'smash': if (e.T.gem) fx.gems?.(p, GEM_COL[e.T.gem], 16); fx.bones(p, e.T.heavy ? 18 : e.T.gem ? 5 : 10, true, e.T.golden); break;
      case 'tiny': fx.bones(p, 4, true); break;
      case 'hound': fx.bones(p, 8, true); break;
      case 'mage': fx.bones(p, 7, true); fx.puff(p, 6); break;
      case 'big': fx.bones(p, 22, true); fx.dirt(e.x, e.z, 18); break;
      case 'crack': fx.bones(p, 5, true); break;
      case 'splat': fx.splat(p, 0.6); break;
      case 'slime': fx.splat(p, e.T.opts?.size || 0.5, 0xff5fb8); break;
      case 'pumpkin': fx.splat(p, 0.9, 0xff8a1f); fx.seeds?.(p); break;
      case 'boss': fx.bones(p, 34, true); fx.dirt(e.x, e.z, 30); break;
      case 'ghost': fx.puff(p, 10); break;
      case 'bat': fx.bones(p, 3, true); fx.puff(p, 4); break;
      case 'mole': fx.dirt(e.x, e.z, 14); fx.puff(p, 4); break;
      case 'hand': fx.bones(p, 6, true); fx.dirt(e.x, e.z, 10); break;
      case 'shatter': fx.ice?.(p, e.T.size); break;
      case 'magma': fx.bones(p, 8, true); fx.dust(e.x, e.z, 0.8); world.impact?.(e.x, e.z, 0.6, 0.6); break;
      case 'mimic': fx.dirt(e.x, e.z, 10); break;
      case 'boom': case 'split': case 'fall': break;
      default: fx.puff(p);
    }
    hooks.onKill(e, at(e, 0.8), how, tag);
    remove(e);
  }
  function killSound(how, e) {
    const size = e.T.boss ? 2 : e.T.heavy ? 1.6 : e.T.size > 0.4 ? 1.1 : e.T.size < 0.26 ? 0.6 : 0.9;
    sfx.playKill?.(size);
    switch (how) {
      case 'smash': sfx.playCrunch?.(e.T.heavy ? 1 : 0.6); break;
      case 'tiny': if (sfx.playBonelingSqueak) sfx.playBonelingSqueak(); else sfx.playCrunch?.(0.3); break;
      case 'hound': sfx.playYelp?.(); sfx.playCrunch?.(0.5); break;
      case 'mage': sfx.playCrunch?.(0.5); break;
      case 'crack': sfx.playHopperCrack?.(); break;
      case 'splat': sfx.playShroomSquish?.(); break;
      case 'slime': sfx.playSlimeSquelch?.(e.T.opts?.size || 0.5); break;
      case 'pumpkin': sfx.playPumpkinSplat?.(); break;
      case 'ghost': if (sfx.playGhostPop) sfx.playGhostPop(); else sfx.playPoof?.(); break;
      case 'bat': sfx.playBatSplat?.(); break;
      case 'mole': sfx.playMoleBonk?.(); break;
      case 'hand': sfx.playCrunch?.(0.5); break;
      case 'shatter': sfx.playIceShatter?.(); break;
      case 'magma': sfx.playCrunch?.(0.9); sfx.playRockCrack?.(); break;
      case 'poof': sfx.playPoof?.(); break;
    }
  }

  // sprinkler: blast everything near the hoard back
  function pushBack(radius, amount) {
    const H = HOARD();
    let n = 0;
    for (const e of list) {
      if (e.mode !== 'walk' || e.T.still) continue;
      const dx = e.x - H.x, dz = e.z - H.z, d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const k = amount * (e.T.boss ? 0.3 : 1) / (d || 1);
      e.x = cx(e.x + dx * k, 0.4); e.z = cz(e.z + dz * k, 0.4);
      if (!e.T.flies) e.vy = 4; e.panic = 1; e.side = Math.sign(dx) || 1; e.flash = 0.5; n++;
    }
    return n;
  }

  function update(dt, t) {
    updateArrows(dt);
    const st = stats(), md = mods();
    updateBalls(dt, st);
    const hs = holes();
    const slowAll = md.slow || 1, magnet = md.magnet || null;
    for (const e of [...list]) {
      const m = e.m;
      if (e.frozen > 0) {   // frozen solid: nothing moves until it thaws
        e.frozen -= dt;
        m.setFlash?.(0.25);
        if (e.frozen <= 0) { thaw(e); fx.puff(at(e, 0.5), 4); }
        setOutline(e, e.frozen > 0 ? 'frozen' : null);
        continue;
      }
      e.mt += dt;
      m.update?.(dt, t);
      if (e.flash > 0) { e.flash = Math.max(0, e.flash - dt * 5); m.setFlash?.(e.flash); }
      if (e.mode === 'rise') {
        const R = e.riseT || e.T.rise || 1, k = Math.min(1, e.mt / R), k0 = Math.max(0, (e.mt - dt) / R);
        if (e.climb) {
          e.y = climbY(k, e.H0);
          const ry = m.root.rotation.y, sx = Math.cos(ry) * 0.28, sz = -Math.sin(ry) * 0.28;
          const past = v => k0 < v && k >= v;
          if (past(0.1)) { fx.dirt(e.x + sx, e.z + sz, 9); say(e.x, 'playDig'); }          // left hand breaks out
          if (past(0.26)) { fx.dirt(e.x - sx, e.z - sz, 9); say(e.x, 'playDig'); }         // then the right
          if (past(0.42)) say(e.x, 'playReassemble');
          if (k > 0.42 && k < 0.8 && ((e.mt * 9) | 0) !== (((e.mt - dt) * 9) | 0)) fx.dirt(e.x + rnd(-0.3, 0.3), e.z + rnd(-0.3, 0.3), 2);
          if (past(0.8)) { fx.dirt(e.x, e.z, 12); fx.dust?.(e.x, e.z, 0.45); }
          if (k < 0.08 && ((e.mt * 10) | 0) !== (((e.mt - dt) * 10) | 0)) fx.dirt(e.x + rnd(-0.2, 0.2), e.z + rnd(-0.2, 0.2), 1);
        } else {
          e.y = -e.T.h * (1 - smooth(k));
          if (((e.mt * 6) | 0) !== (((e.mt - dt) * 6) | 0) && k < 0.9) fx.dirt(e.x + rnd(-0.2, 0.2), e.z + rnd(-0.2, 0.2), 2);
        }
        m.setRise?.(1 - k);
        if (k >= 1) {
          e.mode = 'walk'; e.mt = 0; e.y = 0; m.setRise?.(0, false);
          if (e.type === 'mole') { e.under = true; e.ut = 0; sfx.playDig?.(); }
        }
      } else if (e.mode === 'walk' && e.T.still) {
        // Grabby Hand: pops out, waits, then snatches a vegetable and sinks away
        e.ht += dt;
        m.setEmerge?.(smooth(Math.min(1, e.ht / 0.5)));
        m.setWalk?.(t * 4, 0.5);
        if (e.ht > HAND_WAIT) {
          const g = Math.min(1, (e.ht - HAND_WAIT) / 0.35);
          m.setGrab?.(g);
          if (g >= 1 && !e.stole) { e.stole = true; say(e.x, 'playHandGrab'); hooks.onSteal?.(e, at(e, 0.8)); }
          if (e.ht > HAND_WAIT + 0.9) m.setEmerge?.(Math.max(0, 1 - (e.ht - HAND_WAIT - 0.9) / 0.4));
          if (e.ht > HAND_WAIT + 1.3) { fx.dirt(e.x, e.z, 6); remove(e); continue; }
        }
      } else if (e.mode === 'walk' || e.mode === 'crossing') {
        if (e.panic > 0) e.panic -= dt;
        if (e.slow > 0) e.slow -= dt;
        if (e.hurt > 0) { e.hurt = Math.max(0, e.hurt - dt * 2.5); m.setHurt?.(e.hurt); }
        // sneak toward the hoard (or, carrying loot, run for the edge), weaving side to side
        const H = HOARD();
        const wobA = e.type === 'bat' ? 1.1 : e.type === 'golden' ? 1.4 : e.type === 'hound' ? 2.2 : e.type === 'boneling' ? 0.8 : 0.45;
        const gx = e.loot ? e.exitX : H.x + e.ox * (e.T.boss ? 0.3 : 1), gz = e.loot ? e.exitZ : H.z;
        let vx = gx - e.x, vz = gz - e.z;
        const vl = Math.hypot(vx, vz) || 1; vx /= vl; vz /= vl;
        const wb = Math.sin(t * e.wobF + e.wob) * wobA * clamp(vl / 3, 0.15, 1) * (e.loot ? 0.5 : 1);
        let dx = vx + vz * wb, dz = vz - vx * wb;
        if (e.panic > 0) dx += e.side * 1.6;
        let len = Math.hypot(dx, dz) || 1;
        let sp = e.speed * (CFG.moat && e.hd < 3.2 ? 0.7 : 1) * (1 + 0.18 * e.angry) * (e.panic > 0 ? 2.1 : 1) * (e.slow > 0 ? 0.45 : 1) * (isNight() ? 1.15 : 1) * slowAll;
        if (e.loot) sp *= (e.T.boss ? 1.1 : 1.25) * (st.slowLoot ? 0.65 : 1);
        if (e.type === 'hound' && st.goggles) sp *= 0.7;
        if (e.drumBuff > 0) { e.drumBuff -= dt; sp *= 1.35; }
        e.hd = Math.hypot(e.x - H.x, e.z - H.z);
        if (st.scare && e.hd < 3.4) sp *= 0.7;
        if (!e.T.flies) sp *= slowAt(e.x, e.z);
        if ((e.T.boss || e.T.heavy) && e.hurt > 0.3) sp *= 0.2;
        if (e.follow) {    // v8h: conga line: dance along right behind the one in front
          const f = e.follow;
          if (list.includes(f) && !f.dead && !f.scatter && (f.mode === 'walk' || f.mode === 'crossing' || f.mode === 'rise')) {
            const fa = f.m.root.rotation.y, tx = f.x - Math.sin(fa) * 0.62, tz = f.z - Math.cos(fa) * 0.62;
            dx = tx - e.x; dz = tz - e.z; const dd = Math.hypot(dx, dz); len = dd || 1;
            sp = f.mode === 'rise' ? 0 : Math.min(dd * 2.4, f.speed * 2.2) * slowAll;
          } else { e.follow = null; e.scatter = true; e.panic = 1.4; e.side = Math.random() < 0.5 ? -1 : 1; say(e.x, 'playYelp'); }
        }
        if (e.conga) { e.dance = (e.dance || 0) + dt * 7; m.root.rotation.z = Math.sin(e.dance) * 0.18; e.y = Math.abs(Math.sin(e.dance)) * 0.08; }
        switch (e.type) {
          case 'hopper': {   // moves only while airborne, and can't be stomped up there
            const cyc = 0.78, ground = 0.26, prev = e.hop % cyc;
            e.hop += dt * (e.panic > 0 ? 1.4 : 1);
            const c = e.hop % cyc;
            if (c < ground) { e.airborne = false; e.y = 0; m.setHop?.(c / ground * 0.15); sp = 0; }
            else {
              if (prev < ground) sfx.playHop?.();
              const a = (c - ground) / (cyc - ground);
              e.y = Math.sin(a * Math.PI) * 0.95; e.airborne = e.y > 0.28;
              m.setHop?.(0.15 + a * 0.8); sp *= 2.1;
            }
            break;
          }
          case 'twin': {     // keeps its tether to its buddy, and raises it again if it gets squashed
            const b = e.buddy;
            if (b && list.includes(b) && hittable(b) && e.lead) {
              if (!e.tether) { e.tether = new THREE.Mesh(TETHER_GEO, TETHER_MAT); e.tether.renderOrder = 2; scene.add(e.tether); }
              const ay = Math.max(0, e.y) + 0.85, by = Math.max(0, b.y) + 0.85, dx = b.x - e.x, dy = by - ay, dz = b.z - e.z, L = Math.hypot(dx, dy, dz) || 1;
              e.tether.position.set(e.x, ay, e.z); e.tether.quaternion.setFromUnitVectors(UP, new THREE.Vector3(dx / L, dy / L, dz / L));
              e.tether.scale.set(1 + 0.35 * Math.sin(t * 12), L, 1 + 0.35 * Math.sin(t * 12));
              // stay close to each other
              if (L > 1.6) { e.x += dx / L * dt * 0.4; e.z += dz / L * dt * 0.4; }
              else if (L < 1.05) { e.x -= dx / L * dt * 0.8; e.z -= dz / L * dt * 0.8; b.x += dx / L * dt * 0.8; b.z += dz / L * dt * 0.8; }   // never close enough for one stomp to get both
            } else if (e.tether) { scene.remove(e.tether); e.tether = null; }
            if (e.revive) {
              sp *= 0.25; m.setAngry?.(1);
              e.revive.t -= dt;
              if (e.revive.t <= 0) {
                const n = spawnAt('twin', e.revive.x, e.revive.z, 1, 'rise');
                n.buddy = e; e.buddy = n; e.lead = true; n.lead = false; e.revive = null; m.setAngry?.(0);
                hooks.onTwinBack?.(n);
              }
            }
            break;
          }
          case 'spook': {    // fades between solid and see-through; flickers just before it turns solid
            const was = e.fade; e.ft += dt;
            const c = e.ft % SPOOK_CYCLE, target = c < SPOOK_SOLID ? 0 : 1;
            e.fade += (target - e.fade) * Math.min(1, dt * 6);
            const flick = c > SPOOK_CYCLE - 0.45 && Math.sin(e.ft * 45) > 0;
            const k = e.fade > 0.5 && !flick ? 'ghost' : 'solid';
            if (e.skin !== k) { e.skin = k; skinAll(m, SPOOK[k]); }
            if ((was < 0.5) !== (e.fade < 0.5)) say(e.x, 'playGhostPhase', e.fade >= 0.5 ? 1 : 0);
            break;
          }
          case 'decoy':
            e.life -= dt;
            if (e.life <= 0) { fx.puff(at(e, 0.7), 10); remove(e); continue; }
            break;
          case 'magma': {    // heats up and cools down on a rhythm; flickers just before it gets hot again
            e.heat += dt;
            const c = e.heat % MAGMA_CYCLE;
            magmaSkin(e, c < MAGMA_HOT ? 'hot' : c > MAGMA_CYCLE - 0.5 ? (Math.sin(e.heat * 40) > 0 ? 'warm' : 'cool') : 'cool');
            if (c < MAGMA_HOT && Math.random() < dt * 3) fx.ember?.(at(e, rnd(0.3, 1.1)));
            break;
          }
          case 'ghost': {    // floats, and phases out on a rhythm
            const was = e.fade;
            e.ft += dt;
            const target = e.ft % GHOST_CYCLE < GHOST_SOLID ? 0 : 1;
            e.fade += (target - e.fade) * Math.min(1, dt * 5);
            if ((was < 0.5) !== (e.fade < 0.5)) sfx.playGhostPhase?.(e.fade >= 0.5 ? 1 : 0);
            m.setFade?.(e.fade);
            e.y = 0.25 + 0.12 * Math.sin(t * 2.2 + e.wob);
            break;
          }
          case 'bat': {      // cruises high, swoops down now and then: stomp it while it's low
            e.dv += dt;
            const cyc = st.batnet ? 2.4 : 3.8, low = st.batnet ? 2.0 : 1.3;
            const c = e.dv % cyc, diving = c > cyc - low;
            if (diving && (e.dv - dt) % cyc <= cyc - low) sfx.playBatScreech?.();
            e.dive += ((diving ? 1 : 0) - e.dive) * Math.min(1, dt * 4);
            const want = diving ? 0.3 : 1.55;
            e.y += (want - e.y) * Math.min(1, dt * (diving ? 3.5 : 2.2));
            e.flap += dt * (diving ? 9 : 15);
            if (((e.flap / Math.PI) | 0) !== (((e.flap - dt * 15) / Math.PI) | 0) && Math.random() < 0.3) sfx.playBatFlap?.();
            m.setFlap?.(e.flap); m.setDive?.(e.dive);
            if (diving) sp *= 1.3;
            break;
          }
          case 'mole': {     // tunnels under the field, pops up now and then
            e.ut += dt;
            const cyc = 4.6;
            const surf = e.ut % cyc > cyc - 1.0;
            if (surf && e.under) { e.under = false; sfx.playMolePop?.(); fx.dirt(e.x, e.z, 8); }
            else if (!surf && !e.under) { e.under = true; sfx.playDig?.(); }
            e.burrow += ((e.under ? 1 : 0) - e.burrow) * Math.min(1, dt * 7);
            m.setBurrow?.(e.burrow); m.setDig?.(t * 10);
            if (e.under) {
              e.digT -= dt;
              if (e.digT <= 0) { e.digT = 0.25; fx.dirt(e.x, e.z, 2); if (Math.random() < 0.5) say(e.x, 'playDig'); }
            } else sp *= 0.15;
            break;
          }
          case 'umbrella': {   // v8h: umbrella open (stomps bounce off) ~2.6s, then folds shut ~1.4s
            e.umbT -= dt; const c = e.dress?.canopy;
            if (e.umbT <= 0 && !e.umbBroken) { e.umbOpen = !e.umbOpen; e.umbT = e.umbOpen ? rnd(2.3, 3) : rnd(1.3, 1.6); }
            if (c) { const want = e.umbOpen ? 1 : 0.18; c.scale.x += (want - c.scale.x) * Math.min(1, dt * 10); c.scale.z = c.scale.x; c.scale.y = 0.6 + 0.4 * c.scale.x; }
            break;
          }
          case 'rocket': {   // v8h: lights its rocket pack (shakes and smokes), then blasts straight at the castle
            const X2 = e.dress || {};
            if (e.rk === 'walk') { e.rkT -= dt; if (e.rkT <= 0 && e.hd < 8) { e.rk = 'light'; e.rkT = CFG.defuse ? 2.0 : 1.0; say(e.x, 'playFuse'); } }
            else if (e.rk === 'light') { sp = 0; e.rkT -= dt; m.root.position.x += Math.sin(t * 60) * 0.02; if (Math.random() < dt * 20) fx.puff?.(at(e, 0.5), 1); if (X2.flame) { X2.flame.visible = Math.random() < 0.5; } if (e.rkT <= 0) { e.rk = 'fly'; e.rkT = 1.7; say(e.x, 'playWhoosh'); } }
            else if (e.rk === 'fly') { const H2 = HOARD(); dx = H2.x - e.x; dz = H2.z - e.z; len = Math.hypot(dx, dz) || 1; sp = 3.4; e.rkT -= dt; if (X2.flame) { X2.flame.visible = true; X2.flame.scale.setScalar(0.9 + Math.random() * 0.4); } if (Math.random() < dt * 30) fx.puff?.(at(e, 0.4), 1); if (e.rkT <= 0) { e.rk = 'spent'; e.speed *= 0.8; if (X2.flame) X2.flame.visible = false; fx.puff?.(at(e, 0.6), 5); } }
            break;
          }
          case 'shadow': {   // v8h: flickers into view now and then
            const vis = Math.sin(t * 1.7 + e.wob) > (CFG.tracker ? 0.6 : 0.93); SHADOW_MAT.opacity = CFG.tracker ? 0.38 : 0.16; if (e.dress?.blob) e.dress.blob.scale.setScalar(1 + 0.08 * Math.sin(t * 5));
            m.root.traverse(o => { if (o.isMesh && o.material === SHADOW_MAT) o.visible = true; });
            if (vis !== e.shVis) { e.shVis = vis; e.m.setFlash?.(vis ? 0.6 : 0); }
            break;
          }
          case 'shrinker': {   // v8h: aims its ray gun at the foot (0.9s), then zaps where the foot WAS: move away and it misses
            e.shootT -= dt; const fp = hooks.footPos?.();
            if (e.shootT < 0.9 && fp && e.panic <= 0) {
              if (!e.aimAt) { e.aimAt = { x: fp.x, z: fp.z }; hooks.onShrinkAim?.(e, e.aimAt); }
              sp = 0; e.draw = 1; e.faceX = e.aimAt.x; e.faceZ = e.aimAt.z; if (e.dress?.gem) e.dress.gem.scale.setScalar(1 + 0.6 * (1 - Math.max(0, e.shootT) / 0.9));
              if (e.shootT <= 0) { hooks.onShrinkZap?.(e, e.aimAt); e.aimAt = null; e.draw = 0; e.shootT = rnd(5, 7); if (e.dress?.gem) e.dress.gem.scale.setScalar(1); }
            } else if (e.aimAt) { e.aimAt = null; e.draw = 0; }
            break;
          }
          case 'lodestone': {   // v8h: its magnet flips: blue pushes the foot away, red pulls it in (that's your chance)
            e.polT -= dt; if (e.polT <= 0) { e.pol = -e.pol; e.polT = e.pol > 0 ? rnd(2.2, 2.8) : rnd(2.8, 3.4); say(e.x, 'playZap'); }
            const X3 = e.dress; if (X3?.magArc) X3.magArc.material = e.pol > 0 ? X3.magMats.red : X3.magMats.blue;
            if (X3?.mag) X3.mag.rotation.y += dt * (e.pol > 0 ? 3 : -3);
            break;
          }
          case 'warden': {   // v8h: walks on, but slowly turns its shield to face the foot: get round behind it
            const fp = hooks.footPos?.();
            if (fp) { const want = Math.atan2(fp.x - e.x, fp.z - e.z); let d = Math.atan2(Math.sin(want - e.wa), Math.cos(want - e.wa)); e.wa += clamp(d, -1.15 * dt, 1.15 * dt); }
            e.faceLock = true; e.faceX = e.x + Math.sin(e.wa); e.faceZ = e.z + Math.cos(e.wa);
            e.stepT -= dt; if (e.stepT <= 0) { e.stepT = 0.9; say(e.x, 'playBigStep'); }
            break;
          }
          case 'ringer': {   // v8h: swings its bell (watch it wobble), then GONG: a shockwave that stuns the foot and speeds up every skeleton
            e.bellT -= dt; const b = e.dress?.bell;
            if (e.bellT < 1.1) { sp = 0; if (b) b.rotation.z = Math.sin((1.1 - e.bellT) * 14) * 0.6 * (1.1 - e.bellT); if (!e.warned) { e.warned = true; hooks.onBell?.(e, 'warn'); } }
            if (e.bellT <= 0) {
              e.bellT = e.hp <= e.maxHp / 2 ? rnd(4, 5) : rnd(5.5, 7); e.warned = false; if (b) b.rotation.z = 0;
              for (const o of list) if (o !== e && alive(o) && !o.T.boss) o.drumBuff = 3;
              hooks.onBell?.(e, 'gong');
            }
            break;
          }
          case 'tyrant': {   // v8h MEGA boss: stalks, marks the ground under the foot, slams it (its fist then lies there: stomp it!), rains bones
            const fp = hooks.footPos?.(), rage = e.hp <= e.maxHp / 2, J = m.joints;
            const arms = k => { if (J?.AL?.sh) { J.AL.sh.rotation.x = -2.6 * k; J.AR.sh.rotation.x = -2.6 * k; J.AL.sh.rotation.z = -0.3 * k; J.AR.sh.rotation.z = 0.3 * k; } };
            if (rage && !e.raged) { e.raged = true; e.tp = 'roar'; e.tt = 0; hooks.onTyrant?.(e, 'rage'); }
            e.tt += dt;
            if (e.tp === 'walk') {
              e.draw = 0; e.atkT -= dt; e.stepT -= dt; if (e.stepT <= 0) { e.stepT = 1.15; say(e.x, 'playBigStep'); hooks.onStep?.(e); }
              if (e.atkT <= 0 && fp) {
                e.tt = 0;
                if (Math.random() < (rage ? 0.4 : 0.3)) {
                  const sp2 = [[fp.x, fp.z]]; for (let i = 0; i < (rage ? 9 : 6); i++) sp2.push([rnd(-6, 6), rnd(-4, 3.5)]);
                  e.tp = 'rainwind'; e.windT = 1.0; hooks.onTyrant?.(e, 'rain', { spots: sp2, T: 1.1 });
                } else {
                  e.spots = [[fp.x, fp.z]]; if (rage) e.spots.push([clamp(fp.x + rnd(-2, 2), -6, 6), clamp(fp.z + rnd(-1.8, 1.8), -4, 3.5)]);
                  e.tp = 'wind'; e.windT = rage ? 0.85 : 1.15; hooks.onTyrant?.(e, 'mark', { spots: e.spots, T: e.windT, r: TYR_R });
                }
              }
            } else if (e.tp === 'wind') {
              sp = 0; e.draw = 1; e.faceX = e.spots[0][0]; e.faceZ = e.spots[0][1]; arms(Math.min(1, e.tt / e.windT)); m.root.rotation.x = -0.15 * Math.min(1, e.tt / e.windT);
              if (e.tt >= e.windT) {
                arms(-0.25); m.root.rotation.x = 0.4;
                const [sx, sz] = e.spots[0], dx = sx - e.x, dz = sz - e.z, d = Math.hypot(dx, dz) || 1, k = Math.min(2.0, d) / d;
                e.fistX = e.x + dx * k; e.fistZ = e.z + dz * k;
                e.tp = 'down'; e.tt = 0; e.downT = (rage ? 1.5 : 1.9) + (CFG.fistTime || 0);
                hooks.onTyrant?.(e, 'slam', { spots: e.spots, r: TYR_R }); hooks.onTyrant?.(e, 'fist', { x: e.fistX, z: e.fistZ, T: e.downT });
              }
            } else if (e.tp === 'down') {
              sp = 0; e.draw = 1; arms(-0.25); m.root.rotation.x = 0.4 - 0.05 * Math.sin(e.tt * 6);
              if (e.tt >= e.downT) { e.tp = 'walk'; e.atkT = rage ? rnd(2, 2.8) : rnd(3, 4); m.root.rotation.x = 0; arms(0); hooks.onTyrant?.(e, 'up'); }
            } else if (e.tp === 'rainwind') {
              sp = 0; e.draw = 1; arms(Math.min(1, e.tt / 0.4)); m.root.rotation.x = -0.3 * Math.min(1, e.tt / 0.4);
              if (e.tt >= e.windT + 0.6) { e.tp = 'walk'; e.atkT = rage ? rnd(1.8, 2.6) : rnd(2.6, 3.6); m.root.rotation.x = 0; arms(0); }
            } else if (e.tp === 'roar') {
              sp = 0; e.draw = 1; arms(0.8); m.root.rotation.x = -0.35 + 0.05 * Math.sin(e.tt * 30);
              if (e.tt > 1.7) { e.tp = 'walk'; e.atkT = 1.2; m.root.rotation.x = 0; arms(0); hooks.onSummon?.(e); }
            }
            break;
          }
          case 'grappler': {   // v8h: winds up, throws its hook at the shoe and hangs on, pulling
            const fp = hooks.footPos?.();
            e.grT = (e.grT ?? rnd(1.5, 3)) - dt;
            if (e.hook) { sp = 0; if (fp) { e.faceX = fp.x; e.faceZ = fp.z; e.draw = 1; } m.root.rotation.x = -0.25; if (e.dress?.hook) e.dress.hook.visible = false; break; }
            if (e.dress?.hook) e.dress.hook.visible = true;
            if (fp && e.grT <= 0 && e.panic <= 0 && Math.hypot(fp.x - e.x, fp.z - e.z) < 4.6) {
              e.throwT = (e.throwT || 0) + dt; sp = 0; e.faceX = fp.x; e.faceZ = fp.z; e.draw = 1;
              m.root.rotation.x = -0.2 * Math.min(1, e.throwT / 0.5);
              if (e.throwT >= 0.55) {
                e.throwT = 0; e.grT = rnd(5, 7); e.draw = 0; m.root.rotation.x = 0;
                if (Math.hypot(fp.x - e.x, fp.z - e.z) < 5.5 && Math.random() >= (CFG.hookMiss || 0)) { e.hook = true; hooks.onHooked?.(e); }
                else hooks.onHookMiss?.(e, fp);
              }
            } else { e.throwT = 0; if (e.draw) { e.draw = 0; m.root.rotation.x = 0; } }
            break;
          }
          case 'archer': {  // stops to shoot arrows at the foot: move the foot and it misses!
            e.shootT -= dt;
            const fp = hooks.footPos?.();
            if (e.shootT < 0.9 && fp && !e.loot && e.panic <= 0) {
              const was = e.draw;
              e.draw = Math.min(1, 1 - Math.max(0, e.shootT) / 0.9); m.setDraw?.(e.draw); sp = 0;
              e.faceX = fp.x; e.faceZ = fp.z;
              if (was === 0) say(e.x, 'playBowDraw');
              if (e.shootT <= 0) { shoot(e, fp); e.shootT = rnd(4.5, 6.5); e.draw = 0; m.setDraw?.(0); }
            } else if (e.draw > 0) { e.draw = 0; m.setDraw?.(0); if (e.shootT < 0.9) e.shootT = 1.5; }
            break;
          }
          case 'digger':    // tunnels fast under the lawn, pops out close to the hoard
            if (e.dug === undefined) { e.dug = 1; e.under = true; e.digT = 0; }
            if (e.under) {
              e.burrow = Math.min(1, e.burrow + dt * 4); m.setBurrow?.(e.burrow); m.setDig?.(t * 10);
              sp *= 1.7;
              e.digT -= dt;
              if (e.digT <= 0) { e.digT = 0.22; fx.dirt(e.x, e.z, 2); if (Math.random() < 0.25) say(e.x, 'playShovelDig'); }
              if (e.hd < 2.8 || e.mt > 9) { e.under = false; say(e.x, 'playDiggerPop'); fx.dirt(e.x, e.z, 16); e.flash = 0.6; e.vy = 4; hooks.onHit?.(e, at(e, 1.2), 'pop'); }
            } else if (e.burrow > 0) { e.burrow = Math.max(0, e.burrow - dt * 5); m.setBurrow?.(e.burrow); }
            break;
          case 'balloon':   // floats above the lawn on its balloons
            if (e.balloons > 0) { e.y += (0.25 + 0.3 * e.balloons - e.y) * Math.min(1, dt * 3); e.vy = 0; if (Math.random() < dt * 0.15) say(e.x, 'playBalloonFloat'); }
            break;
          case 'pogo': {    // boing, boing: only stompable near the ground
            const was = e.pogoPh || 0; e.pogoPh = was + dt * 3.4;
            const s = Math.abs(Math.sin(e.pogoPh)); e.y = s * 1.05; e.vy = 0;
            e.m.setPogo?.(clamp(1 - s / 0.3, 0, 1));
            if (Math.floor(was / Math.PI) !== Math.floor(e.pogoPh / Math.PI)) { say(e.x, 'playPogoBoing'); fx.dust?.(e.x, e.z, 0.25); }
            break;
          }
          case 'ninja':
            if (e.dodgeCD > 0) e.dodgeCD -= dt;
            if (e.dodgeT > 0) {
              e.dodgeT -= dt; e.x = clamp(e.x + e.dodgeDir * 4.2 * dt, -W / 2 + 0.5, W / 2 - 0.5);
              e.m.setDodge?.(1 - Math.max(0, e.dodgeT) / 0.35); sp = 0;
              if (e.dodgeT <= 0) { e.m.setDodge?.(0); fx.puff(at(e, 0.5), 4); }
            }
            break;
          case 'drummer':   // drumming speeds up every skeleton around it
            e.m.setDrum?.(t * 7 + e.wob);
            e.bark -= dt; if (e.bark <= 0) { e.bark = 1.1; if (Math.abs(e.x) < 7) say(e.x, 'playDrumBeat'); }
            for (const o of list) if (o !== e && o.mode === 'walk' && Math.hypot(o.x - e.x, o.z - e.z) < 3) o.drumBuff = 0.3;
            break;
          case 'totem':
            e.m.setWobble?.(t + e.wob);
            break;
          case 'barrel':
            if (e.barrel) { e.rollA = (e.rollA || 0) + sp * dt / 0.35; e.m.setRoll?.(e.rollA); }
            break;
          case 'priest':    // keeps its distance and raises fresh bonelings from the ground
            if (e.hd < 4.2) sp *= 0.15;
            e.summonT -= dt;
            if (e.summonT < 1) { e.m.setCast?.(1 - Math.max(0, e.summonT)); sp = 0; }
            if (e.summonT <= 0) {
              e.summonT = rnd(6, 8); e.m.setCast?.(0); say(e.x, 'playPriestRevive');
              const n = list.filter(o => o.type === 'boneling').length < 14 ? 2 : 0;
              for (let i = 0; i < n; i++) { const a = rnd(0, 6.28); spawnAt('boneling', e.x + Math.cos(a) * 0.9, e.z + Math.sin(a) * 0.9 + 0.4, 1, 'rise'); }
              hooks.onHit?.(e, at(e, 1.9), 'summon');
            }
            break;
          case 'cannon': {  // stops and lobs cannonballs at the foot; they also flatten skeletons where they land
            e.shootT -= dt;
            const fp = hooks.footPos?.();
            if (e.shootT < 0.8 && fp && e.panic <= 0) {
              sp = 0; e.faceX = fp.x; e.faceZ = fp.z; e.draw = 1;
              e.m.setAim?.(clamp(1 - e.shootT / 0.8, 0, 1));
              if (e.shootT <= 0) { lob(e, fp); e.shootT = rnd(5, 7); e.m.setFire?.(); e.m.setAim?.(0); e.draw = 0; }
            } else e.draw = 0;
            break;
          }
          case 'frost':
            e.m.setFrost?.(0.5 + 0.5 * Math.sin(t * 3 + e.wob));
            break;
          case 'rider':

            e.bark -= dt;
            if (e.bark <= 0) { e.bark = rnd(1.2, 2.2); say(e.x, 'playGallop'); }
            break;
          case 'bomber':
          case 'beetle':
            if (e.fuseT > 0) {
              e.fuseT -= dt; e.panic = 1;
              m.setFuse?.(clamp(1 - e.fuseT / FUSE, 0.05, 1));
              if (e.fuseT <= 0) { explode(e, st); continue; }
            }
            break;
          case 'mage': {    // charges up, then teleports forward
            e.ct -= dt;
            const CH = st.batnet ? 1.6 : 0.8;
            if (e.ct < CH) {
              const was = e.cast;
              e.cast = Math.min(1, 1 - e.ct / CH); m.setCast?.(e.cast); sp *= 0.2;
              if (was === 0) say(e.x, 'playMageCast');
            }
            if (e.ct <= 0) blink(e, 'forward');
            break;
          }
          case 'hound':     // barks now and then
            e.bark -= dt;
            if (e.bark <= 0) { e.bark = rnd(2.5, 5); e.barkK = 1; say(e.x, 'playBark'); }
            e.barkK = Math.max(0, e.barkK - dt * 4);
            m.setBark?.(e.barkK);
            break;
          case 'pumpkin': { // curls up and rolls every few seconds
            e.rt -= dt;
            if (e.rt <= 0 && e.roll === 0) { e.roll = 0.01; e.rollT = 1.4; say(e.x, 'playRoll'); }
            if (e.roll > 0) {
              e.rollT -= dt;
              e.roll = e.rollT > 0 ? Math.min(1, e.roll + dt * 6) : Math.max(0, e.roll - dt * 6);
              if (e.roll === 0) e.rt = rnd(3.5, 6);
              sp *= 1 + 1.8 * e.roll;
              e.rollA += dt * sp * 4;
              m.setRoll?.(e.roll); m.setRollAngle?.(e.rollA);
            }
            break;
          }
          case 'slime': case 'slime2': case 'slime3':
            m.setJiggle?.(t * 6 + e.wob);
            break;
          case 'mimic':
            m.setChomp?.(0.25 + 0.25 * Math.sin(t * 7 + e.wob) + 0.3 * e.angry / 3);
            break;
          case 'big':       // heavy footsteps
            e.stepT -= dt;
            if (e.stepT <= 0) { e.stepT = 0.9 / Math.max(0.3, sp / e.speed); say(e.x, 'playBigStep'); hooks.onStep?.(e); }
            break;
          case 'titan': {   // glows hot (can't be hurt, geysers erupt around the foot), then cools down (stomp it now!)
            const was = (e.heat % e.cyc) < e.hotT;
            e.heat += dt;
            const c = e.heat % e.cyc, hot = c < e.hotT;
            magmaSkin(e, hot ? 'hot' : c > e.cyc - 0.6 ? (Math.sin(e.heat * 40) > 0 ? 'warm' : 'cool') : 'cool');
            if (hot && !was) hooks.onTitanHeat?.(e);
            if (hot && Math.random() < dt * 8) fx.ember?.(at(e, rnd(0.5, 2.4)));
            if (hot) sp *= 0.6;
            e.stepT -= dt;
            if (e.stepT <= 0) { e.stepT = 1.0; say(e.x, 'playBigStep'); hooks.onStep?.(e); }
            break;
          }
          case 'king':      // raises the scepter and summons bonelings
            e.summonT -= dt;
            if (e.summonT < 1) { e.summon = Math.min(1, 1 - e.summonT); m.setSummon?.(e.summon); sp *= 0.2; }
            if (e.summonT <= 0) {
              e.summonT = 6.5; e.summon = 0; m.setSummon?.(0);
              say(e.x, 'playSummon');
              hooks.onSummon?.(e);
            }
            break;
        }
        if (e.variant === 'haunted' && (e.hauntT -= dt) <= 0) { e.hauntT = 7; say(e.x, 'playSummon'); hooks.onSummon?.(e); }   // v8h
        // the magnet power-up drags everything toward the foot
        if (magnet && !e.T.boss) {
          e.x += (magnet.x - e.x) * Math.min(1, dt * 1.4);
          e.z += (magnet.z - e.z) * Math.min(1, dt * 1.0) - dz / len * sp * dt;
        }
        const xl = e.loot ? W / 2 + 1 : W / 2 - 0.4;
        if (e.gstag > 0) {          // v8h golden stagger: slides back away from the castle, easing out, still facing it
          const k = e.gstag / GOLD_STAG; e.gstag -= dt;
          dx = -e.gax; dz = -e.gaz; len = 1; sp = -3.2 * k * k;                 // negative speed: backwards, keeps facing forward
          m.root.rotation.x = -0.45 * Math.sin(Math.PI * (1 - k));               // leans back, then rights itself
          m.root.rotation.z = 0.22 * Math.sin((1 - k) * 18) * k;                 // a quick wobble that settles
          m.setFlash?.(0.6 * k);
          if (e.gstag <= 0) { e.gstag = 0; e.gdash = GOLD_DASH; m.root.rotation.x = 0; m.root.rotation.z = 0; }
        } else if (e.gdash > 0) {   // ...then sprints, easing back to its normal pace
          e.gdash -= dt; sp *= 1 + 1.1 * Math.max(0, e.gdash / GOLD_DASH);
        }
        e.x = clamp(e.x + dx / len * sp * dt, -xl, xl);
        e.z = clamp(e.z + dz / len * sp * dt, -D2, D2);
        if (e.lootM) { e.lootM.rotation.y += dt * 5; e.lootM.position.y = (e.m.height || e.T.h || 1) + 0.28 + 0.06 * Math.sin(t * 9 + e.wob); }
        const want = (e.draw > 0 || e.faceLock) && e.faceX !== undefined ? Math.atan2(e.faceX - e.x, e.faceZ - e.z) : Math.atan2(dx, dz);   // (golden stagger: dx,dz already point at the castle)
        let diff = want - m.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        m.root.rotation.y += diff * Math.min(1, dt * 6);
        if (e.type !== 'hopper' && !e.T.flies && e.type !== 'pogo' && !(e.type === 'balloon' && e.balloons > 0)) { e.vy -= 18 * dt; e.y = Math.max(0, e.y + e.vy * dt); if (e.y === 0) e.vy = 0; }
        e.phase += dt * sp * 9;
        if (e.type !== 'hopper' && !((e.type === 'mole' || e.T.digger) && e.under) && !(e.type === 'pumpkin' && e.roll > 0.5) && !(e.draw > 0)) m.setWalk(e.phase, 1);
        m.setPanic(Math.max(0, Math.min(1, e.panic * 2)));
        m.setAngry(e.elite ? 1 : Math.min(1, e.angry * 0.4 + (isNight() ? 0.6 : 0)));
        // walked into a sinkhole
        if (e.mode === 'walk' && !e.T.flies && !e.T.boss && e.y < 0.3) {
          for (const h of hs) if (Math.hypot(e.x - h.x, e.z - h.z) < h.r) { e.mode = 'fall'; e.mt = 0; e.hx = h.x; e.hz = h.z; hooks.onFall?.(e); break; }
          if (e.mode === 'fall') continue;
        }
        if (e.fenceCD > 0) e.fenceCD -= dt;
        if (e.mode === 'walk' && !e.loot) {
          const hd = Math.hypot(e.x - H.x, e.z - H.z);
          // the garden fence bounces thieves away from the hoard
          if (hd < H.r + 1.2 && e.fenceCD <= 0 && !e.T.golden && !e.T.gem && hooks.onReachLine?.(e)) {
            const ux = (e.x - H.x) / (hd || 1), uz = (e.z - H.z) / (hd || 1);
            e.x += ux * 1.1; e.z += uz * 1.1; if (!e.T.flies) e.vy = 5; e.panic = 1.2; e.side = Math.sign(ux) || 1; e.flash = 0.6; e.fenceCD = 2;
          } else if (hd < H.r + Math.min(0.45, e.T.size) + 0.05) {
            if (e.type === 'beetle' || e.T.bomb) { e.mode = 'crossing'; hooks.onHomeHit?.(e, 1); explode(e, st); continue; }
            if (e.T.gem) { fx.puff(at(e, 0.6), 6); fx.gems?.(at(e, 0.8), GEM_COL[e.T.gem], 6); hooks.onHit(e, at(e, 1), 'gemaway'); remove(e); continue; }   // v8h: gems slip away, they never bash
            startAttack(e);
          }
        }
        if (!world.onField(e.x, e.z)) {
          if (e.loot) { hooks.onEscape?.(e, at(e, 1), e.loot); say(e.x, 'playLootLost'); }
          e.mode = 'crossed'; e.mt = 0; e.vy = 3.5;
        }
      } else if (e.mode === 'pancake') {
        const k = Math.min(1, e.mt / 0.1), o = k * k;
        m.root.scale.set(1 + 0.85 * o, Math.max(0.1, 1 - 0.88 * o), 1 + 0.85 * o);
        m.setFlash?.(1 - k * 0.5);
        if (e.mt >= 0.1) {
          const p = at(e, 0.25);
          fx.bones(p, 12, true);                                   // a ring of bones
          if (fx.piece && m.joints?.head) {                        // the skull pops off and spins away
            const sk = m.joints.head.clone(true); sk.traverse(o2 => { if (o2.userData.xr || o2.userData.ol) o2.visible = false; });
            sk.scale.setScalar(1.1); fx.piece(sk, at(e, 0.9));
          }
          fx.puff(p, 3);
          m.root.scale.set(1, 1, 1);
          kill(e, 'smash', 'oneshot'); continue;
        }
        m.root.position.set(e.x, e.y, e.z); continue;
      } else if (e.mode === 'attack') {
        // v7: rears back, then bashes the castle (stomp it during the wind-up to stop it!)
        // v8h: longer wind-ups, longest for the tiny ones, so there is time to stomp them first
        const W0 = (e.T.boss ? 1.7 : TINY_WIND.has(e.type) ? 2.0 : e.T.heavy ? 1.5 : 1.35) * (st.windup || 1), k = Math.min(1, e.mt / W0);
        m.setAngry(1); m.setWalk?.(e.phase, 0);
        e.flash = Math.max(e.flash, k > 0.5 ? 0.35 * (0.5 + 0.5 * Math.sin(e.mt * 30)) : 0);
        m.root.rotation.x = -0.4 * Math.sin(k * Math.PI / 2);
        if (e.mt >= W0) {
          m.root.rotation.x = 0.55;
          const H2 = HOARD();
          fx.bones(at(e, 0.5), e.T.heavy || e.T.boss ? 12 : 6, true); fx.puff(at(e, 0.5), 5);
          hooks.onHomeHit?.(e, e.T.boss ? 2 : 1, new THREE.Vector3(H2.x, 1, H2.z));
          e.mode = 'gone'; remove(e); continue;
        }
      } else if (e.mode === 'down') {
        // skeleton heap: collapses fast, twitches, then pulls itself back together
        const k = e.mt < 0.15 ? e.mt / 0.15 : e.mt < DOWN_TIME ? 1 : Math.max(0, 1 - (e.mt - DOWN_TIME) / 0.35);
        m.setCollapsed(k);
        if (e.mt > DOWN_TIME - 1 && e.mt < DOWN_TIME) {
          m.setFlail(e.mt);
          if (((e.mt * 3) | 0) !== (((e.mt - dt) * 3) | 0)) sfx.playRattle?.();
        }
        if (e.mt >= DOWN_TIME && e.mt - dt < DOWN_TIME) sfx.playReassemble?.();
        if (e.mt > DOWN_TIME + 0.35) { e.mode = 'walk'; e.mt = 0; e.angry++; m.setCollapsed(0); m.setFlail(null); }
      } else if (e.mode === 'flung') {
        e.x = cx(e.x + e.fvx * dt, 0.2); e.z = cz(e.z + e.fvz * dt, 0.2);
        e.vy -= 18 * dt; e.y += e.vy * dt;
        { const k = Math.min(1, e.mt / FLING_T);
          if (e.tumble && !e.bounced) m.root.rotation.x = -e.tumble * Math.PI * 2 * (1 - (1 - k) ** 2);   // a big kick: a full backflip
          else m.root.rotation.x = -Math.sin(k * Math.PI) * (e.bounced ? 0.25 : 0.55); }                  // leans back, then rights itself
        m.setPanic(1); m.setWalk?.(t * 12, 0.6);
        if (e.y <= 0 && e.mt > 0.15) {
          if (!e.bounced) {   // first landing: a little bounce and a skid, kicking up dirt
            e.bounced = true; e.y = 0; e.vy = 2.4; e.fvx *= 0.3; e.fvz *= 0.3; e.mt = 0.0001; m.root.rotation.x = 0;
            fx.dirt(e.x, e.z, 6); fx.puff?.(at(e, 0.1), 2); say(e.x, 'playBoneHit');
          } else {
            e.y = 0; e.vy = 0; m.root.rotation.x = 0; e.mode = 'walk'; e.mt = 0; e.slow = 0.7; e.flash = 0.3; e.panic = 0.25;
            fx.dirt(e.x, e.z, 3);
          }
        }
      } else if (e.mode === 'stun') {
        // mole knocked out on its back, then it digs back in
        m.setCollapsed(Math.min(1, e.mt / 0.2) * (e.mt < STUN_TIME ? 1 : Math.max(0, 1 - (e.mt - STUN_TIME) / 0.3)));
        m.setFlail(e.mt);
        if (e.mt > STUN_TIME + 0.3) { e.mode = 'walk'; e.mt = 0; e.angry++; m.setCollapsed(0); m.setFlail(null); e.under = true; e.ut = 0; sfx.playDig?.(); }
      } else if (e.mode === 'dead') {
        // mimic flops open, spilling its coins, then poof
        m.setCollapsed(Math.min(1, e.mt / 0.3));
        m.setFlail?.(e.mt);
        if (e.mt > 0.8) { kill(e, 'mimic'); continue; }
      } else if (e.mode === 'squash') {
        // squashed flat like a pancake, then pops into two smaller ones
        const k = Math.min(1, e.mt / 0.08);
        if (m.setSquash) m.setSquash(k); else m.root.scale.set(1 + 0.4 * k, 1 - 0.75 * k, 1 + 0.4 * k);
        if (e.mt > 0.3) {
          if (e.type === 'shroom') sfx.playSplit?.(); else say(e.x, 'playSlimeSplit');
          fx.splat(at(e, 0.2), 1, e.type === 'shroom' ? undefined : 0xff5fb8);
          for (const s of [-1, 1]) {
            const c = make(e.T.split, cx(e.x + s * 0.45), e.z - 0.1, 1, 'walk');
            c.vy = 5; c.y = 0.1; c.panic = 0.5; c.side = s; c.speed = Math.max(c.speed, e.speed * 1.3);
          }
          kill(e, 'split');
          continue;
        }
      } else if (e.mode === 'bigdown') {
        // Big Bones crashes into a heap, then two bonelings burst out of it
        m.setCollapsed(Math.min(1, e.mt / 0.35));
        m.setFlail(e.mt);
        if (e.mt > 0.6) {
          for (const s of [-1, 1]) { const c = spawnAt('boneling', e.x + s * 0.4, e.z, 1, 'walk'); c.vy = 6; c.panic = 0.7; c.side = s; }
          hooks.onSplitBig?.(e);
          kill(e, 'big');
          continue;
        }
      } else if (e.mode === 'fall') {
        // tumbling down a sinkhole
        const k = Math.min(1, e.mt / 0.7);
        e.x += (e.hx - e.x) * Math.min(1, dt * 8); e.z += (e.hz - e.z) * Math.min(1, dt * 8);
        e.y = -2.2 * k * k;
        m.root.rotation.y += dt * 14;
        m.root.scale.setScalar(1 - 0.6 * k);
        m.setPanic(1);
        if (e.mt > 0.75) { kill(e, 'fall'); continue; }
      } else if (e.mode === 'bossdown') {
        // the boss topples into a huge heap, then bursts
        m.setCollapsed(Math.min(1, e.mt / 0.5));
        m.setFlail(e.mt);
        if (e.mt > 1.0) { kill(e, 'boss'); continue; }
      } else if (e.mode === 'crossed') {
        // jumped off the edge of the table (with the loot, the rascal)
        e.vy -= 18 * dt; e.y += e.vy * dt; e.x += (Math.sign(e.x) || 1) * 1.4 * dt;
        m.root.rotation.x += dt * 2.5;
        if (e.y < -14) { remove(e); continue; }
      }
      m.root.position.set(e.x, e.y, e.z);
      setOutline(e, e.frozen > 0 ? 'frozen' : e.mode === 'attack' ? 'attack' : null);   // v8h
    }
  }

  function setShadowDetail(full) { if (SHADOW_FULL === full) return; SHADOW_FULL = full; for (const e of list) shadowify(e.m); }
  return {
    setShadowDetail,
    spawn, spawnAt, conga, setXray, stomp, update, pushBack, area, list, freeze,
    // v8f: one ordinary hit (castle archers): counts like a stomp, so a skeleton gets knocked back / flat / smashed
    poke(e, st) { if (!hittable(e) || e.mode === 'rise' || e.mode === 'flung' || e.under) return false; e.flash = 1; if (e.frozen) { thaw(e); if (!e.T.boss) { kill(e, 'shatter'); return true; } } hit(e, st, {}); return true; },
    configure(st) { CFG = st || {}; },
    magnets() { return list.filter(e => e.type === 'lodestone' && e.mode === 'walk' && alive(e)); },   // v8h
    knockDown(e) { if (alive(e) && e.mode === 'walk') { e.hook = false; fling(e); e.flash = 0.6; } },   // v8h: thrown off the shoe
    strike(e, st) { if (hittable(e) && e.mode !== 'rise') { e.flash = 1; if (e.frozen) { thaw(e); if (!e.T.boss) { kill(e, 'shatter'); return true; } } hit(e, st, { blast: true }); return true; } return false; },
    get alive() { return list.filter(alive).length; },
    // who is closest to stealing (thieves already carrying loot first)
    threats() { return list.filter(e => e.mode === 'walk' && !e.T.still).sort((a, b) => (a.hd - (a.loot ? 9 : 0)) - (b.hd - (b.loot ? 9 : 0))); },

    get boss() { return list.find(e => e.T.boss && alive(e)) || null; },
    clear() { for (const e of [...list]) remove(e); clearArrows(); clearBalls(); },
    // the run is over: every enemy crumbles into a little puff of bones, one after another
    crumbleAll() {
      clearArrows(); clearBalls();

      const all = [...list];

      all.forEach((e, i) => {
        e.mode = 'gone'; e.loot = 0;
        setTimeout(() => {
          if (!list.includes(e)) return;
          const p = at(e, 0.4);
          fx.bones(p, e.T.heavy || e.T.boss ? 10 : 5, true); fx.puff(p, 5);
          if (i % 3 === 0) pan(e.x, () => sfx.playPoof?.());
          remove(e);
        }, 120 + i * 70);
      });
    },

    nearest(x, z) {
      let best = null, bd = 1e9;
      for (const e of list) { if (!['walk', 'down', 'stun'].includes(e.mode)) continue; const d = Math.hypot(e.x - x, e.z - z) + e.hd * 0.3 - (e.loot ? 2 : 0); if (d < bd) { bd = d; best = e; } }
      return best;
    },
  };
}
