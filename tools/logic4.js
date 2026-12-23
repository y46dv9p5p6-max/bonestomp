// Logic check of the v4 enemies, power-ups and events, without relying on frame rate.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])) + (q.url.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 900, height: 640 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
  await pg.route('https://fonts.**', r => r.abort());
  await pg.goto(`http://localhost:${srv.address().port}/`);
  await pg.waitForFunction(() => window.__game, null, { timeout: 150000 });
  const out = await pg.evaluate(async () => {
    const G = __game, E = G.enemies, log = [];
    G.startRun(); G.run.energy = 9999; G.run.queue.length = 0; E.clear();
    const st = G.st();
    const grave = { x: 0, z: -3 };
    const mk = (t, x, z) => { const e = E.spawn(t, grave, 3); e.x = x; e.z = z; e.mode = 'walk'; e.mt = 0; e.y = 0; e.speed = 0; e.panic = 0; return e; };
    const step = (n = 1, dt = 0.05) => { for (let i = 0; i < n; i++) E.update(dt, performance.now() / 1000); };
    const S = (x, z, r = 0.6, o) => E.stomp(x, z, r, st, o);
    const gone = e => !E.list.includes(e);
    // knight: armour first, then down, then dead
    let k = mk('knight', -5, -2);
    let r = S(-5, -2); log.push(['knight armour off', r.armor === 1 && k.armor === 0 && !gone(k)]);
    k.z = -2; S(-5, -2); log.push(['knight knocked down', k.mode === 'down']); S(k.x, k.z); log.push(['knight dead', gone(k)]);
    // v8c: a plain skeleton is knocked back by the 1st stomp, knocked flat by the 2nd, smashed by the 3rd
    { E.clear(); const sk = mk('skeleton', 3, -1); sk.elite = false; sk.knocks = 0; sk.m.root.scale.setScalar(1);
      S(sk.x, sk.z); const f1 = sk.mode === 'flung'; step(20); const back = sk.mode === 'walk' && Math.hypot(sk.x - 3, sk.z + 1) > 0.4;
      S(sk.x, sk.z); const down = sk.mode === 'down' && !gone(sk); S(sk.x, sk.z);
      log.push(['skeleton: knocked back, knocked flat on the 2nd stomp, smashed on the 3rd', f1 && back && down && gone(sk)]); }
    // v8h: Big kick: a ranked-up kick throws a skeleton farther (with a bounce) than a plain one
    { const far = kn => { E.clear(); const sk = mk('skeleton', 3, -1); sk.elite = false; sk.knocks = 0; sk.speed = 0; const k0 = st.knock; st.knock = kn;
        S(sk.x, sk.z); st.knock = k0; let bounced = false; for (let i = 0; i < 40; i++) { step(1, 0.025); bounced ||= sk.bounced; }
        return [Math.hypot(sk.x - 3, sk.z + 1), bounced && sk.mode === 'walk']; };
      const [d1, b1] = far(1), [d2, b2] = far(1.75);
      log.push([`big kick: knocked ${d1.toFixed(2)} plain vs ${d2.toFixed(2)} with 3 ranks, bounces and walks on`, b1 && b2 && d2 > d1 * 1.4]); }
    // v8h: gem skeletons: ruby pops in one stomp, sapphire freezes its neighbours, amethyst shatters into 3 runners, gems slip away at the castle
    { E.clear(); const ru = mk('ruby', 2, 2); ru.mode = 'walk'; S(ru.x, ru.z, 0.4); const r1 = gone(ru);
      E.clear(); const sa = mk('sapphire', 2, 2), nb = mk('skeleton', 3.2, 2); sa.mode = nb.mode = 'walk'; S(sa.x, sa.z, 0.3); step(12); S(sa.x, sa.z, 0.3); const r2 = gone(sa) && nb.frozen > 0;
      E.clear(); const am = mk('amethyst', 2, 2); am.mode = 'walk'; S(am.x, am.z, 0.3); step(12); S(am.x, am.z, 0.3); const sh = E.list.filter(e => e.type === 'shard').length; const r3 = gone(am) && sh === 3;
      E.clear(); const H = G.world.home, em = mk('emerald', H.x + H.r + 0.4, H.z); em.mode = 'walk'; em.speed = 1.5; const hp0 = G.run.hp; step(20); const r4 = gone(em) && G.run.hp === hp0;
      log.push([`gems: ruby ${r1}, sapphire freezes ${r2}, amethyst shards ${sh}, slips away without damage ${r4}`, r1 && r2 && r3 && r4]); }
    // v8h: later bosses roll a random flavour (Giant, Swift, Iron, Gilded, Haunted); the first brute is plain
    { E.clear(); const vs = new Set(); for (let i = 0; i < 25; i++) { const b = E.spawnAt('brute', 0, 3, 20, 'walk'); if (b.variant) vs.add(b.variant); }
      E.clear(); const first = E.spawnAt('brute', 0, 3, 8, 'walk'); const plain = !first.variant; E.clear();
      log.push([`boss flavours seen: ${[...vs].join(', ')}; the wave-8 brute is plain`, vs.size >= 4 && plain]); }
    // v8h: grappler: throws its hook onto the shoe (slows the foot, drains energy); a hard shake throws it off
    { E.clear(); G.aimAt(2, 2); for (let i = 0; i < 30; i++) G.tick(1, 0.03);
      const fp = G.foot().root.position, gr = mk('grappler', fp.x + 2.5, fp.z); gr.speed = 0; gr.grT = 0;
      G.st().radius = G.st().radius; let hooked = false; for (let i = 0; i < 40 && !hooked; i++) { E.update(0.03, i * 0.03); hooked = gr.hook; }
      const e0 = G.run.energy; G.tick(20, 0.03); const drained = G.run.energy < e0;
      const c = G.renderer.domElement; let x = 400;
      for (let i = 0; i < 14; i++) { x += (i % 2 ? -200 : 200); c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: 300, bubbles: true })); }
      log.push([`grappler: hooked ${hooked}, drains ${drained}, shaken off ${!gr.hook}`, hooked && drained && !gr.hook]); E.clear(); }
    // v8h: the Skeleton Tyrant (mega boss): body stomps clang, its slam stuns a foot left in the red circle, its fist on the ground takes damage
    { E.clear(); G.aimAt(1.5, 2.5); for (let i = 0; i < 30; i++) G.tick(1, 0.03); G.run.energy = 9999;
      const t = E.spawnAt('tyrant', 0, 3.5, 15, 'walk'); t.y = 0; t.atkT = 0.05; t.speed = 0; const hp0 = t.hp;
      const r0 = S(t.x, t.z); let slam = false; for (let i = 0; i < 80 && t.tp !== 'down'; i++) { G.tick(1, 0.03); if (t.tp === 'rainwind') { t.tp = 'walk'; t.atkT = 0.05; } }
      const stunned = G._tyr().stun > 0; let hit = 0; if (t.tp === 'down') hit = S(t.fistX, t.fistZ).hits;
      log.push([`tyrant: body clang ${r0.clinks}, slam stuns ${stunned}, fist hit ${hit}, hp ${hp0}->${t.hp}, mega wave 15 ${JSON.stringify(G.waveList?.(15)?.slice(0, 3) ?? '')}`, r0.clinks === 1 && stunned && hit === 1 && t.hp === hp0 - 1]); E.clear(); }
    // v8h: Shield Warden blocks from the front, takes hits from behind; Bell Ringer's gong stuns a foot close by and speeds skeletons up
    { E.clear(); G.aimAt(0, 3.6); for (let i = 0; i < 20; i++) G.tick(1, 0.03);
      const w = E.spawnAt('warden', 0, 1.8, 12, 'walk'); w.y = 0; w.speed = 0; w.variant = null; for (let i = 0; i < 60; i++) E.update(0.05, i * 0.05);
      const fa = w.m.root.rotation.y, hp0 = w.hp; const front = S(w.x + Math.sin(fa) * 0.6, w.z + Math.cos(fa) * 0.6, 0.4); const back = S(w.x - Math.sin(fa) * 0.6, w.z - Math.cos(fa) * 0.6, 0.4);
      E.clear(); const rg = E.spawnAt('ringer', 2, 3, 20, 'walk'); rg.y = 0; rg.speed = 0; rg.bellT = 0.2; const sk = mk('skeleton', 3, 3.5); sk.speed = 1;
      G.aimAt(2.5, 3.2); for (let i = 0; i < 25; i++) G.tick(1, 0.03); const stun = G._tyr().stun > 0, fast = sk.drumBuff > 0;
      log.push([`warden: front blocked ${front.clinks === 1 && front.hits === 0}, back hits ${back.hits}; ringer gong stuns ${stun}, speeds up ${fast}`, front.clinks === 1 && back.hits === 1 && w.hp < hp0 && stun && fast]); E.clear(); }
    // v8h: umbrella (bounces stomps while open), rocket (blasts at the castle), shrinker (zaps the foot small), lodestone (pulls the foot while red)
    { E.clear(); const u = mk('umbrella', 2, 2); u.umbOpen = true; u.umbT = 9; const r1 = S(u.x, u.z, 0.4); u.umbOpen = false; u.umbT = 9; const r2 = S(u.x, u.z, 0.4);
      E.clear(); const H = G.world.home, rk = mk('rocket', H.x + 5, H.z); rk.speed = 0.5; rk.rk = 'light'; rk.rkT = 0.01; const d0 = Math.hypot(rk.x - H.x, rk.z - H.z); for (let i = 0; i < 12; i++) E.update(0.05, i * 0.05); const d1 = Math.hypot(rk.x - H.x, rk.z - H.z);
      let shrunk = false; for (let k = 0; k < 3 && !shrunk; k++) { E.clear(); G.run.shrinkT = 0; G.aimAt(2, 3); for (let i = 0; i < 20; i++) G.tick(1, 0.03); const fp = G.foot().root.position, sh = mk('shrinker', fp.x + 2.5, fp.z); sh.shootT = 0.5; sh.panic = 0; for (let i = 0; i < 20; i++) G.tick(1, 0.03); shrunk = G.run.shrinkT > 0; }
      E.clear(); G.run.shrinkT = 0; G.aimAt(-2, 3); for (let i = 0; i < 20; i++) G.tick(1, 0.03); const lx = G.foot().root.position.x, lo = mk('lodestone', lx + 2, 3); lo.pol = 1; lo.polT = 9; for (let i = 0; i < 20; i++) G.tick(1, 0.03); const pulled = G.foot().root.position.x - lx;
      log.push([`umbrella bounce ${r1.clinks}/${r1.hits} then hit ${r2.hits}; rocket ${d0.toFixed(1)}->${d1.toFixed(1)}; shrunk ${shrunk}; magnet pull ${pulled.toFixed(2)}`, r1.clinks === 1 && r2.hits === 1 && d0 - d1 > 1.2 && shrunk && pulled > 0.3]); E.clear(); }
    // v8h: the doubled tree: a few of the new skills
    { const NODES = (await import('/src/tree.js')).NODES; const own = {}; for (const id of ['umbbreak', 'stoneskin', 'bigquake', 'quake', 'bossbane', 'charger']) own[id] = 1;
      const s2 = (await import('/src/tree.js')).stats(own); E.configure(s2);
      E.clear(); const u = mk('umbrella', 2, 2); u.umbOpen = true; u.umbT = 9; E.stomp(u.x, u.z, 0.4, s2); const broke = u.umbBroken && !u.umbOpen;
      log.push([`tree ${NODES.length} nodes; umbrella ripped ${broke}; armor ${s2.castleArmor}; quake every ${s2.quakeN}; boss dmg +${s2.bossDmg}; super x${s2.superGain}`, NODES.length >= 100 && broke && s2.castleArmor === 0.85 && s2.quakeN === 6 && s2.bossDmg === 1 && s2.superGain === 1.25]);
      E.configure(G.st()); E.clear(); }
    // v8d: climbing out of the grave: a stomp pops it straight out (and counts as its first hit: arm off); 2 more finish it
    { E.clear(); const c = E.spawn('skeleton', { x: 4, z: -3 }, 1); c.elite = false; c.knocks = 0; const climbs = c.climb && c.mode === 'rise' && c.y < -1;
      c.mt = c.riseT * 0.3; S(c.x, c.z); const popped = c.mode === 'flung' && c.knocks === 1 && !gone(c);
      step(30); S(c.x, c.z); const down = c.mode === 'down'; S(c.x, c.z);
      const c2 = E.spawn('skeleton', { x: -4, z: -3 }, 1); for (let i = 0; i < 60; i++) step(1);
      log.push(['climb: a stomp pops it out of the grave (1st hit), 2 more finish it, otherwise it climbs out', climbs && popped && down && gone(c) && c2.mode === 'walk' && c2.y >= 0]); }
    // v8f: the three newer kinds
    { E.clear(); const h = mk('halfbones', 3, 3); S(3, 3); const halves = E.list.filter(e => e.type === 'hlegs' || e.type === 'htorso');
      step(10); for (const x of [...halves]) S(x.x, x.z, 0.4); step(20);
      log.push(['half-bones: snaps, legs crumble, the crawling torso takes one stomp', gone(h) && halves.length === 1 && halves[0].type === 'htorso' && halves.every(gone)]); }
    { E.clear(); const g = mk('magma', 3, 3); g.heat = 0.1; const en = G.run.energy; S(3, 3); const burned = !gone(g) && G.run.energy < en;
      g.heat = 3.0; step(1); S(g.x, g.z); step(10);
      log.push(['magma: hot stomp burns the foot, cooled stomp smashes it', burned && gone(g)]); }
    { E.clear(); G.aimAt?.(-9, 9); const line = E.conga(G.world.graves.find(g => g.x > 2) || G.world.graves[0], 5, 5); step(120); const ok = line.every(e => E.list.includes(e) && e.mode === 'walk');
      const gaps = line.slice(1).every((e, i) => Math.hypot(e.x - line[i].x, e.z - line[i].z) < 1.6);
      for (let k = 0; k < 6; k++) S(line[0].x, line[0].z, 0.3); step(8); const scatter = line.slice(1).every(e => !e.follow);
      log.push(['conga line: dancers follow the leader and scatter once it falls' + (ok && gaps && scatter ? '' : ' ' + [ok, gaps, scatter, line.map(e => e.mode).join('.')].join('/')), ok && gaps && scatter]); }
    { E.clear(); const a = mk('skeleton', 2, 0), b = mk('skeleton', 3.5, 0); G.run.zapT = 3; G.impact(0, 0); G.run.zapT = 0; step(2);
      log.push(['thunder stomps: a stomp zaps the skeletons around it', a.flash > 0 || a.mode !== 'walk' || gone(a)]); }
    { E.clear(); const gs = G.world.allGraves(99).filter(g => g.mesh.visible); const g = gs[0]; E.clear(); G.run.superArmed = false; for (let i = 0; i < 3; i++) G.impact(g.x, g.z);
      const sealed = g.sealT > 0 && !G.world.activeGraves(gs.length).includes(g); G.world.sealGrave(g, false); for (let i = 0; i < 30; i++) G.world.update(0.05, i * 0.05);
      log.push(['grave seal: three stomps on an empty grave seal it, no spawns from it' + (sealed ? '' : ' ' + [g.sealHits, g.sealT, gs.length, G.run.wave, G.run.mega, G.st().quake, G.world.allGraves(99).filter(o => o.sealT > 0).length].join('/')), sealed && !(g.sealT > 0)]); }
    { E.clear(); const g = mk('spook', 3, 3); g.ft = 2.4; g.fade = 1; S(3, 3, 0.4); const through = !gone(g); g.ft = 0.2; g.fade = 0; S(3, 3, 0.4); step(10);
      log.push(['ghost bones: see-through stomp passes, solid stomp smashes it', through && gone(g)]); }
    { E.clear(); const s = mk('stilts', 3, 3); S(3, 3, 0.4); const down = !gone(s) && s.mode === 'down' && !s.stilt; S(s.x, s.z, 0.4); step(10);
      log.push(['stilt bones: first stomp knocks the stilts away, second smashes it', down && gone(s)]); }
    { E.clear(); const t = mk('trick', 0, -4); S(0, -4, 0.3); const dec = E.list.filter(e => e.type === 'decoy'); const split = dec.length === 2 && !gone(t);
      for (const d of dec) S(d.x, d.z, 0.25); const fakesGone = !E.list.some(e => e.type === 'decoy') && !gone(t); S(t.x, t.z, 0.3); step(10);
      log.push(['trickster: splits into three, fakes pop, the real one smashes', split && fakesGone && gone(t)]); }
    { E.clear(); E.spawn('twin', { x: 4, z: 3 }, 13); step(60); let tw = E.list.filter(e => e.type === 'twin'); const two = tw.length === 2;
      S(tw[0].x, tw[0].z, 0.05); step(70); const back = E.list.filter(e => e.type === 'twin').length === 2;
      tw = E.list.filter(e => e.type === 'twin'); const apart = tw.length === 2 && Math.hypot(tw[0].x - tw[1].x, tw[0].z - tw[1].z) > 0.9; S(tw[0].x, tw[0].z, 0.05); step(3); S(tw[1].x, tw[1].z, 0.05); step(70);
      log.push(['bone buddies: come in pairs, one alone comes back, both quickly stay down', two && back && apart && E.list.filter(e => e.type === 'twin').length === 0]); }
    // big bones: 4 hits at damage 1, then splits into 2 bonelings
    E.clear(); let bg = mk('big', 0, -2); const before = E.list.length;
    for (let i = 0; i < 4; i++) { bg.z = -2; bg.x = 0; S(0, -2, 0.6); }
    log.push(['big down', bg.mode === 'bigdown']); step(20);
    log.push(['big split into bonelings', gone(bg) && E.list.filter(e => e.type === 'boneling').length === 2]);
    // boneling one-shot
    let bl = E.list.find(e => e.type === 'boneling'); bl.mode = 'walk'; S(bl.x, bl.z, 0.4); log.push(['boneling one stomp', gone(bl)]);
    // mage teleports forward after charging
    E.clear(); let mg = mk('mage', 2, -3); mg.ct = 0.1; const z0 = mg.z; step(4);
    log.push(['mage teleported', mg.z > z0 + 0.8]);
    S(mg.x, mg.z); log.push(['mage dies', gone(mg)]);
    // hound one stomp
    let hd = mk('hound', -2, 0); S(-2, 0); log.push(['hound dies', gone(hd)]);
    // pumpkin: crack then smash; rolling pumpkin = strike in one
    let pk = mk('pumpkin', 3, 0); S(3, 0); log.push(['pumpkin cracked', !gone(pk) && pk.hp === 1]); S(pk.x, pk.z); log.push(['pumpkin smashed', gone(pk)]);
    let pr = mk('pumpkin', 3, 1); pr.roll = 1; pr.rollT = 1; S(3, 1); log.push(['rolling pumpkin strike', gone(pr)]);
    // slime: 1 -> 2 -> 4 -> 0
    E.clear(); let sl = mk('slime', 0, 0); S(0, 0); step(10);
    let s2 = E.list.filter(e => e.type === 'slime2'); log.push(['slime split in 2', gone(sl) && s2.length === 2]);
    for (const e of s2) { e.speed = 0; S(e.x, e.z, 0.3); } step(10);
    let s3 = E.list.filter(e => e.type === 'slime3'); log.push(['slime split in 4', s3.length === 4]);
    for (const e of s3) S(e.x, e.z, 0.25); log.push(['all slimes gone', E.list.length === 0]);
    // hand: steals if left alone
    const en0 = G.run.energy; let hn = E.spawn('hand', grave, 9); step(110);
    log.push(['hand stole and left', gone(hn) && G.run.energy < en0]);
    let h2 = E.spawn('hand', grave, 9); step(8); S(h2.x, h2.z); log.push(['hand stomped', gone(h2)]);
    // mimic: coins per stomp, dies after 3
    let mm = mk('mimic', -3, 1); const c0 = G.save.coins; S(-3, 1); log.push(['mimic coins on stomp', G.save.coins > c0]);
    mm.z = 1; mm.x = -3; S(-3, 1); mm.z = 1; mm.x = -3; S(-3, 1); step(25); log.push(['mimic dead', gone(mm)]);
    // king: summons bonelings
    E.clear(); let kg = mk('king', 0, -3); kg.summonT = 0.05; step(3);
    log.push(['king summons', E.list.filter(e => e.type === 'boneling').length === 3]);
    // freeze + shatter
    E.clear(); let fz = mk('skeleton', 1, 1); E.area(0, 0, 30, 'freeze', st, 5); step(5);
    log.push(['frozen in place', fz.frozen > 0 && fz.x === 1]); r = S(1, 1); log.push(['shatter', gone(fz) && r.shattered === 1]);
    // power-up: drop + stomp to collect
    G.drop('mega', 2, -1); const orb = G.orbs[G.orbs.length - 1]; orb.t = 1;
    const megaBefore = G.run.mega; G.impact(2, -1); orb.b.update(0.05, 0, null); orb.b.update(0.05, 0, null); log.push(['power-up collected', !G.orbs.includes(orb) && G.run.mega >= megaBefore + 5]);
    // v7 castle: a skeleton that reaches the castle winds up and bashes it (one life); stomping during the wind-up saves it
    E.clear(); { const H = G.world.home || G.world.hoard || { x: 0, z: 3.7, r: 0.95 }; G.run.hp = G.run.maxHp = 100;
      const a1 = mk('skeleton', H.x, H.z - 2.2); a1.speed = 1.4; let n = 0; while (a1.mode !== 'attack' && n++ < 400) step(1);
      const attacking = a1.mode === 'attack'; S(a1.x, a1.z); log.push(['skeleton attacks castle, stomp in wind-up saves it', attacking && G.run.hp === 100]);
      E.clear(); const a2 = mk('skeleton', H.x + 0.3, H.z - 1.9); a2.speed = 1.4; n = 0; while (E.list.includes(a2) && n++ < 600) step(1);
      log.push(['a skeleton bash costs a few castle HP, not a third', G.run.hp < 100 && G.run.hp >= 90]);
      G.run.hp = 12;
      for (let k = 0; k < 2; k++) { E.clear(); const a = mk('skeleton', H.x - 0.3, H.z - 1.9); a.speed = 1.4; n = 0; while (E.list.includes(a) && n++ < 600) step(1); }
      log.push(['castle at 0 HP falls, run over', G.run.hp === 0 && G.state === 'rest']);
      G.startRun(); G.run.energy = 9999; E.clear(); G.run.queue = []; }
    // golden: three stomps
    E.clear(); { const gd = mk('golden', -2, 0); gd.speed = 0; S(-2, 0); gd.x = -2; gd.z = 0; gd.mode = 'walk'; const alive1 = E.list.includes(gd); S(-2, 0); gd.x = -2; gd.z = 0; gd.mode = 'walk'; const alive2 = E.list.includes(gd); S(-2, 0); step(3);
      log.push(['golden takes 3 stomps', alive1 && alive2 && !E.list.includes(gd)]); }
    // v6: archer shoots an arrow at the foot; standing still gets you hit
    E.clear(); { G.aimAt(0, 0.5); const ar = mk('archer', 0, -2.5); ar.speed = 0; ar.shootT = 0.5; const en0 = G.run.energy; ar.mode = 'walk'; for (let i = 0; i < 120; i++) step(1);
      log.push(['archer arrow hits a still foot', G.run.arrowHits > 0 || G.run.energy < en0 - 3]); }
    // v6: bomber explodes on stomp and takes neighbours with it
    E.clear(); { const bm = mk('bomber', -1, -1); const nb = mk('skeleton', -0.2, -1.4); bm.mode = nb.mode = 'walk'; S(-1, -1); step(60); log.push(['bomber blows up neighbours', gone(bm) && gone(nb)]); }
    // v6: digger can't be hit underground, then pops up near the hoard
    E.clear(); { const dg = mk('digger', 1, -3); dg.mode = 'walk'; step(10); const under = dg.under; S(dg.x, dg.z); const survived = E.list.includes(dg);
      let n = 0; while (dg.under && n++ < 900) step(1); log.push(['digger immune underground, pops up', under && survived && !dg.under]); S(dg.x, dg.z); S(dg.x, dg.z); step(5); log.push(['digger squashed after popping up', gone(dg)]); }
    // v6: rider: first stomp knocks off the rider (spawns a skeleton), hound remains
    E.clear(); { const rd = mk('rider', 2, -2); rd.speed = 0; rd.mode = 'walk'; S(2, -2); log.push(['rider knocked off', rd.type === 'hound' && E.list.some(e => e.type === 'skeleton')]); }
    // v6: super stomp: fill meter, next stomp clears a big area
    E.clear(); { G.run.superReady = false; G.run.superK = 0; G.chargeSuper(1.1); const ready = G.run.superReady; const SX = G.world.home.x + 4.5, SZ = G.world.home.z - 0.5; G.aimAt(SX, SZ); G.foot().root.position.x = SX; G.foot().root.position.z = SZ; G.activateSuper(); const far = [mk('skeleton', SX + 2.6, SZ), mk('skeleton', SX - 2.5, SZ + 0.5), mk('skeleton', SX, SZ - 2.6)]; far.forEach(e => e.mode = 'walk');
      G.impact(SX, SZ); step(30); log.push(['super stomp ready and clears a big area', ready && !G.run.superReady && far.every(gone)]); }
    // v6: perk cards open, pick one, stats change
    { const r0 = G.st().radius; G.run.perks = []; G.offerCards(); const cards = [...document.querySelectorAll('#cardRow .pcard')]; const open = G.run.cardsOpen && cards.length === 3;
      const idx = cards.findIndex(c => c.textContent.includes('Thick soles')); (cards[idx >= 0 ? idx : 0]).click();
      log.push(['perk cards: 3 offered, pick applies', open && !G.run.cardsOpen && G.run.perks.length === 1 && (idx < 0 || G.st().radius > r0 * 1.1)]); }
    // v7: ten new skeletons
    E.clear(); { const b = mk('balloon', -2, -2); step(20); S(-2, -2); S(-2, -2); const two = b.balloons === 1 && E.list.includes(b); S(-2, -2); step(4); S(b.x, b.z); step(30); log.push(['balloon: 3 pops, then falls', two && gone(b)]); }
    E.clear(); { const v = mk('viking', 2, -2); S(2, -2); S(2, -2); const shieldGone = v.shield === 0 && E.list.includes(v); S(v.x, v.z); S(v.x, v.z); step(30); log.push(['viking: shield blocks 2, then squashed', shieldGone && gone(v)]); }
    E.clear(); { const br = mk('barrel', 0, -3); S(0, -3); const broke = !br.barrel && E.list.includes(br); S(br.x, br.z); S(br.x, br.z); step(30); log.push(['barrel: breaks, then squashed', broke && gone(br)]); }
    E.clear(); { const pg = mk('pogo', 1, -2); pg.pogoPh = 1.57; step(1); const r1 = S(pg.x, pg.z); log.push(['pogo: can\'t be hit mid-air', r1.air === 1 && E.list.includes(pg)]); }
    E.clear(); { const nj = mk('ninja', -5, -4); let dodged = false; for (let k = 0; k < 14 && E.list.includes(nj); k++) { const x0 = nj.x; const R0 = Math.random; if (k === 0) Math.random = () => 0.01; S(nj.x, nj.z); Math.random = R0; step(10); if (nj.dodgeCD > 0) dodged = true; if (k >= 5) nj.dodgeCD = 9; } step(30); log.push(['ninja: dodges, but goes down eventually', dodged && gone(nj)]); }
    E.clear(); { const tt = mk('totem', 0, -2); S(0, -2); const nb = E.list.filter(e => e.type === 'boneling').length; S(tt.x, tt.z, 0.3); log.push(['totem: each stomp knocks one off', tt.stack === 1 && nb === 1]); }
    E.clear(); { const fr = mk('frost', 0, -1); const n1 = mk('skeleton', 1, -1), n2 = mk('skeleton', -1.2, -0.6); S(0, -1); step(2); log.push(['frost: bursts and freezes neighbours', gone(fr) && n1.frozen > 0 && n2.frozen > 0]); }
    E.clear(); { const fp = G.foot().root.position; const cn = mk('cannon', fp.x, fp.z - 2.5); cn.shootT = 0.3; const vic = mk('skeleton', fp.x, fp.z); vic.speed = 0; for (let i = 0; i < 80; i++) step(1); log.push(['cannon: ball lands at the foot and flattens skeletons there', !E.list.includes(vic) || vic.mode === 'down']); }
    E.clear(); { const pr = mk('priest', 0, -4); pr.summonT = 0.2; step(20); log.push(['priest: raises bonelings', E.list.filter(e => e.type === 'boneling').length === 2]); }
    E.clear(); { const dr = mk('drummer', 0, -3); const sk = mk('skeleton', 0.8, -3); sk.speed = 0.5; step(2); log.push(['drummer: buffs nearby skeletons', sk.drumBuff > 0]); }
    // gift
    G.gift(-2, -1); G.props[0].t = 2; G.impact(-2, -1); log.push(['gift opened', G.props.length === 0]);
    // every event starts and ends without errors
    for (const id of G.events.ids) { G.events.trigger(id); for (let i = 0; i < 50; i++) G.events.update(0.5, true, false); }
    await new Promise(r => setTimeout(r, 3500));
    log.push(['all events ran: ' + G.events.ids.length, true]);
    // wave lists for waves 1..20 contain no removed types
    return log;
  });
  for (const [k, v] of out) console.log(v ? 'PASS' : 'FAIL', k);
  console.log(errs.length ? errs.slice(0, 10) : 'no errors');
  await b.close(); srv.close();
});
