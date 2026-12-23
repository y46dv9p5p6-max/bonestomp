// The ground fights back. About 1 stomp in 10 cracks the ground under the foot; crack one spot
// a few times and it bursts open and something happens right there: a treasure chest,
// a geyser, a sinkhole that swallows enemies, a bone pit (oops), a lava fountain, a lucky clover
// or bouncy ground. Stress fades slowly, so it pays to pick your spot.
import { LINE_Z, W, D } from './world.js';     // v8: the crack grid follows the map size (W x D cells of 1 x 1)

const rnd = (a, b) => a + Math.random() * (b - a);
const STRESS_MAX = 9;          // roughly this many stomps on one spot breaks it open
const COOLDOWN = 7;            // seconds before the same spot can break again

export function createGround({ world, enemies, sfx, fx, hooks, stats, wave }) {
  const cells = new Map();     // "ix,iz" -> { x, z, s, lvl, cool }
  const holes = [];            // open sinkholes { x, z, r, R, t, life, h }
  const props = [];            // event props to remove later { p, t }
  const key = (ix, iz) => ix + ',' + iz;
  const pan = (x, fn) => (sfx.withPan ? sfx.withPan(Math.max(-1, Math.min(1, x / 8)), fn) : fn());

  function cell(ix, iz) {
    const k = key(ix, iz);
    let c = cells.get(k);
    if (!c) { c = { x: ix - W / 2 + 0.5, z: iz - D / 2 + 0.5, s: 0, lvl: 0, cool: 0 }; cells.set(k, c); }
    return c;
  }

  // a stomp landed: stress the cells under the foot (strongest in the middle)
  function stomp(x, z, r, power = 1) {
    if (z > LINE_Z - 0.4) return;
    const st = stats();
    let broke = null;
    for (let ix = Math.floor(x - r + W / 2 - 0.5); ix <= Math.ceil(x + r + W / 2 - 0.5); ix++) {
      for (let iz = Math.floor(z - r + D / 2 - 0.5); iz <= Math.ceil(z + r + D / 2 - 0.5); iz++) {
        if (ix < 0 || ix > W - 1 || iz < 0 || iz > D - 1) continue;
        const c = cell(ix, iz);
        if (c.z > LINE_Z - 0.5) continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d > r + 0.5) continue;
        if (c.cool > 0) continue;
        c.s += power * (d < 0.6 ? 1 : 0.45);   // v6b: crackRate now raises the chance of a crack (main.js)
        if (c.s >= STRESS_MAX && (!broke || c.s > broke.s)) broke = c;
      }
    }
    if (broke) burst(broke);
    refresh();
  }

  // v8g: is there already a crack under this spot? Then every stomp on it widens it (no second roll of the dice)
  function crackedAt(x, z, r = 0.7) {
    for (const c of cells.values()) if (c.s > 0 && c.cool <= 0 && Math.hypot(c.x - x, c.z - z) < r) return true;
    return false;
  }
  // update crack visuals when a cell crosses a level
  function refresh() {
    for (const c of cells.values()) {
      const lvl = c.cool > 0 ? 0 : c.s >= STRESS_MAX * 0.7 ? 3 : c.s >= STRESS_MAX * 0.42 ? 2 : c.s >= STRESS_MAX * 0.2 ? 1 : 0;
      if (lvl !== c.lvl) {
        if (lvl > c.lvl) { pan(c.x, () => sfx.playCrack?.(lvl)); if (lvl >= 2) fx.dirt(c.x, c.z, 3 * lvl); }
        c.lvl = lvl;
        world.crack?.(c.x, c.z, lvl / 3);
      }
    }
  }

  const EVENTS = [
    { id: 'chest', w: st => (st.treasure ? 6 : 3) },
    { id: 'geyser', w: () => 2 },
    { id: 'sinkhole', w: () => 2 },
    { id: 'bonepit', w: st => (st.treasure ? 1 : 1.6) },
    { id: 'clover', w: () => 1.4 },
    { id: 'bouncy', w: () => 1.4 },
    { id: 'lava', w: st => (st.volcano ? 2.5 : 0) },
  ];
  function chooseEvent(st) {
    const total = EVENTS.reduce((a, e) => a + e.w(st), 0);
    let r = Math.random() * total;
    for (const e of EVENTS) { r -= e.w(st); if (r <= 0) return e.id; }
    return 'chest';
  }
  function prop(kind, x, z, life) {
    const p = world.spawnProp?.(kind, x, z);
    if (!p) return null;
    p.play?.();
    props.push({ p, t: life });
    return p;
  }

  // the ground bursts open at a cell
  function burst(c) {
    const st = stats(), x = c.x + rnd(-0.2, 0.2), z = c.z + rnd(-0.2, 0.2);
    c.s = 0; c.cool = COOLDOWN; c.lvl = 0;
    world.crack?.(c.x, c.z, 0);
    world.crater?.(x, z, 1.1);
    fx.dirt(x, z, 26);
    pan(x, () => sfx.playGroundBreak?.());
    hooks.shake(0.5);
    const ev = chooseEvent(st), w = wave();
    switch (ev) {
      case 'chest': {
        const coins = Math.round((14 + 4 * w) * (st.treasure ? 1.6 : 1));
        prop('chest', x, z, 4);
        setTimeout(() => { pan(x, () => sfx.playChest?.()); hooks.reward(x, z, coins, 'Treasure!'); }, 450);
        hooks.event('Treasure chest!', `+${coins} coins`, x, z);
        break;
      }
      case 'geyser': {
        prop('geyser', x, z, 2.5);
        pan(x, () => sfx.playGeyser?.());
        fx.geyser?.(x, z);
        const n = enemies.area(x, z, 3.2, 'push', st);
        hooks.event('Geyser!', n ? `Blasted ${n} back` : 'Whoosh!', x, z);
        break;
      }
      case 'sinkhole': {
        const R = st.deepHoles ? 1.6 : 1.1, life = st.deepHoles ? 14 : 7;
        const h = { x, z, r: 0, R, t: 0, life, h: world.hole?.(x, z, R) };
        holes.push(h);
        pan(x, () => sfx.playSinkhole?.());
        hooks.event('Sinkhole!', 'Enemies that walk in fall down', x, z);
        break;
      }
      case 'bonepit': {
        const n = 2 + Math.floor(w / 4);
        prop('bonepit', x, z, 3);
        pan(x, () => sfx.playBonePit?.());
        for (let i = 0; i < n; i++) setTimeout(() => enemies.spawnAt('skeleton', x + rnd(-0.6, 0.6), z + rnd(-0.6, 0.6), w), 250 + i * 220);
        hooks.event('Bone pit!', `${n} skeletons crawl out. Oops.`, x, z, 'bad');
        break;
      }
      case 'clover':
        hooks.heal(20, x, z);
        fx.sparkle?.(x, z);
        hooks.event('Lucky clover!', '+20 energy', x, z);
        sfx.playLevelUp?.();
        break;
      case 'bouncy':
        hooks.mega(6);
        hooks.event('Bouncy ground!', 'Your next 6 stomps are MEGA', x, z);
        sfx.playLevelUp?.();
        break;
      case 'lava': {
        prop('lava', x, z, 3);
        pan(x, () => sfx.playLava?.());
        fx.lava?.(x, z);
        const n = enemies.area(x, z, 2.6, 'hit', st);
        hooks.event('Volcano!', n ? `Fried ${n}` : 'Toasty!', x, z);
        break;
      }
    }
  }

  function update(dt) {
    let changed = false;
    for (const c of cells.values()) {
      if (c.cool > 0) { c.cool -= dt; if (c.cool <= 0) { c.cool = 0; changed = true; } }
      else if (c.s > 0) { const before = c.s; c.s = Math.max(0, c.s - dt * 0.18); if (Math.floor(before) !== Math.floor(c.s)) changed = true; }
    }
    if (changed) refresh();
    for (let i = holes.length - 1; i >= 0; i--) {
      const h = holes[i];
      h.t += dt;
      const k = h.t < 0.4 ? h.t / 0.4 : h.t < h.life ? 1 : Math.max(0, 1 - (h.t - h.life) / 0.6);
      h.r = h.R * k;
      h.h?.setOpen?.(k);
      if (h.t > h.life + 0.6) { h.h?.remove?.(); holes.splice(i, 1); }
    }
    for (let i = props.length - 1; i >= 0; i--) {
      props[i].t -= dt;
      if (props[i].t <= 0) { props[i].p.remove?.(); props.splice(i, 1); }
    }
  }

  // enemies on badly cracked ground stumble (Rough ground skill)
  function slowAt(x, z) {
    if (!stats().tremor) return 1;
    const c = cells.get(key(Math.floor(x + 8), Math.floor(z + 6)));
    return c && c.lvl >= 1 ? 0.6 : 1;
  }

  function reset() {
    for (const c of cells.values()) if (c.lvl) world.crack?.(c.x, c.z, 0);
    world.resetGround?.();
    cells.clear();
    for (const h of holes) h.h?.remove?.();
    holes.length = 0;
    for (const p of props) p.p.remove?.();
    props.length = 0;
  }

  return { crackedAt,  stomp, update, slowAt, reset, holes, burst: (x, z) => burst(cell(Math.max(0, Math.min(W - 1, Math.floor(x + W / 2))), Math.max(0, Math.min(D - 1, Math.floor(z + D / 2))))) };
}
