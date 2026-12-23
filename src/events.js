// Random meadow events keep every run different. One starts every 25-40 seconds (never during a
// boss), picked at random with weights: some help you, some make things harder, all are loud.
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.random() * a.length | 0];
import { PLAY, HOARD } from './world.js';
// v8f: anywhere on the (bigger) field, but not on the castle itself
const fieldPos = () => { for (;;) { const x = rnd(PLAY.x0 + 1, PLAY.x1 - 1), z = rnd(PLAY.z0 + 1, PLAY.z1 - 1); if (Math.hypot(x - HOARD.x, z - HOARD.z) > HOARD.r + 1.2) return [x, z]; } };

export function createEvents({ world, enemies, sfx, hooks, stats, wave, graves }) {
  let next = rnd(18, 26);
  let active = null;           // { id, t, life, ... }
  const pan = (x, fn) => (sfx.withPan ? sfx.withPan(Math.max(-1, Math.min(1, x / 8)), fn) : fn());

  const EVENTS = {
    golden: {
      w: st => (st.goldrush ? 5 : 2.5),
      start() {
        enemies.spawn('golden', pick(graves()), wave());
        sfx.playGoldShimmer?.();
        hooks.banner('Golden skeleton!', 'Catch it before it runs off: it\'s worth a fortune!', 'gold', 'golden');
        return { life: 0.1 };
      },
    },
    rain: {
      w: () => 1.6,
      start() { sfx.playCoinRain?.(); hooks.banner('Coin rain!', 'Coins are falling from the sky', 'gold', 'rain'); return { life: 6, drip: 0 }; },
      tick(a, dt) { a.drip -= dt; while (a.drip <= 0) { a.drip += 0.12; hooks.coinDrop(...fieldPos()); } },
    },
    stampede: {
      w: () => 1.4,
      start() {
        const g = pick(graves()), n = 5 + Math.min(5, Math.floor(wave() / 3));
        for (let i = 0; i < n; i++) setTimeout(() => enemies.spawn(Math.random() < 0.5 ? 'boneling' : 'hound', g, wave()), i * 260);
        hooks.banner('Stampede!', `${n} skeletons at once!`, 'bad', 'stampede');
        sfx.playBossWarning?.();
        return { life: 0.1 };
      },
    },
    storm: {
      w: () => 1.5,
      // v8g: the sky darkens and the rain sets in over ~1.5 s, and clears up the same way at the end
      start() { sfx.playThunder?.(); hooks.mood('storm', 0.05); hooks.banner('Lightning storm!', 'The sky zaps your enemies for you', 'night', 'storm'); return { life: 10, zap: 1.8 }; },
      tick(a, dt) {
        { const k = Math.min(1, a.t / 1.5, (a.life - a.t) / 1.8); hooks.mood('storm', k * k * (3 - 2 * k)); }
        if (a.life - a.t < 1.6) return;   // no more zaps while it clears
        a.zap -= dt;
        if (a.zap > 0) return;
        a.zap = rnd(0.45, 0.9);
        const targets = enemies.list.filter(e => e.mode === 'walk' || e.mode === 'down');
        if (!targets.length) return;
        const e = pick(targets);
        hooks.lightning(e.x, e.z);
        enemies.strike(e, stats());
        if (Math.random() < 0.35) sfx.playThunder?.();
      },
      end() { hooks.mood('storm', 0); },
    },
    // v8h: a conga line dances toward the castle; squash every dancer before they reach it for a bonus
    conga: {
      w: () => (wave() >= 3 ? 1.2 : 0),
      start() {
        const n = 5 + Math.min(4, Math.floor(wave() / 4));
        const line = enemies.conga?.(pick(graves()), wave(), n);
        if (!line) return { life: 0.1 };
        hooks.banner('Conga line!', `Squash all ${n} dancers for a big bonus!`, 'gold', 'stampede');
        sfx.playConga?.();
        return { life: 40, line, n };
      },
      tick(a) {
        const left = a.line.filter(e => enemies.list.includes(e));
        if (left.length) return;
        if (a.line.every(e => e.dead)) hooks.congaBonus?.(a.line[a.line.length - 1], a.n);
        a.life = a.t;
      },
    },
    tremor: {
      w: () => 1,
      start() {
        hooks.banner('Earth tremor!', 'Everything falls over', 'bad', 'tremor');
        sfx.playGroundBreak?.();
        hooks.shake(0.9);
        setTimeout(() => enemies.stomp(0, -1, 20, stats(), { quake: true }), 300);
        return { life: 0.1 };
      },
    },
    meteor: {
      w: () => 1.6,
      start() { hooks.banner('Meteor shower!', 'Rocks from space flatten everything they hit', 'boss', 'meteor'); return { life: 7, rock: 0.5, n: 0 }; },
      tick(a, dt) {
        a.rock -= dt;
        if (a.rock > 0 || a.n >= 9) return;
        a.rock = rnd(0.45, 0.9); a.n++;
        // aim at an enemy about half the time
        const tg = Math.random() < 0.55 ? pick(enemies.list.filter(e => e.mode === 'walk')) : null;
        const [x, z] = tg ? [tg.x + rnd(-0.4, 0.4), tg.z + rnd(-0.4, 0.4)] : fieldPos();
        hooks.meteor(x, z);
      },
    },
    bloodmoon: {
      w: () => 1.1,
      start() {
        sfx.playBloodMoon?.(); sfx.setMusicMood?.('bloodmoon');
        hooks.banner('Blood moon!', 'Enemies go wild, but every coin counts triple', 'boss', 'bloodmoon');
        hooks.blood(true);
        return { life: 18 };
      },
      tick(a) { hooks.mood('bloodmoon', Math.min(1, a.t / 1.5, (a.life - a.t) / 1.5)); },
      end() { hooks.mood('bloodmoon', 0); hooks.blood(false); sfx.setMusicMood?.('normal'); },
    },
    blizzard: {
      w: () => 1.2,
      start() {
        sfx.playFreeze?.();
        hooks.banner('Blizzard!', 'Everything freezes solid. Smash the ice!', 'night', 'freeze');
        hooks.snow(6);
        // v8g: a storm front sweeps in and freezes everything it passes; near the end a second one thaws it all
        if (hooks.winter?.(true)) return { life: 7, storm: true };
        enemies.area(0, 0, 30, 'freeze', stats(), 5);
        return { life: 6 };
      },
      tick(a) {
        if (!a.storm) { hooks.mood('frost', Math.min(1, a.t / 0.6, (a.life - a.t) / 1.2)); return; }
        if (!a.thaw && a.life - a.t < 1.6) { a.thaw = true; hooks.winter(false); }
      },
      end(a) { if (a?.storm) { if (!a.thaw) hooks.winter(false); } else hooks.mood('frost', 0); },
    },
    rage: {
      w: () => 1.3,
      start() {
        sfx.playRageStart?.(); sfx.setMusicMood?.('rage');
        hooks.banner('RAGE MODE!', 'Double-speed stomps, and they cost no energy', 'boss', 'rage');
        hooks.rage(9);
        return { life: 9 };
      },
      end() { sfx.playRageEnd?.(); sfx.setMusicMood?.('normal'); },
    },
    bonerain: {
      w: () => 1.2,
      start() {
        const n = 8 + Math.min(8, wave());
        hooks.banner('Bone rain!', `${n} bonelings drop out of the sky`, 'bad', 'bonerain');
        return { life: 3.2, drop: 0, left: n };
      },
      tick(a, dt) {
        a.drop -= dt;
        while (a.drop <= 0 && a.left > 0) {
          a.drop += 3 / (a.left + 2); a.left--;
          const [x, z] = fieldPos();
          const e = enemies.spawnAt('boneling', x, z, wave(), 'walk');
          e.y = rnd(6, 9); e.vy = -2; e.panic = 0.6;
          hooks.boneFall(x, z);
        }
      },
    },
    gift: {
      w: () => 1.8,
      start() {
        const [x, z] = fieldPos();
        sfx.playGiftDrop?.();
        hooks.gift(x, z);
        hooks.banner('Mystery gift!', 'Stomp the present to open it', 'gold', 'gift');
        return { life: 0.1 };
      },
    },
    wind: {
      w: () => 1,
      start() {
        sfx.playWind?.();
        const dir = Math.random() < 0.5 ? -1 : 1;
        hooks.banner('Gust of wind!', 'Blows everyone away from your castle', 'gold', 'wind');
        hooks.wind(dir);
        for (const e of enemies.list) {
          if (e.mode !== 'walk' || e.T.still || e.T.boss) continue;
          // v8f: blown away from the castle (it sits in the middle now)
          const dx = e.x - HOARD.x, dz = e.z - HOARD.z, d = Math.hypot(dx, dz) || 1, k = rnd(1.6, 2.8);
          e.x = Math.max(PLAY.x0, Math.min(PLAY.x1, e.x + dx / d * k + dir * rnd(0.3, 0.9))); e.z = Math.max(PLAY.z0, Math.min(PLAY.z1, e.z + dz / d * k));
          if (!e.T.flies) e.vy = 5;
          e.panic = 1.2; e.side = dir; e.flash = 0.4;
        }
        return { life: 0.1 };
      },
    },
    shrine: {
      w: () => 1.1,
      start() {
        const [x, z] = fieldPos();
        sfx.playShrine?.();
        hooks.shrine(x, z);
        hooks.banner('Bone shrine!', 'Stomp it three times for a blessing', 'gold', 'shrine');
        return { life: 0.1 };
      },
    },
    mimic: {
      w: () => 0,   // v5c: skeletons only, no mimics
      start() {
        enemies.spawn('golden', pick(graves()), wave());
        hooks.banner('A wild Mimic!', 'A treasure chest with legs. Every stomp shakes coins loose!', 'gold', 'mimic');
        sfx.playMimicChomp?.();
        return { life: 0.1 };
      },
    },
    // v8f: the lava sea bubbles up through the field: a glowing warning ring, then a fountain of lava that launches
    // every skeleton on it, and singes your foot if you leave it there
    geysers: {
      w: () => 1.4,
      start() {
        sfx.playGroundBreak?.();
        const wet = hooks.wet?.();
        hooks.banner(wet ? 'Geysers!' : 'Lava geysers!', `Lure skeletons onto the ${wet ? 'bubbling' : 'glowing'} rings, and keep your foot off them!`, 'boss', wet ? 'storm' : 'meteor');
        return { life: 9, gap: 0.4, n: 0 };
      },
      tick(a, dt) {
        a.gap -= dt;
        if (a.gap > 0 || a.n >= 8) return;
        a.gap = rnd(0.7, 1.1); a.n++;
        const tg = Math.random() < 0.5 ? pick(enemies.list.filter(e => e.mode === 'walk' && !e.T.boss)) : null;
        const [x, z] = tg ? [tg.x + rnd(-0.5, 0.5), tg.z + rnd(-0.5, 0.5)] : fieldPos();
        if (Math.hypot(x - HOARD.x, z - HOARD.z) < HOARD.r + 0.9) return;
        hooks.geyser(x, z);
      },
    },
    // v8f: mini objectives
    bounty: {
      w: () => (wave() >= 3 ? 1.5 : 0),
      start() {
        const c = enemies.list.filter(e => e.mode === 'walk' && !e.T.boss && !e.T.still && !e.under);
        if (!c.length) return { life: 0.1 };
        const e = c.reduce((a, b) => (b.hd > a.hd ? b : a));   // the one furthest from the castle
        const h = stats().hunter, reward = (20 + 4 * wave()) * (h ? 2 : 1);
        hooks.bounty(e, 14, 20 + 4 * wave());
        hooks.banner('Bounty!', `Stomp the marked skeleton within ${h ? 19 : 14} seconds for ${reward} coins`, 'gold', 'gift');
        return { life: 0.1 };
      },
    },
    combo: {
      w: () => (wave() >= 2 ? 1.3 : 0),
      start() {
        const h = stats().hunter, target = 6 + Math.min(8, Math.floor(wave() / 3)), reward = 15 + 3 * wave();
        hooks.challenge(target, 15, reward);
        hooks.banner('Combo challenge!', `Reach a ×${target} combo within ${h ? 20 : 15} seconds for ${reward * (h ? 2 : 1)} coins`, 'gold', 'lucky');
        return { life: 0.1 };
      },
    },
    lucky: {
      w: () => 1,
      start() { sfx.playJackpot?.(); hooks.banner('Lucky hour!', 'Double coins and more power-ups for 20 seconds', 'gold', 'lucky'); hooks.lucky(20); return { life: 0.1 }; },
    },
  };

  function choose() {
    const st = stats();
    const ids = Object.keys(EVENTS), total = ids.reduce((a, id) => a + EVENTS[id].w(st), 0);
    let r = Math.random() * total;
    for (const k of ids) { r -= EVENTS[k].w(st); if (r <= 0) return k; }
    return ids[0];
  }
  function begin(id) {
    if (active) { EVENTS[active.id].end?.(active); active = null; }
    sfx.playEventStart?.();
    active = { id, t: 0, ...EVENTS[id].start() };
  }

  function update(dt, running, bossWave) {
    if (!running) { if (active) { EVENTS[active.id].end?.(active); active = null; } return; }
    if (active) {
      active.t += dt;
      EVENTS[active.id].tick?.(active, dt);
      if (active.t >= active.life) { EVENTS[active.id].end?.(active); active = null; }
      return;
    }
    if (bossWave) return;
    next -= dt;
    if (next > 0) return;
    next = rnd(25, 40) * (stats().goldrush ? 0.85 : 1);
    begin(choose());
  }

  return {
    update,
    reset() { if (active) EVENTS[active.id].end?.(active); next = rnd(18, 26); active = null; },
    trigger: begin,
    ids: Object.keys(EVENTS),
    get active() { return active?.id || null; },
  };
}
