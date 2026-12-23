// Bonestomp: guard the treasure. Toy skeletons and their weird friends climb out of the graves,
// grab loot from your hoard and run for the edge of the table. The giant foot stomps on its own.
// The foot tires over time; when it lies down, spend coins in the skill tree.
import './font.js';
import * as THREE from 'three';
import * as sfx from './sfx.js';
import * as WORLD from './world.js';
import { makeBubble, KINDS, BUBBLE_R } from './bubble.js';
const { buildWorld, W, D, LINE_Z } = WORLD;
const HOARD = () => world?.hoard || WORLD.HOARD || { x: 0, z: 0, r: 1.3 };
import { createFoot } from './models/foot.js';
import { createEnemies, loadModels } from './enemies.js';
import { stats, renderTree, normalizeOwned } from './tree.js';
import { createGround } from './ground.js';
import { createEvents } from './events.js';
import { createPost, createSky } from './post.js';
import * as IC from './icons.js';
import { createOnline } from './online.js';
const HUD_ICONS = IC.HUD_ICONS || {};
const icon = (group, k) => (IC[group] && IC[group][k]) || '';

const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
const clamp = THREE.MathUtils.clamp;
const smooth = t => t * t * (3 - 2 * t);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const call = (name, ...a) => { const f = sfx[name]; if (typeof f === 'function') { try { f(...a); } catch (err) { console.warn(err); } } };
// play a sound panned to where it happens on the field
const callAt = (x, name, ...a) => (sfx.withPan ? sfx.withPan(clamp(x / 8, -1, 1), () => call(name, ...a)) : call(name, ...a));

// ---------------------------------------------------------------- save
const SAVE_KEY = 'bonestomp-garden';
const DEFAULT = { coins: 0, owned: { bare: 1 }, bestWave: 0, kills: 0, runs: 0, trophies: {}, stat: {}, book: {} };
// v8f: trophies: long-term goals that are never lost; each pays a one-time coin bonus
const TROPHIES = [
  ['first', '🦴', 'First stomp', 'Squash your first skeleton', 10],
  ['w5', '🚩', 'Wave 5', 'Reach wave 5', 25],
  ['w10', '🏁', 'Wave 10', 'Reach wave 10', 60],
  ['w20', '🏆', 'Wave 20', 'Reach wave 20', 150],
  ['w30', '⭐', 'Wave 30', 'Reach wave 30', 300],
  ['k500', '💀', 'Bone collector', 'Squash 500 skeletons in total', 80],
  ['k2500', '⛰️', 'Bone mountain', 'Squash 2,500 skeletons in total', 250],
  ['c10', '🔥', 'Combo ×10', 'Reach a ×10 combo', 40],
  ['c25', '💥', 'Combo ×25', 'Reach a ×25 combo', 120],
  ['brute', '🛡️', 'Brute force', 'Beat the Bone Brute', 80],
  ['king', '👑', 'Regicide', 'Beat the Skeleton King', 150],
  ['titan', '🌋', 'Cooled off', 'Beat the Magma Titan', 250],
  ['tyrant', '💀', 'Tyrant slayer', 'Beat the Skeleton Tyrant, the mega boss', 400],
  ['hats', '🎩', 'Hat trick', 'Knock 25 hats off skeletons', 40],
  ['pairs', '💜', 'Double trouble', 'Squash both Bone Buddies 5 times', 60],
  ['bounty', '🎯', 'Wanted', 'Claim 5 bounties', 60],
  ['lure', '⛲', 'Geyser lure', 'Catch 3 skeletons in one geyser', 50],
  ['seal', '⛓️', 'Grave keeper', 'Seal 10 graves (stomp an empty grave 3 times)', 50],
  ['conga', '💃', 'Party pooper', 'Squash a whole conga line', 60],
].map(([id, ico, name, desc, coins]) => ({ id, ico, name, desc, coins }));
const TROPHY_BY = Object.fromEntries(TROPHIES.map(t => [t.id, t]));
function stat(k, n = 1) { save.stat[k] = (save.stat[k] || 0) + n; return save.stat[k]; }
function trophy(id) {
  const t = TROPHY_BY[id];
  if (!t || save.trophies[id]) return;
  save.trophies[id] = 1; save.coins += t.coins; persist();
  setTimeout(() => { banner(`Trophy: ${t.name}!`, `${t.desc} · +${t.coins} coins`, 'gold', `<span class="trico">${t.ico}</span>`); call('playJackpot'); }, 900);
}
let save = structuredClone(DEFAULT);
function loadSave(data) {
  let s = data?.save;
  if (!s) { try { s = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { s = null; } }
  save = structuredClone(DEFAULT);
  if (s && typeof s === 'object') {
    for (const k of ['coins', 'bestWave', 'kills', 'runs']) if (Number.isFinite(s[k])) save[k] = s[k];
    save.owned = normalizeOwned(s.owned);
    // v8c: where you carry on after your foot gave out: { wave, hpLost } (castle HP already gone)
    if (s.camp && Number.isFinite(s.camp.wave) && s.camp.wave >= 1) save.camp = { wave: Math.floor(s.camp.wave), lost: Math.max(0, s.camp.lost | 0) };
    // v8f: trophies and the counters behind them survive everything, even a fallen castle
    if (s.trophies && typeof s.trophies === 'object') for (const k in s.trophies) if (TROPHY_BY[k]) save.trophies[k] = 1;
    if (s.book && typeof s.book === 'object') for (const k in s.book) save.book[k] = 1;   // v8f: skeletons you've met (the Skeleton book)
    if (s.stat && typeof s.stat === 'object') for (const k in s.stat) if (Number.isFinite(s.stat[k])) save.stat[k] = s.stat[k];
  }
}
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* no storage */ } }
let st = stats(save.owned);

// ---------------------------------------------------------------- renderer + camera
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 150);
const camTarget = new THREE.Vector3(0, -0.4, 0.6), camBase = new THREE.Vector3();
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  const half = THREE.MathUtils.degToRad(30 / 2);
  // v8b: frame the playable field (where the skeletons walk), not the whole island with its lava round it
  const P = WORLD.PLAY || { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 };
  const fitW = (P.x1 - P.x0) * (camera.aspect < 0.8 ? 0.93 : 0.98), fitD = (P.z1 - P.z0) * 0.56;
  const d = Math.max((fitW / 2) / (Math.tan(half) * camera.aspect), fitD / Math.tan(half));
  // v8f: on tall phone screens look down more steeply, so the field fills more of the height
  const tall = clamp((0.8 - camera.aspect) / 0.35, 0, 1);
  camBase.copy(camTarget).add(new THREE.Vector3(0, 0.72 + 0.3 * tall, 0.69 - 0.27 * tall).normalize().multiplyScalar(d));
  camera.position.copy(camBase);
  camera.lookAt(camTarget);
  camera.updateProjectionMatrix();
  post?.resize();
}
let post = null;
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- canvas textures
function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const TEX = {
  blob: canvasTex(128, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(20,40,10,.55)'); r.addColorStop(0.6, 'rgba(20,40,10,.3)'); r.addColorStop(1, 'rgba(20,40,10,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); }),
  star: canvasTex(128, (g, s) => {
    g.translate(s / 2, s / 2); g.beginPath();
    for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2, r = (i % 2 ? 0.22 : 0.48) * s * (i % 4 === 0 ? 1 : 0.85); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fillStyle = '#fff7c2'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#ffb92e'; g.stroke();
  }),
  // v8b: soft light for the impact flash (replaces the old cartoon starburst)
  glow: canvasTex(128, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(255,236,200,.5)'); r.addColorStop(0.25, 'rgba(255,220,170,.3)'); r.addColorStop(0.55, 'rgba(255,200,140,.1)'); r.addColorStop(1, 'rgba(255,190,120,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); }),
  ring: canvasTex(128, (g, s) => { g.lineWidth = 9; g.strokeStyle = '#fff'; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2); g.stroke(); }),
};

// ---------------------------------------------------------------- the foot
let foot = null;
const YAW = 2.45;   // toes toward the viewer and a little to the side
const shadowBlob = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: TEX.blob, transparent: true, depthWrite: false }));
shadowBlob.rotation.x = -Math.PI / 2; shadowBlob.renderOrder = 2;
const ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: TEX.ring, transparent: true, depthWrite: false, opacity: 0.6 }));
const RING_MAT = new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0 }, uCol: { value: new THREE.Color(0xffffff) }, uA: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uK; uniform vec3 uCol; uniform float uA; varying vec2 vUv;
  void main() {
    float d = length(vUv * 2.0 - 1.0);
    float e = 1.0 - pow(1.0 - uK, 3.0);
    float R = 0.1 + 0.88 * e;                         // leading edge
    float w = mix(0.13, 0.018, pow(uK, 0.6));          // band: chunky, then a hairline
    float aa = fwidth(d) * 1.1;
    float band = smoothstep(R - w - aa, R - w + aa, d) * (1.0 - smoothstep(R - aa, R + aa, d));
    float lip = smoothstep(R - aa, R, d) * (1.0 - smoothstep(R + 0.012, R + 0.012 + aa, d));   // a thin dark outline just outside
    float hot = smoothstep(R - w * 0.5, R - w * 0.15, d);   // the white-hot front of the band
    vec3 col = mix(uCol, vec3(1.0), hot * 0.7);
    float fade = 1.0 - uK * uK;
    float flash = (1.0 - smoothstep(0.0, 0.18, uK)) * (1.0 - smoothstep(0.0, R, d)) * 0.4;
    vec3 outC = mix(col, uCol * 0.35, lip);
    float a = max(band * (0.55 + 0.45 * hot), lip * 0.5) * fade + flash;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(outC, vec3(1.0), flash), min(1.0, a) * uA);
  }`,
  transparent: true, depthWrite: false,
});
ring.rotation.x = -Math.PI / 2; ring.renderOrder = 3;
scene.add(shadowBlob, ring);

// ---------------------------------------------------------------- particles
const parts = [];
let world = null;
const plastic = new THREE.MeshPhysicalMaterial({ color: 0xfff3dc, roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.2 });
const GEO = {
  ringPlane: new THREE.PlaneGeometry(2, 2),
  shaft: new THREE.CapsuleGeometry(0.035, 0.28, 3, 8), knob: new THREE.SphereGeometry(0.06, 10, 8),
  coin: new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20), chip: new THREE.IcosahedronGeometry(0.07, 0), puff: new THREE.SphereGeometry(0.22, 10, 8),
  blob: new THREE.SphereGeometry(0.1, 10, 8), drop: new THREE.SphereGeometry(0.06, 8, 6),
  splinter: new THREE.BoxGeometry(0.035, 0.035, 0.13),
};
GEO.coin.rotateX(Math.PI / 2);
const MAT = {
  coin: new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 0.9, roughness: 0.25, emissive: 0x5a3a00, emissiveIntensity: 0.3 }),
  soil: new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.85 }),
  dust: new THREE.MeshStandardMaterial({ color: 0xc9e88f, roughness: 1 }),
  puff: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.85 }),
  goo: new THREE.MeshPhysicalMaterial({ color: 0xff9a3d, roughness: 0.3, clearcoat: 0.8 }),
  water: new THREE.MeshPhysicalMaterial({ color: 0x8fd8ff, roughness: 0.1, transmission: 0, transparent: true, opacity: 0.8 }),
  seed: new THREE.MeshStandardMaterial({ color: 0xfff1c8, roughness: 0.5 }),
  ice: new THREE.MeshPhysicalMaterial({ color: 0xcff0ff, roughness: 0.05, clearcoat: 1, emissive: 0x3a7a9a, emissiveIntensity: 0.3, flatShading: true }),
  snow: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x6fae3c, roughness: 0.7 }),
  fire: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb03a).multiplyScalar(2.2), transparent: true, opacity: 0.95, toneMapped: false }),
  smoke: new THREE.MeshStandardMaterial({ color: 0x6b6470, roughness: 1, transparent: true, opacity: 0.8 }),
  spark: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe27a).multiplyScalar(2.5), toneMapped: false }),
  lava: new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff5a00, emissiveIntensity: 2.2, roughness: 0.4 }),
  bolt: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfffbd0).multiplyScalar(4), toneMapped: false }),
  splinter: new THREE.MeshStandardMaterial({ color: 0xf4ead6, roughness: 0.5 }),
  grit: new THREE.MeshStandardMaterial({ color: 0x5a4f48, roughness: 0.9 }),
};
function bonePiece() {
  const g = new THREE.Group();
  const s = new THREE.Mesh(GEO.shaft, plastic); s.rotation.x = Math.PI / 2; g.add(s);
  [-0.17, 0.17].forEach(z => [-0.035, 0.035].forEach(x => { const k = new THREE.Mesh(GEO.knob, plastic); k.position.set(x, 0, z); g.add(k); }));
  return g;
}
// a little toy skull that pops off and tumbles away when a skeleton is smashed
const SKULL_GEO = { head: new THREE.SphereGeometry(0.13, 18, 14), jaw: new THREE.BoxGeometry(0.15, 0.07, 0.12), eye: new THREE.SphereGeometry(0.035, 10, 8) };
const SKULL_EYE = new THREE.MeshBasicMaterial({ color: 0x1a1420 });
function skullPiece(gold) {
  const g = new THREE.Group(), m = gold ? new THREE.MeshPhysicalMaterial({ color: 0xffcc33, metalness: 0.85, roughness: 0.22, clearcoat: 1, emissive: 0x6a4300, emissiveIntensity: 0.35 }) : plastic;
  const h = new THREE.Mesh(SKULL_GEO.head, m); h.scale.set(1, 0.95, 1.05); g.add(h);
  const j = new THREE.Mesh(SKULL_GEO.jaw, m); j.position.set(0, -0.1, 0.03); g.add(j);
  for (const x of [-0.05, 0.05]) { const e = new THREE.Mesh(SKULL_GEO.eye, SKULL_EYE); e.position.set(x, 0.0, 0.11); e.scale.set(1, 1.2, 0.6); g.add(e); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
const MAX_PARTS = 280;
function addPart(obj, p, v, o = {}) {
  if (parts.length >= MAX_PARTS) {   // drop the oldest settled piece
    const i = parts.findIndex(q => q.life > 0.5);
    const q = parts.splice(i >= 0 ? i : 0, 1)[0]; scene.remove(q.obj);
  }
  obj.position.copy(p);
  obj.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
  if (o.shadow !== false) obj.traverse(m => { m.castShadow = true; });
  scene.add(obj);
  parts.push({ obj, v, spin: o.spin ?? new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)), life: 0, settle: o.settle ?? 1,
    base: obj.scale.x, grav: o.grav ?? 20, half: o.half ?? 0.05, bounce: o.bounce ?? 0.35, grow: o.grow, sprite: o.sprite, ringK: o.ring, onLand: o.onLand });
}
function updateParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i], o = p.obj;
    p.life += dt;
    if (p.sprite) {   // impact star: pop big, then shrink away
      const k = p.life / p.settle;
      if (k >= 1) { scene.remove(o); parts.splice(i, 1); continue; }
      o.scale.setScalar(p.base * (0.55 + 0.65 * (1 - (1 - k) ** 3)));     // flash: blooms out fast and fades
      o.material.opacity = (1 - k) * (1 - k);
      continue;
    }
    if (p.ringK) {    // shockwave ring along the ground (the shader does the growing)
      const k = p.life / p.settle;
      if (k >= 1) { scene.remove(o); o.material.dispose(); parts.splice(i, 1); continue; }
      o.material.uniforms.uK.value = k;
      continue;
    }
    p.v.y -= p.grav * dt;
    o.position.addScaledVector(p.v, dt);
    o.rotation.x += p.spin.x * dt; o.rotation.y += p.spin.y * dt; o.rotation.z += p.spin.z * dt;
    const floor = (world?.onField(o.position.x, o.position.z) ? 0 : -60) + p.half;
    if (o.position.y < floor && p.v.y < 0 && floor - o.position.y < 0.5) {
      o.position.y = floor; p.v.y *= -p.bounce; p.v.x *= 0.55; p.v.z *= 0.55; p.spin.multiplyScalar(0.4);
      if (p.onLand && Math.abs(p.v.y) > 1.2) p.onLand();
      if (Math.abs(p.v.y) < 0.6) { p.v.y = 0; p.spin.set(0, 0, 0); }
    }
    if (p.grow) { o.scale.setScalar(p.base * (1 + p.life * p.grow)); o.material.opacity = Math.max(0, 0.85 - p.life * 1.6); }
    if (p.life > p.settle) {
      const s = 1 - (p.life - p.settle) / 0.35;
      if (s <= 0) { scene.remove(o); parts.splice(i, 1); continue; }
      o.scale.setScalar(p.base * s);
    }
  }
}
let boneClicks = 0;
const fx = {
  bones(pos, n, smash, gold) {
    if (smash && n >= 4) addPart(skullPiece(gold), pos.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3(rnd(-1.4, 1.4), rnd(6.5, 8.5), rnd(-1.2, 0.6)),
      { settle: rnd(3, 5), half: 0.12, onLand: () => call('playBoneHit') });

    for (let i = 0; i < n; i++) addPart(bonePiece(), pos.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(0, 0.4), rnd(-0.3, 0.3))),
      new THREE.Vector3(rnd(-1.8, 1.8) * (smash ? 1.9 : 1), rnd(1.5, smash ? 6.5 : 3.5), rnd(-1.8, 1.8) * (smash ? 1.9 : 1)),
      { settle: rnd(2.5, 4.5), half: 0.06, onLand: () => { if (boneClicks++ % 3 === 0) call('playBoneHit'); } });
  },
  dirt(x, z, n = 10) {
    for (let i = 0; i < n; i++) addPart(new THREE.Mesh(GEO.chip, MAT.soil), new THREE.Vector3(x + rnd(-0.15, 0.15), 0.1, z + rnd(-0.15, 0.15)),
      new THREE.Vector3(rnd(-1.6, 1.6), rnd(2, 4.5), rnd(-1.6, 1.6)), { settle: rnd(0.4, 0.9), shadow: false });
  },
  dust(x, z, r) {
    const n = 10 + r * 10;
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, v = rnd(2.2, 3.8);
      addPart(new THREE.Mesh(GEO.chip, MAT.dust), new THREE.Vector3(x + Math.cos(a) * r * 0.8, 0.08, z + Math.sin(a) * r * 0.8),
        new THREE.Vector3(Math.cos(a) * v, rnd(0.6, 1.8), Math.sin(a) * v), { settle: rnd(0.15, 0.35), grav: 6, bounce: 0.1, shadow: false });
    }
  },
  // v8f: a glowing ember floating up off something hot (Magma Bones, burned foot)
  ember(pos, n = 1) {
    MAT.ember ||= new THREE.MeshBasicMaterial({ color: 0xffa31f });
    for (let i = 0; i < n; i++) addPart(new THREE.Mesh(GEO.chip, MAT.ember), pos.clone().add(new THREE.Vector3(rnd(-0.15, 0.15), 0, rnd(-0.15, 0.15))),
      new THREE.Vector3(rnd(-0.3, 0.3), rnd(0.8, 1.6), rnd(-0.3, 0.3)), { settle: rnd(0.5, 0.9), grav: -0.5, shadow: false });
  },
  puff(pos, n = 7) {
    for (let i = 0; i < n; i++) addPart(new THREE.Mesh(GEO.puff, MAT.puff.clone()), pos.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(0, 0.3), rnd(-0.3, 0.3))),
      new THREE.Vector3(rnd(-0.7, 0.7), rnd(0.5, 1.6), rnd(-0.7, 0.7)), { settle: 0.5, grav: 0, grow: 2.2, spin: new THREE.Vector3(), shadow: false });
  },
  splat(pos, k = 1, color) {
    const mat = color ? (MAT['goo' + color] ||= new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 0.9 })) : MAT.goo;
    for (let i = 0; i < 12 * k; i++) addPart(new THREE.Mesh(GEO.blob, mat), pos.clone(),
      new THREE.Vector3(rnd(-2.4, 2.4), rnd(1.5, 4.5), rnd(-2.4, 2.4)), { settle: rnd(1, 2), half: 0.04, bounce: 0.1 });
  },
  coins(pos, n) {
    for (let i = 0; i < n; i++) addPart(new THREE.Mesh(GEO.coin, MAT.coin), pos.clone(), new THREE.Vector3(rnd(-1, 1), rnd(5, 7.5), rnd(-1, 1)),
      { settle: 0.55, spin: new THREE.Vector3(0, 16, 0), half: 0.2, bounce: 0.3 });
  },
  // v8b: impact (was a cartoon starburst sprite): bone splinters and grit shooting out low and fast, a puff of dust and a quick shockwave ring on the ground
  star(pos, size = 1) {
    const n = Math.round(7 * Math.min(2, size));
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + rnd(-0.3, 0.3), v = rnd(4.5, 7.5) * Math.sqrt(size);
      const m = new THREE.Mesh(GEO.splinter, i % 3 ? MAT.splinter : MAT.grit);
      addPart(m, pos.clone().add(new THREE.Vector3(0, -0.2, 0)), new THREE.Vector3(Math.cos(a) * v, rnd(1.5, 3.5), Math.sin(a) * v), { settle: rnd(0.25, 0.45), grav: 14, bounce: 0.15, half: 0.02, shadow: false });
    }
    const y0 = Math.max(0.05, pos.y - 0.7);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + rnd(-0.4, 0.4), mt = MAT.puff.clone(); mt.color.setHex(0xd8cfc4); mt.opacity = 0.4;
      const pm = new THREE.Mesh(GEO.puff, mt); pm.scale.setScalar(0.42 * Math.min(1.6, size));
      addPart(pm, new THREE.Vector3(pos.x + Math.cos(a) * 0.25, y0, pos.z + Math.sin(a) * 0.25), new THREE.Vector3(Math.cos(a) * 2.2, rnd(0.2, 0.6), Math.sin(a) * 2.2),
        { settle: 0.4, grav: 0, grow: 1.5, spin: new THREE.Vector3(), shadow: false });
    }
    fx.ring(pos.x, pos.z, 0.55 * size, 0xfff3d8);
  },
  // v8h: a cartoon shockwave: a thick band with a hot white leading edge that races out and thins to a hairline,
  // over a quick flash disc; big blasts get a second, fainter wave right behind
  ring(x, z, r, color = 0xffffff, second = r >= 1) {
    const mt = RING_MAT.clone(); mt.uniforms.uCol.value.setHex(color);
    const m = new THREE.Mesh(GEO.ringPlane, mt);
    m.rotation.x = -Math.PI / 2; m.scale.setScalar(r * 2); m.renderOrder = 3;
    addPart(m, new THREE.Vector3(x, 0.07, z), new THREE.Vector3(), { ring: true, settle: 0.42, shadow: false });
    m.rotation.set(-Math.PI / 2, 0, 0);
    if (second) setTimeout(() => { fx.ring(x, z, r * 1.25, color, false); const q = parts[parts.length - 1]; if (q?.ringK) { q.settle = 0.5; q.obj.material.uniforms.uA.value = 0.45; } }, 70);
  },
  water(x0, x1, z) {
    for (let i = 0; i < 46; i++) addPart(new THREE.Mesh(GEO.drop, MAT.water), new THREE.Vector3(rnd(x0, x1), 0.2, z + rnd(-0.2, 0.2)),
      new THREE.Vector3(rnd(-0.4, 0.4), rnd(3, 6), rnd(-3.5, -1.5)), { settle: rnd(0.6, 1), shadow: false, bounce: 0.1 });
  },
  seeds(pos) {
    for (let i = 0; i < 12; i++) addPart(new THREE.Mesh(GEO.chip, MAT.seed), pos.clone(), new THREE.Vector3(rnd(-2.5, 2.5), rnd(2, 5), rnd(-2.5, 2.5)), { settle: rnd(1, 2), half: 0.03, shadow: false });
  },
  ice(pos, size = 0.4) {
    for (let i = 0; i < 16 + size * 20; i++) addPart(new THREE.Mesh(GEO.chip, MAT.ice), pos.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(0, 0.6), rnd(-0.3, 0.3))),
      new THREE.Vector3(rnd(-3.5, 3.5), rnd(2, 6), rnd(-3.5, 3.5)), { settle: rnd(0.6, 1.2), half: 0.04, bounce: 0.3, shadow: false });
    fx.puff(pos, 5); fx.ring(pos.x, pos.z, 1.2, 0xbfeaff);
  },
  snow(sec = 4) {
    for (let i = 0; i < 70; i++) setTimeout(() => addPart(new THREE.Mesh(GEO.chip, MAT.snow), new THREE.Vector3(rnd(-7, 7), rnd(5, 8), rnd(-5.5, 4)),
      new THREE.Vector3(rnd(-0.4, 0.4), -rnd(1, 2), 0), { settle: 0.4, grav: 0.4, bounce: 0, shadow: false, spin: new THREE.Vector3(1, 2, 1) }), i * sec * 1000 / 70);
  },
  wind(dir) {
    for (let i = 0; i < 40; i++) setTimeout(() => addPart(new THREE.Mesh(GEO.chip, MAT.leaf), new THREE.Vector3(-dir * 8, rnd(0.3, 2.5), rnd(-5, 3.5)),
      new THREE.Vector3(dir * rnd(9, 14), rnd(-0.5, 1), rnd(-1, -3)), { settle: 1.4, grav: 0.5, bounce: 0, shadow: false }), i * 25);
  },
  // v8h: glittering gem shards (gem skeletons)
  gems(pos, color, n = 10) {
    GEO.gem ||= new THREE.OctahedronGeometry(0.07, 0);
    const mt = (MAT.gemCache ||= {})[color] ||= new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, clearcoat: 1, emissive: color, emissiveIntensity: 0.35, flatShading: true });
    for (let i = 0; i < n; i++) addPart(new THREE.Mesh(GEO.gem, mt), pos.clone(), new THREE.Vector3(rnd(-3, 3), rnd(3, 6.5), rnd(-3, 3)), { settle: rnd(0.5, 0.9), half: 0.05, bounce: 0.45, shadow: false });
    fx.sparkle?.(pos.x, pos.z);
  },
  // boom beetle: fireball, smoke, sparks and a ground ring
  explosion(x, z, r) {
    const p = new THREE.Vector3(x, 0.4, z);
    for (let i = 0; i < 9; i++) addPart(new THREE.Mesh(GEO.puff, MAT.fire.clone()), p.clone().add(new THREE.Vector3(rnd(-0.3, 0.3), rnd(0, 0.4), rnd(-0.3, 0.3))),
      new THREE.Vector3(rnd(-2, 2), rnd(1, 3), rnd(-2, 2)), { settle: 0.35, grav: 0, grow: 3.2, spin: new THREE.Vector3(), shadow: false });
    for (let i = 0; i < 8; i++) addPart(new THREE.Mesh(GEO.puff, MAT.smoke.clone()), p.clone().add(new THREE.Vector3(rnd(-0.5, 0.5), rnd(0.3, 0.8), rnd(-0.5, 0.5))),
      new THREE.Vector3(rnd(-0.8, 0.8), rnd(1.2, 2.4), rnd(-0.8, 0.8)), { settle: 0.9, grav: -0.5, grow: 1.6, spin: new THREE.Vector3(), shadow: false });
    for (let i = 0; i < 18; i++) addPart(new THREE.Mesh(GEO.chip, MAT.spark), p.clone(), new THREE.Vector3(rnd(-6, 6), rnd(3, 8), rnd(-6, 6)), { settle: rnd(0.3, 0.6), shadow: false, bounce: 0.2 });
    fx.star(new THREE.Vector3(x, 0.8, z), r * 1.3);
    fx.ring(x, z, r, 0xffb35c);
    fx.dirt(x, z, 16);
  },
  // v8h: a crackling arc of lightning along the ground from one point to another
  arc(x0, z0, x1, z1) {
    const pts = [], n = 8, d = Math.hypot(x1 - x0, z1 - z0) || 1, px = -(z1 - z0) / d, pz = (x1 - x0) / d;
    for (let i = 0; i <= n; i++) { const k = i / n, j = i && i < n ? rnd(-0.28, 0.28) : 0; pts.push(new THREE.Vector3(x0 + (x1 - x0) * k + px * j, 0.55 + Math.sin(k * Math.PI) * 0.6 + (i && i < n ? rnd(-0.15, 0.15) : 0), z0 + (z1 - z0) * k + pz * j)); }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 20, 0.045, 5), MAT.bolt);
    scene.add(m);
    setTimeout(() => { scene.remove(m); m.geometry.dispose(); }, 140);
    fx.star(new THREE.Vector3(x1, 0.6, z1), 1.1);
  },
  // lightning bolt from the sky to (x, z)
  bolt(x, z) {
    const pts = [];
    for (let i = 0, y = 12; i <= 9; i++, y -= 12 / 9) pts.push(new THREE.Vector3(x + (i && i < 9 ? rnd(-0.5, 0.5) : 0), Math.max(0, y), z + (i && i < 9 ? rnd(-0.3, 0.3) : 0)));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 24, 0.07, 5), MAT.bolt);
    scene.add(m);
    setTimeout(() => { scene.remove(m); m.geometry.dispose(); }, 160);
    fx.star(new THREE.Vector3(x, 0.5, z), 1.6);
    fx.ring(x, z, 1.4, 0xfff7a0);
  },
  // a coin falls from the sky and pays out where it lands
  rainCoin(x, z) {
    let paid = false;
    addPart(new THREE.Mesh(GEO.coin, MAT.coin), new THREE.Vector3(x, 9, z), new THREE.Vector3(0, -2, 0), { settle: 0.9, spin: new THREE.Vector3(rnd(-3, 3), 12, 0), half: 0.2, bounce: 0.4, grav: 16,
      onLand: () => { if (paid) return; paid = true; const c = Math.round(st.coinMult * (nightAmt > 0.5 ? 2 : 1)); save.coins += c; run.coins += c; flyCoins(new THREE.Vector3(x, 0.4, z), c); callAt(x, 'playCoinPop', rnd(2, 9) | 0); } });
  },
  sparkle(x, z) {
    for (let i = 0; i < 16; i++) addPart(new THREE.Mesh(GEO.chip, MAT.spark), new THREE.Vector3(x, 0.6, z), new THREE.Vector3(rnd(-3, 3), rnd(3, 7), rnd(-3, 3)), { settle: rnd(0.5, 0.9), shadow: false, grav: 9 });
    fx.star(new THREE.Vector3(x, 1, z), 1.5);
  },
  geyser(x, z) {
    for (let i = 0; i < 40; i++) addPart(new THREE.Mesh(GEO.drop, MAT.water), new THREE.Vector3(x + rnd(-0.3, 0.3), 0.2, z + rnd(-0.3, 0.3)),
      new THREE.Vector3(rnd(-1.6, 1.6), rnd(6, 11), rnd(-1.6, 1.6)), { settle: rnd(0.9, 1.4), shadow: false, bounce: 0.1 });
    fx.ring(x, z, 3.2, 0x8fd8ff);
  },
  lava(x, z) {
    for (let i = 0; i < 30; i++) addPart(new THREE.Mesh(GEO.blob, MAT.lava), new THREE.Vector3(x + rnd(-0.3, 0.3), 0.3, z + rnd(-0.3, 0.3)),
      new THREE.Vector3(rnd(-2.6, 2.6), rnd(5, 9), rnd(-2.6, 2.6)), { settle: rnd(0.8, 1.4), shadow: false, bounce: 0.15 });
    fx.ring(x, z, 2.6, 0xff7a2a);
  },
  piece(obj, pos) {
    addPart(obj, pos, new THREE.Vector3(rnd(-2, 2), rnd(5, 7), rnd(-2.5, -1)), { settle: 3.5, half: 0.12, bounce: 0.45, spin: new THREE.Vector3(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8)) });
  },
};

// ---------------------------------------------------------------- HUD bits
const tmp = new THREE.Vector3();
function toScreen(pos) { tmp.copy(pos).project(camera); return [(tmp.x * 0.5 + 0.5) * innerWidth, (-tmp.y * 0.5 + 0.5) * innerHeight]; }
// Screen text is managed so it never piles up: new words dodge upward out of each other's way,
// routine words are skipped when the screen is busy, and big ones push the oldest out.
const texts = [];
function tidyTexts() { const t = performance.now(); for (let i = texts.length - 1; i >= 0; i--) if (t - texts[i].t > texts[i].life || !texts[i].el.isConnected) texts.splice(i, 1); }
function placeText(el, x, y, w, h, life, kind) {
  for (let k = 0; k < 8; k++) {
    const o = texts.find(q => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < (q.h + h) / 2);
    if (!o) break;
    y = o.y - (o.h + h) / 2 - 6;
  }
  y = Math.max(70, y);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  $('floaters').appendChild(el);
  texts.push({ el, x, y, w, h, t: performance.now(), life, kind });
  setTimeout(() => el.remove(), life);
}
function floater(text, pos, cls = '') {
  tidyTexts();
  const fl = texts.filter(o => o.kind === 'fl');
  if (fl.length >= 4) { const o = fl[0]; o.el.remove(); texts.splice(texts.indexOf(o), 1); }
  const [x, y] = toScreen(pos);
  const el = document.createElement('div');
  el.className = 'fl ' + cls; el.textContent = text;
  placeText(el, x, y, text.length * 12 + 24, 30, 1200, 'fl');
}
// comic hit words: "CRUNCH!", "BONK!"
const POW_COLORS = ['#fff36b', '#ff8fd0', '#7fe8ff', '#b3ff6b', '#ffb35c'];
function pow(words, pos, cls = '') {
  tidyTexts();
  const t = performance.now(), loud = /big|hurt/.test(cls);
  const pw = texts.filter(o => o.kind === 'pow');
  if (!loud && (pw.length >= 2 || pw.some(o => t - o.t < 260))) return;   // busy screen: skip the routine ones
  while (pw.length >= (loud ? 2 : 3)) { const o = pw.shift(); o.el.remove(); texts.splice(texts.indexOf(o), 1); }
  const [x, y] = toScreen(pos);
  const el = document.createElement('div');
  const word = pick(words);
  el.className = 'pow ' + cls; el.textContent = word;
  el.style.setProperty('--r', rnd(-12, 12) + 'deg');
  if (!cls) el.style.color = pick(POW_COLORS);
  placeText(el, x, y, word.length * (loud ? 26 : 20) + 20, loud ? 50 : 38, 900, 'pow');
}
function banner(text, sub = '', cls = '', ico = '') {
  const b = $('banner');
  b.innerHTML = ''; b.className = cls;
  if (ico) { const i = document.createElement('i'); i.className = 'bico2'; i.innerHTML = ico; b.append(i); }
  const t = document.createElement('span'); t.className = 'bt'; t.append(text);
  if (sub) { const s = document.createElement('small'); s.textContent = sub; t.append(s); }
  b.append(t);
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  call('playBannerWhoosh');
}
function bump(id) { const p = $(id); p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump'); }
// coins fly from the enemy into the coin counter; the number ticks up as each one lands
let pendingCoins = 0, collectI = 0;
function flyCoins(pos, total) {
  const n = Math.min(7, total);
  if (reduced || !n) return;
  const [sx, sy] = toScreen(pos);
  const r = $('pCoins').getBoundingClientRect(), tx = r.left + 18, ty = r.top + r.height / 2;
  let left = total;
  pendingCoins += total;
  for (let i = 0; i < n; i++) {
    const share = i === n - 1 ? left : Math.floor(total / n); left -= share;
    const el = document.createElement('div');
    el.className = 'coinfly';
    el.innerHTML = '<svg viewBox="0 0 20 20"><use href="#i-coin"/></svg>';
    el.style.left = sx + 'px'; el.style.top = sy + 'px';
    $('floaters').appendChild(el);
    const ox = rnd(-70, 70), oy = rnd(-90, -40);
    const a = el.animate([
      { transform: 'translate(-50%,-50%) scale(.4)' },
      { transform: `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px)) scale(1.15)`, offset: 0.3 },
      { transform: `translate(calc(-50% + ${tx - sx}px), calc(-50% + ${ty - sy}px)) scale(.75)` },
    ], { duration: 650 + i * 70, easing: 'cubic-bezier(.4,0,.7,.6)' });
    a.onfinish = () => { el.remove(); pendingCoins = Math.max(0, pendingCoins - share); call('playCoinCollect', collectI++); bump('pCoins'); };
  }
}
let shownCoins = -1;
let lastPw = '';
function hud() {
  const c = Math.max(0, save.coins - pendingCoins);
  if (shownCoins !== c) { shownCoins = c; $('nCoins').textContent = c.toLocaleString(); }
  const f = run.energy / run.max;
  $('eFill').style.width = (100 * clamp(f, 0, 1)) + '%';
  $('sFill').style.width = (100 * clamp(run.superK || 0, 0, 1)) + '%';
  $('super').classList.toggle('ready', !!run.superReady);
  $('eBar').classList.toggle('low', f < 0.3);
  const boss = enemies?.boss;
  $('boss').hidden = !boss;
  if (boss) { $('bossFill').style.width = (100 * Math.max(0, boss.hp) / boss.maxHp) + '%'; $('bossName').textContent = BOSS_NAME[boss.type] || 'Bone Brute'; }
  // active power-ups and events, with seconds left
  const pw = [];
  if (state === 'run') {
    if (run.rageT > 0) pw.push(['EVENT_ICONS', 'rage', 'Rage', run.rageT]);
    if (run.magnetT > 0) pw.push(['POWER_ICONS', 'magnet', 'Magnet', run.magnetT]);
    if (run.clockT > 0) pw.push(['POWER_ICONS', 'clock', 'Slow-mo', run.clockT]);
    if (run.doubleT > 0) pw.push(['POWER_ICONS', 'double', 'Coins ×2', run.doubleT]);
    if (run.zapT > 0) pw.push(['POWER_ICONS', 'zap', 'Thunder', run.zapT]);
    if (run.luckyT > 0) pw.push(['EVENT_ICONS', 'lucky', 'Lucky', run.luckyT]);
    if (run.blood) pw.push(['EVENT_ICONS', 'bloodmoon', 'Coins ×3', 0]);
    if (run.mega > 0) pw.push(['POWER_ICONS', 'mega', `Mega ×${run.mega}`, 0]);
    if (run.mod) pw.push(IC.MOD_ICONS?.[run.mod] ? ['MOD_ICONS', run.mod, MODS[run.mod].name, 0] : ['ENEMY_ICONS', MOD_ENEMY[run.mod] || 'skeleton', MODS[run.mod].name, 0]);
  }
  const key = pw.map(a => a[2] + (a[3] ? Math.ceil(a[3]) : '')).join('|');
  if (key !== lastPw) {
    lastPw = key;
    $('powers').innerHTML = pw.map(([g, k, label, t]) => `<span class="pw"><i>${icon(g, k)}</i>${label}${t ? ` <b>${Math.ceil(t)}</b>` : ''}</span>`).join('');
  }
  const cw = $('combo');
  if (run.combo > 1 && state === 'run') {
    const left = 1 - (now - run.lastKill) / st.comboWindow;
    cw.classList.toggle('on', left > 0);
    cw.style.setProperty('--left', clamp(left, 0, 1));
  } else cw.classList.remove('on');
}
function flash() { if (reduced) return; const h = $('flash'); h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }
// graphics quality: "Fancy" adds the post-processing; phones start on "Fast"
function gfxPref() { try { const v = localStorage.getItem('bonestomp-gfx'); if (v) return v; } catch { /* no storage */ } return matchMedia('(pointer: coarse)').matches ? 'fast' : 'fancy'; }
// v8f: automatic quality. If frames stay slow, step the resolution down, then drop the post-processing; step back up
// when it runs smoothly again. (Off in automated test browsers, which are always slow.)
let gfxMode = 'fancy';
const AQ = { ema: 16.7, lvl: 0, t: 0, prs: [9, 1.5, 1.25, 1, 1, 0.85, 0.7], on: !navigator.webdriver };
function applyQuality() {
  const cap = Math.min(devicePixelRatio, gfxMode === 'fancy' ? 2 : 1.5);
  renderer.setPixelRatio(Math.min(cap, AQ.prs[AQ.lvl]));
  post.enabled = gfxMode === 'fancy' && AQ.lvl < 4;
  enemies?.setShadowDetail?.(gfxMode === 'fancy' && AQ.lvl < 3);
  world?.setDetail?.([1, 1, 0.8, 0.65, 0.5, 0.4, 0.3][AQ.lvl] * (gfxMode === 'fancy' ? 1 : 0.7));
  AQ.shadowSkip = AQ.lvl >= 2;   // the shadow map is redrawn every other frame
  resize();
}
function autoQuality(raw) {
  if (!AQ.on || document.hidden || raw > 0.25 || state === 'loading') return;
  AQ.ema += (raw * 1000 - AQ.ema) * 0.04; AQ.t += raw;
  if (AQ.t < 2.5) return;
  if (AQ.ema > 28 && AQ.lvl < AQ.prs.length - 1) { AQ.lvl++; AQ.t = 0; applyQuality(); }
  else if (AQ.ema < 14 && AQ.lvl > 0 && AQ.t > 10) { AQ.lvl--; AQ.t = 0; applyQuality(); }
}
function setGfx(v) {
  gfxMode = v; AQ.lvl = 0; AQ.t = 0; AQ.ema = 16.7;
  applyQuality();
  $('gfx').textContent = v === 'fancy' ? 'Graphics: fancy' : 'Graphics: fast';
  try { localStorage.setItem('bonestomp-gfx', v); } catch { /* no storage */ }
}
// v8: map theme (experimental lava map is the default; the meadow stays one click away)
function mapPref() { try { const v = localStorage.getItem('bonestomp-map'); if (v) return v; } catch { /* no storage */ } return 'lava'; }
function setMap(v, keep = true) {
  world.setTheme?.(v);
  MAT.dust.color.setHex(v === 'lava' ? 0x6e625a : 0xc9e88f); MAT.soil.color.setHex(v === 'lava' ? 0x4a3b33 : 0x8a5a36);   // v8b: ash, not grass bits, on the lava map
  $('mapBtn').textContent = v === 'lava' ? 'Map: lava' : 'Map: meadow';
  if (keep) try { localStorage.setItem('bonestomp-map', v); } catch { /* no storage */ }
}
function hurtFlash() { if (reduced) return; const h = $('hurt'); h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); }

// ---------------------------------------------------------------- day and night
// Each run moves through day, dusk, night and dawn. Nights are darker, enemies come
// faster and angrier, and coins count double (triple with Night owl).
const DAY = 45, DUSK = 5, NIGHT = 30, DAWN = 5, CYCLE = DAY + DUSK + NIGHT + DAWN;
function nightAmount(t) {
  const c = t % CYCLE;
  if (c < DAY) return 0;
  if (c < DAY + DUSK) return smooth((c - DAY) / DUSK);
  if (c < DAY + DUSK + NIGHT) return 1;
  return 1 - smooth((c - DAY - DUSK - NIGHT) / DAWN);
}
const base = {};
const NIGHT_SUN = new THREE.Color(0x8fa6ff), NIGHT_HEMI = new THREE.Color(0x4a5890), NIGHT_GND = new THREE.Color(0x1c2030);
function captureLight() {
  const s = world.sun, h = world.hemi;
  base.sun = s ? { c: s.color.clone(), i: s.intensity } : null;
  base.hemi = h ? { c: h.color.clone(), g: h.groundColor.clone(), i: h.intensity } : null;
  base.env = scene.environmentIntensity ?? 1;
}
function applyLight(a) {
  sky?.setNight(a);
  post?.setNight(a);
  call('setMusicNight', a);
  if (world.setNight) { world.setNight(a); return; }
  if (base.sun) { world.sun.color.copy(base.sun.c).lerp(NIGHT_SUN, a); world.sun.intensity = base.sun.i * (1 - 0.72 * a); }
  if (base.hemi) { world.hemi.color.copy(base.hemi.c).lerp(NIGHT_HEMI, a); world.hemi.groundColor.copy(base.hemi.g).lerp(NIGHT_GND, a); world.hemi.intensity = base.hemi.i * (1 - 0.5 * a); }
  scene.environmentIntensity = base.env * (1 - 0.75 * a);
}
let dayT = 0, wasNight = false, nightAmt = 0, sky = null;

// ---------------------------------------------------------------- run state
// states: loading, title, run, rest (foot lying down), tree
let state = 'loading';
const run = { wave: 0, energy: 100, max: 100, queue: [], spawnT: 0, pause: 0, kills: 0, coins: 0, combo: 0, lastKill: -9, bestCombo: 0,
  second: false, crossed: 0, fenceLeft: 0, sprinkT: 9, stomps: 0, stubs: 0 };
let now = 0, enemies = null, ground = null, events = null;

const INTRO = {
  boneling: ['Bonelings!', 'Tiny skeletons that come in swarms. One stomp each.'],
  twin: ['Bone Buddies!', 'They come in pairs on a magic tether. Squash one and the other brings it back, so get both quickly!'],
  magma: ['Magma Bones!', 'Glowing hot? Stomping it burns your foot. Wait until it cools to dark rock, then smash it: it leaves a lava puddle that burns other skeletons!'],
  halfbones: ['Half-Bones!', 'One stomp snaps them in two: the legs crumble and the top half crawls on. Squash it!'],
  knight: ['Bone Knights!', 'The first stomp only knocks off the helmet and shield.'],
  hopper: ['Skull Hoppers!', 'You can\'t hit them mid-air. Stomp when they land.'],
  hound: ['Bone Hounds!', 'Fast zig-zagging skeleton dogs. Aim ahead of them!'],
  shroom: ['Grumpshrooms!', 'Squash one and it splits into two minis.'],
  big: ['Big Bones!', 'Takes four stomps, and two bonelings burst out of the heap.'],
  beetle: ['Boom Beetles!', 'Stomp one and it blows up everything around it. Keep them away from your castle!'],

  ghost: ['Sheet Spooks!', 'Your foot goes right through them while they\'re see-through.'],
  pumpkin: ['Jack Rollers!', 'Two stomps to crack. Hit one while it rolls for a STRIKE!'],
  mage: ['Skull Mages!', 'They teleport forward. Stomp them while they charge up!'],
  archer: ['Skeleton Archers!', 'They stop and shoot at your foot. Keep it moving to dodge the arrows!'],
  bomber: ['Bomb Skeletons!', 'Stomp one and it blows up: everything nearby goes with it. Don\'t let it reach your castle!'],
  digger: ['Digger Skeletons!', 'They tunnel under the lawn and pop up near your castle. Wait for them to come up!'],
  balloon: ['Balloon Bones!', 'They float in on three balloons. Every stomp pops one!'],
  viking: ['Shieldbeards!', 'Their big shield blocks two stomps. Break it, then squash them.'],
  priest: ['Bone Priests!', 'They stay back and raise bonelings from the ground. Get them first!'],
  umbrella: ['Umbrella Bones!', 'While the umbrella is open your stomps just bounce off. Wait until it folds shut, then stomp!'],
  rocket: ['Rocket Bones!', 'It lights the rocket pack on its back, shakes and smokes, then blasts straight at your castle. Stomp it while it is lighting up!'],
  shadow: ['Phantom Bones!', 'Almost invisible: watch for the dark shadow on the ground and stomp that.'],
  shrinker: ['Shrinkers!', 'They aim a ray gun at your foot (a purple circle) and zap: move away in time or your foot shrinks for a while.'],
  lodestone: ['Lodestones!', 'Their magnet flips: blue pushes your foot away, red pulls it in. Stomp them while the magnet is red.'],
  grappler: ['Grapplers!', 'They throw a hook onto your shoe: it slows your foot and drains energy. Shake the mouse hard to throw them off, or stomp them first.'],
  spook: ['Ghost Bones!', 'They fade in and out. While they are see-through your foot goes right through: stomp when they turn solid.'],
  stilts: ['Stilt Bones!', 'Tall and fast on stilts. The first stomp knocks the stilts away and it crashes down.'],
  trick: ['Trickster Bones!', 'Stomp it and POOF, there are three! Only one is real, the fakes just vanish.'],
  barrel: ['Barrel Rollers!', 'They roll in fast. The first stomp smashes the barrel.'],
  pogo: ['Pogo Bones!', 'Boing! You can only stomp them when they touch the ground.'],
  ninja: ['Shadow Bones!', 'They dodge your stomps! Hit them again right after they dodge.'],
  drummer: ['War Drummers!', 'Their drumming makes every skeleton nearby faster. Silence them!'],
  totem: ['Bone Towers!', 'Three skeletons on each other\'s shoulders. Knock them down one by one.'],
  cannon: ['Cannoneers!', 'They lob cannonballs at your foot. Move away from the red ring! The blast flattens skeletons too.'],
  frost: ['Frost Bones!', 'Stomp one and it freezes every skeleton around it. Then shatter them!'],
  rider: ['Bone Riders!', 'A skeleton riding a bone hound. The first stomp knocks the rider off.'],
  slime: ['Gloops!', 'Splits into smaller Gloops. Squash them all!'],
  bat: ['Bone Bats!', 'They fly too high. Stomp them when they swoop down.'],
  hand: ['Grabby Hands!', 'They pop up right next to your castle. Stomp them fast!'],
  mole: ['Grave Moles!', 'They tunnel underground. Stomp the dirt mound to knock them out.'],
  mimic: ['Mimics!', 'A treasure chest with legs. Every stomp shakes coins loose!'],
  brute: ['BOSS: Bone Brute!', 'Knock off its helmet and shield. One bash from it hits the castle very hard!'],
  king: ['BOSS: Skeleton King!', 'He summons bonelings. Knock off his crown!'],
};
// when each enemy first shows up, and how often it appears after that
// v5c: skeletons only (plus the two bosses)
// v6: slower progression, a new skeleton every couple of waves
// v7: twenty skeleton kinds; a new one shows up almost every wave
// v8f: three new kinds slotted in (halfbones 4, magma 9, warden 13); the rest moved back a little
// v8h: wave 1 only plain skeletons; then a new kind every 2nd wave (2-10), later every 3rd (13-25), every 4th (29-45)
// and every 5th wave after that
const UNLOCK_ORDER = ['boneling', 'barrel', 'halfbones', 'knight', 'archer', 'stilts', 'balloon', 'hound', 'magma', 'spook', 'grappler', 'umbrella', 'pogo', 'bomber', 'rocket',
  'viking', 'trick', 'twin', 'shadow', 'ninja', 'big', 'shrinker', 'totem', 'digger', 'drummer', 'lodestone', 'cannon', 'priest', 'frost', 'mage', 'rider'];
const UNLOCK = { skeleton: 1 };
// v8h: every 2 waves at first, then every 3, and from wave 25 on a new one every 2-3 waves so late runs stay fresh
{ let w = 0; UNLOCK_ORDER.forEach((t, i) => { w += i < 5 ? 2 : i < 10 ? 3 : i % 2 ? 2 : 3; UNLOCK[t] = w; }); }
const WEIGHT = { umbrella: 1.1, rocket: 1, shadow: 1, shrinker: 0.8, lodestone: 0.8, grappler: 1, spook: 1.1, stilts: 1.2, trick: 0.8, halfbones: 1.4, magma: 1, twin: 0.8, skeleton: 5, boneling: 2.2, barrel: 1.4, knight: 1.8, archer: 1.3, balloon: 1.2, hound: 1.4, pogo: 1.2, bomber: 1.1, viking: 1.2,
  ninja: 1.2, big: 0.9, totem: 0.9, digger: 1.1, drummer: 0.7, cannon: 0.8, priest: 0.6, frost: 0.9, mage: 1, rider: 1 };
// wave modifiers: a random twist on some waves
const MODS = {
  swarm: { name: 'SWARM!', desc: 'Huge packs of bonelings', min: 3 },
  giants: { name: 'GIANTS!', desc: 'Big Bones everywhere', min: 6 },
  armored: { name: 'ARMORED!', desc: 'Knights, knights, knights', min: 4 },
  speedy: { name: 'SPEEDY!', desc: 'Everything moves 25% faster', min: 3 },
  gold: { name: 'GOLD FEVER!', desc: 'Coins ×1.5 and a golden skeleton', min: 3 },
  chaos: { name: 'CHAOS!', desc: 'Every kind of skeleton at once', min: 5 },
  hounds: { name: 'THE PACK!', desc: 'A pack of bone hounds', min: 4 },
  mages: { name: 'MAGIC HOUR!', desc: 'Skull mages everywhere', min: 22 },
  volley: { name: 'ARROW STORM!', desc: 'Archers! Keep your foot moving', min: 8 },
  kegs: { name: 'POWDER KEGS!', desc: 'Bombers everywhere: chain the blasts!', min: 12 },
  tunnels: { name: 'TUNNELS!', desc: 'Diggers pop up right at your castle', min: 17 },
  balloons: { name: 'BALLOON PARTY!', desc: 'The sky is full of Balloon Bones', min: 8 },
  shields: { name: 'SHIELD WALL!', desc: 'Shieldbeards everywhere', min: 13 },
  drums: { name: 'WAR DRUMS!', desc: 'Drummers make everyone faster', min: 18 },
  frosty: { name: 'DEEP FREEZE!', desc: 'Frost Bones: freeze them all, then shatter!', min: 21 },
  towers: { name: 'BONE TOWERS!', desc: 'Stacks of skeletons', min: 16 },
  cannons: { name: 'BOMBARDMENT!', desc: 'Cannonballs everywhere: keep moving', min: 19 },
  halves: { name: 'SPLIT SECOND!', desc: 'Half-Bones everywhere: squash the crawling halves', min: 5 },
  heat: { name: 'HEATWAVE!', desc: 'Magma Bones everywhere: wait for them to cool', min: 10 },
  buddies: { name: 'BUDDY SYSTEM!', desc: 'Bone Buddies everywhere: get both quickly', min: 14 },
  bounties: { name: 'WANTED!', desc: 'A bounty on a skeleton every few seconds', min: 4 },
};
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
// v8g: from wave 6 the mix changes every wave: plain skeletons and bonelings always, this wave's new kinds always, plus a
// rotating set of older kinds. Each wave swaps some of them out (1 a wave up to wave 10, 2 up to 15, then 3).
function waveRoster(n) {
  const all = Object.keys(UNLOCK).filter(t => UNLOCK[t] <= n);
  if (n <= 5) return all;
  const core = ['skeleton', 'boneling'], fresh = all.filter(t => UNLOCK[t] === n), old = all.filter(t => !core.includes(t) && !fresh.includes(t));
  const cap = Math.min(old.length, 3 + Math.floor((n - 5) / 3));
  let keep = (run.roster || []).filter(t => old.includes(t));
  const swap = n <= 10 ? 1 : n <= 15 ? 2 : 3;
  shuffle(keep); keep = keep.slice(0, Math.max(0, Math.min(keep.length - swap, cap)));
  const lastFresh = (run.roster || []).filter(t => UNLOCK[t] < n && UNLOCK[t] >= n - 4);   // kinds that are still new stay a bit longer
  for (const t of lastFresh) if (!keep.includes(t) && keep.length < cap) keep.push(t);
  const pool = shuffle(old.filter(t => !keep.includes(t) && !(run.roster || []).includes(t)));
  const pool2 = shuffle(old.filter(t => !keep.includes(t) && !pool.includes(t)));
  for (const t of [...pool, ...pool2]) { if (keep.length >= cap) break; keep.push(t); }
  run.roster = [...keep, ...fresh];
  return [...core, ...fresh, ...keep];
}
const isMega = n => n % 15 === 0;
// v8h: the new mini bosses come in between the old ones: Shield Warden on waves 12, 28, 44..., Bell Ringer on 20, 36, 52...
const miniBoss = n => (n >= 12 && n % 8 === 4 && !isMega(n) ? (((n - 12) / 8) % 2 ? 'ringer' : 'warden') : null);   // v8h: every 15th wave is a MEGA boss wave
function waveList(n, mod) {
  if (isMega(n)) {   // only the Tyrant and a few minions trickling in
    const pool = waveRoster(n).filter(t => !['boneling', 'decoy'].includes(t)), q = ['skeleton', 'tyrant'];
    for (let i = 0; i < 5 + 2 * Math.floor(n / 15); i++) q.push(i % 3 === 2 ? pick(pool) : 'skeleton');
    return q;
  }
  const w = {};
  for (const t of waveRoster(n)) w[t] = WEIGHT[t];
  if (mod === 'chaos') for (const [t, u] of Object.entries(UNLOCK)) if (u <= n) w[t] = 1;
  if (mod === 'swarm') w.boneling = (w.boneling || 0) + 8;
  if (mod === 'giants') w.big = (w.big || 0) + 4;
  if (mod === 'armored') w.knight = (w.knight || 0) + 7;
  if (mod === 'hounds') w.hound = (w.hound || 0) + 6;
  if (mod === 'mages') w.mage = (w.mage || 0) + 5;
  if (mod === 'volley') w.archer = (w.archer || 0) + 5;
  if (mod === 'kegs') w.bomber = (w.bomber || 0) + 5;
  if (mod === 'tunnels') w.digger = (w.digger || 0) + 5;
  if (mod === 'balloons') w.balloon = (w.balloon || 0) + 5;
  if (mod === 'shields') w.viking = (w.viking || 0) + 5;
  if (mod === 'drums') w.drummer = (w.drummer || 0) + 3;
  if (mod === 'frosty') w.frost = (w.frost || 0) + 4;
  if (mod === 'towers') w.totem = (w.totem || 0) + 3;
  if (mod === 'cannons') w.cannon = (w.cannon || 0) + 3;
  if (mod === 'halves') w.halfbones = (w.halfbones || 0) + 5;
  if (mod === 'heat') w.magma = (w.magma || 0) + 4;
  if (mod === 'buddies') w.twin = (w.twin || 0) + 3;
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  const roll = () => { let r = Math.random() * total; for (const [t, k] of Object.entries(w)) { r -= k; if (r <= 0) return t; } return 'skeleton'; };
  // v8g: the first three waves are a gentle warm-up: fewer enemies, smaller boneling packs, no grave parties
  const packSize = () => (n <= 2 ? 2 + Math.floor(Math.random() * 2) : n <= 4 ? (mod === 'swarm' ? 4 : 2) + Math.floor(Math.random() * 3) : (mod === 'swarm' ? 6 : 3) + Math.floor(Math.random() * 3) + Math.min(3, n >> 2));
  const slot = t => (t === 'boneling' ? { type: t, n: packSize() } : t);
  const count = n === 1 ? 5 : n === 2 ? 7 : n === 3 ? 9 : n === 4 ? 11 : Math.min(n > 20 ? Math.min(60, 36 + Math.round(2 * (n - 20))) : 36, 6 + Math.round(1.6 * n));   // v8h: easier early, bigger waves after 20
  const rest = [];
  // brand-new enemies get two guaranteed appearances so you can learn them
  for (const [t, u] of Object.entries(UNLOCK)) if (u === n) rest.push(slot(t), slot(t));
  // v8h: a head budget, so boneling packs can't flood a wave when only a few kinds are unlocked yet
  const heads = x => (typeof x === 'string' ? 1 : x.n), budget = Math.round(count * (mod === 'swarm' ? 2.2 : n <= 4 ? 1.5 : n <= 8 ? 1.6 : 1.8));
  let used = 2 + rest.reduce((a, x) => a + heads(x), 0);
  while (rest.length < count - 2) {
    let x = slot(roll());
    if (used + heads(x) > budget) x = 'skeleton';
    if (used + 1 > budget) break;
    rest.push(x); used += heads(x);
  }
  const q = ['skeleton', 'skeleton', ...shuffle(rest)];
  if (mod === 'gold' || (n >= 2 && Math.random() < 0.18 * (st.goldRate || 1))) q.splice(4 + (Math.random() * 6 | 0), 0, 'golden');
  // v8h: now and then a rare gem skeleton (diamonds are the rarest)
  if (n >= 3 && Math.random() < Math.min(0.32, 0.12 + 0.006 * n) * (st.gemRate || 1)) q.splice(3 + (Math.random() * Math.max(1, q.length - 3) | 0), 0, pickGem());
  // v8 randomness: sometimes a whole grave party bursts out at once
  if (n >= 4 && Math.random() < Math.min(0.7, 0.35 + 0.025 * Math.max(0, n - 20))) q.splice(3 + (Math.random() * Math.max(1, q.length - 4) | 0), 0, { type: 'skeleton', n: 3 + Math.floor(Math.random() * 3) + Math.min(3, n >> 3) });
  if (isMega(n)) return q;
  if (miniBoss(n)) q.splice(5, 0, miniBoss(n));
  if (n % 24 === 0) q.splice(5, 0, 'titan');
  else if (n % 16 === 0) q.splice(5, 0, 'king');
  else if (n % 8 === 0) q.splice(5, 0, 'brute');
  return q;
}
const qType = q => (typeof q === 'string' ? q : q.type);
const GEMS = [['ruby', 34], ['emerald', 26], ['sapphire', 20], ['amethyst', 14], ['diamond', 6]];
function pickGem() { let r = Math.random() * 100; for (const [g, w] of GEMS) if ((r -= w) < 0) return g; return 'ruby'; }
const graveCount = n => Math.min(world.graves.length, 3 + n);
// v8f: modifiers without their own icon show the enemy they're about
const MOD_ENEMY = { hounds: 'hound', mages: 'mage', volley: 'archer', kegs: 'bomber', tunnels: 'digger', balloons: 'balloon', shields: 'viking', drums: 'drummer', frosty: 'frost', towers: 'totem', cannons: 'cannon', halves: 'halfbones', heat: 'magma', buddies: 'twin', bounties: 'golden' };
// ---------- v8h: Boss Rush: one boss fight after another (with a few minions), a card pick after every round ----------
// Round r is played at wave RUSH_START + r - 1. Rounds 1-6 bring each boss once (the Tyrant last), then two at a time.
// The castle falling here costs you nothing: your coins and skill tree stay.
const RUSH_START = 12, RUSH_UNLOCK = 12;
const RUSH_BOSSES = ['brute', 'warden', 'king', 'ringer', 'titan', 'tyrant'];
function rushList(r, n) {
  const minis = ['brute', 'warden', 'king', 'ringer', 'titan'];
  const bosses = r <= 6 ? [RUSH_BOSSES[r - 1]] : r % 6 === 0 ? ['tyrant', pick(minis)] : [pick(minis), pick(minis)];
  const BOSSY = new Set([...RUSH_BOSSES, 'golden']);
  const fodder = waveList(n, null).filter(t => !BOSSY.has(qType(t)) && !GEM_TYPES.includes(qType(t))).slice(0, Math.min(14, 3 + 2 * r));
  const q = [...fodder.slice(0, 2), ...bosses, ...fodder.slice(2)];
  return q;
}
function startRushWave(n) {
  const r = run.rush.round = n - RUSH_START + 1;
  run.mod = null; run.finisher = false;
  run.wave = n; run.queue = rushList(r, n); run.spawnT = 1.4; run.fenceLeft = st.fence; run.iceUsed = false;
  if (r > 1 && r % 5 === 1) flipMap();
  world.setGraves(graveCount(n));
  const types = run.queue.map(qType), bosses = types.filter(t => RUSH_BOSSES.includes(t));
  world.setMood?.('bloodmoon', bosses.includes('tyrant') ? 1 : 0);
  banner(`Boss Rush · round ${r}`, bosses.map(b => BOSS_NAME[b] || b).join(' + ') + (r === 1 ? ' · Your castle can fall here without costing you anything.' : ''), 'boss', icon('ENEMY_ICONS', bosses[0]));
  call('playBossWarning'); addTrauma(0.4);
  for (const t of types) { run.seen.add(t); if (!save.book[t]) save.book[t] = 1; }
}
function startWave(n) {
  if (run.rush) return startRushWave(n);
  for (const w of [5, 10, 20, 30]) if (n >= w) trophy('w' + w);
  const boss = n % 8 === 0 || isMega(n) || !!miniBoss(n);
  const ME = { ...MOD_ENEMY, giants: 'big', armored: 'knight', swarm: 'boneling' };   // v8g: a mod only once its enemy has been met
  const pool = Object.keys(MODS).filter(k => Math.max(MODS[k].min, ME[k] && UNLOCK[ME[k]] ? UNLOCK[ME[k]] + 1 : 0) <= n);
  run.mod = !boss && n >= 2 && Math.random() < 0.55 ? pick(pool) : null;
  run.finisher = false;
  run.wave = n; run.queue = waveList(n, run.mod); run.spawnT = 1.4; run.fenceLeft = st.fence; run.iceUsed = false;
  if (n > 1 && n % 10 === 1 && state === 'run') flipMap();   // v8h: every 10 waves the island flips over
  world.setGraves(graveCount(n));
  const types = run.queue.map(qType);
  const fresh = Object.keys(INTRO).find(t => types.includes(t) && !run.seen.has(t));
  // v8f: the banners now match the boss that really comes (it used to announce the King on wave 10)
  world.setMood?.('bloodmoon', isMega(n) ? 1 : 0);
  if (isMega(n)) { banner(`MEGA BOSS · wave ${n}`, 'The Skeleton Tyrant rises! Dodge its slams, then stomp its fist while it lies on the ground.', 'boss', icon('ENEMY_ICONS', 'tyrant')); call('playBossWarning'); addTrauma(0.5); }
  else if (miniBoss(n) === 'warden') { banner(`Boss wave ${n}`, 'The Shield Warden is coming! Its shield blocks every stomp from the front: get round behind it.', 'boss', icon('ENEMY_ICONS', 'warden')); call('playBossWarning'); }
  else if (miniBoss(n) === 'ringer') { banner(`Boss wave ${n}`, 'The Bell Ringer is coming! When the bell wobbles, get your foot away: GONG!', 'boss', icon('ENEMY_ICONS', 'ringer')); call('playBossWarning'); }
  else if (n % 24 === 0) { banner(`Boss wave ${n}`, 'The Magma Titan is coming! Stomp it only while it has cooled down.', 'boss', icon('ENEMY_ICONS', 'titan')); call('playBossWarning'); }
  else if (n % 16 === 0) { banner(`Boss wave ${n}`, 'The Skeleton King is coming!', 'boss', icon('ENEMY_ICONS', 'king')); call('playBossWarning'); }
  else if (boss) { banner(`Boss wave ${n}`, 'The Bone Brute is coming!', 'boss', icon('ENEMY_ICONS', 'brute')); call('playBossWarning'); }
  else if (run.mod) { banner(`Wave ${n} · ${MODS[run.mod].name}`, MODS[run.mod].desc + (fresh ? ` · New: ${INTRO[fresh][0]}` : ''), 'gold', icon('MOD_ICONS', run.mod) || icon('ENEMY_ICONS', MOD_ENEMY[run.mod] || 'skeleton')); call('playWaveModifier'); call('playWave'); }
  else if (fresh) { banner(`Wave ${n}`, INTRO[fresh][0] + ' ' + INTRO[fresh][1], '', icon('ENEMY_ICONS', fresh)); call('playWave'); }
  else if (n === 1) { banner('Wave 1', 'Protect your castle! Watch its HP bar at the top.'); call('playWave'); }
  else { banner(`Wave ${n}`); call('playWave'); }

  for (const t of types) { run.seen.add(t); if (!save.book[t]) save.book[t] = 1; }
}
function startRun(mode = false) {
  const rush = mode === true || mode === 'rush', vs = mode === 'vs';
  if (world?.theme?.() && world.theme() !== mapPref()) setMap(mapPref(), false);   // v8h: a new run starts on your own map (the island may have flipped)
  flip.t = -1; if (world?.root) { world.root.rotation.x = 0; world.root.position.y = 0; }
  for (const g of world.allGraves?.(99) || []) world.sealGrave(g, false);   // v8h: old seals crumble
  sfx.initAudio();
  call('startMusic');
  run.perks = [];
  st = withPerks(stats(save.owned));
  foot.setGear(st.gear);
  enemies.clear();
  ground.reset(); events.reset();
  world.setUpgrades?.({ fence: save.owned.fence | 0, scare: !!save.owned.scare, thorns: save.owned.thorns | 0, sprinkler: !!save.owned.sprinkler, gnome: !!save.owned.gnome }); showDefences();
  Object.assign(run, { wave: 0, energy: st.energy, max: st.energy, kills: 0, coins: 0, combo: 0, lastKill: -9, bestCombo: 0, second: false,
    crossed: 0, lost: 0, trickHints: 0, sealHints: 0, roster: null, grabs: 0, pause: 0, sprinkT: 9, stomps: 0, stubs: 0, clinkHints: 0, flingHints: 0, whackHints: 0, phaseHints: 0, fuseHints: 0, digHints: 0, hp: st.castleHp, maxHp: st.castleHp, lives: 1, maxLives: 1, attacks: 0, fell: false, superArmed: false, superK: 0, superReady: false, cardsOpen: false, arrowHits: 0, mega: 0, gnomeT: 6, arrowT: 2, rockT: 4, arrowHints: 0, snapHints: 0, twinHints: 0, wantT: 4, titanHints: 0, iceUsed: false, mod: null, magnetT: 0, zapT: 0, clockT: 0, doubleT: 0, rageT: 0, luckyT: 0, blood: false, seen: new Set(['skeleton']) });
  clearPowers(); clearProps(); clearShots(); clearGeysers(); hoardLevel();
  run.rush = rush ? { round: 1 } : null;   // v8h: Boss Rush
  run.vs = vs ? { mail: 0, friend: null, stT: 0, won: false } : null;   // v8h: Versus (beta)
  $('vsBar').hidden = !vs; if (vs) vsDrawSend();
  state = 'run';

  $('title').hidden = true; $('tree').hidden = true;
  restT = 0; lie = 0; dayT = 0; wasNight = false;
  // v8c: carry on where the foot gave out, with the castle as damaged as it was (bought Stone walls still add lives)
  const camp = rush || vs ? null : save.camp;
  if (camp) {
    const lost = camp.hpLost ?? (camp.lost || 0) * run.maxHp / 3;      // older saves counted lives
    run.hp = Math.max(1, Math.round(run.maxHp - lost));
    setCastleLook(false); updateCastleHud();
  }
  updateCastleHud();
  startWave(rush ? RUSH_START : vs ? 3 : camp ? camp.wave : 1);
  if (camp) setTimeout(() => { if (state === 'run') floater(run.hp < run.maxHp ? `Back at wave ${camp.wave} · castle ${Math.ceil(run.hp)}/${run.maxHp} HP` : `Back at wave ${camp.wave}`, new THREE.Vector3(0, 3.2, 0), 'gain'); }, 900);
  if (st.interest && save.coins > 0 && !rush && !vs) {
    const b = Math.min(250, Math.floor(save.coins * 0.1));
    if (b > 0) { save.coins += b; persist(); setTimeout(() => { banner('Piggy bank', `+${b} coins interest`); call('playBuy'); }, 1800); }
  }
}
function exhausted() {
  if (st.secondWind && !run.second) {
    run.second = true; run.energy = run.max * 0.4;
    banner('Second wind!'); if (sfx.playLevelUp) call('playLevelUp'); else sfx.playUpgrade();
    return;
  }
  // v8g: running out of energy never hurts the castle: only skeletons that reach it do. Your foot rests, you upgrade,
  // and you carry on at the same wave with the castle exactly as damaged as it was.
  if (run.vs) { vsLose('Your foot gave out!'); return; }
  if (run.rush) { banner('Boss Rush over!', `Your foot gave out in round ${run.rush.round}. Best: round ${save.rushBest || 0}.`, 'boss'); endRun(false); return; }
  save.camp = { wave: run.wave, hpLost: run.maxHp - run.hp };
  banner('Your foot is worn out!', `Time for a rest. Upgrade, then carry on at wave ${run.wave}.`, 'boss');
  endRun(false);
}
function endRun(fell) {
  run.fell = fell;
  state = 'rest'; restT = fell ? -1.2 : 0; run.cardsOpen = false; $('cards').hidden = true;
  // everything calms down: the skeletons crumble to dust one by one, events and bubbles stop
  run.queue.length = 0;
  enemies.crumbleAll?.();
  clearPowers(); clearProps(); clearShots(); clearGeysers(); events.reset(); world.winter?.(false);
  $('vsBar').hidden = true;
  save.runs++; if (!run.rush && !run.vs) save.bestWave = Math.max(save.bestWave, run.wave);

  persist();
  if (!fell) sfx.playExhausted();
  call('stopMusic');
}
function showTree() {
  state = 'tree';
  $('treeTitle').textContent = run.vs ? (run.vs.won ? 'You won the match!' : 'You lost the match') : run.rush ? `Boss Rush: round ${run.rush.round}` : run.brk ? `Wave ${run.wave} cleared! Upgrade time` : run.fell ? 'Your castle fell! Back to zero' : 'Your foot needs a rest';
  { const rb = $('rushBtn'), ok = (save.bestWave || 0) >= RUSH_UNLOCK; if (rb) { rb.hidden = !!run.brk; rb.disabled = !ok; rb.innerHTML = ok ? `☠ Boss Rush<small>${save.rushBest ? `best: round ${save.rushBest}` : 'boss after boss'}</small>` : `☠ Boss Rush<small>reach wave ${RUSH_UNLOCK} to unlock</small>`; } }
  $('again').textContent = run.brk ? `Keep stomping · wave ${run.wave + 1}` : save.camp ? `Carry on at wave ${save.camp.wave}` : 'Start over at wave 1';

  { const got = TROPHIES.filter(t => save.trophies[t.id]).length;
    $('trophies').innerHTML = `<b>Trophies ${got}/${TROPHIES.length}</b>` + TROPHIES.map(t => `<span class="tr${save.trophies[t.id] ? ' got' : ''}" title="${t.name}: ${t.desc} (+${t.coins} coins)${save.trophies[t.id] ? ' ✓' : ''}">${t.ico}</span>`).join(''); }
  $('sum').innerHTML = '';
  [run.rush ? [`Round ${run.rush.round}`, 'of Boss Rush'] : run.vs ? [run.vs.won ? 'Won' : 'Lost', `at wave ${run.wave}`] : [`Wave ${run.wave}`, 'reached'], [run.kills, 'stomped'], [run.coins, 'coins earned'], [`×${run.bestCombo}`, 'best combo'], [save.bestWave, 'best wave']].forEach(([a, b]) => {
    const li = document.createElement('li'); const s = document.createElement('b'); s.textContent = a; li.append(s, ' ' + b); $('sum').append(li);
  });
  drawTree();
  $('tree').hidden = false;
  call('playTreeOpen');
  $('again').focus({ preventScroll: true });
}
// v8c: every 5 waves you made it through without the foot giving out: the skill tree opens mid-run. Power-up
// cards stay; you come back with full energy (the castle is NOT repaired).
function startBreak() {
  state = 'break'; run.brk = true; restT = 0;
  save.camp = { wave: run.wave + 1, hpLost: Math.max(0, run.maxHp - run.hp) }; persist();
  call('playLevelUp');
  showTree(); state = 'break';
}
function endBreak() {
  $('tree').hidden = true; run.brk = false;
  st = withPerks(stats(save.owned)); foot.setGear(st.gear);
  run.max = Math.max(run.max, st.energy); run.energy = run.max;
  const mh = Math.max(run.maxHp, st.castleHp); run.hp = Math.min(mh, run.hp + (mh - run.maxHp)); run.maxHp = mh;   // v8h: no repair: only newly bought walls add HP
  setCastleLook(false); updateCastleHud();
  lie = 0; restT = 0; state = 'run'; run.pause = 1.2;
  floater(`Full energy · castle ${Math.ceil(run.hp)}/${run.maxHp} HP`, new THREE.Vector3(0, 3.2, 0), 'gain');
  call('startMusic');
}
function drawTree() {
  $('treeCoins').textContent = save.coins.toLocaleString();
  const box = $('nodes'), sx = box.scrollLeft;
  renderTree(box, save.owned, save.coins, (id, cost) => {
    const gearBefore = st.gear;
    save.coins -= cost; save.owned[id] = (save.owned[id] | 0) + 1; persist();
    st = withPerks(stats(save.owned)); foot.setGear(st.gear);
    world.setUpgrades?.({ fence: save.owned.fence | 0, scare: !!save.owned.scare, thorns: save.owned.thorns | 0, sprinkler: !!save.owned.sprinkler, gnome: !!save.owned.gnome }); showDefences();
    call('playBuy');
    if (st.gear !== gearBefore) setTimeout(() => call('playLevelUp'), 180);
    drawTree(); hud();
    const b = box.querySelector(`[data-id="${id}"]`);
    if (b) { b.classList.add('bought'); }
  }, () => call('playDeny'));
  box.scrollLeft = sx;
}

// ---------------------------------------------------------------- juice: hit-stop and slow motion
let freeze = 0, slowT = 0, trauma = 0, fovKick = 0;
const hitstop = s => { if (!reduced) freeze = Math.max(freeze, s); };
const slowmo = s => { if (!reduced) slowT = Math.max(slowT, s); };
const addTrauma = k => { if (!reduced) trauma = Math.min(1, trauma + k); };
// screen punch: zoom pulse + colour split toward a world point (post-processing)
let punchK = 0, edgeK = 0;
const punchCtr = new THREE.Vector2(0.5, 0.5), edgeCol = new THREE.Color(1, 0.8, 0.2);
function punch(k, pos) {
  if (reduced) return;
  punchK = Math.max(punchK, k);
  if (pos) { const [sx, sy] = toScreen(pos); punchCtr.set(clamp(sx / innerWidth, 0, 1), clamp(1 - sy / innerHeight, 0, 1)); }
}
const EDGE_COLS = [[3, 0xffd23f], [8, 0xff8a1f], [12, 0xff4f9a], [18, 0xa35bff]];
function updatePunch(rdt) {
  punchK = Math.max(0, punchK - rdt * 4.5);
  const live = state === 'run' && run.combo >= 3 && now - run.lastKill < st.comboWindow;
  let col = 0xffd23f; for (const [n, c] of EDGE_COLS) if (run.combo >= n) col = c;
  edgeCol.lerp(new THREE.Color(col), Math.min(1, rdt * 6));
  const target = live ? clamp(0.12 + run.combo * 0.018, 0, 0.42) * (0.85 + 0.15 * Math.sin(now * 9)) : 0;
  edgeK += (target - edgeK) * Math.min(1, rdt * 5);
  const g = post?.passes?.grade?.uniforms;
  if (g) { g.punch.value = punchK * punchK; g.ctr.value.copy(punchCtr); g.edge.value = edgeK; g.edgeCol.value.copy(edgeCol); }
}
// the last skeleton of a wave goes down in slow motion
function finisher(pos) {
  run.finisher = true;
  slowmo(0.85); hitstop(0.14); punch(1, pos); addTrauma(0.5); fovKick = Math.max(fovKick, 2.4); flash();
  fx.ring(pos.x, pos.z, 3.2, 0xffd23f); fx.ring(pos.x, pos.z, 2, 0xffffff); fx.coins(pos, 14); fx.sparkle?.(pos.x, pos.z);
  pow(['FINISHED!', 'CLEAN SWEEP!', 'BONE-DRY!', 'PERFECT!'], pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 'big');
  call('playJackpot');
}


const COMBO_TIERS = [[3, 'Nice!'], [5, 'Great!'], [8, 'Bone-crushing!'], [12, 'Stomptastic!'], [18, 'LEGENDARY!']];
// ---------- v6: Super Stomp ----------
// every squashed skeleton fills the meter; when it's full the next stomp shakes the whole area
function chargeSuper(k) {
  if (run.superReady || state !== 'run') return;
  run.superK = Math.min(1, (run.superK || 0) + k * st.superGain);
  call('playSuperCharge', run.superK);
  if (run.superK >= 1) {
    run.superReady = true;
    call('playSuperReady');
    banner('SUPER STOMP ready!', TOUCH ? 'Tap the SUPER button to unleash it' : 'Click (left or right) or press Space to unleash it', 'gold', icon('ICONS', 'quake'));
    fx.ring(foot.root.position.x, foot.root.position.z, 1.6, 0xffd23f);
  }
}
// v7: the Super Stomp waits until you fire it (any mouse button, Space, or the SUPER button)
const TOUCH = matchMedia('(pointer: coarse)').matches;
function activateSuper() {
  if (state !== 'run' || !run.superReady || run.superArmed || run.cardsOpen) return;
  const H = HOARD(), fp = foot.root.position;
  if (Math.hypot(fp.x - H.x, fp.z - H.z) < H.r + 0.3) { floater('Not on your castle!', new THREE.Vector3(H.x, 2.3, H.z), 'bad'); call('playNoStomp'); return; }
  run.superReady = false; run.superArmed = true;
  call('playSuperActivate');
  stomp.t = Math.floor(stomp.t) + 0.9;   // the foot slams down right away
  fx.ring(fp.x, fp.z, 1.2, 0xffd23f);
}
function superStomp(x, z) {

  run.superReady = false; run.superK = 0;
  if (run.vs) online.send({ t: 'quake' });
  const r = 3.4 * st.superSize, p = new THREE.Vector3(x, 0, z);
  const res = enemies.stomp(x, z, r, st, { quake: true, crit: true, blast: true });
  stompPowers(x, z, r); stompProps(x, z, r);
  call('playSuperStomp'); call('duckMusic', 0.3, 1.4);
  ground.stomp(x, z, 1.6, 3); world.impact?.(x, z, r, 3);
  fx.explosion?.(x, z, r * 0.8);
  for (let i = 0; i < 4; i++) setTimeout(() => fx.ring(x, z, r * (0.5 + i * 0.32), [0xffffff, 0xffd23f, 0xff8a1f, 0xffe07a][i]), i * 70);
  fx.dust(x, z, r); fx.dust(x, z, r * 0.6); fx.dirt(x, z, 30); fx.coins(p.clone().setY(0.5), 8);
  hitstop(0.2); slowmo(1.1); addTrauma(1); punch(1.4, p); fovKick = Math.max(fovKick, 3.2); flash();
  pow(['SUPER STOMP!!'], p.clone().setY(2), 'big');
  if (res.hits) setTimeout(() => floater(`${res.hits} squashed!`, p.clone().setY(2.6), 'gain'), 350);
  stomp.squash = 1;
  return res;
}
// ---------- v6: perk cards (every 3 waves, pick 1 of 3; they last for the run) ----------
const PERKS = [
  { id: 'soles', name: 'Thick soles', desc: 'Stomps hit a 15% bigger area.', icon: 'wide', apply: s => { s.radius *= 1.15; } },
  { id: 'zoom', name: 'Zoomies', desc: 'Stomp 15% faster.', icon: 'quick', apply: s => { s.rate *= 1.15; } },
  { id: 'pockets', name: 'Deep pockets', desc: '+1 coin for every skeleton.', icon: 'bounty', apply: s => { s.bounty += 1; } },
  { id: 'snack', name: 'Toe snack', desc: '+20 max energy and fill it up now.', icon: 'massage', apply: s => { s.energy += 20; }, now: () => { run.max += 20; run.energy = run.max; } },
  { id: 'chain', name: 'Combo chain', desc: 'Combos last 1 second longer and go 4 higher.', icon: 'combo', apply: s => { s.comboWindow += 1; s.comboCap += 4; } },
  { id: 'battery', name: 'Super battery', desc: 'The Super Stomp meter fills 50% faster.', icon: 'quake', apply: s => { s.superGain *= 1.5; } },
  { id: 'crater', name: 'Crater maker', desc: 'Super Stomps are 30% bigger.', icon: 'sinkhole', apply: s => { s.superSize *= 1.3; } },
  { id: 'bubbles', name: 'Bubble luck', desc: 'More power-up bubbles drop.', icon: 'lucky', apply: s => { s.lucky += 0.08; } },
  { id: 'calm', name: 'Calm feet', desc: 'The foot gets tired 15% slower.', icon: 'stretch', apply: s => { s.drain *= 0.85; } },
  { id: 'crit', name: 'Lucky heel', desc: '+8% chance for a MEGA stomp.', icon: 'crit', apply: s => { s.crit += 0.08; } },
  { id: 'heal', name: 'Bone broth', desc: 'Every squashed skeleton gives back a bit of energy.', icon: 'broth', apply: s => { s.killHeal += 0.5; } },
  { id: 'stone', name: 'Stone walls', desc: '+35 castle HP for this run (and repairs 35).', icon: ['CASTLE_ICONS', 'walls'], rare: true, apply: () => {}, now: () => { run.maxHp += 35; run.hp += 35; setCastleLook(false); updateCastleHud(); } },
  { id: 'shock', name: 'Aftershock', desc: 'Hitting 3 at once sends out a second shockwave.', icon: 'aftershock', rare: true, apply: s => { s.aftershock = true; } },
  { id: 'quake', name: 'Earthquake', desc: 'Every 8th stomp is a giant quake.', icon: 'tremor', rare: true, apply: s => { s.quake = true; } },
  { id: 'midas', name: 'Midas toe', desc: 'All coins ×1.5 for this run.', icon: 'gold', rare: true, apply: s => { s.coinMult *= 1.5; } },
  { id: 'heavy', name: 'Heavy heel', desc: 'Stomps do +1 damage.', icon: 'heavy', rare: true, apply: s => { s.damage += 1; } },
];
const perkIcon = p => (Array.isArray(p.icon) ? icon(...p.icon) : icon('ICONS', p.icon));
function withPerks(s) {
  s.superGain = s.superGain || 1; s.superSize = s.superSize || 1;   // v8h: the tree can raise these now
  for (const id of run.perks || []) PERKS.find(p => p.id === id)?.apply(s);
  enemies?.configure?.(s);
  return s;
}
// v8h: Balatro-style card juice. Each card face hangs on a spring: it tilts toward the cursor, lags behind and swings
// with the mouse's speed (so the mouse seems to have weight), pops and wiggles when the cursor arrives, lifts with a
// deeper shadow, catches a shine where the cursor is, and sways gently while idle.
const cardFX = (() => {
  const cards = []; let raf = 0, last = 0;
  const spring = (x, v, target, k, c, dt) => { v += (k * (target - x) - c * v) * dt; return [x + v * dt, v]; };
  function add(el, face, i) {
    const c = { el, face, i, hot: false, px: 0.5, py: 0.5, mvx: 0, lx: null, lt: 0,
      rx: 0, vrx: 0, ry: 0, vry: 0, rz: 0, vrz: 0, s: 1, vs: 0, y: 0, vy: 0 };
    const enter = () => {
      if (c.hot) return; c.hot = true; el.classList.add('hot');
      c.vs += reduced ? 0 : 2.6; c.vrz += reduced ? 0 : (Math.random() < 0.5 ? -1 : 1) * 70;   // pop + wiggle
      call('playCardHover');
    };
    const leave = () => { c.hot = false; el.classList.remove('hot'); c.lx = null; };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('focus', enter); el.addEventListener('blur', leave);
    el.addEventListener('pointermove', ev => {
      const r = el.getBoundingClientRect(), t = performance.now();
      c.px = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)); c.py = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      if (c.lx != null && t > c.lt) c.mvx = c.mvx * 0.6 + 0.4 * (ev.clientX - c.lx) / ((t - c.lt) / 1000);
      c.lx = ev.clientX; c.lt = t;
    });
    cards.push(c);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  function tick(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    for (let j = cards.length - 1; j >= 0; j--) { if (!cards[j].el.isConnected) cards.splice(j, 1); }
    if (!cards.length) { raf = 0; return; }
    const T = t / 1000;
    for (const c of cards) {
      c.mvx *= Math.exp(-dt * 7);                                     // the mouse's speed fades when it stops
      const H = c.hot && !reduced;
      const tRy = H ? (c.px - 0.5) * 26 : Math.sin(T * 1.1 + c.i * 2) * 2.5;
      const tRx = H ? -(c.py - 0.5) * 22 : Math.cos(T * 1.3 + c.i * 2) * 2;
      const tRz = (H ? Math.max(-10, Math.min(10, -c.mvx * 0.012)) : 0) + Math.sin(T * 0.9 + c.i * 1.7) * (c.hot ? 0.4 : 1.2);
      const tS = c.hot ? 1.07 : 1, tY = c.hot ? -14 : Math.sin(T * 1.6 + c.i) * 3;
      [c.rx, c.vrx] = spring(c.rx, c.vrx, tRx, 170, 13, dt);
      [c.ry, c.vry] = spring(c.ry, c.vry, tRy, 170, 13, dt);
      [c.rz, c.vrz] = spring(c.rz, c.vrz, tRz, 210, 9, dt);           // looser: this is the swing
      [c.s, c.vs] = spring(c.s, c.vs, tS, 260, 16, dt);
      [c.y, c.vy] = spring(c.y, c.vy, tY, 200, 18, dt);
      const f = c.face.style;
      f.transform = `translateY(${c.y.toFixed(2)}px) rotateX(${c.rx.toFixed(2)}deg) rotateY(${c.ry.toFixed(2)}deg) rotateZ(${c.rz.toFixed(2)}deg) scale(${c.s.toFixed(4)})`;
      f.setProperty('--lift', Math.max(0, -c.y).toFixed(1) + 'px');
      f.setProperty('--sx', (-c.ry * 0.8).toFixed(1) + 'px');          // the shadow slides away from the tilt
      f.setProperty('--gx', (c.px * 100).toFixed(1) + '%'); f.setProperty('--gy', (c.py * 100).toFixed(1) + '%');
    }
    raf = requestAnimationFrame(tick);
  }
  return { add };
})();
function offerCards() {
  if (run.cardsOpen) return;
  const pool = PERKS.filter(p => !(p.rare && run.perks.includes(p.id)) && !['shock', 'quake'].some(id => p.id === id && run.perks.includes(id)) && (!p.need || p.need()));

  const picks = [];
  while (picks.length < 3 && pool.length) {
    const rareOK = Math.random() < 0.22;
    const cands = pool.filter(p => !!p.rare === rareOK && !picks.includes(p));
    const c = pick(cands.length ? cands : pool.filter(p => !picks.includes(p)));
    if (!c) break; picks.push(c);
  }
  run.cardsOpen = true;
  const box = $('cards'), row = $('cardRow');
  row.textContent = '';
  picks.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pcard' + (p.rare ? ' rare' : '');
    b.style.animationDelay = (0.08 + i * 0.12) + 's';
    const ci = document.createElement('i'); ci.className = 'ci'; ci.innerHTML = perkIcon(p) || icon('ICONS', 'gear');
    const t = document.createElement('b'); t.textContent = p.name;
    const d = document.createElement('span'); d.textContent = p.desc;
    const face = document.createElement('div'); face.className = 'pface';
    face.append(ci, t, d); b.append(face);
    cardFX.add(b, face, i);
    b.addEventListener('click', () => pickCard(p, b));
    row.append(b);
  });
  box.hidden = false;
  call('playCardsAppear');
}
function pickCard(p, el) {
  if (!run.cardsOpen) return;
  run.cardsOpen = false;
  run.perks.push(p.id);
  for (const c of $('cardRow').children) c.classList.add(c === el ? 'picked' : 'gone');
  call('playCardPick'); if (p.rare) call('playPerkRare');
  p.now?.();
  st = withPerks(stats(save.owned));
  setTimeout(() => { $('cards').hidden = true; banner(p.name + '!', p.desc, p.rare ? 'gold' : '', perkIcon(p)); }, 480);
}
const BOSS_NAME = { king: 'Skeleton King', brute: 'Bone Brute', titan: 'Magma Titan', tyrant: 'Skeleton Tyrant', warden: 'Shield Warden', ringer: 'Bell Ringer' };
// v8f: the Magma Titan heats up: lava geysers burst under the foot and around the Titan
function onTitanHeat(e) {
  const fp = foot.root.position;
  geyser(fp.x, fp.z);
  for (let i = 0; i < 2; i++) { const a = rnd(0, Math.PI * 2), r = rnd(1.6, 2.6); geyser(clamp(e.x + Math.cos(a) * r, -10, 10), clamp(e.z + Math.sin(a) * r, -7.8, 7.8)); }
  callAt(e.x, 'playBruteRoar'); addTrauma(0.3);
  if (run.titanHints++ < 2) floater('It\'s hot! Wait until it cools, and dodge the geysers', new THREE.Vector3(e.x, 3.2, e.z), 'bad');
}
// v8f: Bone Buddies: one got squashed, its buddy starts raising it again
function onTwin(x, z, T) {
  fx.ring(x, z, 0.9, 0xc07bff);
  if (run.twinHints++ < 2) floater(`Squash its buddy within ${Math.round(T)} seconds!`, new THREE.Vector3(x, 1.6, z), 'bad');
}
function onTwinBack(e) {
  fx.ring(e.x, e.z, 1.1, 0xc07bff); fx.puff(new THREE.Vector3(e.x, 0.5, e.z), 6);
  callAt(e.x, 'playReassemble'); pow(['BACK AGAIN!', 'REVIVED!'], new THREE.Vector3(e.x, 1.4, e.z), 'hurt');
}
// v8f: stomped a glowing Magma Bones
function onBurn(pos) {
  const cost = Math.round(4 * st.hurtMult);
  run.energy -= cost; run.burns = (run.burns || 0) + 1;
  call('playSizzle');
  pow(['TSSSS!', 'HOT HOT!', 'SIZZLE!'], pos, 'hurt');
  floater(`-${cost} energy`, pos.clone().add(new THREE.Vector3(0, -0.5, 0)), 'bad');
  if (run.burns <= 2) floater('Too hot! Wait until it cools to dark rock', pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 'bad');
  fx.ember(pos, 8); fx.puff(pos, 4); foot.stub?.(); addTrauma(0.2); hurtFlash();
}
// an archer's arrow reached the foot
function onArrowHit(pos) {
  const cost = Math.round(5 * st.hurtMult);
  run.energy -= cost; run.arrowHits++;
  call('playArrowHitFoot');
  pow(['THWACK!', 'OUCH!', 'PING!'], pos, 'hurt');
  floater(`-${cost} energy`, pos.clone().add(new THREE.Vector3(0, -0.5, 0)), 'bad');
  if (run.arrowHits <= 2) floater('Keep your foot moving to dodge arrows!', pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 'bad');
  foot.stub?.(); addTrauma(0.3); hurtFlash();
}
function onKill(e, pos, how, tag) {
  if (run.vs) { run.vs.mail += e.T.boss ? 6 : 1; vsDrawSend(); }
  if (goal?.kind === 'bounty' && goal.e === e) goal.killed = true;
  if (how === 'magma') addPuddle(e.x, e.z);
  chargeSuper(e.T.boss ? 0.3 : e.T.heavy ? 0.08 : 0.05);
  if (state === 'run' && !run.queue.length && !run.finisher && enemies.alive <= 1 && run.wave > 0) finisher(pos);
  else punch(0.22, pos);
  run.combo = now - run.lastKill < st.comboWindow ? run.combo + 1 : 1;
  run.lastKill = now;
  run.bestCombo = Math.max(run.bestCombo, run.combo);
  let gain = e.T.coins * (e.elite ? 3 : 1) + st.bounty + Math.min(run.combo - 1, st.comboCap);
  if (tag === 'strike') { gain += 6; pow(['STRIKE!'], pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 'big'); }
  gain *= coinBoost();
  if (e.T.golden && st.goldrush) gain *= 2;
  gain *= e.coinMul || 1;   // v8h: a Gilded boss pays triple
  if (e.T.boss) gain *= st.bossCoins || 1;
  if (e.T.gem) gain *= st.gemMult || 1;
  if (e.T.boss && st.trophy) { gain *= 2; run.energy = Math.min(run.max, run.energy + 25); }
  const lucky = Math.random() < st.lucky;
  if (lucky) gain *= 3;
  gain = Math.round(gain * (nightAmt > 0.5 ? st.nightMult : 1) * st.coinMult);
  save.coins += gain; run.coins += gain; run.kills++; save.kills++;
  save.book[e.type] ||= 1;
  trophy('first'); if (save.kills >= 500) trophy('k500'); if (save.kills >= 2500) trophy('k2500');
  if (run.combo >= 10) trophy('c10'); if (run.combo >= 25) trophy('c25');
  if (e.T.boss) trophy({ king: 'king', titan: 'titan', tyrant: 'tyrant' }[e.type] || 'brute');
  run.energy = Math.min(run.max, run.energy + st.killHeal);
  fx.coins(pos, Math.min(e.T.boss ? 14 : 5, Math.ceil(gain / 2)));
  flyCoins(pos, gain);
  floater(lucky ? `LUCKY +${gain}` : `+${gain}`, pos.clone().add(new THREE.Vector3(0, 0.6, 0)), lucky ? 'gain lucky' : 'gain');
  for (let i = 0; i < Math.min(3, gain); i++) setTimeout(() => sfx.playCoinPop(run.combo + i), i * 60);
  const c = $('comboN');
  c.textContent = `×${run.combo}`;
  if (run.combo > 1) bump('comboN');
  const tier = COMBO_TIERS.findIndex(([n]) => n === run.combo);
  if (tier >= 0) { $('comboT').textContent = COMBO_TIERS[tier][1]; call('playComboTier', tier + 1); bump('comboT'); }
  maybeDrop(e);
  // comic words: always for the special ones, only now and then for routine kills (keeps it clean)
  const loud = run.combo >= 3 || e.T.heavy || e.T.boss || Math.random() < 0.4;
  if (!loud) { /* quiet kill */ }
  else if (how === 'smash') pow(['CRUNCH!', 'SMASH!', 'KRAK!', 'BONES!'], pos);
  else if (how === 'tiny') pow(['CRUNCH!', 'PIP!', 'CRICK!'], pos, 'small');
  else if (how === 'hound') pow(['YIPE!', 'WOOF... ', 'CRUNCH!'], pos);
  else if (how === 'mage') pow(['POOF!', 'NO MAGIC!', 'ZAPPED!'], pos);
  else if (how === 'big') pow(['TIMBER!', 'MEGA CRUNCH!'], pos, 'big');
  else if (how === 'pumpkin') pow(['SPLAT!', 'SMASHED!', 'PIE!'], pos);
  else if (how === 'slime') pow(['SPLOOSH!', 'GLOOP!'], pos);
  else if (how === 'hand') pow(['NO TOUCHING!', 'SNAP!'], pos);
  else if (how === 'shatter') pow(['SHATTER!', 'CRASH!', 'ICED!'], pos, 'big');
  else if (how === 'mimic') pow(['JACKPOT!', 'LOOT!'], pos, 'big');
  else if (how === 'crack') pow(['CRACK!', 'SKULLED!'], pos);
  else if (how === 'splat') pow(['SPLAT!', 'SQUISH!'], pos);
  else if (how === 'ghost') pow(['POOF!', 'BOO-HOO!', 'SPOOKED!'], pos);
  else if (how === 'bat') pow(['SPLAT!', 'SQUEAK!'], pos);
  else if (how === 'mole') pow(['WHACK!', 'BONK!'], pos);
  else if (how === 'fall') pow(['BYE!', 'WHEEE!', 'GULP!'], pos);
  if (e.T.golden) { banner('Gold!', `The golden skeleton paid +${gain}`, 'gold', icon('EVENT_ICONS', 'golden')); fx.sparkle(e.x, e.z); hitstop(0.15); call('playJackpot'); }
  if (e.type === 'mimic') { fx.coins(pos, 14); fx.sparkle(e.x, e.z); hitstop(0.12); }
  // every kill gets a tiny freeze-frame: bigger enemies, bigger crunch
  else if (!e.T.boss) hitstop(e.T.heavy ? 0.09 : e.T.size < 0.26 ? 0.02 : 0.035);
  if (e.T.boss) {
    banner(e.vname ? `${e.vname} ${BOSS_NAME[e.type]} down!` : ({ king: 'The King has fallen!', titan: 'The Titan crumbles!' }[e.type] || 'Bone Brute down!'), `+${gain} coins`, 'boss');
    call('playJackpot');
    hitstop(0.22); slowmo(0.9); addTrauma(0.7); call('duckMusic', 0.6, 1.2);
    fx.ring(e.x, e.z, 3.5, 0xffe07a);
  }
  persist();
}
function onHit(e, pos, kind) {
  if (kind === 'clink') { pow(['CLINK!', 'TINK!'], pos, 'small'); call('playClink'); if (run.clinkHints++ < 2) floater('Still climbing out!', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); return; }
  if (kind === 'spiked') return;
  if (kind === 'burn') return;
  if (kind === 'pair') { pow(['DOUBLE TROUBLE!', 'BOTH!'], pos, 'big'); reward(pos.x, pos.z, 6, '+6 pair bonus'); if (stat('pairs') >= 5) trophy('pairs'); return; }
  if (kind === 'phased') { pow(['WHOOSH!'], pos, 'small'); if (run.phaseHints++ < 2) floater('Wait until it\'s solid!', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); return; }
  fx.star(pos, e.T.boss ? 1.8 : 1.1);
  if (kind === 'knock') pow(['CLACK!', 'BONK!', 'RATTLE!'], pos);
  else if (kind === 'fling') { pow(['WHAM!', 'CRACK!', 'BONK!', 'CLONK!'], pos, 'big'); hitstop(0.06); addTrauma(0.2); if (run.flingHints++ < 1) floater('Tough one! Keep stomping', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); }
  else if (kind === 'oneshot') {   // v8h: a one-stomp kill: freeze-frame, flash, a white shockwave and a punchy word
    pow(['SPLAT!', 'CRUNCH!', 'POW!', 'FLAT!'], pos, 'big'); hitstop(0.07); addTrauma(0.16); punch(0.5, pos);
    fx.star(pos.clone().setY(0.5), 1.4); fx.ring(e.x, e.z, 1.3, 0xffffff); fx.dirt(e.x, e.z, 10);
  }
  else if (kind === 'stilts') { pow(['TIMBER!', 'WHOOPS!'], pos, 'big'); addTrauma(0.15); hitstop(0.05); }
  else if (kind === 'trick') { pow(['POOF!', 'TRICKED!'], pos, 'big'); if (run.trickHints++ < 2) floater('Only one is real!', pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad'); }
  else if (kind === 'decoy') { pow(['FAKE!', 'NOPE!', 'POOF!'], pos, 'small'); }
  else if (kind === 'snap') { if (goal?.e === e) goal.killed = true; pow(['SNAP!', 'CRACK!'], pos, 'big'); hitstop(0.05); addTrauma(0.15); if (run.snapHints++ < 1) floater('Snapped! Squash the crawling half', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); }
  else if (kind === 'popout') { pow(['POP!', 'OUTTA THERE!', 'GOTCHA!'], pos, 'big'); hitstop(0.05); addTrauma(0.15); if (run.whackHints++ < 1) floater('Popped it out of its grave!', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'gain'); }
  else if (kind === 'whack') { pow(['WHACK!', 'BACK DOWN!', 'BONK!'], pos, 'big'); hitstop(0.05); addTrauma(0.15); if (run.whackHints++ < 1) floater('Whack it back into its grave!', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'gain'); }
  else if (kind === 'shell') pow(['THUNK!', 'BONK!', 'DONK!'], pos);
  else if (kind === 'flip') pow(['FLIP!', 'TOPPLE!'], pos);
  else if (kind === 'squash') pow(['SPLAT!', 'SQUISH!', 'SPLOOT!'], pos);
  else if (kind === 'mole') pow(['BONK!', 'POP!'], pos);
  else if (kind === 'fuse') { pow(['HISSSS!'], pos, 'hurt'); if (run.fuseHints++ < 2) floater('It\'s going to blow!', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); }
  else if (kind === 'armor') { pow(['CLANG!', 'KLONK!', 'DING!'], pos, 'big'); hitstop(0.07); addTrauma(0.2); }
  else if (kind === 'big') { pow(['WHUMP!', 'OOF!', 'THOOM!'], pos, 'big'); hitstop(0.08); addTrauma(0.3); }
  else if (kind === 'bigdown') { pow(['TIMBER!'], pos, 'big'); hitstop(0.12); addTrauma(0.45); }
  else if (kind === 'pumpkin') pow(['CRACK!', 'THWOK!'], pos);
  else if (kind === 'mimic') pow(['CHING!', 'KA-CHING!'], pos);
  else if (kind === 'blink') return;
  else if (kind === 'dirt') { pow(['DIRT!', 'MISSED!'], pos, 'small'); if (run.digHints++ < 2) floater('It\'s underground! Wait for it to pop up', pos.clone().add(new THREE.Vector3(0, 1, 0)), 'bad'); return; }
  else if (kind === 'pop') { pow(['TA-DA!', 'SURPRISE!'], pos, 'small'); return; }
  else if (kind === 'knockoff') { pow(['KNOCKED OFF!', 'YEEHAW!'], pos, 'big'); hitstop(0.08); addTrauma(0.25); punch(0.5, pos); }

  else if (kind === 'umbrella') { if (now - (tyr.umbT || -9) > 0.6) { tyr.umbT = now; pow(['BOING!', 'BOUNCE!'], pos, 'small'); call('playPogoBoing'); if ((tyr.uHints = (tyr.uHints || 0) + 1) <= 2) floater('Wait till it folds shut!', pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad'); } }
  else if (kind === 'shieldblock') { if (now - (tyr.shieldT || -9) > 0.7) { tyr.shieldT = now; pow(['CLANG!', 'BLOCKED!'], pos, 'small'); call('playArmorClang', 1); if ((tyr.wHints = (tyr.wHints || 0) + 1) <= 3) floater('Get behind the shield!', pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad'); } }
  else if (kind === 'tyrantblock') { if (now - (tyr.blockT || -9) > 0.8) { tyr.blockT = now; pow(['CLANG!', 'TOO TOUGH!'], pos, 'small'); call('playArmorClang', 1); if (tyr.fistHints < 3 && e.tp !== 'down') floater('Wait for it to slam, then stomp its fist!', pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad'); } }
  else if (kind === 'tyrant') { pow(['CRUNCH!', 'KRAK!', 'WHAM!'], pos, 'big'); hitstop(0.1); addTrauma(0.35); punch(0.7, pos); fx.ring(e.fistX, e.fistZ, 1.2, 0xffd23f); }
  else if (kind === 'gem') {   // v8h: a gem skeleton took a hit
    pow(['CLINK!', 'SHINE!', 'TING!'], pos, 'big'); hitstop(0.04); addTrauma(0.1);
    const c = (3 + Math.round(run.wave / 2)) * (st.gemMult || 1); reward(e.x, e.z, c, `+${Math.round(c * st.coinMult * coinBoost())}`);
    floater(e.hp === 1 ? 'One more stomp!' : `${e.hp} more stomps!`, pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 'gain');
  }
  else if (kind === 'gemaway') { floater('It got away!', pos, 'bad'); call('playTeleport'); }
  else if (kind === 'sapphire') { pow(['FREEZE!'], pos, 'big'); call('playFreeze'); }
  else if (kind === 'amethyst') { pow(['SHATTER!'], pos, 'big'); floater('Catch the shards!', pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 'gain'); }
  else if (kind === 'emerald') { pow(['LUCKY!'], pos, 'big'); for (let i = 0; i < 2; i++) if (orbs.length < 6) dropPower(pick(Object.keys(POWERS)), clamp(e.x + (i ? 0.8 : -0.8), -6.4, 6.4), e.z); }
  else if (kind === 'diamond') { banner('Diamond!', 'The rarest skeleton of all. What a find!', 'gold', icon('ENEMY_ICONS', 'diamond')); slowmo(0.6); call('playJackpot'); }
  else if (kind === 'golden') {
    pow(['DING!', 'KA-CHING!', 'BLING!'], pos, 'big');
    const c = 6 + run.wave; reward(e.x, e.z, c, `+${Math.round(c * st.coinMult * coinBoost())}`);
    fx.coins(pos, 8); fx.sparkle?.(e.x, e.z); hitstop(0.05); addTrauma(0.14);
    floater(e.hp === 1 ? 'One more stomp!' : `${e.hp} more stomps!`, pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 'gain');
  }

  else if (kind === 'brute') { pow(['WHAM!', 'BOOM!', 'KA-POW!'], pos, 'big'); hitstop(0.12); addTrauma(0.35); }
  else if (kind === 'bossdown') { pow(['K.O.!'], pos, 'big'); hitstop(0.2); addTrauma(0.6); punch(1, pos); slowmo(0.9); }
}
function onArmor(e, piece, pos) {
  pow(['CLANG!', 'KLONK!'], pos, 'big');
  const obj = e.m.makePiece?.(piece);
  if (obj) fx.piece(obj, pos);
  hitstop(0.1);
}
// a boom beetle went off
function onExplode(x, z, r, caught) {
  fx.explosion(x, z, r);
  callAt(x, 'playExplosion', clamp(r / 2.2, 0.5, 2));
  pow(['KA-BOOM!', 'BOOM!', 'KABLAM!'], new THREE.Vector3(x, 1.4, z), 'big');
  hitstop(0.12); addTrauma(0.55); fovKick = Math.max(fovKick, 1.4);
  world.crater?.(x, z, r * 0.45);
  world.impact?.(x, z, r, 1.6);
  ground.stomp(x, z, r * 0.5, 3);
  if (caught && st.blastBounty) { const b = caught * st.blastBounty; reward(x, z, b, `Big bang +${b}`); }
  if (caught >= 2) pow([`${caught}× CHAIN!`], new THREE.Vector3(x, 2.2, z), 'big');
  // a foot standing in the blast gets singed
  const fp = foot.root.position;
  if (fp.y < 1.1 && Math.hypot(fp.x - x, fp.z - z) < r && !st.armored) hurt(Math.round(6 * st.hurtMult), 'boom', fp.x, fp.z);
}
function onFall(e) { callAt(e.x, 'playFall'); }
// coins from events and treasure
function reward(x, z, coins, label) {
  coins = Math.round(coins * st.coinMult);
  save.coins += coins; run.coins += coins; persist();
  const p = new THREE.Vector3(x, 1, z);
  fx.coins(p, Math.min(12, coins));
  flyCoins(p, coins);
  floater(label || `+${coins}`, p.clone().add(new THREE.Vector3(0, 0.8, 0)), 'gain lucky');
  for (let i = 0; i < 4; i++) setTimeout(() => sfx.playCoinPop(i + 2), i * 70);
}
function onSteal(e, pos) {
  const cost = Math.round(9 * st.hurtMult);
  run.energy -= cost; run.lost++;
  world.hoard?.take?.(); hoardLevel();
  pow(['YOINK!', 'SNATCH!'], pos, 'hurt');
  floater(`Gold stolen! -${cost} energy`, pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 'bad');
  addTrauma(0.2); hurtFlash();
}
// ---------- v7: the castle ----------
// Skeletons that reach the castle rear up and bash it. Every bash costs a life and the castle looks worse;
// when the last life is gone it collapses and the run is over.
function hoardLevel() { world.home?.reset?.(); }
// v8h: 6 looks by HP: clean, smoke wisp, roof blown off, flames, wrecked, ablaze (3 structural levels, each with a worse half-step)
const castleStage = () => { const f = run.hp / run.maxHp; return f > 0.8 ? 0 : f > 0.62 ? 1 : f > 0.45 ? 2 : f > 0.3 ? 3 : f > 0.15 ? 4 : 5; };
const castleLevel = () => (run.hp <= 0 ? 3 : castleStage() >> 1);
function setCastleLook(animate) { world.home?.setWear?.(castleStage() & 1); world.home?.setDamage?.(castleLevel(), animate); }
// how hard each kind hits the castle: tiny ones barely scratch it, big ones and bosses hurt
const TINY_HIT = new Set(['boneling', 'mini', 'hlegs', 'htorso', 'bat', 'slime', 'slime2', 'slime3', 'shroom', 'beetle', 'hopper', 'hand']);
const HIT_DMG = { decoy: 0, hound: 4, big: 16, knight: 8, viking: 8, totem: 12, rider: 9, golden: 5, magma: 8, frost: 7, bomber: 10, brute: 28, king: 34, titan: 40, tyrant: 30, grappler: 6, warden: 26, ringer: 24 };
function castleDamage(e) {
  const base = e.type in HIT_DMG ? HIT_DMG[e.type] : TINY_HIT.has(e.type) ? 3 : e.T?.boss ? 28 : 6;
  const w = run.wave, k = 1 + 0.015 * (Math.min(w, 20) - 1) + 0.04 * Math.max(0, w - 20);   // v8h: from wave 20 hits grow faster
  return Math.max(1, Math.round(base * Math.min(2.6, k) * (st.castleArmor || 1)));
}
// v8h: skeletons hidden behind the castle (as seen from the camera) get a glowing x-ray outline
const _xc = new THREE.Vector3();
// ---------- v8h: the Skeleton Tyrant (mega boss) ----------
// Danger marks on the ground (a red ring whose fill grows until the slam), a stunned foot if you stay inside,
// bone spears raining from the sky, and a pulsing gold target on its fist while it lies on the ground.
const MARK_MAT = new THREE.ShaderMaterial({
  uniforms: { uK: { value: 0 }, uCol: { value: new THREE.Color(0xff2a1a) }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uK; uniform vec3 uCol; uniform float uT; varying vec2 vUv;
  void main() {
    float d = length(vUv * 2.0 - 1.0), aa = fwidth(d) * 1.2;
    float edge = smoothstep(0.86 - aa, 0.86, d) * (1.0 - smoothstep(0.97, 0.97 + aa, d));
    float fill = (1.0 - smoothstep(uK - aa, uK, d)) * 0.42;
    float stripes = 0.5 + 0.5 * sin((vUv.x + vUv.y) * 40.0 - uT * 8.0);
    float a = max(edge * (0.75 + 0.25 * sin(uT * 18.0)), fill * (0.75 + 0.25 * stripes)) * (1.0 - smoothstep(0.97, 1.0, d));
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(uCol, vec3(1.0), edge * 0.25), a);
  }`,
  transparent: true, depthWrite: false,
});
const tyr = { marks: [], spears: [], stun: 0, stunFx: 0, hints: 0, fistHints: 0 };
function addMark(x, z, r, T, col = 0xff2a1a, kind = 'slam') {
  const mt = MARK_MAT.clone(); mt.uniforms.uCol.value.setHex(col);
  const m = new THREE.Mesh(GEO.ringPlane, mt); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.08, z); m.scale.setScalar(r); m.renderOrder = 4;
  scene.add(m); const k = { m, t: 0, T, x, z, r, kind }; tyr.marks.push(k); return k;
}
function dropMark(k) { scene.remove(k.m); k.m.material.dispose(); tyr.marks.splice(tyr.marks.indexOf(k), 1); }
function stunFoot(T) {
  if (tyr.stun > 0) return;
  T *= st.stunMult || 1; tyr.stun = T; run.energy -= 8; addTrauma(0.5); hitstop(0.08);
  pow(['DIZZY!', 'BONK!', 'OUCH!'], foot.root.position.clone().setY(2), 'big hurt'); call('playBoneHit');
  if (tyr.hints++ < 2) floater('Get out of the red circles!', foot.root.position.clone().setY(2.6), 'bad');
}
function boneSpear() {
  const g = new THREE.Group(), mat = MAT.boneBig ||= new THREE.MeshPhysicalMaterial({ color: 0xf1e6cc, roughness: 0.45, clearcoat: 0.4 });
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.3, 10), mat); g.add(sh);
  for (const y of [-0.65, 0.65]) for (const x of [-0.08, 0.08]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mat); b.position.set(x, y, 0); g.add(b); }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); return g;
}
// ---------- v8h: the island flips over every 10 waves (meadow <-> lava) and brings a new map twist ----------
const TWISTS = {
  meteors: { name: 'Meteor shower', desc: 'Fireballs fall from the sky: keep your foot out of the red circles (they squash skeletons too).' },
  wind: { name: 'Gale', desc: 'A strong wind pushes the skeletons sideways, and it keeps changing direction.' },
  tremors: { name: 'Tremors', desc: 'Now and then the ground shakes and throws every skeleton back.' },
};
const flip = { t: -1 };
function flipMap() {
  flip.t = 0; flip.swapped = false; flip.to = world.theme?.() === 'lava' ? 'meadow' : 'lava';
  const keys = Object.keys(TWISTS).filter(k => k !== run.twist); run.twist = pick(keys); run.twT = 6; run.windDir = 1;
  run.spawnT = Math.max(run.spawnT, 3); call('playWhoosh', 1);
  if (st.flipCoins) setTimeout(() => { if (state === 'run') { const c = 20 + 2 * run.wave; reward(0, 0, c, `Flip bonus! +${Math.round(c * st.coinMult * coinBoost())}`); } }, 2000); call('duckMusic', 0.5, 2);
  setTimeout(() => { if (state === 'run') banner('The island flipped!', `${TWISTS[run.twist].name}: ${TWISTS[run.twist].desc}`, 'gold'); }, 1900);
}
function updateFlip(dt) {
  if (flip.t < 0) return;
  flip.t += dt; const T = 1.8, k = Math.min(1, flip.t / T), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
  world.root.rotation.x = e * Math.PI * 2; world.root.position.y = Math.sin(k * Math.PI) * 1.4;
  addTrauma(0.02);
  if (!flip.swapped && k >= 0.5) { flip.swapped = true; setMap(flip.to, false); }
  if (k >= 1) { flip.t = -1; world.root.rotation.x = 0; world.root.position.y = 0; addTrauma(0.55); fx.ring(0, 0, 4, 0xffffff); fx.dirt(0, 0, 30); call('playBruteFall'); }
}
// v8h skill 'Dust devil': a whirl of dust that throws skeletons back; 'Beacon': the castle blasts its attackers
const DEVIL = { geo: new THREE.CylinderGeometry(0.9, 0.18, 2.6, 18, 1, true).translate(0, 1.3, 0), mat: new THREE.MeshBasicMaterial({ color: 0xd9c6a0, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }) };
const devils = [];
function dustDevil(x, z) {
  const o = new THREE.Mesh(DEVIL.geo, DEVIL.mat.clone()); o.position.set(x, 0, z); o.scale.set(0.2, 0.2, 0.2); scene.add(o);
  devils.push({ o, t: 0, x, z, hit: 0 }); call('playWind'); pow(['WHIRL!'], new THREE.Vector3(x, 2, z), 'small');
}
function updateDevils(dt) {
  for (const d of [...devils]) {
    d.t += dt; const k = d.t / 1.1;
    d.o.rotation.y += dt * 14; d.o.scale.set(0.4 + 0.8 * Math.min(1, k * 3), Math.min(1, k * 4), 0.4 + 0.8 * Math.min(1, k * 3)); d.o.material.opacity = 0.45 * (1 - k);
    if (Math.random() < dt * 30) fx.dust(d.x + rnd(-0.6, 0.6), d.z + rnd(-0.6, 0.6), 0.4);
    if (d.t > 0.15 && !d.hit) { d.hit = 1; enemies.area(d.x, d.z, 1.9, 'push', st); }
    if (k >= 1) { scene.remove(d.o); d.o.material.dispose(); devils.splice(devils.indexOf(d), 1); }
  }
  if (st.beacon && state === 'run' && !run.cardsOpen) {
    run.beaconT = (run.beaconT ?? 12) - dt;
    if (run.beaconT <= 0) {
      const atk = enemies.list.filter(e => e.mode === 'attack');
      if (atk.length) {
        run.beaconT = 12; const H = HOARD();
        fx.ring(H.x, H.z, H.r + 1.6, 0x9fe6ff); fx.ring(H.x, H.z, H.r + 0.8, 0xffffff); call('playThunder'); addTrauma(0.3);
        pow(['BEACON!'], new THREE.Vector3(H.x, 3.2, H.z), 'big');
        for (const e of atk) enemies.strike(e, st);
      } else run.beaconT = 0.5;
    }
  }
}
function updateTwist(dt) {
  updateDevils(dt);
  if (!run.twist || state !== 'run' || run.cardsOpen) return;
  run.twT -= dt;
  if (run.twist === 'wind') {
    for (const e of enemies.list) if (e.mode === 'walk' && !e.T.boss && !e.T.still) e.x = clamp(e.x + run.windDir * 0.45 * dt, -W / 2 + 0.5, W / 2 - 0.5);
    if (run.twT <= 0) { run.twT = rnd(9, 13); run.windDir = -run.windDir; fx.wind(run.windDir); call('playWind'); }
  } else if (run.twist === 'meteors') {
    if (run.twT <= 0 && run.queue.length + enemies.list.length > 0) {
      run.twT = rnd(7, 10);
      const fp = foot.root.position, spots = [[rnd(-6, 6), rnd(-4, 3.5)], [rnd(-6, 6), rnd(-4, 3.5)]];
      if (Math.random() < 0.5 && !st.meteorSafe) spots.push([fp.x + rnd(-0.5, 0.5), fp.z + rnd(-0.5, 0.5)]);
      const H = HOARD();
      for (const [x, z] of spots) {
        if (Math.hypot(x - H.x, z - H.z) < H.r + 0.8) continue;   // never on the castle
        const k = addMark(x, z, 0.9, 1.4, 0xff7a1a, 'rain');
        const o = new THREE.Mesh(GEO.puff, MAT.fire); o.scale.setScalar(2.4); o.position.set(x + 3, 14, z - 2);
        scene.add(o); tyr.spears.push({ o, x, z, vy: -12, mark: k, kind: 'meteor', vx: -3 / 1.1, vz: 2 / 1.1 });
      }
    }
  } else if (run.twist === 'tremors') {
    if (run.twT <= 0.9 && !run.twWarn) { run.twWarn = true; call('playGroundBreak'); }
    if (run.twWarn) addTrauma(0.03);
    if (run.twT <= 0) {
      run.twT = rnd(13, 17) * (st.tremorLord ? 0.5 : 1); run.twWarn = false;
      if (enemies.list.length) { enemies.area(0, 0, 30, 'push', st); pow(['QUAKE!'], new THREE.Vector3(0, 2.5, 0), 'big'); addTrauma(0.5); for (let i = 0; i < 4; i++) world.crack?.(rnd(-5, 5), rnd(-3.5, 3), 1); }
    }
  }
}
// ---------- v8h: Versus (beta) ----------
const VS_SEND = [
  { key: '1', type: 'boneling', n: 4, cost: 6, name: '4 Bonelings' },
  { key: '2', type: 'grappler', n: 1, cost: 8, name: 'a Grappler' },
  { key: '3', type: 'rocket', n: 2, cost: 12, name: '2 Rocket Bones' },
  { key: '4', type: 'shadow', n: 2, cost: 12, name: '2 Phantom Bones' },
  { key: '5', type: 'brute', n: 1, cost: 30, name: 'a Bone Brute' },
];
const online = createOnline({ onMessage: vsMessage, onStatus: vsStatus });
function olStatus(t) { $('olStatus').textContent = t; }
function vsStatus(s) {
  if (s === 'waiting') olStatus(online.role === 'host' ? 'Waiting for your friend\'s reply code…' : 'Send the reply code to your friend. Waiting for them to connect…');
  else if (s === 'connecting') olStatus('Connecting…');
  else if (s === 'open') {
    olStatus('Connected! Starting the match…'); call('playBuy');
    if (online.role === 'host') setTimeout(() => { online.send({ t: 'start' }); vsStart(); }, 900);
  } else if (s === 'failed' || s === 'disconnected' || s === 'closed') {
    if (state === 'run' && run.vs && !run.vs.over) { run.vs.over = true; banner('Connection lost', 'Your friend left the match. Keep playing, or rest to end it.', 'boss'); $('vsFriend').textContent = 'Friend: left'; }
    else if (!$('online').hidden) olStatus(s === 'failed' ? 'Could not connect. Both of you need to be online; some school or office networks block this. Try again?' : 'Disconnected.');
  }
}
function vsStart() { $('online').hidden = true; $('tree').hidden = true; startRun('vs'); banner('Versus!', 'Stomp skeletons to earn Bone Mail, then send skeletons to your friend with keys 1 to 5.', 'gold'); }
function vsMessage(m) {
  if (m.t === 'start') { if (state !== 'run' || !run.vs) vsStart(); return; }
  if (!run.vs || state !== 'run') return;
  if (m.t === 'st') { run.vs.friend = m; $('vsFriend').textContent = `Friend: wave ${m.w} · castle ${Math.max(0, Math.round(100 * m.hp / Math.max(1, m.mh)))}%`; }
  else if (m.t === 'send') {
    const o = VS_SEND.find(o => o.type === m.type); if (!o) return;
    for (let i = 0; i < o.n; i++) run.queue.unshift(o.type);
    run.spawnT = Math.min(run.spawnT, 0.4); run.seen.add(o.type);
    banner('Bone Mail!', `Your friend sent you ${o.name}!`, 'boss', icon('ENEMY_ICONS', o.type)); call('playBossWarning'); addTrauma(0.25);
  } else if (m.t === 'quake') { addTrauma(0.6); pow(['RUMBLE!'], new THREE.Vector3(0, 2.5, 0), 'big'); floater('Your friend Super Stomped!', new THREE.Vector3(0, 3.4, 0), 'bad'); enemies.area(0, 0, 30, 'push', st); }
  else if (m.t === 'over') vsWin();
}
function vsSend(i) {
  const o = VS_SEND[i]; if (!o || !run.vs || state !== 'run' || run.vs.over || run.vs.mail < o.cost) return;
  if (!online.send({ t: 'send', type: o.type })) return;
  run.vs.mail -= o.cost; vsDrawSend(); call('playWhoosh', 1);
  floater(`Sent ${o.name}!`, foot.root.position.clone().setY(2.2), 'gain');
}
function vsDrawSend() {
  if (!run.vs) return;
  $('vsMail').textContent = run.vs.mail;
  const box = $('vsSend');
  if (!box.firstChild) {
    box.innerHTML = VS_SEND.map((o, i) => `<button type="button" data-i="${i}" title="Send ${o.name} (${o.cost} Bone Mail)"><kbd>${o.key}</kbd><i>${icon('ENEMY_ICONS', o.type) || ''}</i>${o.cost}</button>`).join('');
    box.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) vsSend(+b.dataset.i); });
  }
  [...box.children].forEach((b, i) => { const ok = run.vs.mail >= VS_SEND[i].cost; b.disabled = !ok; b.classList.toggle('ok', ok); });
}
function vsWin() {
  if (!run.vs || run.vs.over) return;
  run.vs.over = true; run.vs.won = true;
  const prize = 60 + 6 * run.wave; save.coins += prize; run.coins += prize; persist();
  banner('You won the match!', `Your friend is out. +${prize} coins`, 'gold'); call('playJackpot'); fx.sparkle?.(0, 0);
  setTimeout(() => { if (state === 'run' && run.vs) endRun(false); }, 2200);
}
function vsLose(why, fell) {
  run.vs.over = true; online.send({ t: 'over' });
  banner('You lost the match', `${why} Nothing is lost from your save.`, 'boss');
  if (!fell) endRun(false);
}
function updateVs(dt) {
  if (!run.vs || state !== 'run') return;
  run.vs.stT -= dt;
  if (run.vs.stT <= 0) { run.vs.stT = 1; online.send({ t: 'st', w: run.wave, hp: Math.round(run.hp), mh: run.maxHp, k: run.kills }); }
}
addEventListener('keydown', e => { if (run.vs && state === 'run' && /^Digit[1-5]$/.test(e.code)) vsSend(+e.code.slice(5) - 1); });
function openOnline() {
  $('online').hidden = false; $('olStep0').hidden = false; $('olHostBox').hidden = true; $('olJoinBox').hidden = true; $('olReplyBox').hidden = true; olStatus('');
  for (const id of ['olOffer', 'olAnswerIn', 'olOfferIn', 'olAnswer']) $(id).value = '';
}
const olErr = err => olStatus(err?.message || String(err));
const copy = id => { const t = $(id); t.select(); (navigator.clipboard?.writeText(t.value) || Promise.reject()).then(() => olStatus('Copied!'), () => { try { document.execCommand('copy'); olStatus('Copied!'); } catch { olStatus('Select the code and copy it.'); } }); };
$('vsBtn')?.addEventListener('click', () => { sfx.playClick(); openOnline(); });
$('olClose')?.addEventListener('click', () => { sfx.playClick(); online.close(); $('online').hidden = true; });
$('olHost')?.addEventListener('click', async () => { sfx.playClick(); $('olStep0').hidden = true; $('olHostBox').hidden = false; olStatus('Making your invite code…'); try { $('olOffer').value = await online.host(); } catch (err) { olErr(err); } });
$('olJoin')?.addEventListener('click', () => { sfx.playClick(); $('olStep0').hidden = true; $('olJoinBox').hidden = false; olStatus(''); });
$('olConnect')?.addEventListener('click', async () => { sfx.playClick(); try { await online.accept($('olAnswerIn').value); } catch (err) { olErr(err); } });
$('olMakeReply')?.addEventListener('click', async () => { sfx.playClick(); olStatus('Making your reply code…'); try { $('olAnswer').value = await online.join($('olOfferIn').value); $('olReplyBox').hidden = false; } catch (err) { olErr(err); } });
$('olCopy1')?.addEventListener('click', () => copy('olOffer'));
$('olCopy2')?.addEventListener('click', () => copy('olAnswer'));
function onShrinkAim(e, a) { addMark(a.x, a.z, 0.95, 0.9, 0xb04bff, 'shrink'); }
function onShrinkZap(e, a) {
  for (const k of [...tyr.marks]) if (k.kind === 'shrink' && Math.hypot(k.x - a.x, k.z - a.z) < 0.1) dropMark(k);
  fx.arc(e.x, e.z, a.x, a.z); call('playZap');
  const fp = foot.root.position;
  if (Math.hypot(fp.x - a.x, fp.z - a.z) < 1.05) { run.shrinkT = st.rubber ? 2.5 : 5; pow(['SHRUNK!', 'TINY!'], fp.clone().setY(1.8), 'big hurt'); if ((tyr.sHints = (tyr.sHints || 0) + 1) <= 2) floater('Move away from the purple circle!', fp.clone().setY(2.4), 'bad'); }
  else pow(['MISSED!'], new THREE.Vector3(a.x, 0.8, a.z), 'small');
}
function onBell(e, kind) {   // v8h: the Bell Ringer
  if (kind === 'warn') { addMark(e.x, e.z, BELL_R, 1.1, 0xffc23a, 'bell'); return; }
  for (const k of [...tyr.marks]) if (k.kind === 'bell') dropMark(k);
  fx.ring(e.x, e.z, BELL_R * 1.05, 0xffc23a); addTrauma(0.35); call('playThunder'); call('playClink');
  pow(['GONG!!'], new THREE.Vector3(e.x, 3.4, e.z), 'big');
  const fp = foot.root.position; if (Math.hypot(fp.x - e.x, fp.z - e.z) < BELL_R) stunFoot(1.3);
  floater('Skeletons speed up!', new THREE.Vector3(e.x, 2.6, e.z), 'bad');
}
const BELL_R = 2.6;
function onTyrant(e, kind, d = {}) {
  if (kind === 'mark') { for (const [x, z] of d.spots) addMark(x, z, d.r, d.T); call('playBossWarning'); }
  else if (kind === 'slam') {
    for (const k of [...tyr.marks]) if (k.kind === 'slam') dropMark(k);
    const fp = foot.root.position;
    for (const [x, z] of d.spots) {
      fx.ring(x, z, d.r * 1.3, 0xff6a2a); fx.dirt(x, z, 22); fx.dust?.(x, z, 0.9); world.crack?.(x, z, 2);
      if (Math.hypot(fp.x - x, fp.z - z) < d.r + 0.15) stunFoot(1.5);
    }
    addTrauma(0.65); hitstop(0.06); call('playBruteFall'); call('playGroundBreak');
    pow(['SLAM!', 'KA-BOOM!'], new THREE.Vector3(d.spots[0][0], 1.2, d.spots[0][1]), 'big');
  }
  else if (kind === 'fist') {
    const k = addMark(d.x, d.z, 0.85, d.T, 0xffd23f, 'fist'); k.fist = true;
    if (tyr.fistHints++ < 3) floater('Stomp its fist!', new THREE.Vector3(d.x, 1.6, d.z), 'gain');
  }
  else if (kind === 'up') { for (const k of [...tyr.marks]) if (k.kind === 'fist') dropMark(k); }
  else if (kind === 'rain') {
    call('playBossWarning'); pow(['BONE RAIN!'], new THREE.Vector3(e.x, 4.6, e.z), 'big');
    d.spots.forEach(([x, z], i) => {
      const k = addMark(x, z, 0.75, d.T + i * 0.12, 0xff2a1a, 'rain');
      const sp = boneSpear(); sp.position.set(x + rnd(-0.4, 0.4), 11 + i * 1.6, z); sp.rotation.set(rnd(-0.3, 0.3), rnd(0, 6), rnd(-0.3, 0.3));
      scene.add(sp); tyr.spears.push({ o: sp, x, z, vy: -14, mark: k });
    });
  }
  else if (kind === 'rage') {
    banner('The Tyrant is furious!', 'Faster slams, two circles at once, and it calls its minions.', 'boss', icon('ENEMY_ICONS', 'tyrant'));
    addTrauma(0.6); call('playBossWarning'); fx.ring(e.x, e.z, 3, 0xff2a1a); slowmo(0.5);
  }
}
function updateTyrant(dt) {
  for (const k of [...tyr.marks]) {
    k.t += dt; k.m.material.uniforms.uK.value = Math.min(1, k.t / k.T) * 0.86; k.m.material.uniforms.uT.value = now;
    if (k.fist) { k.m.material.uniforms.uK.value = 0.86; k.m.scale.setScalar(k.r * (1 + 0.12 * Math.sin(now * 12))); }
    if (k.t > k.T + 3) dropMark(k);   // safety
  }
  for (const s of [...tyr.spears]) {
    s.vy -= 20 * dt; s.o.position.y += s.vy * dt; s.o.rotation.x += dt * 2;
    if (s.vx) { s.o.position.x += s.vx * dt; s.o.position.z += s.vz * dt; if (Math.random() < dt * 30) fx.puff?.(s.o.position.clone(), 1); }
    if (s.o.position.y <= 0.5 && s.kind === 'meteor') {   // a meteor: a small explosion that squashes skeletons and stuns the foot
      scene.remove(s.o); tyr.spears.splice(tyr.spears.indexOf(s), 1); if (tyr.marks.includes(s.mark)) dropMark(s.mark);
      const mr = st.meteorSafe ? 1.4 : 0.9; fx.explosion(s.x, s.z, mr); call('playExplosion'); addTrauma(0.25); enemies.area(s.x, s.z, mr, 'hit', st);
      const fp = foot.root.position; if (Math.hypot(fp.x - s.x, fp.z - s.z) < 0.95) stunFoot(1.1);
      continue;
    }
    if (s.o.position.y <= 0.5) {
      scene.remove(s.o); tyr.spears.splice(tyr.spears.indexOf(s), 1); if (tyr.marks.includes(s.mark)) dropMark(s.mark);
      fx.bones(new THREE.Vector3(s.x, 0.4, s.z), 6, true); fx.dirt(s.x, s.z, 8); fx.ring(s.x, s.z, 0.8, 0xfff0d8, false); addTrauma(0.12);
      const fp = foot.root.position; if (Math.hypot(fp.x - s.x, fp.z - s.z) < 0.85) stunFoot(1.2);
      enemies.area?.(s.x, s.z, 0.7, 'hit', st);   // its own minions get squashed too
    }
  }
  if (tyr.stun > 0) {
    tyr.stun -= dt; tyr.stunFx -= dt;
    if (tyr.stunFx <= 0) { tyr.stunFx = 0.25; fx.sparkle?.(foot.root.position.x, foot.root.position.z); }
  }
  if (state !== 'run' && (tyr.marks.length || tyr.spears.length)) { for (const k of [...tyr.marks]) dropMark(k); for (const s2 of tyr.spears) scene.remove(s2.o); tyr.spears.length = 0; }
}
// ---------- v8h: grapplers ----------
// A grappler's hook latches onto the shoe: a rope runs from its hand to the ankle, the foot follows the mouse
// more sluggishly, and energy drains while it hangs on. Shake the mouse hard (quick back-and-forth) to throw
// it off; Spiked sole rips hooks loose by itself.
const ROPE = { mat: new THREE.MeshStandardMaterial({ color: 0xb08a55, roughness: 0.8 }), geo: new THREE.CylinderGeometry(0.03, 0.03, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
  hook: new THREE.TorusGeometry(0.09, 0.025, 6, 14, Math.PI * 1.3), iron: new THREE.MeshStandardMaterial({ color: 0x5a6270, roughness: 0.3, metalness: 0.8 }) };
const hooked = new Map();   // grappler -> { rope, hook, t }
let shake = { score: 0, lastSx: 0, lastX: 0, lastT: 0, hint: 0 };
function onHooked(e) {
  const rope = new THREE.Mesh(ROPE.geo, ROPE.mat), hook = new THREE.Mesh(ROPE.hook, ROPE.iron);
  rope.castShadow = true; scene.add(rope, hook);
  hooked.set(e, { rope, hook, t: 0 });
  callAt(e.x, 'playClink'); addTrauma(0.12);
  pow(['HOOKED!', 'GOTCHA!'], foot.root.position.clone().setY(1.6), 'small hurt');
  if (shake.hint++ < 2) floater('Shake the mouse to throw it off!', foot.root.position.clone().setY(2.2), 'bad');
}
function onHookMiss(e, fp) { pow(['MISSED!'], new THREE.Vector3(fp.x, 0.8, fp.z), 'small'); }
function unhook(e, why) {
  const h = hooked.get(e); if (!h) return;
  scene.remove(h.rope, h.hook); hooked.delete(e);
  if (e.hook && !e.dead) { e.hook = false; e.grT = 6; if (why !== 'quiet') enemies.knockDown?.(e); }
  e.hook = false;
}
function shakeOff(why) {
  if (!hooked.size) return;
  const p = foot.root.position.clone().setY(1.2);
  pow(why === 'spikes' ? ['SPIKED!', 'OUCH!'] : ['SHAKEN OFF!', 'BEGONE!'], p, 'big'); addTrauma(0.2); fx.ring(p.x, p.z, 1.1, 0xffe08a);
  for (const e of [...hooked.keys()]) unhook(e, why);
  call('playWhoosh'); stat('shakes'); shake.score = 0;
}
function trackShake(ev) {   // fast reversals of the pointer's horizontal or vertical direction build up a shake
  const t = performance.now() / 1000, dt = Math.max(1e-3, t - shake.lastT), vx = (ev.clientX - shake.lastX) / dt;
  shake.score = Math.max(0, shake.score - (t - shake.lastT) * 1.6);
  const sx = Math.sign(vx);
  if (Math.abs(vx) > 600 && sx && sx !== shake.lastSx) { shake.score += 1; shake.lastSx = sx; }
  shake.lastX = ev.clientX; shake.lastT = t;
  if (hooked.size && shake.score >= (st.spikes ? 2 : 3) - (st.gripRes ? 1 : 0)) shakeOff('shake');
}
function updateHooks(dt) {
  if (!hooked.size) return 1;
  const fp = foot.root.position;
  for (const [e, h] of [...hooked]) {
    if (!enemies.list.includes(e) || e.dead || !e.hook || e.mode !== 'walk' || state !== 'run') { unhook(e, 'quiet'); continue; }
    h.t += dt;
    const hand = new THREE.Vector3(e.x, (e.m.height || 1.3) * 0.75, e.z), ank = new THREE.Vector3(fp.x, Math.max(0.25, fp.y + 0.12), fp.z);
    const d = hand.distanceTo(ank);
    h.rope.position.copy(hand); h.rope.lookAt(ank); h.rope.scale.set(1, 1, d);
    h.hook.position.copy(ank); h.hook.lookAt(hand); 
    run.energy -= (st.spikes ? 1.2 : 2.2) * (st.gripRes ? 0.5 : 1) * dt;   // it drags on you
    if (d > 7.5) { unhook(e); pow(['SNAP!'], hand, 'small'); }   // pulled too far: the rope snaps (and it falls over)
    if (st.spikes >= 2 && h.t > 0.6) { unhook(e, 'spikes'); enemies.strike?.(e, st); pow(['SPIKED!'], ank, 'big'); }
    else if (st.spikes === 1 && h.t > 2.2) shakeOff('spikes');
  }
  return 1 / (1 + 0.8 * hooked.size);   // the foot follows the mouse more slowly
}
function updateXray() {
  if (!enemies?.setXray) return;
  const H = HOARD(), C = camera.getWorldPosition(_xc), R = (world.home?.r || 1.3) * 0.95, TOP = 2.7;
  const fell = world.home?.level >= 3;
  for (const e of enemies.list) {
    let hide = false;
    if (!fell && e.mode !== 'gone' && e.y > -0.5) {
      const py = Math.max(0, e.y) + 0.6, dx = e.x - C.x, dy = py - C.y, dz = e.z - C.z, hh = dx * dx + dz * dz || 1;
      const t = -((C.x - H.x) * dx + (C.z - H.z) * dz) / hh;
      if (t > 0 && t < 0.97) {
        const qx = C.x + dx * t - H.x, qz = C.z + dz * t - H.z, qy = C.y + dy * t;
        hide = qx * qx + qz * qz < R * R && qy < TOP && Math.hypot(e.x - H.x, e.z - H.z) > R * 0.7;
      }
    }
    enemies.setXray(e, hide);
  }
}
function onAttack(e, pos) {
  run.attacks = (run.attacks || 0) + 1;
  pow(['HUP!', 'BASH!', 'CHARGE!'], pos, 'small hurt');
  if (run.attacks <= 2) floater('Stomp it before it hits your castle!', pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 'bad');
}
function onHomeHit(e) {
  if (state !== 'run') return;
  const dmg = castleDamage(e); if (dmg <= 0) return;
  const H = HOARD(), top = world.home?.top?.() || new THREE.Vector3(H.x, 2, H.z);
  const before = castleStage(), big = dmg >= 12;
  run.hp = Math.max(0, run.hp - dmg);
  const f = run.hp / run.maxHp;
  call('playCastleHit', big ? 3 : f < 0.3 ? 2 : 1);
  hitstop(big ? 0.12 : 0.06); addTrauma((big ? 0.5 : 0.25) + 0.3 * (1 - f)); punch(big ? 1 : 0.5, top); fovKick = Math.max(fovKick, big ? 1.8 : 0.8); hurtFlash();
  fx.dust(H.x, H.z, big ? 1.4 : 0.8); fx.ring(H.x, H.z, big ? 1.8 : 1.2, 0xff5a3a);
  if (run.hp <= 0) { castleFell(); return; }
  world.home?.hit?.(big ? 1.2 : 0.6, e.x, e.z); setCastleLook(true);
  pow(big ? ['CRUNCH!', 'KRAK!', 'OUCH!'] : ['BONK!', 'TONK!', 'CLACK!'], top, big ? 'big hurt' : 'small hurt');
  floater(`-${dmg} castle HP`, top.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad');
  if (castleStage() > before && castleStage() >= 4) call('playCastleWarning');
  if (castleStage() === 5 && before < 5) floater('The castle is on fire! Protect it!', top.clone().add(new THREE.Vector3(0, 1.1, 0)), 'bad');
  updateCastleHud(true);
}
// v8d: the castle fell: the run is over for good. Coins and the whole skill tree are gone, back to wave 1
function wipeOut() {
  save.camp = null; save.coins = 0; save.owned = { bare: 1 }; persist();
}
function castleFell() {
  world.home?.collapse?.();
  call('playCastleCollapse'); call('stopMusic');
  slowmo(1.6); hitstop(0.25); addTrauma(1); flash();
  if (run.vs) { vsLose('Your castle fell!', true); updateCastleHud(); endRun(true); return; }
  if (run.rush) banner('Boss Rush over!', `The castle fell in round ${run.rush.round}. Nothing is lost: your coins and skills stay.`, 'boss', icon('CASTLE_ICONS', 'castlehit'));
  else { banner('Your castle fell!', `You reached wave ${run.wave}. Everything is gone: start over with no coins and no upgrades.`, 'boss', icon('CASTLE_ICONS', 'castlehit'));
  wipeOut(); }
  updateCastleHud();
  endRun(true);
}
function updateCastleHud(hit = false) {
  const el = $('castle'); if (!el) return;
  const bar = $('cSegs'), mh = Math.max(1, run.maxHp || 100), hp = Math.max(0, run.hp ?? mh), f = hp / mh;
  if (!bar.firstChild) bar.innerHTML = '<i class="trail"></i><i class="fill"></i>';
  const [trail, fill] = bar.children;
  fill.style.width = (f * 100).toFixed(1) + '%';
  fill.style.background = f > 0.5 ? '' : f > 0.25 ? 'linear-gradient(#ffd84a,#f0a81c)' : 'linear-gradient(#ff7a5c,#e0402a)';
  if (hit) { clearTimeout(bar._t); bar._t = setTimeout(() => { trail.style.width = fill.style.width; }, 450); } else trail.style.width = fill.style.width;   // the chip of lost HP lingers, then shrinks
  el.classList.toggle('danger', f <= 0.25 && state === 'run');
  el.title = `Castle: ${Math.ceil(hp)} of ${mh} HP. Skeletons that reach the castle hurt it: tiny ones a little, big ones a lot.`;
  if (hit) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
}
// a cannonball landed
function onCannon(x, z, hitFoot) {
  fx.dust(x, z, 1); addTrauma(0.25); hitstop(0.05);
  pow(['KABOOM!', 'BOOM!'], new THREE.Vector3(x, 1.2, z), 'big');
  if (hitFoot) hurt(Math.round(7 * st.hurtMult), 'boom', x, z);
}
function onGrab(e, pos) {
  world.hoard?.take?.();
  run.grabs++;
  pow(e.T.boss ? ['THE TREASURE!'] : ['YOINK!', 'MINE!', 'GOTCHA!', 'SHINY!'], pos, e.T.boss ? 'big hurt' : 'small hurt');
  if (run.grabs <= 2) floater('Stomp the thief before it escapes!', pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 'bad');
  addTrauma(0.08);
}
function onLootSaved(e, pos, n) {
  world.hoard?.give?.();
  const H = HOARD(), c = (3 + Math.floor(run.wave / 2)) * n;
  reward(H.x, H.z, c, `Saved! +${Math.round(c * st.coinMult * coinBoost())}`);
  fx.coins(pos, 6 + 4 * n); fx.ring(H.x, H.z, 1.6, 0xffd23f); fx.sparkle?.(H.x, H.z);
  pow(['SAVED!', 'MINE NOW!', 'NOPE!'], pos, 'big');
  if (sfx.playLootSaved) callAt(e.x, 'playLootSaved'); else call('playCoinCollect', 3);
}
function onEscape(e, pos, n) {
  if (e.T.golden) { floater('It got away!', pos, 'bad'); return; }
  const cost = Math.round(14 * e.T.cross * st.crossMult * (n >= 3 ? 1.6 : 1));
  run.energy -= cost; run.crossed++; run.lost += n;
  hoardLevel();
  floater(`Loot lost! -${cost} energy`, pos, 'bad');
  pow(['NOOO!', 'COME BACK!'], pos, 'hurt');
  addTrauma(e.T.boss ? 0.6 : 0.3);
  hurtFlash();
}
function onMimic(e, pos, dead) {
  const c = dead ? 0 : 4 + run.wave;
  if (c) reward(e.x, e.z, c, `+${Math.round(c * st.coinMult * coinBoost())}`);
  fx.coins(pos, dead ? 10 : 5);
  addTrauma(0.15);
}
function onSummon(e) {
  fx.ring(e.x, e.z, 2.2, 0xc58cff);
  pow(['RISE, MINIONS!'], new THREE.Vector3(e.x, 2.4, e.z), 'big');
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + rnd(0, 1); enemies.spawnAt('boneling', e.x + Math.cos(a) * 1.3, e.z + Math.sin(a) * 1.1, run.wave); }
}
function onStep(e) { const fp = foot.root.position; if (Math.hypot(fp.x - e.x, fp.z - e.z) < 5) addTrauma(0.04); fx.dust(e.x, e.z, 0.35); }
function onBoss(e) { addTrauma(0.4); call('duckMusic', 0.5, 1.5); }
// v8h: a boss came in a random flavour: tell the player what is different about it
const VARIANT_DESC = { giant: 'Even bigger and tougher, but slower.', swift: 'Fast on its feet, a little less tough.', iron: 'Plated in iron: takes three extra stomps.', gilded: 'Covered in gold: pays triple coins!', haunted: 'Calls little bonelings out of the ground.' };
function onBossVariant(e) {
  setTimeout(() => { if (state === 'run') banner(`${e.vname} ${BOSS_NAME[e.type] || 'Boss'}!`, VARIANT_DESC[e.variant] || '', 'boss', icon('ENEMY_ICONS', e.type)); }, 900);
  (save.bossVariants ||= {})[e.variant] = 1;
}
function onReachLine(e) {
  if (run.fenceLeft > 0 && !e.T.boss) {
    run.fenceLeft--;
    floater('Blocked by the fence!', new THREE.Vector3(e.x, 1.2, e.z), 'gain');
    if (st.fenceHit) setTimeout(() => { if (enemies.list.includes(e)) enemies.strike(e, st); }, 0);
    pow(['BOING!'], new THREE.Vector3(e.x, 0.8, e.z));
    call('playClink'); call('playHop');
    return true;
  }
  return false;
}
function onCross(e, pos) {   // a boom beetle blew up at the hoard
  if (e.T.golden) { floater('It got away!', pos, 'bad'); return; }

  const cost = Math.round(14 * e.T.cross * st.crossMult);
  run.energy -= cost; run.crossed++;
  floater(`-${cost} energy`, pos, 'bad');
  if (sfx.playLineCross) call('playLineCross'); else sfx.playAlarm();
  addTrauma(e.T.boss ? 0.6 : 0.3);
  hurtFlash();
}

// ---------------------------------------------------------------- power-ups, gifts, shrines, meteors
// Enemies sometimes drop a power-up bubble. Stomp it to pop it.
const POWERS = {
  heart: { name: 'Energy!', color: '#ff6b8a', glyph: '♥' },
  magnet: { name: 'Enemy magnet!', color: '#ff5d5d', glyph: 'U' },
  freeze: { name: 'Freeze!', color: '#7fd8ff', glyph: '❄' },
  mega: { name: 'Mega stomps!', color: '#ffd23f', glyph: '!' },
  bomb: { name: 'Bomb!', color: '#ff8c3a', glyph: '●' },
  clock: { name: 'Slow motion!', color: '#b48cff', glyph: '◷' },
  double: { name: 'Double coins!', color: '#ffd23f', glyph: '×2' },
  zap: { name: 'Thunder stomps!', color: '#6cc0ff', glyph: 'ϟ' },
};
const orbs = [], popping = [];
let popStreak = 0, lastPop = -9;
function dropPower(kind, x, z) {
  // keep bubbles off the treasure pile
  const H = HOARD(), d = Math.hypot(x - H.x, z - H.z);
  if (d < H.r + 0.75) { const k = (H.r + 0.75) / (d || 1); x = H.x + (x - H.x) * k; z = H.z + (z - H.z || -0.01) * k; }
  x = clamp(x, -6.6, 6.6); z = clamp(z, -5.2, 5.2);
  const b = makeBubble(kind, scene);
  b.place(x, z);
  b.st.life = 9 * (st.orbs ? 1.4 : 1);
  b.st.onHover = () => callAt(x, 'playBubbleWobble');
  b.st.onBounce = k => { callAt(x, 'playBubbleBounce', k); if (k > 0.4) fx.ring(x, z, 0.5 + 0.6 * k, 0xffffff); };
  b.st.onMiniPop = () => { if (Math.random() < 0.5) callAt(x, 'playBubbleMini'); };
  const o = { kind, x, z, b, t: 0 };
  orbs.push(o);
  if (sfx.playBubbleSpawn) callAt(x, 'playBubbleSpawn'); else callAt(x, 'playPowerSpawn');
  fx.ring(x, z, 0.9, 0xffffff);
}
function maybeDrop(e) {
  let ch = e.T.boss || e.T.golden ? 1 : e.type === 'mimic' ? 0.7 : e.T.heavy ? 0.25 : e.type === 'boneling' ? 0.012 : 0.035;
  ch *= (st.orbs ? 2 : 1) * (run.luckyT > 0 ? 2.5 : 1);
  const n = e.T.boss ? 2 : 1;
  for (let i = 0; i < n; i++) if (Math.random() < ch && orbs.length < 6) dropPower(pick(Object.keys(POWERS)), e.x + i * 0.9, e.z);
}
function stompPowers(x, z, r) { for (const o of [...orbs]) if (o.t > 0.25 && Math.hypot(o.x - x, o.z - z) < r + BUBBLE_R + 0.05) collect(o); }
// THE pop: squash under the foot, burst, freeze-frame, flash, the item rockets out, then the effect
function collect(o) {
  removeOrb(o, false);
  popping.push(o);
  popStreak = now - lastPop < 3 ? Math.min(5, popStreak + 1) : 0;
  lastPop = now;
  const kind = o.kind, hex = KINDS[kind].color, pos = new THREE.Vector3(o.x, 1.5, o.z);
  o.b.pop(() => {
    if (sfx.playBubblePop) callAt(o.x, 'playBubblePop', kind, popStreak); else callAt(o.x, 'playPowerUp', kind);
    setTimeout(() => { if (sfx.playBubblePop && kind !== 'magnet' && kind !== 'freeze') callAt(o.x, 'playPowerUp', kind); }, 150);   // magnet/freeze play their own
    hitstop(0.11); slowmo(0.25); addTrauma(0.28); fovKick = Math.max(fovKick, 1.3); punch(0.8, pos);
    const f = $('flash'); if (f && !reduced) { f.style.background = '#' + new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55).getHexString(); flash(); }
    fx.ring(o.x, o.z, 2.4, hex); fx.sparkle(o.x, o.z); fx.coins?.(pos, 4);
    pow([KINDS[kind].name.toUpperCase()], pos, 'big power');
    if (popStreak > 0) floater(`Bubble streak x${popStreak + 1}!`, pos.clone().add(new THREE.Vector3(0, 0.9, 0)), 'gain');
    switch (kind) {
      case 'heart': run.energy = Math.min(run.max, run.energy + 25 * (st.heartMult || 1)); floater(`+${25 * (st.heartMult || 1)} energy`, pos.clone().add(new THREE.Vector3(0, -0.6, 0)), 'gain'); break;
      case 'magnet': run.magnetT = 6; call('playMagnet'); break;
      case 'freeze': bigFreeze(); break;
      case 'mega': run.mega += 6; break;
      case 'bomb': bombBlast(o.x, o.z); break;
      case 'clock': run.clockT = 8; slowmo(0.35); break;
      case 'double': run.doubleT = 15; break;
      case 'zap': run.zapT = 7 + (st.zapPlus || 0); call('playThunder'); floater('Every stomp zaps!', pos.clone().add(new THREE.Vector3(0, -0.6, 0)), 'gain'); break;
    }
  });
}
function removeOrb(o, dispose = true) { if (dispose) o.b.dispose(); const i = orbs.indexOf(o); if (i >= 0) orbs.splice(i, 1); }
function clearPowers() { for (const o of [...orbs]) removeOrb(o); for (const o of popping) o.b.dispose(); popping.length = 0; }
const TIMERS = ['shrinkT', 'zapT', 'magnetT', 'clockT', 'doubleT', 'rageT', 'luckyT', 'frostT'];
function updatePowers(dt) {
  winterStep();
  const fp = foot.root.position;
  for (const o of [...orbs]) {
    o.t += dt;
    o.b.update(dt, now, fp);
    if (o.b.done) removeOrb(o, false);
  }
  for (const k of TIMERS) if (run[k] > 0) { run[k] -= dt; if (run[k] <= 0) { run[k] = 0; if (k === 'frostT') { if (world.winter) { world.winter(false); call('playWind'); } else world.setMood?.('frost', 0); } if (k === 'rageT') call('playRageEnd'); } }
  if (run.magnetT > 0 && ((now * 3) | 0) !== (((now - dt) * 3) | 0)) fx.ring(foot.root.position.x, foot.root.position.z, 2.4, 0xff5d5d);
}
const coinBoost = () => (run.doubleT > 0 ? 2 : 1) * (run.luckyT > 0 ? 2 : 1) * (run.blood ? 3 : 1) * (run.mod === 'gold' ? 1.5 : 1);
// v8g: no more instant switch: a blizzard front sweeps across the map and freezes everything it passes (see winterStep)
function bigFreeze() {
  call('playFreeze'); call('playWind'); run.frostT = 5; run.winterDur = 5.5; fx.snow(4);
  if (world.winter) world.winter(true); else { enemies.area(0, 0, 30, 'freeze', st, 5); world.setMood?.('frost', 1); }
}
function winterStep() {
  const W = world.winterInfo?.();
  if (!W || !W.on || !W.moving) return;
  let n = 0;
  for (const e of enemies.list) if (!e.frozen && W.frozenAt(e.x)) {
    enemies.freeze(e, run.winterDur || 5);
    if (e.frozen) { fx.ring(e.x, e.z, 0.9, 0xcfefff); if (n++ < 2) callAt(e.x, 'playFreezeNearby'); }
  }
}
function bombBlast(x, z) {
  fx.explosion(x, z, 3.2);
  callAt(x, 'playExplosion', 1.6);
  pow(['KA-BOOM!'], new THREE.Vector3(x, 1.6, z), 'big');
  hitstop(0.12); addTrauma(0.6); fovKick = Math.max(fovKick, 1.5);
  world.crater?.(x, z, 1.4);
  const n = enemies.area(x, z, 3.2, 'hit', st);
  if (n >= 2) pow([`${n}× BOOM!`], new THREE.Vector3(x, 2.4, z), 'big');
}
// world props that may not exist in an older world build
function prop(kind, x, z) { try { return world.spawnProp?.(kind, x, z) || null; } catch (err) { console.warn(err.message); return null; } }

// stompable props: the mystery gift (1 stomp) and the bone shrine (3 stomps)
const props = [];
function addProp(kind, x, z, hits, onDone) {
  const p = prop(kind, x, z);
  if (p && kind === 'giftbox') p.play?.();
  if (!p) fx.ring(x, z, 1, 0xfff1a0);
  props.push({ kind, x, z, hits, p, onDone, t: 0, life: 16 });
}
function stompProps(x, z, r) {
  for (const o of [...props]) {
    if (o.t < (o.kind === 'giftbox' ? 1.3 : 0.6) || Math.hypot(o.x - x, o.z - z) > r + 0.6) continue;
    o.hits--;
    fx.star(new THREE.Vector3(o.x, 0.8, o.z), 1.2); addTrauma(0.15);
    if (o.kind === 'shrine') { o.p?.play?.(); call('playShrine'); if (o.hits > 0) pow([`${o.hits} MORE!`], new THREE.Vector3(o.x, 1.6, o.z)); }
    if (o.hits <= 0) { props.splice(props.indexOf(o), 1); o.p?.remove?.(); o.onDone(o.x, o.z); }
  }
}
function updateProps(dt) {
  for (const o of [...props]) {
    o.t += dt;
    if (!o.p && ((o.t * 2) | 0) !== (((o.t - dt) * 2) | 0)) fx.ring(o.x, o.z, 0.9, 0xfff1a0);   // marker if the world has no prop
    if (o.t > o.life || state !== 'run') { props.splice(props.indexOf(o), 1); o.p?.remove?.(); }
  }
}
function clearProps() { for (const o of props) o.p?.remove?.(); props.length = 0; }
function openGift(x, z) {
  call('playGiftOpen'); fx.sparkle(x, z); fx.coins(new THREE.Vector3(x, 0.6, z), 6); hitstop(0.08);
  const r = Math.random();
  if (r < 0.45) {
    dropPower(pick(Object.keys(POWERS)), clamp(x - 0.8, -6.4, 6.4), z); dropPower(pick(Object.keys(POWERS)), clamp(x + 0.8, -6.4, 6.4), z);
    banner('Power-ups!', 'Stomp the bubbles to pop them', 'gold', icon('EVENT_ICONS', 'gift'));
  } else if (r < 0.72) {
    const c = 40 + 10 * run.wave; reward(x, z, c, `JACKPOT +${c}`); call('playJackpot');
    banner('Jackpot!', `+${Math.round(c * st.coinMult)} coins`, 'gold', icon('EVENT_ICONS', 'gift'));
  } else if (r < 0.86) {
    const e = enemies.spawnAt('big', x, z, run.wave, 'walk'); e.vy = 6;
    banner('It was a trap!', 'Big Bones was hiding in the box', 'boss', icon('ENEMY_ICONS', 'big'));

  } else { run.energy = run.max; run.mega += 6; banner('Full energy!', 'Plus 6 MEGA stomps', 'gold', icon('EVENT_ICONS', 'gift')); call('playLevelUp'); }
}
function blessing(x, z) {
  fx.sparkle(x, z); fx.ring(x, z, 3, 0xfff1a0); call('playShrine'); hitstop(0.1);
  const b = pick(['heal', 'rage', 'double', 'freeze']);
  if (b === 'heal') { run.energy = run.max; banner('Blessing: full energy!', '', 'gold', icon('EVENT_ICONS', 'shrine')); call('playLevelUp'); }
  else if (b === 'rage') { run.rageT = 9; call('playRageStart'); banner('Blessing: RAGE MODE!', 'Double-speed stomps that cost nothing', 'boss', icon('EVENT_ICONS', 'rage')); }
  else if (b === 'double') { run.doubleT = 20; banner('Blessing: double coins!', 'For 20 seconds', 'gold', icon('EVENT_ICONS', 'lucky')); }
  else { bigFreeze(); banner('Blessing: big freeze!', 'Smash the ice', 'night', icon('EVENT_ICONS', 'freeze')); }
}
function meteor(x, z) {
  const p = prop('meteor', x, z); p?.play?.();
  callAt(x, 'playMeteorWhistle');
  setTimeout(() => {
    if (state !== 'run') { p?.remove?.(); return; }
    callAt(x, 'playMeteorImpact');
    fx.explosion(x, z, 1.4); world.crater?.(x, z, 0.9); world.impact?.(x, z, 1.5, 1.4);
    addTrauma(0.4); hitstop(0.04);
    const n = enemies.area(x, z, 1.4, 'hit', st);
    if (n >= 2) pow([`${n}× METEOR!`], new THREE.Vector3(x, 2, z), 'big');
    ground.stomp(x, z, 0.8, 2);
    setTimeout(() => p?.remove?.(), 2500);
  }, 800);
}

// ---------------------------------------------------------------- input
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
let aimX = 0, aimZ = 0, pointerOn = false, footSlow = 1, footShrink = 1;
let wasOverHoard = false, noStompT = -9;

// ---------------------------------------------------------------- title screen: poke the foot to start
// The foot hovers beside the title card. Hover it and it squirms (tickle); tap it and it slams down to start.
const lastNdc = new THREE.Vector2(), tmpV = new THREE.Vector3();
let pointerSeen = false, titleHover = 0, titleSlam = -1, tickleT = -9, boops = 0;
function titleSpot() { return innerWidth / innerHeight > 1.1 ? { x: 2.6, z: 0.6 } : { x: 0, z: -2.0 }; }
function footHovered() {
  if (!pointerSeen || !foot) return false;
  ray.setFromCamera(lastNdc, camera);
  const fp = foot.root.position, s = foot.root.scale.x;
  let best = 9;
  for (let i = 0; i < 3; i++) { tmpV.set(fp.x, fp.y + 0.15 + i * 0.3, fp.z + 0.1); best = Math.min(best, ray.ray.distanceToPoint(tmpV)); }
  return best < 0.7 * s;
}
function titleLift(L) {
  if (titleSlam >= 0) { const q = Math.min(1, titleSlam / 0.17); return (L + 0.45) * (1 - q * q * q); }
  return L + 0.25 + 0.15 * Math.sin(now * 2) + titleHover * (0.12 + 0.05 * Math.sin(now * 23));
}
function titlePoke() {
  if (titleSlam >= 0 || $('start').disabled || !footHovered()) return;
  boops++;
  foot.boop?.(); stomp.squash = Math.max(stomp.squash, 0.5);
  call('playFootBoop');
  titleSlam = 0;   // wind up and slam
  call('playWhoosh', 1);
}
function updateTitle(dt) {
  const hov = state === 'title' && titleSlam < 0 && footHovered();
  titleHover += ((hov ? 1 : 0) - titleHover) * Math.min(1, dt * 8);
  foot.tickle?.(titleHover);
  if (hov && now - tickleT > 1.6) { tickleT = now; call('playFootTickle'); }
  canvas.style.cursor = hov ? 'pointer' : '';
  if (titleSlam >= 0) {
    const was = titleSlam;
    titleSlam += dt;
    if (was < 0.17 && titleSlam >= 0.17) {
      // BOOM: the battle begins
      const fp = foot.root.position;
      if (sfx.playBattleStart) call('playBattleStart'); else { call('playStomp', 2); call('playJackpot'); }
      stomp.squash = 1; addTrauma(0.75); fovKick = Math.max(fovKick, 2.2); hitstop(0.12); flash(); punch(1, fp);

      fx.ring(fp.x, fp.z, 3.5, 0xffffff); fx.ring(fp.x, fp.z, 2.2, 0xffd23f); fx.dust(fp.x, fp.z, 1.6);
      world.impact?.(fp.x, fp.z, 2.2, 1.2);
      pow(["LET'S STOMP!"], new THREE.Vector3(fp.x, 2.2, fp.z), 'big');
    }
    if (titleSlam > 0.55) { titleSlam = -1; canvas.style.cursor = ''; startRun(); }
  }
  // the bouncing "tap the foot" label follows the foot on screen
  const tag = $('tapfoot');
  if (tag) {
    const show = state === 'title' && !$('start').disabled && titleSlam < 0;
    tag.hidden = !show;
    if (show) {
      tmpV.copy(foot.root.position); tmpV.y += 0.1; tmpV.project(camera);
      tag.style.left = `${(tmpV.x * 0.5 + 0.5) * innerWidth}px`;
      tag.style.top = `${(-tmpV.y * 0.5 + 0.5) * innerHeight + 34}px`;
      tag.classList.toggle('hot', hov);
    }
  }
}
function aim(e) {
  ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  lastNdc.copy(ndc); pointerSeen = true;

  ray.setFromCamera(ndc, camera);
  if (!ray.ray.intersectPlane(groundPlane, hit)) { pointerOn = false; return; }
  pointerOn = Math.abs(hit.x) < W / 2 + 0.3 && Math.abs(hit.z) < D / 2 + 0.3;
  if (pointerOn) { aimX = clamp(hit.x, -W / 2 + 0.4, W / 2 - 0.4); aimZ = clamp(hit.z, -D / 2 + 0.4, D / 2 - 0.4); }
}
canvas.addEventListener('pointermove', aim);
canvas.addEventListener('pointermove', trackShake);
canvas.addEventListener('pointerdown', e => {
  sfx.initAudio(); aim(e);
  if (state === 'title') titlePoke(e);   // poke the foot on the title screen
  else if (state === 'run' && e.pointerType === 'mouse') activateSuper();   // v7: any mouse button fires the Super Stomp
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => { if (e.code === 'Space' && state === 'run') { e.preventDefault(); activateSuper(); } });
// keyboard players: Enter on the title screen pokes the foot (same as clicking it)
addEventListener('keydown', e => { if (e.code === 'Enter' && state === 'title' && titleSlam < 0 && !$('start').disabled) { sfx.initAudio(); foot.boop?.(); call('playFootBoop'); titleSlam = 0; call('playWhoosh', 1); } });
$('super').addEventListener('pointerdown', e => { e.stopPropagation(); sfx.initAudio(); activateSuper(); });
canvas.addEventListener('pointerleave', () => { pointerOn = false; });
canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') pointerOn = false; });
canvas.addEventListener('pointercancel', () => { pointerOn = false; });
$('start').addEventListener('click', () => { sfx.initAudio(); sfx.playClick(); startRun(); });
$('again').addEventListener('click', () => { sfx.playClick(); if (state === 'break') endBreak(); else startRun(); });
$('rushBtn')?.addEventListener('click', () => { sfx.playClick(); if (state !== 'break') startRun(true); });
$('gfx').addEventListener('click', () => { sfx.playClick(); setGfx(post.enabled ? 'fast' : 'fancy'); });
// v8g: a wall of puffy cartoon clouds wipes across the screen; the map swaps while everything is covered
let wiping = false;
function cloudWipe(mid, dark = false) {
  if (reduced || wiping) { mid(); return; }
  wiping = true;
  const w = document.createElement('div'); w.className = 'wipe' + (dark ? ' dark' : '');
  const band = document.createElement('div'); band.className = 'band'; w.append(band);
  for (const side of [0, 1]) for (let i = 0; i < 9; i++) {
    const c = document.createElement('i'), r = 16 + Math.random() * 16;
    c.style.cssText = `width:${r * 2}vh;height:${r * 2}vh;top:${i * 12.5 - r + 6 - 6 + Math.random() * 4}vh;${side ? 'right' : 'left'}:${-r + Math.random() * 5}vh`;
    band.append(c);
  }
  document.body.append(w);
  call('playWind');
  const anim = band.animate([{ transform: 'translateX(-180vw)' }, { transform: 'translateX(-25vw)', offset: 0.5 }, { transform: 'translateX(130vw)' }], { duration: 1500, easing: 'cubic-bezier(.45,.05,.55,.95)' });
  setTimeout(() => { try { mid(); } catch (e) { console.warn(e); } }, 750);
  anim.onfinish = () => { w.remove(); wiping = false; };
}
$('mapBtn').addEventListener('click', () => { sfx.playClick(); const v = mapPref() === 'lava' ? 'meadow' : 'lava'; cloudWipe(() => setMap(v), v === 'lava'); });
$('mute').addEventListener('click', () => { sfx.initAudio(); sfx.setMuted(!sfx.isMuted()); $('mute').textContent = sfx.isMuted() ? 'Sound off' : 'Sound on'; });
document.addEventListener('pointerover', e => { if (e.target.closest?.('button')) call('playHover'); });

// ---------------------------------------------------------------- stomping
const stomp = { t: 0.5, squash: 0 };
let restT = 0, lie = 0;
const CRACK_CHANCE = 0.05;   // v8h: 5% (was 10%)
// v8h: stomp an empty grave three times quickly and a stone lid with chains seals it for 15 s (at most 2 at once)
function sealStomp(x, z) {
  const graves = world.allGraves?.(graveCount(run.wave)); if (!graves) return;
  const g = graves.find(g => Math.hypot(g.x - x, g.z - z) < 0.75); if (!g || g.sealT > 0) return;
  if (enemies.list.some(e => e.mode === 'rise' && Math.hypot(e.x - g.x, e.z - g.z) < 0.6)) return;
  if (graves.filter(o => o.sealT > 0).length >= 2) { if (run.sealHints++ < 1) floater('Only two graves can be sealed at once', new THREE.Vector3(g.x, 1.4, g.z), 'bad'); return; }
  g.sealHits = now - (g.sealLast ?? -9) < 3 ? (g.sealHits || 0) + 1 : 1; g.sealLast = now;
  world.shakeGrave?.(g, 0.6);
  const pos = new THREE.Vector3(g.x, 1.3, g.z);
  if (g.sealHits < 3) { floater(`Seal ${g.sealHits}/3`, pos, 'gain'); callAt(g.x, 'playClink'); return; }
  g.sealHits = 0; world.sealGrave(g, true, 15);
  pow(['SEALED!'], pos, 'big'); callAt(g.x, 'playGroundBreak'); addTrauma(0.15);
  if (run.sealHints++ < 2) floater('No skeletons from this grave for 15 s', pos.clone().add(new THREE.Vector3(0, -0.5, 0)), 'gain');
  if (stat('seals', 1) >= 10) trophy('seal');
}
// v8h: Thunder stomps: every stomp arcs lightning to the two nearest skeletons around it
function chainZap(x, z, r) {
  const near = enemies.list.filter(e => e.mode !== 'rise' && e.mode !== 'dead' && e.type !== 'decoy' && Math.hypot(e.x - x, e.z - z) > r * 0.6 && Math.hypot(e.x - x, e.z - z) < 4.5)
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 2);
  let fx0 = x, fz0 = z;
  for (const e of near) { fx.arc(fx0, fz0, e.x, e.z); enemies.strike(e, st); fx0 = e.x; fz0 = e.z; }
  if (near.length) { callAt(x, 'playZap'); addTrauma(0.08); }
  fx.ring(x, z, r * 1.3, 0x8fd2ff);
}
function impact(x, z) {
  run.stomps++;
  let r = st.radius * (run.shrinkT > 0 ? 0.6 : 1);   // v8h: shrunk by a Shrinker
  const opts = {};
  if (st.quake && run.stomps % (st.quakeN || 8) === 0) { opts.quake = true; r *= 2.6; }
  else if (run.superArmed) { run.superArmed = false; superStomp(x, z); return; }
  else if (run.mega > 0) { run.mega--; opts.crit = true; r *= 2; }
  else if (Math.random() < st.crit) { opts.crit = true; r *= 2; }
  const res = enemies.stomp(x, z, r, st, opts);
  if (run.zapT > 0) chainZap(x, z, r);
  if (st.devil && Math.random() < st.devil) setTimeout(() => dustDevil(x, z), 120);   // v8h skill
  if (!res.hits) sealStomp(x, z);
  world.footprint?.(x, z, foot.root.rotation.y, Math.min(1.6, 0.5 + r * 0.45), st.gear);
  stompPowers(x, z, r); stompProps(x, z, r);
  if (res.shattered) { addTrauma(0.25); hitstop(0.08); }
  callAt(x, 'playStomp', res.hits ? 1.25 : opts.quake || opts.crit ? 1.4 : 0.75);
  // v6b: only some stomps crack the ground (about 1 in 20; quakes always do). Each crack counts triple,
  // so the third crack on the same spot still bursts it open.
  // v8g: once a spot has cracked, every stomp on it widens the crack: 100%, no new chance roll
  if (opts.quake || ground.crackedAt?.(x, z) || Math.random() < CRACK_CHANCE * st.crackRate) ground.stomp(x, z, Math.min(r, 1.2) * 0.7, opts.quake ? 2 : 3);
  fx.dust(x, z, r);
  fx.ring(x, z, r * 1.1);
  world.impact?.(x, z, r, opts.quake ? 2 : 1);
  stomp.squash = 1;
  fovKick = reduced ? 0 : 0.6 + 0.25 * Math.min(3, res.hits);
  if (res.hits) punch(0.35 + 0.2 * Math.min(3, res.hits), new THREE.Vector3(x, 0, z));
  addTrauma(0.12 + 0.08 * Math.min(4, res.hits));
  if (run.rageT <= 0) run.energy -= st.stompCost * st.drain;
  else fx.ring(x, z, r * 1.3, 0xff7a2a);
  if (opts.quake) { pow(['QUAKE!'], new THREE.Vector3(x, 1, z), 'big'); addTrauma(0.5); fx.ring(x, z, r * 1.3, 0xffe07a); }
  if (opts.crit) { pow(['MEGA!'], new THREE.Vector3(x, 1.2, z), 'big'); fx.ring(x, z, r * 1.2, 0xffe07a); }
  if (res.hits) {
    hitstop(Math.min(0.12, 0.05 + 0.02 * res.hits));
    call('playHitstop');
  }
  if (res.hits >= 2) {
    const words = ['', '', 'DOUBLE!', 'TRIPLE!', 'QUADRUPLE!'];
    pow([words[Math.min(4, res.hits)] || `${res.hits}× STOMP!`], new THREE.Vector3(x, 1.6, z), 'big');
    call('playMultiKill', res.hits);
    if (res.hits >= 3) { slowmo(0.45); call('duckMusic', 0.4, 0.6); }
    if (st.momentum) stomp.t = Math.floor(stomp.t) + 0.74;
    if (res.hits >= 3 && st.aftershock) setTimeout(() => {
      if (state !== 'run') return;
      enemies.stomp(x, z, r * 3, st, { quake: true });
      fx.ring(x, z, r * 3, 0xffb35c); addTrauma(0.4);
      pow(['AFTERSHOCK!'], new THREE.Vector3(x, 2, z), 'big');
      callAt(x, 'playStomp', 1.6);
    }, 180);
  }
  if (res.air && !res.hits) pow(['TOO HIGH!'], new THREE.Vector3(x, 1.4, z), 'small');
  // stepping on spikes or a tombstone hurts
  // v8f: but not when the stomp hit a skeleton: they climb out right in front of their stones, and popping them out is the point
  const g = !res.hits && world.graveAt?.(x, z, -0.12);   // only when the heel lands right on the stone
  if (g) {
    if (st.armored) { pow(['CLANG!'], new THREE.Vector3(g.stone?.x ?? x, 1, g.stone?.z ?? z), 'small'); call('playStoneHit'); }
    else { run.stubs++; hurt(Math.round(8 * st.hurtMult), 'stub', x, z); }
  }
}
function hurt(amount, why, x, z) {
  run.energy -= amount;
  const p = new THREE.Vector3(x, 1.6, z);
  pow(why === 'spikes' ? ['YEOUCH!', 'OWW!'] : why === 'boom' ? ['SINGED!', 'HOT HOT!'] : why === 'splash' ? ['SPLOOSH!', 'SOAKED!'] : ['OUCH!', 'MY TOE!'], p, 'hurt');
  floater(`-${amount} energy`, p.clone().add(new THREE.Vector3(0, -0.7, 0)), 'bad');
  if (why === 'spikes') call('playSpikeHurt'); else call('playOuch');
  foot.stub?.();
  stomp.t = Math.floor(stomp.t) + 0.3;   // the foot jerks back up
  addTrauma(0.35);
  hurtFlash();
  if (why === 'stub' && run.stubs <= 2) floater('Don\'t stomp the tombstones!', p.clone().add(new THREE.Vector3(0, 0.6, 0)), 'bad');
}

// ---------------------------------------------------------------- v8f: castle defences (archer tower, catapult)
const shots = [];
const DEF = {
  shaft: new THREE.CylinderGeometry(0.016, 0.016, 0.46, 5).rotateX(Math.PI / 2),
  tip: new THREE.ConeGeometry(0.035, 0.1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.27),
  fletch: new THREE.BoxGeometry(0.006, 0.07, 0.1).translate(0, 0, -0.2),
  rock: new THREE.DodecahedronGeometry(0.26, 1),
  wood: new THREE.MeshStandardMaterial({ color: 0x8a5a2e, roughness: 0.6 }),
  iron: new THREE.MeshStandardMaterial({ color: 0x5a5e68, roughness: 0.4, metalness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: 0xd9352a, roughness: 0.5 }),
  stone: new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 0.85, flatShading: true }),
};
// v8f: the defences you bought show up on the castle: toy archers on the front wall, a catapult on the plinth
const DV = { g: null, archers: [], cat: null, arm: null, armT: 9, lastArcher: 0 };
const DVM = {
  skin: new THREE.MeshStandardMaterial({ color: 0xf2d2b0, roughness: 0.6 }),
  helm: new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.3, metalness: 0.6 }),
};
function buildDefenceVisuals() {
  const home = world.home; if (!home?.root || DV.g) return;
  DV.g = new THREE.Group(); home.root.add(DV.g);   // castle-local units (the castle group is scaled)
  const body = new THREE.CylinderGeometry(0.038, 0.05, 0.11, 10), head = new THREE.SphereGeometry(0.036, 12, 10), helm = new THREE.SphereGeometry(0.04, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const bow = new THREE.TorusGeometry(0.06, 0.008, 6, 14, Math.PI);
  for (const [x, z] of [[-0.3, 0.62], [0.3, 0.62], [-0.64, 0.02], [0.64, 0.02]]) {
    const a = new THREE.Group(), side = Math.abs(x) > 0.5;
    const b = new THREE.Mesh(body, DEF.red); b.position.y = 0.055;
    const h = new THREE.Mesh(head, DVM.skin); h.position.y = 0.145;
    const hm = new THREE.Mesh(helm, DVM.helm); hm.position.y = 0.152;
    const bw = new THREE.Mesh(bow, DEF.wood); bw.position.set(0.045, 0.09, 0.03); bw.rotation.set(0, Math.PI / 2, Math.PI / 2);
    a.add(b, h, hm, bw); a.scale.setScalar(1.55); a.position.set(x, side ? 0.66 : 0.6, z); a.rotation.y = side ? Math.sign(x) * Math.PI / 2 : 0;
    a.traverse(o => { if (o.isMesh) o.castShadow = true; });
    a.visible = false; DV.g.add(a); DV.archers.push(a);
  }
  // catapult beside the castle, front right on the plinth
  const c = new THREE.Group(), box = (w, h, d, x, y, z, m = DEF.wood) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; c.add(o); return o; };
  box(0.34, 0.04, 0.05, 0, 0.05, -0.08); box(0.34, 0.04, 0.05, 0, 0.05, 0.08); box(0.05, 0.04, 0.2, 0.12, 0.05, 0); box(0.05, 0.04, 0.2, -0.12, 0.05, 0);
  box(0.04, 0.2, 0.04, 0.03, 0.15, -0.08); box(0.04, 0.2, 0.04, 0.03, 0.15, 0.08); box(0.04, 0.04, 0.2, 0.03, 0.24, 0);
  const wheel = new THREE.CylinderGeometry(0.045, 0.045, 0.025, 14).rotateX(Math.PI / 2);
  for (const [x, z] of [[0.12, 0.11], [-0.12, 0.11], [0.12, -0.11], [-0.12, -0.11]]) { const w = new THREE.Mesh(wheel, DEF.iron); w.position.set(x, 0.045, z); c.add(w); }
  const arm = new THREE.Group(); arm.position.set(0.0, 0.11, 0);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.03), DEF.wood); beam.position.x = -0.13; arm.add(beam);
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), DEF.wood); cup.position.set(-0.3, 0.02, 0); arm.add(cup);
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.045, 0), DEF.stone); rock.position.set(-0.3, 0.06, 0); arm.add(rock); arm.userData.rock = rock;
  arm.rotation.z = -0.35; c.add(arm);
  c.scale.setScalar(1.35); c.position.set(1.12, 0.02, 0.62); c.rotation.y = -0.75; c.visible = false;
  DV.g.add(c); DV.cat = c; DV.arm = arm;
}
function showDefences() {
  buildDefenceVisuals(); if (!DV.g) return;
  const n = [0, 2, 3, 4][Math.min(3, save.owned.archers | 0)];
  DV.archers.forEach((a, i) => { a.visible = i < n; });
  DV.cat.visible = !!save.owned.catapult;
}
function updateDefenceVisuals(dt) {
  if (!DV.g) return;
  DV.g.visible = (world.home?.level | 0) < 3;
  DV.archers.forEach((a, i) => { if (a.visible) a.children[0].scale.y = 1 + 0.04 * Math.sin(now * 3 + i * 1.7); });
  if (DV.arm) {   // the catapult arm whips over, then cranks back down
    DV.armT += dt;
    const t = DV.armT;
    DV.arm.rotation.z = t < 0.18 ? -0.35 + (t / 0.18) * 2.0 : t < 1.6 ? 1.65 - Math.min(1, (t - 0.18) / 1.4) * 2.0 : -0.35;
    DV.arm.userData.rock.visible = t > 1.4;
  }
}
// where a shot leaves the castle: the archer nearest the target, or the catapult cup
function defenceMuzzle(kind, tx, tz) {
  if (!DV.g?.visible) return null;
  if (kind === 'rock' && DV.cat?.visible) { DV.armT = 0; const v = new THREE.Vector3(-0.3, 0.06, 0); DV.arm.localToWorld(v); return v; }
  let best = null, bd = 1e9;
  for (const a of DV.archers) { if (!a.visible) continue; const v = a.localToWorld(new THREE.Vector3(0, 0.12, 0.05)); const d = Math.hypot(v.x - tx, v.z - tz); if (d < bd) { bd = d; best = v; } }
  return best;
}
function makeShot(kind) {
  if (kind === 'rock') { const m = new THREE.Mesh(DEF.rock, DEF.stone); m.castShadow = true; return m; }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(DEF.shaft, DEF.wood), new THREE.Mesh(DEF.tip, DEF.iron));
  const f1 = new THREE.Mesh(DEF.fletch, DEF.red), f2 = new THREE.Mesh(DEF.fletch, DEF.red); f2.rotation.z = Math.PI / 2; g.add(f1, f2);
  g.scale.setScalar(1.8);   // readable from the game camera
  return g;
}
function launch(kind, from, to, T, arc, onHit) {
  const m = makeShot(kind); m.position.copy(from); scene.add(m);
  shots.push({ m, kind, from: from.clone(), to: to.clone(), T, t: 0, arc, onHit });
}
const shotP = new THREE.Vector3();
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i]; s.t += dt;
    const k = Math.min(1, s.t / s.T), k2 = Math.min(1, k + 0.02);
    s.m.position.lerpVectors(s.from, s.to, k); s.m.position.y += s.arc * 4 * k * (1 - k);
    if (s.kind === 'rock') s.m.rotation.set(s.t * 7, s.t * 5, 0);
    else { shotP.lerpVectors(s.from, s.to, k2); shotP.y += s.arc * 4 * k2 * (1 - k2); if (k < 1) s.m.lookAt(shotP); }
    if (k >= 1) { scene.remove(s.m); shots.splice(i, 1); s.onHit?.(); }
  }
}
function clearShots() { for (const s of shots) scene.remove(s.m); shots.length = 0; }
// where the castle's archers and catapult shoot from (top of the keep, a bit toward the target)
function castleMuzzle(tx, tz, up = 0) {
  const H = HOARD(), top = world.home?.top?.() || new THREE.Vector3(H.x, 2.2, H.z);
  const d = Math.hypot(tx - H.x, tz - H.z) || 1;
  return new THREE.Vector3(H.x + (tx - H.x) / d * 0.5, top.y - 0.5 + up, H.z + (tz - H.z) / d * 0.5);
}
// ---------------------------------------------------------------- v8f: lava geysers and mini objectives
const GEYSER = {
  disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
  ring: new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
  glow: new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.45, depthWrite: false }),
  edge: new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, depthWrite: false }),
  col: (() => {   // a lava fountain: deep orange at the bottom, bright yellow at the top
    const g = new THREE.CylinderGeometry(0.3, 0.5, 1, 14, 4, true).translate(0, 0.5, 0), p = g.attributes.position, c = new Float32Array(p.count * 3), lo = new THREE.Color(0xe8420a), hi = new THREE.Color(0xffd84a), t = new THREE.Color();
    for (let i = 0; i < p.count; i++) t.copy(lo).lerp(hi, p.getY(i)).toArray(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
  })(),
  lava: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
};
const GEYSER_R = 1.05, GEYSER_WARN = 1.5;
const geysers = [];
// v8f: on the meadow the geysers are water: same rules, blue
GEYSER.colWater = GEYSER.col.clone();
{ const c = GEYSER.colWater.attributes.color, lo = new THREE.Color(0x1e88e5), hi = new THREE.Color(0xd8f6ff), t = new THREE.Color(), p = GEYSER.colWater.attributes.position; for (let i = 0; i < c.count; i++) { t.copy(lo).lerp(hi, p.getY(i)); c.setXYZ(i, t.r, t.g, t.b); } }
GEYSER.glowWater = new THREE.MeshBasicMaterial({ color: 0x4fc3ff, transparent: true, opacity: 0.45, depthWrite: false });
GEYSER.edgeWater = new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.9, depthWrite: false });
const wetMap = () => mapPref() !== 'lava';
function geyser(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0.03, z); const wet = wetMap();
  const d = new THREE.Mesh(GEYSER.disc, (wet ? GEYSER.glowWater : GEYSER.glow).clone()), r = new THREE.Mesh(GEYSER.ring, wet ? GEYSER.edgeWater : GEYSER.edge), c = new THREE.Mesh(wet ? GEYSER.colWater : GEYSER.col, GEYSER.lava.clone());
  d.scale.setScalar(GEYSER_R); r.scale.setScalar(GEYSER_R); c.visible = false; d.renderOrder = r.renderOrder = 1;
  g.add(d, r, c); scene.add(g);
  geysers.push({ g, d, r, c, x, z, t: 0, done: false, wet });
  callAt(x, 'playGraveRumble');
}
function updateGeysers(dt) {
  for (let i = geysers.length - 1; i >= 0; i--) {
    const q = geysers[i]; q.t += dt;
    if (q.t < GEYSER_WARN) {   // bubbling warning: pulses faster and faster
      const k = q.t / GEYSER_WARN;
      q.d.material.opacity = 0.25 + 0.35 * k + 0.15 * Math.sin(q.t * (8 + 18 * k));
      q.r.scale.setScalar(GEYSER_R * (1.15 - 0.15 * k));
      if (!q.wet && Math.random() < dt * 6) fx.ember(new THREE.Vector3(q.x + rnd(-0.6, 0.6), 0.1, q.z + rnd(-0.6, 0.6)));
      continue;
    }
    if (!q.done) {   // ERUPT
      q.done = true; q.c.visible = true; q.r.visible = false;
      callAt(q.x, 'playMeteorImpact'); addTrauma(0.22);
      if (q.wet) { fx.splat(new THREE.Vector3(q.x, 0.4, q.z), 1.1, 0x5cc8ff); fx.ring(q.x, q.z, GEYSER_R * 1.2, 0xbfefff); }
      else { fx.splat(new THREE.Vector3(q.x, 0.4, q.z), 1.1, 0xff7a1a); fx.ember(new THREE.Vector3(q.x, 0.4, q.z), 14); fx.ring(q.x, q.z, GEYSER_R * 1.2, 0xffa31f); }
      world.impact?.(q.x, q.z, 1.1, 1);
      const n = enemies.stomp(q.x, q.z, GEYSER_R, st, { blast: true })?.hits | 0;
      if (n >= 3) trophy('lure');
      if (n >= 2) pow(q.wet ? [`${n}× SPLASH!`, 'WHOOSH!'] : [`${n}× LAVA!`, 'ERUPTION!'], new THREE.Vector3(q.x, 2.2, q.z), 'big');
      const fp = foot.root.position;
      if (fp.y < 1.2 && Math.hypot(fp.x - q.x, fp.z - q.z) < GEYSER_R + 0.15 && !run.rageT) { hurt(Math.round(5 * st.hurtMult), q.wet ? 'splash' : 'boom', fp.x, fp.z); if (!q.wet) fx.ember(fp.clone(), 8); }
    }
    const k = (q.t - GEYSER_WARN) / 0.9;   // the lava column shoots up and sinks back
    q.c.scale.set(1 - 0.4 * k, Math.sin(Math.min(1, k) * Math.PI) * 3.2 + 0.01, 1 - 0.4 * k);
    q.c.material.opacity = 0.9 * (1 - k * 0.6); q.d.material.opacity = 0.6 * (1 - k);
    if (k >= 1) { scene.remove(q.g); geysers.splice(i, 1); }
  }
}
// v8f: a smashed Magma Bones leaves a puddle of lava for a few seconds; skeletons that walk through it get burned
const puddles = [];
function addPuddle(x, z) {
  const m = new THREE.Mesh(GEYSER.disc, GEYSER.glow.clone()); m.position.set(x, 0.035, z); m.scale.setScalar(0.01); m.renderOrder = 1; scene.add(m);
  puddles.push({ m, x, z, t: 0, life: 4.5, tick: 0.3, hurt: new Set() });
}
function updatePuddles(dt) {
  for (let i = puddles.length - 1; i >= 0; i--) {
    const p = puddles[i]; p.t += dt; p.tick -= dt;
    const k = Math.min(1, p.t / 0.25), fade = Math.min(1, (p.life - p.t) / 0.8);
    p.m.scale.setScalar(0.85 * k * (1 + 0.04 * Math.sin(p.t * 9))); p.m.material.opacity = 0.75 * fade;
    if (Math.random() < dt * 4) fx.ember(new THREE.Vector3(p.x + rnd(-0.4, 0.4), 0.06, p.z + rnd(-0.4, 0.4)));
    if (p.tick <= 0) {
      p.tick = 0.3;
      for (const e of [...enemies.list]) {
        if (p.hurt.has(e) || e.T.flies || e.T.boss || e.type === 'magma' || e.y > 0.4) continue;
        if (Math.hypot(e.x - p.x, e.z - p.z) > 0.8 + e.T.size * 0.5) continue;
        p.hurt.add(e);   // once per puddle each
        if (enemies.poke(e, st)) { fx.ember(new THREE.Vector3(e.x, 0.5, e.z), 4); if (p.hurt.size === 2) pow(['HOTFOOT!', 'SIZZLE!'], new THREE.Vector3(p.x, 1.6, p.z), 'big'); }
      }
    }
    if (p.t >= p.life) { scene.remove(p.m); puddles.splice(i, 1); }
  }
}
function clearGeysers() { for (const q of geysers) scene.remove(q.g); geysers.length = 0; for (const p of puddles) scene.remove(p.m); puddles.length = 0; endGoal(); }

// one mini objective at a time: { kind: 'bounty'|'combo', t, T, reward, e?, target?, marker? }
let goal = null;
const MARK = { mat: new THREE.MeshPhysicalMaterial({ color: 0xffc928, emissive: 0x8a5a00, emissiveIntensity: 0.6, metalness: 0.5, roughness: 0.25, clearcoat: 1 }) };
// v8h: the bounty marker: a spinning gold star coin with a round red arrow pointing down at the wanted skeleton
function bountyMarker() {
  const g = new THREE.Group();
  if (!MARK.coin) {
    MARK.coin = new THREE.CylinderGeometry(0.3, 0.3, 0.08, 32).rotateX(Math.PI / 2);
    MARK.rim = new THREE.TorusGeometry(0.3, 0.035, 10, 36);
    const st = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 + Math.PI / 2, r = i & 1 ? 0.075 : 0.18; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    MARK.star = new THREE.ExtrudeGeometry(st, { depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 }).translate(0, 0, 0.04);
    MARK.starMat = new THREE.MeshPhysicalMaterial({ color: 0xfff2a8, emissive: 0xffb000, emissiveIntensity: 0.5, roughness: 0.3, clearcoat: 1 });
    MARK.arrow = new THREE.ConeGeometry(0.13, 0.22, 20).rotateX(Math.PI);
    MARK.arrowMat = new THREE.MeshPhysicalMaterial({ color: 0xff4a3a, emissive: 0x7a1000, emissiveIntensity: 0.4, roughness: 0.3, clearcoat: 1 });
  }
  const coin = new THREE.Group();
  coin.add(new THREE.Mesh(MARK.coin, MARK.mat), new THREE.Mesh(MARK.rim, MARK.mat));
  const s1 = new THREE.Mesh(MARK.star, MARK.starMat), s2 = new THREE.Mesh(MARK.star, MARK.starMat); s2.rotation.y = Math.PI; coin.add(s1, s2);
  const arrow = new THREE.Mesh(MARK.arrow, MARK.arrowMat); arrow.position.y = -0.48; arrow.userData.bob = 1;
  g.add(coin, arrow); return g;
}
function startBounty(e, T, reward) {
  endGoal();
  const marker = new THREE.Group(); marker.add(bountyMarker());
  const rg = new THREE.Mesh(GEYSER.ring, GEYSER.edge); rg.scale.setScalar(0.6); rg.position.y = -2.15; marker.add(rg);
  MARK.beam ||= new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 3.2, 12, 1, true).translate(0, 1.6 - 2.1, 0), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
  marker.add(MARK.beam); marker.scale.setScalar(1.35);
  scene.add(marker);
  if (st.hunter) { T += 5; reward *= 2; }
  goal = { kind: 'bounty', e, t: T, T, reward, marker };
  e.flash = 0.5; call('playShrine');
}
function startChallenge(target, T, reward) { endGoal(); if (st.hunter) { T += 5; reward *= 2; } goal = { kind: 'combo', target, t: T, T, reward }; }
function endGoal() { if (goal?.marker) scene.remove(goal.marker); goal = null; const g = $('goal'); if (g) g.hidden = true; }
function winGoal(pos) {
  const g = goal; endGoal();
  if (g.kind === 'bounty' && stat('bounties') >= 5) trophy('bounty');
  call('playJackpot'); pow(['BOUNTY!', 'NAILED IT!'].slice(g.kind === 'bounty' ? 0 : 1), pos, 'big');
  reward(pos.x, pos.z, g.reward, `+${Math.round(g.reward * st.coinMult)} ${g.kind === 'bounty' ? 'bounty' : 'challenge'}!`);
  chargeSuper(0.15);
}
function updateGoal(dt) {
  const el = $('goal');
  if (!goal) return;
  goal.t -= dt;
  if (goal.kind === 'bounty') {
    const e = goal.e;
    if (!enemies.list.includes(e)) { const p = new THREE.Vector3(e.x, 1, e.z); if (goal.killed) winGoal(p); else { endGoal(); } return; }
    goal.marker.position.set(e.x, Math.max(0, e.y) + 2.2 + 0.12 * Math.sin(now * 6), e.z); goal.marker.rotation.y += dt * 3;
    goal.marker.children[1].scale.setScalar(0.6 * (1 + 0.12 * Math.sin(now * 8)));
    goal.marker.children[0].children[1].position.y = -0.48 - 0.07 * Math.abs(Math.sin(now * 5));   // the arrow bobs down at it
  } else if (run.combo >= goal.target && now - run.lastKill < st.comboWindow) { winGoal(foot.root.position.clone().setY(1.4)); return; }
  if (goal.t <= 0) { floater(goal.kind === 'bounty' ? 'The bounty got away…' : 'Challenge missed…', foot.root.position.clone().setY(1.8), 'bad'); endGoal(); return; }
  if (el.hidden) { el.hidden = false; const hb = document.querySelector('.hud')?.getBoundingClientRect(); el.style.top = `${Math.round((hb?.bottom || 66) + 8)}px`; }   // just under the HUD, however it wraps
  el.innerHTML = (goal.kind === 'bounty' ? `🎯 Stomp the <b>marked skeleton</b>` : `🔥 Reach a <b>×${goal.target}</b> combo (now ×${run.combo})`) +
    ` · ${Math.ceil(goal.t)}s<span class="bar"><i style="width:${(goal.t / goal.T * 100).toFixed(1)}%"></i></span>`;
}

function updateDefences(dt) {
  if (st.archers) {
    run.arrowT -= dt;
    if (run.arrowT <= 0) {
      const tgt = enemies.threats().find(e => e.hd < 7.5 && !e.under);
      if (tgt) {
        run.arrowT = [0, 5.5, 4, 2.8][Math.min(3, st.archers)] / (st.archerRate || 1);
        const lead = 0.5 * (tgt.speed || 0.6), H = HOARD(), dh = Math.hypot(tgt.x - H.x, tgt.z - H.z) || 1;
        const to = new THREE.Vector3(tgt.x - (tgt.x - H.x) / dh * lead, 0.7, tgt.z - (tgt.z - H.z) / dh * lead);
        const from = defenceMuzzle('arrow', to.x, to.z) || castleMuzzle(to.x, to.z);
        callAt(to.x, 'playArrowShoot');
        launch('arrow', from, to, 0.5, 0.9, () => {
          if (enemies.list.includes(tgt) && Math.hypot(tgt.x - to.x, tgt.z - to.z) < 0.8 && enemies.poke(tgt, st)) {
            callAt(tgt.x, 'playBoneHit'); fx.bones(new THREE.Vector3(tgt.x, 0.7, tgt.z), 2, false);
            if (run.arrowHints++ < 1) floater('Castle archers!', new THREE.Vector3(tgt.x, 2, tgt.z), 'gain');
          } else { callAt(to.x, 'playArrowMiss'); fx.dirt(to.x, to.z, 5); }
        });
      } else run.arrowT = 0.4;
    }
  }
  if (st.catapult) {
    run.rockT -= dt;
    if (run.rockT <= 0) {
      // aim at the spot with the most enemies around it
      let best = null, bn = 0;
      for (const e of enemies.threats()) { if (e.hd > 9) continue; const n = enemies.threats().filter(o => Math.hypot(o.x - e.x, o.z - e.z) < 1.4).length; if (n > bn) { bn = n; best = e; } }
      if (best) {
        run.rockT = st.rockT || 10;
        const to = new THREE.Vector3(best.x, 0.15, best.z), from = defenceMuzzle('rock', to.x, to.z) || castleMuzzle(to.x, to.z, 0.3);
        call('playMeteorWhistle');
        launch('rock', from, to, 1.05, 3.2, () => {
          const r = enemies.stomp(to.x, to.z, 1.35, st, { blast: true });
          call('playMeteorImpact'); addTrauma(0.35); fx.dust(to.x, to.z, 1.2); fx.dirt(to.x, to.z, 16); fx.ring(to.x, to.z, 1.6, 0xffd9a0);
          for (let i = 0; i < 6; i++) addPart(new THREE.Mesh(GEO.chip, DEF.stone), to.clone().add(new THREE.Vector3(0, 0.2, 0)), new THREE.Vector3(rnd(-3, 3), rnd(2, 5), rnd(-3, 3)), { settle: rnd(0.8, 1.4), half: 0.05 });
          if (r?.hits) pow(['KA-THUNK!', 'BOULDER!', 'CRUNCH!'], to.clone().add(new THREE.Vector3(0, 1, 0)), 'big');
        });
      } else run.rockT = 0.5;
    }
  }
}

// ---------------------------------------------------------------- main loop
// v8f: pause (Esc / P / the pause button; also when the tab or window loses focus during a run)
let paused = false;
function setPaused(on) {
  on = !!on && state === 'run';
  if (paused === on) return;
  paused = on; $('pauseOv').hidden = !on;
  $('pauseTxt').textContent = TOUCH ? 'Tap to carry on.' : 'Press Esc or click to carry on.';
  $('pauseBtn').textContent = on ? '▶' : '❚❚';
  sfx.setMusicPaused?.(on);
}
addEventListener('keydown', e => { if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'run') { e.preventDefault(); setPaused(!paused); } });
// v8f: the Skeleton book: every enemy you've met, with its picture and how to beat it
const BOOK_EXTRA = {
  skeleton: ['Skeletons!', 'Three stomps: the first knocks it back, the second knocks it flat, the third smashes it. Stomp it while it climbs out of its grave to pop it out early.'],
  golden: ['Golden Skeletons!', 'Rare and fast. Three stomps, and it showers you with coins.'],
  ruby: ['Ruby Skeleton!', 'Rare. Very fast, but one stomp shatters it into coins. It slips away if it reaches the castle.'],
  emerald: ['Emerald Skeleton!', 'Rare. Two stomps, and it drops two power bubbles. It slips away if it reaches the castle.'],
  sapphire: ['Sapphire Skeleton!', 'Rare. Two stomps; when it shatters, an ice burst freezes every skeleton around it.'],
  amethyst: ['Amethyst Skeleton!', 'Rare. Two stomps; it shatters into three little crystal runners, and each one pays.'],
  warden: ['BOSS: Shield Warden!', 'Waves 12, 28, 44... Its huge shield always turns toward your foot and blocks every stomp from the front. It turns slowly: circle round and stomp its back.'],
  ringer: ['BOSS: Bell Ringer!', 'Waves 20, 36, 52... When its bell starts to wobble, pull your foot away: the GONG stuns a foot close by and makes every skeleton run faster for a while.'],
  tyrant: ['MEGA BOSS: Skeleton Tyrant!', 'Every 15th wave. Stomping its body does nothing: get out of the red circles, and when its fist slams down, stomp the glowing fist. At half health it gets furious.'],
  diamond: ['Diamond Skeleton!', 'The rarest of all. Four stomps, and it pays a fortune. Don\'t let it get away!'],
};
const GEM_TYPES = ['ruby', 'emerald', 'sapphire', 'amethyst', 'diamond'];
function openBook() {
  const INFO = t => INTRO[t] || BOOK_EXTRA[t];
  save.book.skeleton = 1;   // everyone has met these
  const order = Object.keys(UNLOCK).sort((a, b) => UNLOCK[a] - UNLOCK[b]).concat(['golden', ...GEM_TYPES, 'brute', 'warden', 'ringer', 'king', 'titan', 'tyrant']).filter((t, i, a) => INFO(t) && a.indexOf(t) === i);
  const met = order.filter(t => save.book[t]).length;
  $('bookList').innerHTML = order.map(t => {
    const ok = save.book[t], [name, how] = INFO(t);
    return ok ? `<li><i>${icon('ENEMY_ICONS', t) || ''}</i><div><b>${name.replace(/^(MEGA )?BOSS: /, '').replace(/!$/, '')}</b>${name.startsWith('MEGA') ? ' <em>mega boss</em>' : name.startsWith('BOSS') ? ' <em>boss</em>' : GEM_TYPES.includes(t) || t === 'golden' ? ' <em>rare</em>' : UNLOCK[t] ? ` <em>wave ${UNLOCK[t]}+</em>` : ''}<p>${how}</p></div></li>`
      : `<li class="no"><i>?</i><div><b>???</b><p>Not met yet.${UNLOCK[t] ? ` Shows up from wave ${UNLOCK[t]}.` : GEM_TYPES.includes(t) ? ' A rare one: keep your eyes open.' : ''}</p></div></li>`;
  }).join('');
  $('bookCount').textContent = `${met} of ${order.length} met`;
  $('book').hidden = false;
}
$('bookBtn').addEventListener('click', () => { sfx.playClick?.(); openBook(); });
$('bookClose').addEventListener('click', () => { sfx.playClick?.(); $('book').hidden = true; });
$('book').addEventListener('pointerdown', e => { if (e.target.id === 'book') $('book').hidden = true; });
$('trophies').addEventListener('pointerdown', e => { const t = e.target.closest('.tr'); const info = document.querySelector('#tree .nodeinfo'); if (t && info) info.textContent = '🏆 ' + t.title; });
$('pauseBtn').addEventListener('click', e => { e.stopPropagation(); sfx.playClick?.(); setPaused(!paused); });
$('pauseOv').addEventListener('pointerdown', e => { e.preventDefault(); setPaused(false); });
// (not in automated test browsers, which lose focus all the time)
if (!navigator.webdriver) { document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); }); addEventListener('blur', () => setPaused(true)); }
function update(rdt) {
  { const pb = $('pauseBtn'), show = state === 'run'; if (pb.hidden === show) pb.hidden = !show; }
  { const c = state === 'run' && !paused ? 'none' : canvas.style.cursor === 'none' ? '' : canvas.style.cursor; if (canvas.style.cursor !== c) canvas.style.cursor = c; }   // v8h: in a run the shoe IS the cursor
  if (paused) { if (state !== 'run') setPaused(false); else return; }
  // hit-stop freezes the action for a few frames; slow motion after big hits
  let dt = rdt;
  if (freeze > 0) { freeze -= rdt; dt = 0; }
  else if (slowT > 0) { slowT -= rdt; dt = rdt * 0.3; }
  now += dt;
  world.update(dt, now);
  updateShots(dt); updateDefenceVisuals(dt);
  updateXray();
  footSlow = updateHooks(dt);
  updateTyrant(dt);
  updateFlip(rdt); updateTwist(dt); updateVs(rdt);

  if (state === 'run') {
    // waves: spawn the queue, then a short breather when the field is clear
    if (run.queue.length) {
      run.spawnT -= dt;
      if (run.spawnT <= 0) {
        const graves = world.activeGraves(graveCount(run.wave));
        const group = run.wave >= 4 && Math.random() < 0.35 ? 2 : 1;
        const used = new Set();
        for (let i = 0; i < group && run.queue.length; i++) {
          let g; do { g = pick(graves); } while (used.has(g) && used.size < graves.length);
          used.add(g);
          const q = run.queue.shift();
          if (q === 'tyrant') { const H = HOARD(); g = graves.reduce((a, b) => (Math.hypot(b.x - H.x, b.z - H.z) > Math.hypot(a.x - H.x, a.z - H.z) ? b : a)); }   // v8h: from the farthest grave
          if (typeof q === 'string') enemies.spawn(q, g, run.wave);
          else for (let k = 0; k < q.n; k++) setTimeout(() => { if (state === 'run') enemies.spawn(q.type, g, run.wave); }, k * 140);
        }
        run.spawnT = Math.max(0.35, 1.35 - 0.07 * run.wave) * rnd(0.7, 1.3) * (nightAmt > 0.5 ? 0.75 : 1) * group * (run.wave === 1 ? 1.7 : run.wave === 2 ? 1.35 : run.wave === 3 ? 1.15 : 1);
      }
    } else if (!enemies.alive && run.pause <= 0) {
      run.pause = 2.8;
      const bonus = Math.round((2 + run.wave) * st.coinMult * (st.waveBonus || 1));
      save.coins += bonus; run.coins += bonus; persist();
      run.energy = Math.min(run.max, run.energy + st.waveHeal);
      banner(`Wave ${run.wave} cleared!`, `+${bonus} coins, +${st.waveHeal} energy`);
      sfx.playCleared();
      flyCoins(new THREE.Vector3(0, 1, 0), bonus);
      if (run.rush) { const rb = 10 * run.rush.round; save.coins += rb; run.coins += rb; save.rushBest = Math.max(save.rushBest || 0, run.rush.round); persist(); floater(`Round ${run.rush.round} beaten! +${rb}`, new THREE.Vector3(0, 3.4, 0), 'gain'); setTimeout(() => { if (state === 'run') offerCards(); }, 1300); }
      else if (run.vs) { if (run.wave % 3 === 0) setTimeout(() => { if (state === 'run') offerCards(); }, 1300); }
      else if (run.wave % 5 === 0) setTimeout(() => { if (state === 'run' && !run.cardsOpen) startBreak(); }, 1500);
      else if (run.wave % 3 === 0) setTimeout(() => { if (state === 'run') offerCards(); }, 1300);

    }
    if (run.pause > 0 && !run.cardsOpen) { run.pause -= dt; if (run.pause <= 0) startWave(run.wave + 1); }
    // v8f: the foot tires slowly in the first waves (half speed in wave 1, normal from wave 5) so a fresh run can clear them
    if (!run.cardsOpen) run.energy -= dt * 1.5 * st.drain * (1 + 0.06 * (run.wave - 1)) * Math.min(1, 0.5 + 0.125 * (run.wave - 1));
    if (st.icepack && !run.iceUsed && run.energy < run.max * 0.25) {
      run.iceUsed = true; run.energy += 20;
      floater('Ice pack! +20 energy', new THREE.Vector3(foot.root.position.x, 2, foot.root.position.z), 'gain');
      call('playLevelUp');
    }
    updateDefences(dt); updateGeysers(dt); updatePuddles(dt); updateGoal(dt);
    if (run.mod === 'bounties' && !goal && (run.wantT = (run.wantT ?? 4) - dt) <= 0) {
      run.wantT = 9;
      const c = enemies.list.filter(e => e.mode === 'walk' && !e.T.boss && !e.T.still && !e.under);
      if (c.length) startBounty(c[Math.random() * c.length | 0], 10, 10 + 2 * run.wave);
    }
    if (st.gnome) {
      run.gnomeT -= dt;
      if (run.gnomeT <= 0) {
        run.gnomeT = 6;
        const tgt = enemies.threats().find(e => e.loot || e.hd < 3.6);
        if (tgt) {
          world.gnome?.()?.play?.();
          enemies.strike(tgt, st);
          callAt(tgt.x, 'playGnomeBonk');
          pow(['BONK!'], new THREE.Vector3(tgt.x, 1.2, tgt.z));
          floater('Gnome!', new THREE.Vector3(tgt.x, 2, tgt.z), 'gain');
        } else run.gnomeT = 0.5;
      }
    }
    if (st.sprinkler) {
      run.sprinkT -= dt;
      if (run.sprinkT <= 0) {
        world.sprinklerBurst?.();
        run.sprinkT = 9;
        { const H = HOARD(); fx.water(H.x - 3, H.x + 3, H.z - 1.7); if (enemies.pushBack(3.4, 1.8)) pow(['SPLOOSH!'], new THREE.Vector3(H.x, 1, H.z - 1), ''); }
        call('playSplit');
      }
    }
    dayT += dt;
    nightAmt = nightAmount(dayT);
    applyLight(nightAmt);
    const isNight = nightAmt > 0.5;
    if (isNight !== wasNight) {
      if (isNight) { banner('Night falls', `Enemies come faster. Coins count ${st.nightMult === 3 ? 'triple' : 'double'}!`, 'night'); sfx.playNightfall(); }
      else { banner('Sunrise'); sfx.playDawn(); }
      wasNight = isNight;
    }
    $('waveT').textContent = run.rush ? `Boss Rush · round ${run.rush.round}` : `Wave ${run.wave} · ${isNight ? 'Night' : 'Day'}`;
    call('setMusicIntensity', clamp(enemies.alive / 12 + run.wave / 20, 0, 1));
    if (run.energy <= 0) exhausted();
  }
  enemies.update(dt, now);
  if (state === 'run') updatePowers(dt); else if (orbs.length) clearPowers();
  for (const o of [...popping]) { o.b.update(rdt, now, null); if (o.b.done) popping.splice(popping.indexOf(o), 1); }
  updateProps(dt);
  if (ground) ground.update(dt);
  events?.update(dt, state === 'run' && !run.cardsOpen, !!enemies.boss);

  // fatigue shows on the foot: slower, redder, sweaty, trembling
  const fat = state === 'title' ? 0 : clamp(1 - run.energy / run.max, 0, 1);
  foot.setFatigue(fat);
  // the foot refuses to stomp on your own treasure
  const HH = HOARD(), overHoard = state === 'run' && pointerOn && Math.hypot(foot.root.position.x - HH.x, foot.root.position.z - HH.z) < HH.r + 0.2;
  if (overHoard && !wasOverHoard && now - noStompT > 2.5) { noStompT = now; call('playNoStomp'); floater('Not on your castle!', new THREE.Vector3(HH.x, 2.3, HH.z), 'bad'); }
  wasOverHoard = overHoard;
  const engaged = state === 'run' && pointerOn && !overHoard && !run.cardsOpen && !(tyr.stun > 0);

  const frac = stomp.t % 1;
  const rate = st.rate * (1 - 0.35 * fat) * (run.rageT > 0 ? 2.2 : 1);
  if (state === 'run' && (engaged || frac > 0.66)) {
    stomp.t += dt * rate * (frac > 0.78 ? 1.8 : 1);
    const nf = stomp.t % 1;
    if (frac < 0.78 && nf >= 0.78) call('playWhoosh', Math.min(1, rate / 2));
    if (nf < frac) impact(foot.root.position.x, foot.root.position.z);
  } else if (state === 'run') stomp.t = Math.floor(stomp.t) + Math.min(0.66, frac + dt * rate);
  const p = stomp.t % 1, L = 2.5 - 0.4 * fat;   // hovers well above the tallest enemy
  let lift;
  if (p < 0.6) lift = L * (1 - (1 - p / 0.6) ** 3);
  else if (p < 0.78) lift = L + 0.12 * Math.sin((p - 0.6) / 0.18 * Math.PI * 0.5);   // wind-up
  else { const q = (p - 0.78) / 0.22; lift = (L + 0.12) * (1 - q * q * q); }
  if (state === 'title' || state === 'loading') lift = titleLift(L, p);

  footShrink += ((run?.shrinkT > 0 ? 0.62 : 1) - footShrink) * Math.min(1, dt * 6);
  const scale = st.radius / 0.6 * 0.95 * footShrink;
  foot.root.scale.setScalar(scale);
  const k = Math.min(1, dt * 14 * footSlow);
  let tx = state === 'title' || state === 'loading' ? titleSpot().x : aimX, tz = state === 'title' || state === 'loading' ? titleSpot().z : aimZ;
  if (state === 'run') for (const mg of enemies.magnets?.() || []) {   // v8h: Lodestones push the foot away (blue) or pull it in (red)
    const fx0 = foot.root.position.x, fz0 = foot.root.position.z, dx = mg.x - fx0, dz = mg.z - fz0, d = Math.hypot(dx, dz) || 1, R = 3.2;
    if (d > R) continue;
    const k = 1 - d / R;
    if (mg.pol > 0) { tx += (mg.x - tx) * 0.5 * k; tz += (mg.z - tz) * 0.5 * k; }
    else if (!st.antiMag) { tx = fx0 - dx / d * 1.6 * k + (tx - fx0) * (1 - k); tz = fz0 - dz / d * 1.6 * k + (tz - fz0) * (1 - k); }
  }
  foot.root.position.x += (tx - foot.root.position.x) * k;
  foot.root.position.z += (tz - foot.root.position.z) * k;
  if (state === 'rest' || state === 'tree' || state === 'break') {
    // worn out: the foot sinks down and flops onto its side
    restT += rdt;
    lie = Math.min(1, lie + rdt / 1.4);
    const e = 1 - (1 - lie) ** 3;
    foot.root.position.y = THREE.MathUtils.lerp(foot.root.position.y, 0.42 * scale, Math.min(1, rdt * 4));
    foot.root.rotation.set(-0.1 * e, YAW, 1.45 * e);
    if (state === 'rest' && restT > 1.8) showTree();
  } else {
    foot.root.position.y = lift;
    const tilt = p < 0.6 ? -0.3 * Math.sin(p / 0.6 * Math.PI) : p < 0.78 ? -0.12 * (p - 0.6) / 0.18 : -0.12 * (1 - (p - 0.78) / 0.22);
    foot.root.rotation.set(tilt - 0.1 * fat, YAW, 0);
  }
  if (state === 'title' || titleSlam >= 0) updateTitle(rdt); else if (!$('tapfoot')?.hidden) $('tapfoot').hidden = true;
  updatePunch(rdt);
  stomp.squash = Math.max(0, stomp.squash - dt * 5);
  foot.squash(stomp.squash);

  foot.update(dt, now);

  // drop shadow grows and darkens as the foot comes down; the ring shows where it lands
  const h = Math.max(0, foot.root.position.y);
  shadowBlob.visible = state !== 'tree';
  shadowBlob.position.set(foot.root.position.x, 0.03, foot.root.position.z);
  shadowBlob.scale.setScalar(st.radius * (1.05 - 0.15 * h / 3));
  shadowBlob.material.opacity = 0.35 + 0.65 * (1 - h / 3);
  ring.visible = engaged || overHoard;
  ring.material.color.set(overHoard ? 0xff4040 : 0xffffff);
  ring.position.set(foot.root.position.x, 0.04, foot.root.position.z);
  ring.scale.setScalar(st.radius * (1 + 0.06 * Math.sin(now * 8)));
  ring.material.opacity = 0.35 + 0.4 * (p > 0.6 ? 1 : p / 0.6);

  // camera: trauma-based shake plus a little zoom punch on each stomp
  trauma = Math.max(0, trauma - rdt * 1.6);
  fovKick = Math.max(0, fovKick - rdt * 6);
  const s = trauma * trauma * 0.35;
  camera.position.set(camBase.x + rnd(-1, 1) * s, camBase.y + rnd(-1, 1) * s, camBase.z + rnd(-1, 1) * s * 0.5);
  camera.lookAt(camTarget);
  camera.rotation.z += rnd(-1, 1) * s * 0.04;
  camera.fov = 30 - fovKick;
  camera.updateProjectionMatrix();
  updateParts(dt);
  hud();
  $('hint').classList.toggle('off', !(state === 'run' && !engaged));
}

async function start(data) {
  loadSave(data);
  st = stats(save.owned);
  window.claude?.hot?.snapshot?.(() => ({ save }));
  const label = $('loadTxt');
  let wp = 0;
  const show = () => { label.textContent = `Loading… ${Math.round(wp * 100)}%`; };
  try {
    const [w, f] = await Promise.all([
      buildWorld(scene, renderer, v => { wp = v; show(); }),
      createFoot(),
      loadModels(),
    ]);
    world = w; foot = f; world.setCam?.(camera);
  } catch (err) {
    console.error(err);
    label.textContent = 'The meadow failed to load. Reload the page to try again.';
    return;
  }
  scene.add(foot.root);
  foot.root.rotation.order = 'YXZ';
  foot.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  foot.setGear(st.gear);
  enemies = createEnemies({ scene, world, sfx, fx, hooks: { onHatOff: (h, p) => (stat('hats') >= 25 && trophy('hats'), addPart(h, p, new THREE.Vector3(rnd(-1.5, 1.5), rnd(4, 6), rnd(-1.5, 1.5)), { settle: rnd(2.5, 4), half: 0.08, bounce: 0.3 })), onBurn, onTwin, onTwinBack, onBossVariant, onHooked, onHookMiss, onTyrant, onBell, onShrinkAim, onShrinkZap, onTitanHeat, onKill, onHit, onCross, onArmor, onBoss, onReachLine, onExplode, onFall, onSteal, onMimic, onSummon, onStep, onGrab, onLootSaved, onEscape, onArrowHit, onAttack, onHomeHit, onCannon,
    footPos: () => (state === 'run' ? foot.root.position : null) },
    mods: () => ({ speed: (run.mod === 'speedy' ? 1.25 : 1) * (run.blood ? 1.2 : 1), slow: run.clockT > 0 ? 0.45 : 1, magnet: run.magnetT > 0 ? { x: foot.root.position.x, z: foot.root.position.z } : null }),
    isNight: () => nightAmt > 0.5, stats: () => st, holes: () => ground.holes, slowAt: (x, z) => ground.slowAt(x, z) });
  ground = createGround({ world, enemies, sfx, fx, stats: () => st, wave: () => run.wave, hooks: {
    shake: addTrauma,
    reward,
    heal(n, x, z) { run.energy = Math.min(run.max, run.energy + n); floater(`+${n} energy`, new THREE.Vector3(x, 1.5, z), 'gain'); },
    mega(n) { run.mega += n; },
    event(title, sub, x, z, cls) { banner(title, sub, cls === 'bad' ? 'boss' : 'gold'); pow(['KRAKOOM!', 'RUMBLE!', 'CRACK!'], new THREE.Vector3(x, 1, z), 'big'); hitstop(0.08); },
  } });
  events = createEvents({ world, enemies, sfx, stats: () => st, wave: () => run.wave, graves: () => world.activeGraves(graveCount(Math.max(1, run.wave))), hooks: {
    banner: (t, sub, cls, ico) => banner(t, sub, cls, icon('EVENT_ICONS', ico)),
    mood: (name, k) => world.setMood?.(name, k),
    blood: on => { run.blood = on; },
    snow: s => fx.snow(s),
    winter: on => { if (world.winter) { if (on) run.winterDur = 5.5; world.winter(on); call('playWind'); return true; } return false; },
    rage: s => { run.rageT = s; },
    boneFall: (x, z) => fx.bones(new THREE.Vector3(x, 5, z), 2, false),
    gift: (x, z) => addProp('giftbox', x, z, 1, openGift),
    shrine: (x, z) => addProp('shrine', x, z, 3, blessing),
    wind: dir => { fx.wind(dir); addTrauma(0.2); },
    lucky: s => { run.luckyT = s; },
    meteor, geyser, wet: wetMap, bounty: startBounty, challenge: startChallenge,
    shake: addTrauma,
    coinDrop: (x, z) => fx.rainCoin(x, z),
    congaBonus: (e, n) => {   // v8h: the whole conga line got squashed
      const c = Math.round(n * 6 * coinBoost()), pos = new THREE.Vector3(e.x, 1.4, e.z);
      save.coins += c; run.coins += c; flyCoins(pos, c);
      pow(['CONGA CRUSHED!'], pos, 'big power'); floater(`+${c} coins`, pos.clone().add(new THREE.Vector3(0, -0.6, 0)), 'gain');
      fx.sparkle(e.x, e.z); call('playLevelUp'); addTrauma(0.2); trophy('conga');
    },
    lightning: (x, z) => { fx.bolt(x, z); addTrauma(0.25); flash(); callAt(x, 'playZap'); },
  } });
  sky = createSky(scene);
  world.setUpgrades?.({ fence: save.owned.fence | 0, scare: !!save.owned.scare, thorns: save.owned.thorns | 0, sprinkler: !!save.owned.sprinkler, gnome: !!save.owned.gnome }); showDefences();
  post = createPost(renderer, scene, camera);
  setGfx(gfxPref()); setMap(mapPref());
  run.clinkHints = 0; run.phaseHints = 0; run.fuseHints = 0;
  // icons in the HUD pills
  { const c3 = IC.coin3d?.(); const sym = document.getElementById('i-coin'); if (c3 && sym) sym.innerHTML = `<image href="${c3}" x="-2" y="-2" width="24" height="24"/>`; }   // v8: the rendered coin everywhere
  if (HUD_ICONS.energy) $('eIco').innerHTML = HUD_ICONS.energy;
  $('cIco').innerHTML = icon('CASTLE_ICONS', 'castle') || '';
  if (HUD_ICONS.wave) $('wIco').innerHTML = HUD_ICONS.wave;
  captureLight();
  applyLight(0);
  world.setGraves(3);
  label.textContent = save.runs ? `Best wave so far: ${save.bestWave}` : '';
  $('start').disabled = false;
  // v8f: the foot is the only way in; this line just says so (it is not a button)
  const verb = TOUCH ? 'Tap' : 'Click';
  $('loadTxt').textContent = save.camp ? `👉 ${verb} the giant foot to carry on at wave ${save.camp.wave}!` : `👉 ${verb} the giant foot to start!`;
  if (save.runs) { const got = TROPHIES.filter(t => save.trophies[t.id]).length; const n = document.createElement('small'); n.className = 'bestline'; n.textContent = `Best wave: ${save.bestWave} · Trophies: ${got}/${TROPHIES.length}`; $('loadTxt').append(n); }
  if (TOUCH) $('tapfoot').lastChild.textContent = 'Tap me!';
  state = 'title';
  const clock = new THREE.Clock();
  let frameN = 0;
  renderer.setAnimationLoop(() => { const raw = clock.getDelta(); autoQuality(raw); update(Math.min(0.05, raw)); renderer.shadowMap.autoUpdate = !AQ.shadowSkip || (frameN++ & 1) === 0; post.render(); });
  window.__game = { online, vsSend, fx, _tyr: () => tyr, _parts: () => parts, _hooks: () => ({ n: hooked.size, shake, state }), renderer, applyQuality, foot: () => foot, offerCards, chargeSuper, activateSuper, PERKS, save, run, enemies, world, ground, events, st: () => st, drop: (k, x, z) => dropPower(k, x, z), orbs, props, impact: (x, z) => impact(x, z), gift: (x, z) => addProp('giftbox', x, z, 1, openGift), setGfx: v => setGfx(v), post: () => post, get state() { return state; }, startRun, showTree, aimAt(x, z) { aimX = x; aimZ = z; pointerOn = true; },
    forceWave(n) { enemies.clear(); run.queue = []; startWave(n); }, camera, camBase, camTarget, AQ, autoQuality, tick(n = 1, dt = 0.05) { for (let i = 0; i < n; i++) update(dt); } };
}
const hot = window.claude?.hot;
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
