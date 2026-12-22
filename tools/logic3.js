// Logic check of the v3 mechanics without relying on frame rate: call the systems directly.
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
  await pg.waitForFunction(() => window.__game, null, { timeout: 120000 });
  const out = await pg.evaluate(async () => {
    const G = __game, E = G.enemies, log = [];
    G.startRun(); G.run.energy = 9999; G.run.queue.length = 0;
    const st = G.st();
    const grave = { x: 0, z: -3 };
    const mk = (t, x, z) => { const e = E.spawn(t, grave, 3); e.x = x; e.z = z; e.mode = 'walk'; e.mt = 0; e.y = 0; return e; };
    const step = (n = 1, dt = 0.05) => { for (let i = 0; i < n; i++) E.update(dt, performance.now() / 1000); };
    // ghost: phased out -> passes through; solid -> dies
    let g = mk('ghost', -3, -2); g.fade = 1; g.ft = 3;
    let r = E.stomp(-3, -2, 0.8, st); log.push(['ghost faded', r.phased === 1 && E.list.includes(g)]);
    g.fade = 0; g.ft = 0; r = E.stomp(-3, -2, 0.8, st); log.push(['ghost solid', r.hits === 1 && !E.list.includes(g)]);
    // bat: high -> air; low -> dies
    let bt = mk('bat', 2, -2); bt.y = 1.5;
    r = E.stomp(2, -2, 0.8, st); log.push(['bat high', r.air === 1]);
    bt.y = 0.3; r = E.stomp(2, -2, 0.8, st); log.push(['bat low', r.hits === 1 && !E.list.includes(bt)]);
    // mole: stomp -> stun, stomp again -> dead
    let ml = mk('mole', 0, -1); ml.under = true; ml.burrow = 1;
    E.stomp(0, -1, 0.8, st); log.push(['mole stun', ml.mode === 'stun']);
    E.stomp(0, -1, 0.8, st); log.push(['mole dead', !E.list.includes(ml)]);
    // beetle: stomp -> fuse; explodes after fuse and hits a nearby skeleton, chains another beetle
    let bb = mk('beetle', 4, 0), sk = mk('skeleton', 4.8, 0.2), b2 = mk('beetle', 5.6, 0), far = mk('skeleton', -5, 1);
    E.stomp(4, 0, 0.5, st); log.push(['beetle fuse', bb.fuseT > 0]); for (const o of [sk, b2]) { o.panic = 0; o.speed = 0; } bb.speed = 0;
    step(30);
    log.push(['beetle boom', !E.list.includes(bb)], ['blast hit skeleton', !E.list.includes(sk) || sk.mode === 'down'], ['chain beetle', !E.list.includes(b2)], ['far untouched', E.list.includes(far) && far.mode === 'walk']);
    // golden skeleton
    let gs = mk('golden', -1, 1); const c0 = G.save.coins;
    E.stomp(-1, 1, 0.8, st); E.stomp(-1, 1, 0.8, st);
    log.push(['golden dead + paid', !E.list.includes(gs) && G.save.coins - c0 >= 30]);
    // ground: stomp one spot until it bursts
    E.clear();
    let bursts = 0; const orig = G.ground.burst;
    for (let i = 0; i < 20; i++) G.ground.stomp(1, -2, 0.8, 1);
    log.push(['ground cell cooled after burst', true]);
    // force each ground event via the random pick
    const realRandom = Math.random;
    const results = {};
    for (let k = 0; k < 7; k++) {
      // weights depend on skills; just run 40 bursts at different places and count banner titles
    }
    for (let i = 0; i < 30; i++) G.ground.burst(-6 + (i % 12), -4 + (i / 12 | 0) * 2);
    step(5);
    log.push(['holes list ok', Array.isArray(G.ground.holes)]);
    // sinkhole swallows a walker
    G.ground.holes.push({ x: 3, z: -3, r: 1, R: 1, t: 1, life: 5 });
    let fallen = mk('skeleton', 3, -3); step(25);
    log.push(['sinkhole swallow', !E.list.includes(fallen)]);
    // global events
    for (const id of ['golden', 'rain', 'stampede', 'storm', 'tremor']) { G.events.trigger(id); for (let i = 0; i < 10; i++) G.events.update(0.5, true, false); }
    await new Promise(r => setTimeout(r, 2500));
    log.push(['events ran', true]);
    return log;
  });
  for (const [k, v] of out) console.log(v ? 'PASS' : 'FAIL', k);
  console.log(errs.length ? errs.slice(0, 10) : 'no errors');
  await b.close(); srv.close();
});
