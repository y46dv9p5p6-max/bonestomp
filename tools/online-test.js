// Versus (beta) check: two pages connect through the copy-paste codes and play a few rounds of messages.
// Uses local network candidates only (no STUN server needed inside the test).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])) + (q.url.endsWith('/') ? 'index.html' : '');
  fs.readFile(p, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); s.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errs = [];
  const open = async () => {
    const pg = await b.newPage({ viewport: { width: 900, height: 640 } });
    pg.on('pageerror', e => errs.push(e.message));
    await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
    await pg.route('https://fonts.**', r => r.abort());
    await pg.goto(`http://localhost:${srv.address().port}/`);
    await pg.waitForFunction(() => window.__game, null, { timeout: 150000 });
    return pg;
  };
  const A = await open(), B = await open();
  const log = [];
  try {
    // the host makes an invite through the real buttons
    await A.bringToFront();
    await A.evaluate(() => { document.getElementById('vsBtn').click(); document.getElementById('olHost').click(); });
    await A.waitForFunction(() => document.getElementById('olOffer').value.startsWith('BS1.'), null, { timeout: 20000 });
    const offer = await A.evaluate(() => document.getElementById('olOffer').value);
    log.push(`invite code ${offer.length} chars`);
    await B.bringToFront();
    await B.evaluate(code => { document.getElementById('vsBtn').click(); document.getElementById('olJoin').click(); document.getElementById('olOfferIn').value = code; document.getElementById('olMakeReply').click(); }, offer);
    await B.waitForFunction(() => document.getElementById('olAnswer').value.startsWith('BS1.'), null, { timeout: 20000 });
    const answer = await B.evaluate(() => document.getElementById('olAnswer').value);
    log.push(`reply code ${answer.length} chars`);
    await A.bringToFront();
    await A.evaluate(code => { document.getElementById('olAnswerIn').value = code; document.getElementById('olConnect').click(); }, answer);
    await A.waitForFunction(() => __game.run.vs && __game.st, null, { timeout: 20000 });
    await B.waitForFunction(() => __game.run.vs, null, { timeout: 20000 });
    log.push('both in a versus match');
    // A earns Bone Mail and sends a Grappler; B should get it in its queue
    const before = await B.evaluate(() => __game.run.queue.filter(q => (q.type || q) === 'grappler').length);
    await A.evaluate(() => { __game.run.vs.mail = 20; __game.vsSend(1); });
    await B.waitForFunction(n => __game.run.queue.filter(q => (q.type || q) === 'grappler').length > n, before, { timeout: 10000 });
    log.push('bone mail arrived');
    // status pill updates
    await B.waitForFunction(() => /wave \d+/.test(document.getElementById('vsFriend').textContent), null, { timeout: 10000 });
    log.push('friend status: ' + await B.evaluate(() => document.getElementById('vsFriend').textContent));
    // A's castle falls: B wins, nobody's save is wiped
    await A.evaluate(() => { const G = __game, H = G.world.home; G.save.coins = 777; G.run.hp = 1; G.run.energy = 1e9; for (let i = 0; i < 3; i++) G.enemies.spawnAt('skeleton', H.x + 0.9, H.z + 0.9, 5, 'attack'); for (let i = 0; i < 400 && !G.run.vs.over; i++) { G.run.energy = 1e9; G.tick(1, 0.05); } });
    await A.waitForFunction(() => __game.run.vs.over, null, { timeout: 30000 });
    await B.waitForFunction(() => __game.run.vs?.won, null, { timeout: 10000 });
    const coinsA = await A.evaluate(() => __game.save.coins);
    log.push(`B won; A kept its coins: ${coinsA >= 777}`);
    console.log(log.join('\n'));
    console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'no errors');
  } catch (err) {
    console.log(log.join('\n')); console.log('FAIL ' + err.message); console.log('A: ' + await A.evaluate(() => document.getElementById('olStatus').textContent) + ' / B: ' + await B.evaluate(() => document.getElementById('olStatus').textContent)); console.log(errs.join('\n'));
  }
  await b.close(); srv.close();
});
