// Skeletons: climb out of graves, wander the meadow, collapse into a heap when
// stomped, and pull themselves back together unless the heap is stomped too.
import * as THREE from 'three';
import { part, PLAY, W } from './world.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const smooth = t => t * t * (3 - 2 * t);
const BONE = 0xf2ead6, DARK = 0x2b2230;
const PILE_TIME = 3.2;     // seconds a heap lies still before it reassembles

export function bonePiece(parent, s = 1) {
  const g = new THREE.Group();
  part(g, 0.07, 0.07, 0.34, BONE, 0, 0, 0, 0.03);
  part(g, 0.14, 0.1, 0.1, BONE, 0, 0, 0.18, 0.04);
  part(g, 0.14, 0.1, 0.1, BONE, 0, 0, -0.18, 0.04);
  g.scale.setScalar(s);
  parent?.add(g);
  return g;
}
function skull(parent, y) {
  const head = new THREE.Group(); head.position.y = y; parent.add(head);
  part(head, 0.4, 0.34, 0.36, BONE, 0, 0.21, 0, 0.1);
  part(head, 0.11, 0.11, 0.03, DARK, -0.09, 0.23, 0.175, 0.03);   // eye sockets
  part(head, 0.11, 0.11, 0.03, DARK, 0.09, 0.23, 0.175, 0.03);
  part(head, 0.05, 0.06, 0.03, DARK, 0, 0.14, 0.18, 0.015);        // nose
  const jaw = part(head, 0.3, 0.09, 0.28, BONE, 0, 0.03, 0.02, 0.04);
  [-0.07, 0, 0.07].forEach(x => part(head, 0.014, 0.05, 0.02, DARK, x, 0.05, 0.165, 0.005)); // teeth gaps
  return { head, jaw };
}
function limb(parent, x, y, len, end) {
  const p = new THREE.Group(); p.position.set(x, y, 0); parent.add(p);
  part(p, 0.07, len, 0.07, BONE, 0, -len / 2, 0, 0.03);
  part(p, end[0], end[1], end[2], BONE, 0, -len, end[3], 0.03);
  return p;
}

function build(scene) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const legL = limb(body, -0.1, 0.42, 0.38, [0.12, 0.06, 0.18, 0.04]);
  const legR = limb(body, 0.1, 0.42, 0.38, [0.12, 0.06, 0.18, 0.04]);
  part(body, 0.3, 0.09, 0.15, BONE, 0, 0.45, 0, 0.04);              // pelvis
  part(body, 0.07, 0.36, 0.07, BONE, 0, 0.64, -0.05, 0.03);         // spine
  [0.56, 0.65, 0.74].forEach((y, i) => part(body, 0.26 + i * 0.03, 0.045, 0.2, BONE, 0, y, 0, 0.02)); // ribs
  part(body, 0.38, 0.06, 0.12, BONE, 0, 0.83, -0.01, 0.03);         // shoulders
  const armL = limb(body, -0.22, 0.83, 0.32, [0.09, 0.09, 0.09, 0]);
  const armR = limb(body, 0.22, 0.83, 0.32, [0.09, 0.09, 0.09, 0]);
  const { head, jaw } = skull(body, 0.86);
  const pile = new THREE.Group(); pile.visible = false; root.add(pile);
  for (let i = 0; i < 6; i++) {
    const b = bonePiece(pile, rnd(0.85, 1.1));
    b.position.set(rnd(-0.25, 0.25), 0.05 + i * 0.03, rnd(-0.22, 0.22));
    b.rotation.set(0, rnd(0, 6.3), rnd(-0.15, 0.15));
  }
  const ps = skull(pile, 0.05);
  ps.head.rotation.set(-0.35, 0.6, 0.3); ps.head.position.x = 0.06;
  root.traverse(o => { o.castShadow = true; });
  scene.add(root);
  return { root, body, legL, legR, armL, armR, head, jaw, pile };
}

export function createSkeletons({ scene, world, sfx, fx, onKill, onEscape }) {
  const list = [];
  const pickTarget = s => { s.tx = rnd(PLAY.x0, PLAY.x1); s.tz = rnd(PLAY.z0, PLAY.z1); };

  function spawn(g) {
    const m = build(scene);
    const s = { ...m, x: g.x + rnd(-0.2, 0.2), z: g.z, y: -1.2, vy: 0, mode: 'rise', mt: 0, step: rnd(0, 6),
      speed: rnd(0.6, 0.9), age: 0, life: rnd(22, 34), spook: 0, angry: 0, size: rnd(1.12, 1.28) };
    s.root.scale.setScalar(s.size);
    s.root.rotation.y = rnd(-0.4, 0.4);
    pickTarget(s);
    list.push(s);
    sfx.playReassemble();
    fx.dirt(s.x, s.z);
  }
  function remove(s) { scene.remove(s.root); list.splice(list.indexOf(s), 1); }
  const pos = (s, up) => new THREE.Vector3(s.x, s.y + up, s.z);

  // A stomp landed at (x, z) with radius r. Returns { hit, kills, positions }.
  function stomp(x, z, r, oneShot) {
    let hit = 0;
    for (const s of [...list]) {
      if (s.mode === 'fall' || s.mode === 'gone') continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d > r + 0.12 * s.size) {
        // near miss: panic and run away from the foot
        if (d < r + 1.4 && (s.mode === 'walk')) {
          s.spook = 1.4; s.vy = 3.2;
          const a = Math.atan2(s.z - z, s.x - x);
          s.tx = THREE.MathUtils.clamp(s.x + Math.cos(a) * 3, PLAY.x0, PLAY.x1);
          s.tz = THREE.MathUtils.clamp(s.z + Math.sin(a) * 3, PLAY.z0, PLAY.z1);
        }
        continue;
      }
      hit++;
      if (s.mode === 'pile' || oneShot()) {
        fx.bones(pos(s, 0.25), 8, true);
        onKill(s, pos(s, 0.9));
        remove(s);
      } else {
        s.mode = 'pile'; s.mt = 0; s.y = 0;
        s.body.visible = false; s.pile.visible = true;
        fx.bones(pos(s, 0.4), 4, false);
        sfx.playBoneCollapse();
      }
    }
    return hit;
  }

  function update(dt) {
    for (const s of [...list]) {
      s.mt += dt; s.age += dt;
      if (s.mode === 'rise') {
        // claws its way up out of the grave mound
        s.y = -1.2 + 1.2 * smooth(Math.min(1, s.mt / 0.9));
        s.body.rotation.z = Math.sin(s.mt * 28) * 0.1 * (1 - s.mt / 0.9);
        s.armL.rotation.x = s.armR.rotation.x = -2.6 * (1 - s.mt / 0.9);
        if (s.mt >= 0.9) { s.mode = 'walk'; s.mt = 0; s.y = 0; s.body.rotation.z = 0; }
      } else if (s.mode === 'walk') {
        if (s.age > s.life && !s.leaving) {
          // had enough: wander off the edge of the island
          s.leaving = true; s.tx = s.x < 0 ? -W / 2 - 1 : W / 2 + 1; s.tz = s.z;
        }
        const dx = s.tx - s.x, dz = s.tz - s.z, d = Math.hypot(dx, dz);
        if (d < 0.2 && !s.leaving) pickTarget(s);
        if (s.spook > 0) s.spook -= dt;
        const sp = s.speed * (1 + 0.25 * s.angry) * (s.spook > 0 ? 2.3 : 1);
        if (d > 0.01) { s.x += dx / d * sp * dt; s.z += dz / d * sp * dt; }
        let diff = Math.atan2(dx, dz) - s.root.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        s.root.rotation.y += diff * Math.min(1, dt * 7);
        s.vy -= 18 * dt; s.y = Math.max(0, s.y + s.vy * dt); if (s.y === 0) s.vy = 0;
        s.step += dt * sp * 9;
        const sw = Math.sin(s.step) * (s.spook > 0 ? 0.9 : 0.55);
        s.legL.rotation.x = sw; s.legR.rotation.x = -sw;
        s.armL.rotation.x = -sw * 0.8 + (s.spook > 0 ? -2.4 : 0); s.armR.rotation.x = sw * 0.8 + (s.spook > 0 ? -2.4 : 0);
        s.body.position.y = Math.abs(Math.cos(s.step)) * 0.05;
        s.jaw.position.y = 0.03 - (s.spook > 0 ? 0.05 : Math.max(0, Math.sin(s.mt * 9)) * 0.025);
        if (!world.onField(s.x, s.z)) { s.mode = 'fall'; s.mt = 0; s.vy = 1; }
      } else if (s.mode === 'pile') {
        if (s.mt > PILE_TIME - 1) {
          s.pile.position.set(rnd(-0.03, 0.03), 0, rnd(-0.03, 0.03));
          if (((s.mt * 3) | 0) !== (((s.mt - dt) * 3) | 0)) sfx.playRattle();
        }
        if (s.mt > PILE_TIME) {
          s.mode = 'walk'; s.mt = 0; s.angry++; s.age = 0;
          s.body.visible = true; s.pile.visible = false; s.pile.position.set(0, 0, 0);
          s.body.scale.set(1, 0.2, 1);
          sfx.playReassemble();
        }
      } else if (s.mode === 'fall') {
        // walked off the island
        s.vy -= 18 * dt; s.y += s.vy * dt;
        s.x += Math.sign(s.x) * 0.8 * dt;
        s.root.rotation.x += dt * 2;
        if (s.y < -12) { onEscape(s); remove(s); continue; }
      }
      if (s.body.scale.y < 1) s.body.scale.y = Math.min(1, s.body.scale.y + dt * 4);
      s.root.position.set(s.x, s.y, s.z);
    }
  }

  return {
    spawn, stomp, update,
    get count() { return list.filter(s => s.mode !== 'fall').length; },
    nearest(x, z) {
      let best = null, bd = 1e9;
      for (const s of list) { if (s.mode === 'fall' || s.mode === 'rise') continue; const d = Math.hypot(s.x - x, s.z - z) - (s.mode === 'pile' ? 1 : 0); if (d < bd) { bd = d; best = s; } }
      return best;
    },
  };
}
