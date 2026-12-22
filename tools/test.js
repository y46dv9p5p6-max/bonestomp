// Headless playtest: starts a run, chases enemies with the foot through a couple of waves,
// then drains the energy to see the foot lie down and the skill tree. Screenshots go to <outDir>.
// Usage: node tools/test.js <outDir>
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), out = process.argv[2] || '/tmp';
const types = { '.js': 'text/javascript', '.html': 'text/html', '.jpg': 'image/jpeg', '.png': 'image/png', '.hdr': 'application/octet-stream', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])) + (q.url.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' }); s.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 1100, height: 760 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
  await pg.route('https://fonts.**', r => r.abort());
  await pg.goto(`http://localhost:${srv.address().port}/`);
  await pg.waitForFunction(() => window.__game, null, { timeout: 90000 });
  await pg.waitForTimeout(1500);
  await pg.screenshot({ path: out + '/g0-title.png' });
  await pg.evaluate(() => { __game.save.owned = { bare: 1 }; __game.startRun(); });
  await pg.waitForTimeout(5000);
  await pg.screenshot({ path: out + '/g1-wave1.png' });
  const chase = async (ms, shotAt) => {
    for (let t = 0; t < ms; t += 300) {
      await pg.evaluate(() => { const e = __game.enemies.nearest(0, 0); if (e) __game.aimAt(e.x, e.z); });
      await pg.waitForTimeout(300);
      if (shotAt && Math.abs(t - shotAt) < 150) await pg.screenshot({ path: out + `/g2-chase.png` });
    }
  };
  await chase(14000, 7000);
  console.log('after chase', await pg.evaluate(() => JSON.stringify({ wave: __game.run.wave, kills: __game.run.kills, energy: Math.round(__game.run.energy), coins: __game.save.coins })));
  // jump ahead to see the new enemies, then the boss
  await pg.evaluate(() => { __game.run.energy = 999; __game.forceWave(9); });
  await chase(14000, 9000);
  await pg.screenshot({ path: out + '/g3-wave9.png' });
  await pg.evaluate(() => { __game.run.energy = 999; __game.forceWave(5); });
  await chase(16000, 0);
  await pg.screenshot({ path: out + '/g3b-boss.png' });
  console.log('after boss', await pg.evaluate(() => JSON.stringify({ wave: __game.run.wave, kills: __game.run.kills, alive: __game.enemies.alive, boss: !!__game.enemies.boss })));
  await pg.evaluate(() => { __game.run.energy = __game.run.max * 0.15; });
  await pg.waitForTimeout(2500);
  await pg.screenshot({ path: out + '/g4-tired.png' });
  await pg.evaluate(() => { __game.run.energy = 0; __game.save.coins += 400; });
  await pg.waitForFunction(() => __game.state === 'tree', null, { timeout: 90000 });
  await pg.waitForTimeout(800);
  console.log('state', await pg.evaluate(() => JSON.stringify({ state: __game.state, wave: __game.run.wave, kills: __game.run.kills })));
  await pg.screenshot({ path: out + '/g5-tree.png' });
  await pg.click('.node.can'); await pg.waitForTimeout(400);
  await pg.screenshot({ path: out + '/g6-bought.png' });
  await pg.setViewportSize({ width: 390, height: 780 }); await pg.waitForTimeout(600);
  await pg.screenshot({ path: out + '/g7-phone-tree.png' });
  await pg.click('#again'); await pg.waitForTimeout(3000);
  await pg.screenshot({ path: out + '/g8-phone-run.png' });
  console.log(errs.length ? errs : 'no errors');
  await b.close(); srv.close();
});
